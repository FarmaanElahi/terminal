/**
 * Thin Kite REST proxy helper. The worker forwards REST calls to
 * `api.kite.trade`, rewriting the extension-facing auth headers
 * (`X-Kite-API-Key` + `X-Kite-Access-Token`) into Kite's expected
 * `Authorization: token <key>:<token>`.
 *
 * Body / query-string passthrough preserves the form-urlencoded shapes Kite
 * expects on POST/PUT.
 */

import type { Config } from "./protocol";

export interface KiteProxyParams {
  cfg: Config;
  apiKey: string;
  accessToken: string;
  method: string;
  /** Path under api.kite.trade — e.g. "/orders/regular". MUST start with "/". */
  path: string;
  /** Query string to forward (without leading "?"). */
  query?: string;
  /** Pre-encoded form body (`URLSearchParams.toString()`) for POST/PUT/DELETE. */
  body?: string | null;
  /** Override the default `application/x-www-form-urlencoded` content type. */
  contentType?: string;
}

export interface KiteProxyResponse {
  status: number;
  body: string;
  headers: Record<string, string>;
}

export async function kiteRequest(
  params: KiteProxyParams,
): Promise<KiteProxyResponse> {
  const url = `${params.cfg.kiteRestBase}${params.path}${
    params.query !== undefined && params.query !== "" ? `?${params.query}` : ""
  }`;

  const headers: Record<string, string> = {
    Authorization: `token ${params.apiKey}:${params.accessToken}`,
    "X-Kite-Version": params.cfg.kiteApiVersion,
    Accept: "application/json",
  };
  const method = params.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD" && params.body != null;
  if (hasBody) {
    headers["Content-Type"] = params.contentType ?? "application/x-www-form-urlencoded";
  }

  const resp = await fetch(url, {
    method,
    headers,
    body: hasBody ? (params.body as string) : undefined,
  });

  // Kite always returns JSON; we forward as text so the extension can
  // re-parse without us double-encoding errors.
  const text = await resp.text();
  const responseHeaders: Record<string, string> = {
    "Content-Type": resp.headers.get("Content-Type") ?? "application/json",
  };
  // Propagate Kite's rate-limit hints verbatim — the extension's
  // fetchWithRetry helper inspects them for backoff.
  const retryAfter = resp.headers.get("Retry-After");
  if (retryAfter !== null) responseHeaders["Retry-After"] = retryAfter;
  return { status: resp.status, body: text, headers: responseHeaders };
}

/**
 * Encode an arbitrary JSON object as `application/x-www-form-urlencoded`,
 * which is the body shape Kite expects for POST/PUT order placement.
 *
 * Arrays and objects are JSON-stringified per-field — Kite accepts that for
 * the multi-leg `/margins/orders` endpoint.
 */
export function jsonToFormBody(obj: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    if (typeof v === "object") params.set(k, JSON.stringify(v));
    else params.set(k, String(v));
  }
  return params.toString();
}
