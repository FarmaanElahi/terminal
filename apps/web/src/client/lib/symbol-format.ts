import { useSymbolStore, type SymbolItem } from "../stores/symbol-store.js";

/**
 * Returns the clean ticker symbol without the exchange prefix.
 * e.g. "NSE:TCS" -> "TCS", "BSE:RELIANCE" -> "RELIANCE", "TCS" -> "TCS"
 */
export function cleanSymbol(symbol?: string | null): string {
  if (!symbol) return "";
  const trimmed = symbol.trim();
  const colonIdx = trimmed.indexOf(":");
  return colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : trimmed;
}

/**
 * Cleans an alert name by stripping any leading exchange prefix from the symbol.
 * e.g. "NSE:TCS: CROSSOVER(C, 100)" -> "TCS: CROSSOVER(C, 100)"
 */
export function cleanAlertName(name?: string | null): string {
  if (!name) return "";
  const trimmed = name.trim();
  return trimmed.replace(/^([A-Z0-9_]+):([A-Z0-9_\-\.]+)/, "$2");
}

/**
 * React hook to look up symbol metadata (ticker, company name, logo, canonical symbol)
 * reactively from useSymbolStore.
 */
export function useSymbolMeta(symbol?: string | null): {
  bare: string;
  companyName: string | undefined;
  logoid: string | undefined;
  canonicalSymbol: string;
  meta: SymbolItem | undefined;
} {
  const meta = useSymbolStore((s) => {
    if (!symbol) return undefined;
    const bare = symbol.includes(":") ? symbol.split(":")[1] ?? symbol : symbol;
    return (
      s.getSymbol(symbol) ??
      s.getSymbol(bare) ??
      s.getSymbol(`NSE:${bare}`) ??
      s.getSymbol(`BSE:${bare}`)
    );
  });

  const bare = cleanSymbol(symbol);
  return {
    bare,
    companyName: meta?.d,
    logoid: meta?.logoid,
    canonicalSymbol: meta?.s ?? symbol ?? "",
    meta,
  };
}
