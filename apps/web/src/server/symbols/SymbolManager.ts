/**
 * SymbolManager — loads and provides access to the symbol catalog.
 * Seeds immediately from bundled catalog, optionally hydrates from R2 bucket.
 * Proper dependency injection, no global variables.
 */
import type { BackendSymbolItem } from "../shared/market-data-provider";
import seedData from "./symbols.json" with { type: "json" };

export class SymbolManager {
  private readonly symbolsMap = new Map<string, BackendSymbolItem>();
  private readonly bucket?: R2Bucket;
  private r2Loaded = false;

  constructor(bucket?: R2Bucket) {
    this.bucket = bucket;
    // Populate immediately with bundled seed data
    const list = Array.isArray(seedData) ? seedData : (seedData as any).symbols;
    if (Array.isArray(list)) {
      for (const item of list as BackendSymbolItem[]) {
        if (item?.s) {
          this.symbolsMap.set(item.s, item);
        }
      }
    }
  }

  /**
   * Hydrate symbols from R2 if bucket is available.
   * Cached in memory for the lifetime of this instance.
   */
  async loadFromR2(): Promise<void> {
    if (this.r2Loaded || !this.bucket) return;
    try {
      const obj = await this.bucket.get("symbols.json");
      if (obj) {
        const data = (await obj.json()) as
          | { symbols: BackendSymbolItem[] }
          | BackendSymbolItem[];
        const list = Array.isArray(data) ? data : data.symbols;
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item?.s) {
              this.symbolsMap.set(item.s, item);
            }
          }
        }
      }
    } catch (err) {
      console.warn("[SymbolManager] Failed to load symbols from R2:", err);
    }
    this.r2Loaded = true;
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
