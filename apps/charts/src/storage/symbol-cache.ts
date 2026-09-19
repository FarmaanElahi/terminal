/**
 * LocalStorage-backed Symbol Catalog Cache with ETag conditional loading.
 */

export interface ExchangeMeta {
  name: string;
  timezone: string;
  currency: string;
}

export interface SymbolItem {
  s: string; // TradingView symbol, e.g. "NSE:RELIANCE"
  n: string; // Short name / ticker, e.g. "RELIANCE"
  d: string; // Description, e.g. "Reliance Industries Limited"
  type: string; // "stock" | "index"
  exch: string; // "NSE" | "BSE"
  logoid?: string;
  isin?: string;
  session?: string;
  pricescale?: number;
  minmov?: number;
  providers?: Record<string, string>;
}

export interface SymbolsCatalog {
  exchanges: Record<string, ExchangeMeta>;
  symbols: SymbolItem[];
}

const STORAGE_KEY_DATA = "terminal:chart:symbols";
const STORAGE_KEY_ETAG = "terminal:chart:symbols:etag";

export class SymbolCache {
  private catalog: SymbolsCatalog | null = null;
  private readonly symbolMap = new Map<string, SymbolItem>();
  private loadPromise: Promise<void> | null = null;

  /**
   * Load the symbol catalog on boot.
   * Performs an ETag-conditional fetch against /symbols.
   */
  async load(): Promise<void> {
    if (this.catalog !== null) return;
    if (this.loadPromise !== null) return this.loadPromise;

    this.loadPromise = (async () => {
      // 1. Read cached catalog from localStorage
      let cachedData: SymbolsCatalog | null = null;
      let cachedEtag: string | null = null;
      try {
        const raw = localStorage.getItem(STORAGE_KEY_DATA);
        cachedEtag = localStorage.getItem(STORAGE_KEY_ETAG);
        if (raw) {
          cachedData = JSON.parse(raw) as SymbolsCatalog;
          this.applyCatalog(cachedData);
        }
      } catch (err) {
        console.warn("[SymbolCache] failed to read from localStorage:", err);
      }

      // 2. Conditional fetch against /symbols
      try {
        const headers: Record<string, string> = {
          Accept: "application/json",
        };
        if (cachedEtag) {
          headers["If-None-Match"] = cachedEtag;
        }

        const resp = await fetch("/symbols", { headers });

        if (resp.status === 304 && cachedData !== null) {
          // Cache hit: 304 Not Modified
          return;
        }

        if (resp.ok) {
          const freshData = (await resp.json()) as SymbolsCatalog;
          const newEtag = resp.headers.get("ETag");
          this.applyCatalog(freshData);

          try {
            localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(freshData));
            if (newEtag) {
              localStorage.setItem(STORAGE_KEY_ETAG, newEtag);
            }
          } catch (e) {
            console.warn("[SymbolCache] failed to save to localStorage:", e);
          }
        }
      } catch (err) {
        console.warn("[SymbolCache] network fetch failed, using local cache:", err);
      }
    })();

    return this.loadPromise;
  }

  private applyCatalog(catalog: SymbolsCatalog): void {
    this.catalog = catalog;
    this.symbolMap.clear();
    for (const item of catalog.symbols) {
      this.symbolMap.set(item.s.toUpperCase().trim(), item);
      // Also index by ticker
      this.symbolMap.set(item.n.toUpperCase().trim(), item);
    }
  }

  /**
   * Synchronous lookup from memory/localStorage.
   */
  getSymbol(symbolName: string): SymbolItem | undefined {
    return this.symbolMap.get(symbolName.toUpperCase().trim());
  }

  /**
   * Lookup exchange metadata.
   */
  getExchange(exch: string): ExchangeMeta | undefined {
    return this.catalog?.exchanges[exch.toUpperCase().trim()];
  }

  /**
   * Get all registered symbols (for search dialog).
   */
  getAllSymbols(): readonly SymbolItem[] {
    return this.catalog?.symbols ?? [];
  }
}

export const symbolCache = new SymbolCache();
