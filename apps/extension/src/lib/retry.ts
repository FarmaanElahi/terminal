/**
 * Generic fetch wrapper with rate-limit-aware retry.
 *
 * Retries on:
 *   - 429 Too Many Requests   — respects `Retry-After` (seconds or HTTP-date)
 *   - 408 Request Timeout
 *   - 502 / 503 / 504         — transient upstream errors
 *   - Network errors (no response, e.g. SW lost connectivity briefly)
 *
 * Does NOT retry on:
 *   - 401 / 403               — credentials are bad, retrying won't help
 *   - 4xx other than 408/429  — caller's request is wrong
 *   - AbortError              — caller signalled cancel
 *
 * Backoff is exponential with ±30 % jitter, capped at `maxDelayMs`. The
 * number of attempts is capped at `maxAttempts` (counting the original
 * try). On the final attempt the response is returned even if its status
 * is retryable, so callers can still inspect it.
 *
 * Kite Connect's documented rate limits are ~10 req/s per app for
 * non-order endpoints and tighter for orders. The defaults here (4
 * attempts, 500 ms base, 30 s ceiling) cover routine bursts without
 * adding minutes of latency to a genuinely down service.
 */

export interface RetryOptions {
  /** Maximum total attempts (including the first). Default 4. */
  maxAttempts?: number;
  /** Base delay for exponential backoff, ms. Default 500. */
  baseDelayMs?: number;
  /** Cap on any single sleep, ms. Default 30 000. */
  maxDelayMs?: number;
  /** Diagnostic hook fired before each retry sleep. */
  onRetry?: (info: {
    attempt: number;
    delayMs: number;
    reason: string;
    status?: number;
  }) => void;
}

export async function fetchWithRetry(
  input: RequestInfo,
  init?: RequestInit,
  options: RetryOptions = {},
): Promise<Response> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch(input, init);
      if (resp.ok || !isRetryableStatus(resp.status)) {
        return resp;
      }
      if (attempt >= maxAttempts) return resp;

      const delayMs = computeDelayMs(resp, attempt, baseDelayMs, maxDelayMs);
      options.onRetry?.({
        attempt,
        delayMs,
        reason: `HTTP ${resp.status}`,
        status: resp.status,
      });
      // Drain the body so the connection can be re-used by the next
      // fetch — leaving it open occasionally trips Chrome's resource cap
      // when many requests are in flight (we saw this earlier with the
      // direct Kite WS storm).
      try {
        await resp.text();
      } catch {
        // ignore — body may already be consumed
      }
      await sleep(delayMs);
      continue;
    } catch (err) {
      lastError = err;
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      if (attempt >= maxAttempts) {
        throw err;
      }
      const delayMs = backoff(attempt, baseDelayMs, maxDelayMs);
      options.onRetry?.({
        attempt,
        delayMs,
        reason: err instanceof Error ? err.message : "network",
      });
      await sleep(delayMs);
    }
  }
  // Unreachable — the loop either returns or throws.
  throw lastError ?? new Error("fetchWithRetry exhausted");
}

function isRetryableStatus(status: number): boolean {
  return (
    status === 429 ||
    status === 408 ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

function computeDelayMs(
  resp: Response,
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
): number {
  const retryAfter = resp.headers.get("Retry-After");
  if (retryAfter !== null) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec) && sec >= 0) {
      return Math.min(sec * 1000, maxDelayMs);
    }
    const ts = Date.parse(retryAfter);
    if (!Number.isNaN(ts)) {
      const ms = ts - Date.now();
      if (ms > 0) return Math.min(ms, maxDelayMs);
    }
  }
  return backoff(attempt, baseDelayMs, maxDelayMs);
}

function backoff(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
): number {
  const exp = baseDelayMs * Math.pow(2, attempt - 1);
  const jitter = exp * (Math.random() * 0.6 - 0.3); // ±30 %
  return Math.max(0, Math.min(maxDelayMs, exp + jitter));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
