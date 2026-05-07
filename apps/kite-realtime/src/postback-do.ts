/**
 * KitePostbackDO — single global Durable Object instance that:
 *
 *   1. Accepts WebSocket connections from extension service workers, each
 *      authed against Kite's `/user/profile` to resolve the connecting
 *      account's `user_id`.
 *   2. Receives Kite postback HTTP POSTs (delivered to the public worker
 *      route `/postback` and forwarded here via DO RPC) and fans the
 *      payload out to every WS whose attachment carries the same
 *      `user_id` as the postback.
 *
 * Hibernation-safe: per-WS state is `serializeAttachment`-persisted, and
 * the in-memory `user_id → Set<WebSocket>` index is rebuilt on wake by
 * walking `state.getWebSockets()`.
 */

import type { Config, WorkerEnv } from "./protocol";

interface WsAttachment {
  user_id: string;
  /** Diagnostic — when this WS first authed (epoch ms). */
  authed_at: number;
}

/**
 * Close codes used by this DO.
 *
 * `4xxx` is the application-private range; we split auth failures into
 * "permanent" (token bad — the client should give up and prompt
 * re-login) and "transient" (rate-limited / upstream blip — the client
 * should reconnect with backoff). Code 1013 is the standardised "Try
 * Again Later" close — used for transient cases since extensions /
 * proxies can recognise it.
 */
const CLOSE_TRY_AGAIN_LATER = 1013;
const CLOSE_AUTH_REQUIRED = 4001; // first message must be `auth`
const CLOSE_AUTH_FAILED = 4002; // /user/profile permanently rejected creds
const CLOSE_BAD_PAYLOAD = 4003; // malformed JSON / unexpected message shape

interface KitePostbackEvent {
  user_id?: string;
  // Kite's actual payload shape — passthrough as-is to clients.
  [k: string]: unknown;
}

export class KitePostbackDO {
  private readonly state: DurableObjectState;
  private readonly cfg: Config;
  /** Rebuilt-on-wake index: user_id → set of attached WS for that user. */
  private readonly userIndex = new Map<string, Set<WebSocket>>();

  constructor(state: DurableObjectState, env: WorkerEnv) {
    this.state = state;
    this.cfg = loadCfg(env);
    // Rebuild the in-memory index from any WS that survived hibernation.
    for (const ws of this.state.getWebSockets()) {
      const att = readAttachment(ws);
      if (att !== null) this.indexAttach(att.user_id, ws);
    }
  }

