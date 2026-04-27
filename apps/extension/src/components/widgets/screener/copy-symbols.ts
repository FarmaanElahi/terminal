/**
 * Tiny helper module for the "copy symbols" affordance the screener and
 * list-picker share. Pulled into its own file so the implementation is
 * tested in one place — clipboard mocking and the fallback path when
 * `navigator.clipboard` is unavailable (very old Chrome or non-secure
 * contexts).
 *
 * Output format: full TradingView symbols `EXCHANGE:TICKER`, comma-
 * separated (e.g. `NSE:RELIANCE,NSE:TCS,NASDAQ:AAPL`). This is the format
 * TradingView's chart loader and watchlist-import flows accept verbatim.
 * The exchange prefix is essential — bare tickers like `RELIANCE` are
 * ambiguous across exchanges.
 */

/**
 * Strip the leading `EXCHANGE:` from a TV symbol. Idempotent on bare
 * tickers. Kept around for callers that want the bare ticker (e.g. row
 * display); the clipboard payload no longer uses this.
 */
export function tickerOnly(symbol: string): string {
  const i = symbol.indexOf(":");
  return i === -1 ? symbol : symbol.slice(i + 1);
}

/**
 * Copy the given list to the system clipboard, comma-separated, in
 * `EXCHANGE:TICKER` form (no transformation). Returns `true` on success,
 * `false` if both the modern API and the textarea fallback failed.
 *
 * Caller is responsible for surfacing user feedback (toast, etc.).
 */
export async function copySymbolsToClipboard(
  symbols: ReadonlyArray<string>,
): Promise<boolean> {
  const payload = symbols.join(",");
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    try {
      await navigator.clipboard.writeText(payload);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  return copyViaTextarea(payload);
}

/**
 * Last-resort clipboard write — mounts a hidden textarea, selects it, fires
 * `document.execCommand("copy")`, then unmounts. Works even when the page is
 * not in a secure context but `navigator.clipboard` is undefined.
 */
function copyViaTextarea(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}
