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

  private async handleWsUpgrade(url: URL): Promise<Response> {
    const apiKey = url.searchParams.get("api_key") ?? "";
    const accessToken = url.searchParams.get("access_token") ?? "";
    if (apiKey === "" || accessToken === "") {
      return new Response("api_key and access_token query params required", {
        status: 400,
      });
    }

    // Validate against Kite — a 200 here also gives us the user_id we need
    // to route postbacks. The api_secret never enters the worker.
    const userId = await this.resolveUserId(apiKey, accessToken);
    if (userId === null) {
      return new Response("invalid kite credentials", { status: 401 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const att: WsAttachment = { user_id: userId, authed_at: Date.now() };
    server.serializeAttachment(att);
    this.state.acceptWebSocket(server);
    this.indexAttach(userId, server);
    try {
      server.send(JSON.stringify({ type: "welcome", user_id: userId }));
    } catch {
      // ignore — best-effort welcome
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * `webSocketMessage` / `webSocketClose` are CF-runtime callbacks for the
   * Hibernation API; we don't need messages from clients (they're
   * one-directional listeners), but we tear down the index on close.
   */
  webSocketMessage(_ws: WebSocket, _msg: ArrayBuffer | string): void {
    // No-op: this DO is a fan-out target. Future ping support could go here.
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
   * Calls `GET /user/profile` with the supplied credentials. Returns the
   * `user_id` on success, `null` on any failure (HTTP error, malformed
   * response, network).
   */
  private async resolveUserId(
    apiKey: string,
    accessToken: string,
  ): Promise<string | null> {
    try {
      const resp = await fetch(`${this.cfg.kiteRestBase}/user/profile`, {
        headers: {
          Authorization: `token ${apiKey}:${accessToken}`,
          "X-Kite-Version": this.cfg.kiteApiVersion,
          Accept: "application/json",
        },
      });
      if (!resp.ok) return null;
      const body = (await resp.json()) as {
        status?: string;
        data?: { user_id?: string };
      };
      const id = body?.data?.user_id;
      return typeof id === "string" && id !== "" ? id : null;
    } catch {
      return null;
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
