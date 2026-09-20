/**
 * SymbolManager — loads and provides access to the symbol catalog.
 * Seeds immediately from bundled catalog, hydrates dynamically from R2 bucket.
 * Proper dependency injection, no global variables.
 * Zero non-null assertions (!).
 */
import type { BackendSymbolItem } from "../shared/market-data-provider";
import seedData from "./symbols.json" with { type: "json" };

export class SymbolManager {
  private readonly symbolsMap = new Map<string, BackendSymbolItem>();
  private bucket?: R2Bucket;
  private r2Loaded = false;
  private loadPromise: Promise<void> | null = null;

  constructor(bucket?: R2Bucket) {
    this.bucket = bucket;
    // Populate immediately with bundled seed data (if any)
    const list = Array.isArray(seedData) ? seedData : (seedData as any)?.symbols;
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
   * Tries symbols-backend.json first (contains provider keys), then symbols.json.
   * Cached in memory for the lifetime of this instance once populated.
   * Deduplicates concurrent in-flight load requests.
   */
  async loadFromR2(bucketOverride?: R2Bucket): Promise<void> {
    if (bucketOverride) {
      this.bucket = bucketOverride;
    }

    // Only bail if successfully loaded AND map is not empty
    if (this.r2Loaded && this.symbolsMap.size > 0) return;

    if (this.loadPromise) return this.loadPromise;
    const bucket = this.bucket;
    if (!bucket) return;

    this.loadPromise = (async () => {
      try {
        let obj = await bucket.get("symbols-backend.json");
        if (!obj) {
          obj = await bucket.get("symbols.json");
        }

        if (obj) {
          const data = (await obj.json()) as
            | { symbols?: BackendSymbolItem[] }
            | BackendSymbolItem[];
          const list = Array.isArray(data) ? data : data?.symbols;
          if (Array.isArray(list) && list.length > 0) {
            for (const item of list) {
              if (item?.s) {
                this.symbolsMap.set(item.s, item);
              }
            }
            this.r2Loaded = true;
          }
        }
      } catch (err) {
        console.warn("[SymbolManager] Failed to load symbols from R2:", err);
      } finally {
        this.loadPromise = null;
      }
    })();

    return this.loadPromise;
  }

  /** Look up a symbol by its TradingView key (e.g. "NSE:RELIANCE"). */
  get(symbol: string): BackendSymbolItem | undefined {
    return this.symbolsMap.get(symbol);
  }

  /** Set or update a symbol in cache. */
  set(item: BackendSymbolItem): void {
    if (item?.s) {
      this.symbolsMap.set(item.s, item);
    }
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
