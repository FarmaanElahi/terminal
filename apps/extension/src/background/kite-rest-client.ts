/**
 * SW-side direct Kite REST client.
 *
 * Chrome extensions bypass CORS for hosts declared in `host_permissions`,
 * so the SW can hit `https://api.kite.trade` directly — no Cloudflare
 * worker hop required. We just inject Kite's standard headers
 * (`Authorization: token <key>:<token>` + `X-Kite-Version: 3`), unwrap
 * Kite's `{ status, data }` envelope, and surface 403 TokenException so
 * the hub can mark the account expired.
 *
 * NEVER reads `apiSecret` — that key only travels on the OAuth token
 * exchange, handled separately by `kite-oauth.ts`.
 */
const KITE_REST_BASE = "https://api.kite.trade";
const KITE_API_VERSION = "3";

import type { KiteRestOp } from "../lib/protocol.js";
import { getAccount, type KiteAccount } from "../lib/kite-credentials.js";
import { fetchWithRetry } from "../lib/retry.js";

interface OpDef {
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** Build the path + (optional) form body / query from the payload. */
  build: (payload: unknown) => {
    path: string;
    query?: string;
    body?: string;
  };
}

const OPS: Record<KiteRestOp, OpDef> = {
  "orders.list": {
    method: "GET",
    build: () => ({ path: "/orders" }),
  },
  "orders.history": {
    method: "GET",
    build: (p) => ({ path: `/orders/${encodeURIComponent(asString(p, "order_id"))}` }),
  },
  "orders.place": {
    method: "POST",
    build: (p) => {
      const variety = encodeURIComponent(asString(p, "variety"));
      const fields = stripKeys(asObject(p), ["variety"]);
      return { path: `/orders/${variety}`, body: toForm(fields) };
    },
  },
  "orders.modify": {
    method: "PUT",
    build: (p) => {
      const variety = encodeURIComponent(asString(p, "variety"));
      const orderId = encodeURIComponent(asString(p, "order_id"));
      const fields = stripKeys(asObject(p), ["variety", "order_id"]);
      return {
        path: `/orders/${variety}/${orderId}`,
        body: toForm(fields),
      };
    },
  },
  "orders.cancel": {
    method: "DELETE",
    build: (p) => {
      const variety = encodeURIComponent(asString(p, "variety"));
      const orderId = encodeURIComponent(asString(p, "order_id"));
      return { path: `/orders/${variety}/${orderId}` };
    },
  },
  "margins.orders": {
    method: "POST",
    build: (p) => {
      // Kite expects a JSON array body with Content-Type application/json.
      // The worker's whitelist accepts POST /margins/orders and forwards
      // the Content-Type, so we send JSON here.
      return {
        path: "/margins/orders",
        body: JSON.stringify(p),
      };
    },
  },
  "gtt.list": { method: "GET", build: () => ({ path: "/gtt/triggers" }) },
  "gtt.get": {
    method: "GET",
    build: (p) => ({ path: `/gtt/triggers/${encodeURIComponent(asString(p, "trigger_id"))}` }),
  },
  "gtt.place": {
    method: "POST",
    build: (p) => ({ path: "/gtt/triggers", body: toForm(asObject(p)) }),
  },
  "gtt.modify": {
    method: "PUT",
    build: (p) => {
      const id = encodeURIComponent(asString(p, "trigger_id"));
      const fields = stripKeys(asObject(p), ["trigger_id"]);
      return { path: `/gtt/triggers/${id}`, body: toForm(fields) };
    },
  },
  "gtt.cancel": {
    method: "DELETE",
    build: (p) => ({
      path: `/gtt/triggers/${encodeURIComponent(asString(p, "trigger_id"))}`,
    }),
  },
  "positions.get": { method: "GET", build: () => ({ path: "/portfolio/positions" }) },
  "holdings.get": { method: "GET", build: () => ({ path: "/portfolio/holdings" }) },
  "profile.get": { method: "GET", build: () => ({ path: "/user/profile" }) },
  "margins.get": { method: "GET", build: () => ({ path: "/user/margins" }) },
  "quote.ohlc": {
    method: "GET",
    build: (p) => ({ path: "/quote/ohlc", query: instrumentsQuery(p) }),
  },
  "quote.ltp": {
    method: "GET",
    build: (p) => ({ path: "/quote/ltp", query: instrumentsQuery(p) }),
  },
};

export interface KiteRestResult {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
  /** True when Kite returned 403 TokenException — caller should mark account expired. */
  tokenInvalid?: boolean;
}

export class KiteRestClient {
  /** Issue a REST call against `api.kite.trade` for a given account. */
  async call(
    accountId: string,
    op: KiteRestOp,
    payload: unknown,
  ): Promise<KiteRestResult> {
    const account = await getAccount(accountId);
    if (account === undefined) {
      return { ok: false, status: 0, error: `unknown account: ${accountId}` };
    }
    if (account.accessToken === undefined || account.accessToken === "") {
      return { ok: false, status: 401, error: "account not logged in" };
    }
    return this.callWithCreds(account, op, payload);
  }

