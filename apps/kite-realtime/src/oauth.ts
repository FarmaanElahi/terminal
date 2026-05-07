/**
 * Kite OAuth helpers.
 *
 * Flow:
 *   1. Extension calls `chrome.identity.launchWebAuthFlow` with the Kite
 *      login URL and the worker's `/oauth/callback` as the registered
 *      redirect (configured on the Kite app).
 *   2. User authenticates on Kite. Kite 302s to the worker callback with
 *      `?request_token=…&action=login&status=success`. The original Kite app
 *      registration also encodes `redirect_params=ext_id%3D<chromeId>` so we
 *      can read the extension id from the query and 302 to
 *      `https://<extId>.chromiumapp.org/?request_token=…`.
 *   3. `chrome.identity.launchWebAuthFlow` resolves with the chromiumapp.org
 *      URL; the extension parses `request_token` and POSTs to
 *      `/oauth/exchange` with `{ api_key, api_secret, request_token }`.
 *   4. `/oauth/exchange` computes `sha256(api_key + request_token + api_secret)`
 *      and POSTs form-urlencoded to Kite `/session/token`. Returns the token
 *      bundle to the extension (which persists it in chrome.storage.local).
 */

import type { Config, OauthExchangeRequest, OauthExchangeResponse } from "./protocol";

export function buildLoginUrl(
  cfg: Config,
  apiKey: string,
  extId: string,
): string {
  const u = new URL(cfg.kiteLoginBase);
  u.searchParams.set("v", cfg.kiteApiVersion);
  u.searchParams.set("api_key", apiKey);
  // Kite echoes `redirect_params` back on the callback URL — we use it to
  // shuttle the extension id through. URL-encoded by URLSearchParams.set.
  u.searchParams.set("redirect_params", `ext_id=${extId}`);
  return u.toString();
}

/**
 * Compute the Kite session checksum: lowercase hex SHA-256 of
 * `api_key + request_token + api_secret`.
 */
export async function computeChecksum(
  apiKey: string,
  requestToken: string,
  apiSecret: string,
): Promise<string> {
  const data = new TextEncoder().encode(apiKey + requestToken + apiSecret);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Exchange a `request_token` for an `access_token` against Kite's
 * `/session/token`. The api_secret never leaves the worker.
 *
 * Returns Kite's `Retry-After` header when present so the caller can
 * forward it through to the extension and the extension's retry helper
 * can sleep the right amount.
 */
export async function exchangeRequestToken(
  cfg: Config,
  req: OauthExchangeRequest,
): Promise<{
  status: number;
  body: OauthExchangeResponse | unknown;
  retryAfter?: string;
}> {
  const checksum = await computeChecksum(
    req.api_key,
    req.request_token,
    req.api_secret,
  );
  const form = new URLSearchParams();
  form.set("api_key", req.api_key);
  form.set("request_token", req.request_token);
  form.set("checksum", checksum);

  const resp = await fetch(`${cfg.kiteRestBase}/session/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Kite-Version": cfg.kiteApiVersion,
    },
    body: form.toString(),
  });
  const text = await resp.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = { status: "error", message: text || "non-json response from kite" };
  }
  if (resp.ok && body !== null && typeof body === "object" && "data" in body) {
    // Kite wraps successful responses in `{ status: "success", data: { ... } }`.
    body = (body as { data: unknown }).data;
  }
  const retryAfter = resp.headers.get("Retry-After");
  return {
    status: resp.status,
    body,
    ...(retryAfter !== null ? { retryAfter } : {}),
  };
}

/**
 * Build the chromiumapp.org redirect URL for the OAuth callback. Kite has
 * sent us `request_token` (and possibly `action`, `status`, `type`); we
 * forward all of those to the chromiumapp.org URL so the extension can
 * inspect them.
 */
export function buildCallbackRedirect(
  extId: string,
  passthrough: URLSearchParams,
): string {
  const u = new URL(`https://${extId}.chromiumapp.org/`);
  for (const [k, v] of passthrough) {
    if (k === "ext_id") continue;
    u.searchParams.set(k, v);
  }
  return u.toString();
}

/**
 * Validate that the ext_id we received looks like a chrome-extension id —
 * 32 lowercase letters [a-p]. Not foolproof (the worker can't enforce origin)
 * but rejects obvious malformed values.
 */
export function isValidExtensionId(id: string): boolean {
  return /^[a-p]{32}$/.test(id);
}
