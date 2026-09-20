/**
 * Copy symbols helper for clipboard exports.
 * Zero non-null assertions (!).
 */

export function tickerOnly(symbol: string): string {
  const i = symbol.indexOf(":");
  return i === -1 ? symbol : symbol.slice(i + 1);
}

export async function copySymbolsToClipboard(
  symbols: ReadonlyArray<string>,
): Promise<boolean> {
  const payload = symbols.join(",");
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    try {
      await navigator.clipboard.writeText(payload);
      return true;
    } catch {}
  }
  return copyViaTextarea(payload);
}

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
