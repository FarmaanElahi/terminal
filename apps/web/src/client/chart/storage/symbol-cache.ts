/**
 * LocalStorage-backed Symbol Catalog Cache with ETag conditional loading.
 */
import seedCatalog from "../../../server/symbols/symbols.json" with { type: "json" };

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

interface NormalizedEntry {
  readonly index: number;
  readonly normN: string;
  readonly normS: string;
  readonly normD: string;
  readonly normExch: string;
  readonly normType: string;
  readonly words: readonly string[];
}

export class SymbolSearchIndex {
  private readonly symbols: readonly SymbolItem[];
  private readonly normalized: NormalizedEntry[];
  private readonly prefixMap = new Map<string, number[]>();

  constructor(symbols: readonly SymbolItem[]) {
    this.symbols = symbols;
    this.normalized = new Array(symbols.length);

    for (let i = 0; i < symbols.length; i++) {
      const s = symbols[i];
      if (!s) continue;
      const normN = (s.n || "").toUpperCase().trim();
      const normS = (s.s || "").toUpperCase().trim();
      const normD = (s.d || "").toUpperCase().trim();
      const normExch = (s.exch || "").toUpperCase().trim();
      const normType = (s.type || "").toLowerCase().trim();
      const words = normD.split(/[^A-Z0-9]+/).filter((w) => w.length >= 2);

      this.normalized[i] = {
        index: i,
        normN,
        normS,
        normD,
        normExch,
        normType,
        words,
      };

      // 1. Index ticker prefixes up to 6 characters
      for (let len = 1; len <= Math.min(6, normN.length); len++) {
        const prefix = normN.slice(0, len);
        let list = this.prefixMap.get(prefix);
        if (!list) {
          list = [];
          this.prefixMap.set(prefix, list);
        }
        if (list.length < 80) {
          list.push(i);
        }
      }

      // 2. Index symbol prefixes (e.g. "NSE:REL")
      for (let len = 1; len <= Math.min(6, normS.length); len++) {
        const prefix = normS.slice(0, len);
        let list = this.prefixMap.get(prefix);
        if (!list) {
          list = [];
          this.prefixMap.set(prefix, list);
        }
        if (list.length < 80 && !list.includes(i)) {
          list.push(i);
        }
      }

      // 3. Index description words prefixes up to 5 characters
      for (const w of words) {
        for (let len = 2; len <= Math.min(5, w.length); len++) {
          const prefix = w.slice(0, len);
          let list = this.prefixMap.get(prefix);
          if (!list) {
            list = [];
            this.prefixMap.set(prefix, list);
          }
          if (list.length < 80 && !list.includes(i)) {
            list.push(i);
          }
        }
      }
    }
  }

  public search(
    userInput: string,
    exchange?: string,
    symbolType?: string,
    limit = 50,
  ): SymbolItem[] {
    const q = (userInput || "").toUpperCase().trim();
    const exchFilter = (exchange || "").toUpperCase().trim();
    const typeFilter = (symbolType || "").toLowerCase().trim();

    // If query is empty, return top items matching filters
    if (!q) {
      const emptyResults: SymbolItem[] = [];
      for (let i = 0; i < this.symbols.length && emptyResults.length < limit; i++) {
        const norm = this.normalized[i];
        const sym = this.symbols[i];
        if (!norm || !sym) continue;
        if (exchFilter && norm.normExch !== exchFilter) continue;
        if (typeFilter && norm.normType !== typeFilter) continue;
        emptyResults.push(sym);
      }
      return emptyResults;
    }

    const scored: { item: SymbolItem; score: number; len: number }[] = [];
    const seen = new Set<number>();

    const evaluateCandidate = (idx: number) => {
      if (seen.has(idx)) return;
      seen.add(idx);

      const norm = this.normalized[idx];
      const item = this.symbols[idx];
      if (!norm || !item) return;
      if (exchFilter && norm.normExch !== exchFilter) return;
      if (typeFilter && norm.normType !== typeFilter) return;

      let score = 0;
      if (norm.normN === q) {
        score = 1000;
      } else if (norm.normS === q) {
        score = 900;
      } else if (norm.normN.startsWith(q)) {
        score = 600;
      } else if (norm.normS.startsWith(q)) {
        score = 500;
      } else if (norm.words.some((w) => w.startsWith(q))) {
        score = 300;
      } else if (norm.normN.includes(q)) {
        score = 150;
      } else if (norm.normD.includes(q)) {
        score = 50;
      }

      if (score > 0) {
        scored.push({ item, score, len: norm.normN.length });
      }
    };

    // Lookup candidate set from prefix map
    const prefix = q.slice(0, Math.min(6, q.length));
    const candidateIndices = this.prefixMap.get(prefix);

    if (candidateIndices && candidateIndices.length > 0) {
      for (const idx of candidateIndices) {
        evaluateCandidate(idx);
      }
    }

    // If candidates yielded fewer results than needed, do fallback evaluation
    if (scored.length < limit) {
      for (let i = 0; i < this.symbols.length && scored.length < limit * 2; i++) {
        evaluateCandidate(i);
      }
    }

    // Rank: highest score first, then shorter ticker name first
    scored.sort((a, b) => b.score - a.score || a.len - b.len);
    return scored.slice(0, limit).map((s) => s.item);
  }
}