  /** Worker entry — handles both the public WS upgrade and DO RPC `/_/*`. */
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      return this.handleWsUpgrade(url);
    }
    if (url.pathname === "/_/postback" && req.method === "POST") {
      return this.handlePostback(req);
    }
    if (url.pathname === "/_/health" && req.method === "GET") {
      return Response.json({
        ok: true,
        clients: this.state.getWebSockets().length,
        users: this.userIndex.size,
      });
    }
    return new Response("not found", { status: 404 });
  }

  // ─── WebSocket auth + accept ──────────────────────────────────────

  /**
   * Accept the upgrade unconditionally and wait for the client's first
   * message — which must be an `auth` envelope — before validating.
   *
   * Why not authenticate on the upgrade query string? Because an HTTP
   * non-101 response during a WebSocket handshake surfaces in the browser
   * as close code 1006 (abnormal closure), indistinguishable from network
   * errors. Moving auth to the first message lets us close with a private
   * 4xxx code on credential failures and a normal 1006 on transport
   * issues — the client can then differentiate.
   */
  private async handleWsUpgrade(_url: URL): Promise<Response> {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    // No attachment yet — set after auth. Hibernation rebuild treats
    // attachments without a user_id as not-yet-authed and ignores them.
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * `webSocketMessage` / `webSocketClose` are CF-runtime callbacks for the
   * Hibernation API. The first message must be an auth envelope; later
   * messages are reserved for future ping/keepalive use.
   */
  async webSocketMessage(ws: WebSocket, msg: ArrayBuffer | string): Promise<void> {
    if (typeof msg !== "string") return;
    let parsed: { type?: string; api_key?: string; access_token?: string };
    try {
      parsed = JSON.parse(msg) as typeof parsed;
    } catch {
      this.closeWith(ws, CLOSE_BAD_PAYLOAD, "invalid json");
      return;
    }
    if (parsed.type !== "auth") {
      // Unknown message before auth completes is a protocol error.
      const att = readAttachment(ws);
      if (att === null) {
        this.closeWith(ws, CLOSE_AUTH_REQUIRED, "first message must be auth");
      }
      return;
    }
    const apiKey = parsed.api_key;
    const accessToken = parsed.access_token;
    if (
      typeof apiKey !== "string" ||
      typeof accessToken !== "string" ||
      apiKey === "" ||
      accessToken === ""
    ) {
      this.closeWith(ws, CLOSE_BAD_PAYLOAD, "auth missing api_key/access_token");
      return;
    }
    const result = await this.resolveUserId(apiKey, accessToken);
    if (result.kind === "transient") {
      this.closeWith(
        ws,
        CLOSE_TRY_AGAIN_LATER,
        `transient: ${result.reason}`,
      );
      return;
    }
    if (result.kind === "rejected") {
      this.closeWith(ws, CLOSE_AUTH_FAILED, "kite rejected credentials");
      return;
    }
    const att: WsAttachment = { user_id: result.userId, authed_at: Date.now() };
    ws.serializeAttachment(att);
    this.indexAttach(result.userId, ws);
    try {
      ws.send(JSON.stringify({ type: "welcome", user_id: result.userId }));
    } catch {
      // best-effort
    }
  }

  private closeWith(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
  }

  webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): void {
    const att = readAttachment(ws);
    if (att !== null) this.indexDetach(att.user_id, ws);
    try {
      ws.close();
    } catch {
      // already closed
    }
  }

  webSocketError(ws: WebSocket, _err: unknown): void {
    const att = readAttachment(ws);
    if (att !== null) this.indexDetach(att.user_id, ws);
  }

  // ─── Postback fan-out ─────────────────────────────────────────────

  private async handlePostback(req: Request): Promise<Response> {
    let body: KitePostbackEvent;
    try {
      body = (await req.json()) as KitePostbackEvent;
    } catch {
      return new Response("invalid json", { status: 400 });
    }
    const userId =
      typeof body.user_id === "string" && body.user_id !== ""
        ? body.user_id
        : null;
    if (userId === null) {
      return new Response("missing user_id", { status: 400 });
    }
    const set = this.userIndex.get(userId);
    let delivered = 0;
    if (set !== undefined) {
      const payload = JSON.stringify({ type: "order_update", order: body });
      for (const ws of set) {
        try {
          ws.send(payload);
          delivered++;
        } catch {
          // The peer is gone; the close handler will clean it up.
        }
      }
    }
    return Response.json({ ok: true, delivered });
  }

  // ─── Index helpers ────────────────────────────────────────────────

  private indexAttach(userId: string, ws: WebSocket): void {
    let set = this.userIndex.get(userId);
    if (set === undefined) {
      set = new Set();
      this.userIndex.set(userId, set);
    }
    set.add(ws);
  }

  private indexDetach(userId: string, ws: WebSocket): void {
    const set = this.userIndex.get(userId);
    if (set === undefined) return;
    set.delete(ws);
    if (set.size === 0) this.userIndex.delete(userId);
  }

  // ─── Kite auth probe ──────────────────────────────────────────────

  /**
   * Calls `GET /user/profile` with the supplied credentials and
   * classifies the response so the caller can pick the right WS close
   * code.
   *
   *   - `ok`        — credentials are valid; here is the user_id
   *   - `rejected`  — Kite said 401/403; user must re-login
   *   - `transient` — 429 / 5xx / network error; client should retry
   */
  private async resolveUserId(
    apiKey: string,
    accessToken: string,
  ): Promise<
    | { kind: "ok"; userId: string }
    | { kind: "rejected" }
    | { kind: "transient"; reason: string }
  > {
    try {
      const resp = await fetch(`${this.cfg.kiteRestBase}/user/profile`, {
        headers: {
          Authorization: `token ${apiKey}:${accessToken}`,
          "X-Kite-Version": this.cfg.kiteApiVersion,
          Accept: "application/json",
        },
      });
      if (resp.ok) {
        const body = (await resp.json()) as {
          status?: string;
          data?: { user_id?: string };
        };
        const id = body?.data?.user_id;
        return typeof id === "string" && id !== ""
          ? { kind: "ok", userId: id }
          : { kind: "rejected" };
      }
      // 429 + transient 5xx classes are retryable — let the client
      // reconnect later. Everything else (401/403/4xx) is permanent.
      if (
        resp.status === 429 ||
        resp.status === 502 ||
        resp.status === 503 ||
        resp.status === 504
      ) {
        return { kind: "transient", reason: `HTTP ${resp.status}` };
      }
      return { kind: "rejected" };
    } catch (err) {
      // Network errors are by definition transient.
      return {
        kind: "transient",
        reason: err instanceof Error ? err.message : "network",
      };
    }
  }
}

function readAttachment(ws: WebSocket): WsAttachment | null {
  const raw = ws.deserializeAttachment();
  if (
    raw === null ||
    raw === undefined ||
    typeof raw !== "object" ||
    typeof (raw as { user_id?: unknown }).user_id !== "string"
  ) {
    return null;
  }
  return raw as WsAttachment;
}

function loadCfg(env: WorkerEnv): Config {
  return {
    kiteRestBase: env.KITE_REST_BASE ?? "https://api.kite.trade",
    kiteLoginBase: env.KITE_LOGIN_BASE ?? "https://kite.zerodha.com/connect/login",
    kiteApiVersion: env.KITE_API_VERSION ?? "3",
    corsAllowOriginPatterns: [],
  };
}
