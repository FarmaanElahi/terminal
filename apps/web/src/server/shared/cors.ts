/**
 * Shared CORS configuration and response headers for server routes and proxies.
 */

export const CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

/**
 * Merges target headers with standard permissive CORS headers.
 */
export function withCors(
  headers: Record<string, string> = {},
): Record<string, string> {
  return { ...CORS_HEADERS, ...headers };
}