  /**
   * Lower-level form for the OAuth flow, where the freshly issued
   * `accessToken` hasn't been persisted yet.
   */
  async callWithCreds(
    account: KiteAccount,
    op: KiteRestOp,
    payload: unknown,
  ): Promise<KiteRestResult> {
    const def = OPS[op];
    if (def === undefined) {
      return { ok: false, status: 0, error: `unknown op: ${op}` };
    }
    let built: ReturnType<OpDef["build"]>;
    try {
      built = def.build(payload);
    } catch (err) {
      return {
        ok: false,
        status: 400,
        error: err instanceof Error ? err.message : "bad payload",
      };
    }
    const url = `${KITE_REST_BASE}${built.path}${
      built.query !== undefined && built.query !== "" ? `?${built.query}` : ""
    }`;

    const headers: Record<string, string> = {
      Authorization: `token ${account.apiKey}:${account.accessToken ?? ""}`,
      "X-Kite-Version": KITE_API_VERSION,
      Accept: "application/json",
    };
    if (def.method === "POST" || def.method === "PUT") {
      // /margins/orders sends JSON; everything else is form-urlencoded.
      headers["Content-Type"] =
        op === "margins.orders"
          ? "application/json"
          : "application/x-www-form-urlencoded";
    }

    let resp: Response;
    try {
      resp = await fetchWithRetry(
        url,
        {
          method: def.method,
          headers,
          body:
            def.method === "GET" || def.method === "DELETE"
              ? undefined
              : built.body ?? "",
          // Bypass the HTTP cache. Kite's responses sometimes come with
          // Cache-Control headers that make Chrome insert
          // If-None-Match on subsequent requests; the orders poller
          // (which hits /orders every couple of seconds) was getting
          // back 304 Not Modified, which `resp.ok` reports as false,
          // so the poller's failure-streak counter tripped and the
          // status banner started showing "Order poll failing —
          // retrying…". The bandwidth saved by caching is negligible
          // here.
          cache: "no-store",
        },
        {
          // Order placement / modify / cancel are write ops — duplicate
          // submission on a network blip is worse than a transient error
          // bubbling up. Restrict those to a single retry on 429 only.
          maxAttempts: isWriteOp(op) ? 2 : 4,
          onRetry: ({ attempt, delayMs, reason }) =>
            console.log(
              `[kite-rest] ${op} retry ${attempt} after ${delayMs}ms (${reason})`,
            ),
        },
      );
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : "network error",
      };
    }

    // Belt-and-braces: if a 304 still slips through (intermediate proxy
    // or service worker cache), pretend it was a 200 with empty data so
    // the caller (poller) keeps the snapshot it already has.
    if (resp.status === 304) {
      return { ok: true, status: 304, data: undefined };
    }

    const text = await resp.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { status: "error", message: text };
    }
    const tokenInvalid =
      resp.status === 403 &&
      isObject(parsed) &&
      (parsed as { error_type?: string }).error_type === "TokenException";

    if (!resp.ok) {
      const message =
        isObject(parsed) && typeof (parsed as { message?: unknown }).message === "string"
          ? ((parsed as { message: string }).message as string)
          : `HTTP ${resp.status}`;
      const result: KiteRestResult = {
        ok: false,
        status: resp.status,
        error: message,
        data: parsed,
      };
      if (tokenInvalid) result.tokenInvalid = true;
      return result;
    }

    // Kite wraps successes in `{ status: "success", data: { ... } }`. Unwrap
    // so callers always see the meaningful payload.
    let data: unknown = parsed;
    if (
      isObject(parsed) &&
      (parsed as { status?: string }).status === "success" &&
      "data" in (parsed as Record<string, unknown>)
    ) {
      data = (parsed as { data: unknown }).data;
    }
    return { ok: true, status: resp.status, data };
  }
}

// ─── helpers ──────────────────────────────────────────────────────────

const WRITE_OPS = new Set<KiteRestOp>([
  "orders.place",
  "orders.modify",
  "orders.cancel",
  "gtt.place",
  "gtt.modify",
  "gtt.cancel",
]);

function isWriteOp(op: KiteRestOp): boolean {
  return WRITE_OPS.has(op);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object";
}

function asObject(v: unknown): Record<string, unknown> {
  if (!isObject(v)) throw new Error("payload must be an object");
  return v;
}

function asString(v: unknown, key: string): string {
  const o = asObject(v);
  const x = o[key];
  // GTT triggers come back from Kite with `id: number`; converting them
  // to strings here means callers don't have to remember to stringify.
  if (typeof x === "number" && Number.isFinite(x)) {
    return String(x);
  }
  if (typeof x !== "string" || x === "") {
    throw new Error(`payload.${key} required`);
  }
  return x;
}

function stripKeys(
  obj: Record<string, unknown>,
  keys: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!keys.includes(k)) out[k] = v;
  }
  return out;
}

function toForm(obj: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === "") continue;
    params.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  return params.toString();
}

function instrumentsQuery(p: unknown): string {
  // Accept `{ i: ["NSE:INFY", ...] }` or a bare array.
  const list = Array.isArray(p)
    ? p
    : isObject(p) && Array.isArray((p as { i?: unknown }).i)
      ? ((p as { i: unknown[] }).i as unknown[])
      : [];
  const params = new URLSearchParams();
  for (const v of list) {
    if (typeof v === "string" && v !== "") params.append("i", v);
  }
  return params.toString();
}