export class SymbolCache {
  private catalog: SymbolsCatalog | null = null;
  private readonly symbolMap = new Map<string, SymbolItem>();
  private searchIndex: SymbolSearchIndex | null = null;
  private loadPromise: Promise<void> | null = null;

  constructor() {
    if (seedCatalog) {
      this.applyCatalog(seedCatalog as SymbolsCatalog);
    }
  }

  /**
   * Load the symbol catalog on boot.
   * Performs an ETag-conditional fetch against /api/symbols.
   */
  async load(): Promise<void> {
    if (this.loadPromise !== null) return this.loadPromise;

    this.loadPromise = (async () => {
      // 1. Read cached catalog from localStorage
      let cachedData: SymbolsCatalog | null = null;
      let cachedEtag: string | null = null;
      try {
        if (typeof window !== "undefined" && window.localStorage) {
          const raw = localStorage.getItem(STORAGE_KEY_DATA);
          cachedEtag = localStorage.getItem(STORAGE_KEY_ETAG);
          if (raw) {
            cachedData = JSON.parse(raw) as SymbolsCatalog;
            this.applyCatalog(cachedData);
          }
        }
      } catch (err) {
        console.warn("[SymbolCache] failed to read from localStorage:", err);
      }

      // 2. Conditional fetch against /api/symbols
      try {
        const headers: Record<string, string> = {
          Accept: "application/json",
        };
        if (cachedEtag) {
          headers["If-None-Match"] = cachedEtag;
        }

        const resp = await fetch("/api/symbols", { headers });

        if (resp.status === 304 && cachedData !== null) {
          // Cache hit: 304 Not Modified
          return;
        }

        if (resp.ok) {
          const freshData = (await resp.json()) as SymbolsCatalog;
          const newEtag = resp.headers.get("ETag");
          this.applyCatalog(freshData);

          try {
            if (typeof window !== "undefined" && window.localStorage) {
              localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(freshData));
              if (newEtag) {
                localStorage.setItem(STORAGE_KEY_ETAG, newEtag);
              }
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
    for (const item of catalog.symbols || []) {
      if (!item?.s) continue;
      this.symbolMap.set(item.s.toUpperCase().trim(), item);
      // Also index by ticker
      if (item.n) {
        this.symbolMap.set(item.n.toUpperCase().trim(), item);
      }
    }
    // Build prefix trie search index
    this.searchIndex = new SymbolSearchIndex(catalog.symbols || []);
  }

  /**
   * Synchronous lookup from memory/localStorage.
   */
  getSymbol(symbolName: string): SymbolItem | undefined {
    return this.symbolMap.get(symbolName.toUpperCase().trim());
  }

  /**
   * Fast indexed symbol search with relevance ranking.
   */
  searchSymbols(
    userInput: string,
    exchange?: string,
    symbolType?: string,
    limit = 50,
  ): SymbolItem[] {
    if (!this.searchIndex) return [];
    return this.searchIndex.search(userInput, exchange, symbolType, limit);
  }

  /**
   * Lookup exchange metadata.
   */
  getExchange(exch: string): ExchangeMeta | undefined {
    return this.catalog?.exchanges?.[exch.toUpperCase().trim()];
  }

  /**
   * Get all registered symbols.
   */
  getAllSymbols(): readonly SymbolItem[] {
    return this.catalog?.symbols ?? [];
  }
}

export const symbolCache = new SymbolCache();
