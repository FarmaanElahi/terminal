/**
 * SymbolManager — loads and provides access to the symbol catalog from R2.
 * Properly injected with the R2 bucket binding; no global state.
 */
import type { BackendSymbolItem } from "../shared/market-data-provider";

export class SymbolManager {
  private symbolsMap = new Map<string, BackendSymbolItem>();
  private loaded = false;

  constructor(private readonly bucket: R2Bucket) {}

  /**
   * Lazily load symbols from R2 on first access.
   * Symbols are cached in memory for the lifetime of the DO/worker instance.
   */
  async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const obj = await this.bucket.get("symbols.json");
      if (obj) {
        const data = (await obj.json()) as
          | { symbols: BackendSymbolItem[] }
          | BackendSymbolItem[];
        const list = Array.isArray(data) ? data : data.symbols;
        for (const item of list) {
          this.symbolsMap.set(item.s, item);
        }
      }
    } catch (err) {
      console.error("[SymbolManager] Failed to load symbols from R2:", err);
    }
    this.loaded = true;
  }

  /** Look up a symbol by its TradingView key (e.g. "NSE:RELIANCE"). */
  get(symbol: string): BackendSymbolItem | undefined {
    return this.symbolsMap.get(symbol);
  }

  /** All loaded symbols as an array. */
  all(): BackendSymbolItem[] {
    return Array.from(this.symbolsMap.values());
  }

  /** Total number of symbols loaded. */
  get size(): number {
    return this.symbolsMap.size;
  }
}
