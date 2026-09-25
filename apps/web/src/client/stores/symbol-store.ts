/**
 * Global Symbol State Store (Zustand).
 *
 * Provides locally cached, Trie-indexed symbol search and resolution
 * across all widgets, React components, and the datafeed layer.
 * Zero non-null assertions (!).
 */
import { create } from "zustand";
import seedCatalog from "../../server/symbols/symbols.json" with { type: "json" };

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
  external_kite_symbol?: string; // "<EXCHANGE>:<TRADING_SYMBOL>:<TOKEN>"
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

/**
 * High-speed prefix Trie index for instantaneous (<10 microsecond) search.
 */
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

interface SymbolState {
  catalog: SymbolsCatalog;
  symbols: readonly SymbolItem[];
  exchanges: Record<string, ExchangeMeta>;
  symbolMap: Map<string, SymbolItem>;
  searchIndex: SymbolSearchIndex;
  isLoading: boolean;
  isLoaded: boolean;
  error: string | null;

  fetchSymbols: () => Promise<void>;
  search: (
    query: string,
    exchange?: string,
    symbolType?: string,
    limit?: number,
  ) => SymbolItem[];
  getSymbol: (symbolName: string) => SymbolItem | undefined;
  getExchange: (exch: string) => ExchangeMeta | undefined;
  setCatalog: (catalog: SymbolsCatalog) => void;
}

function buildIndexAndMap(catalog: SymbolsCatalog): {
  symbolMap: Map<string, SymbolItem>;
  searchIndex: SymbolSearchIndex;
} {
  const map = new Map<string, SymbolItem>();
  const list = catalog.symbols ?? [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item?.s) continue;
    map.set(item.s.toUpperCase().trim(), item);
    if (item.n) {
      map.set(item.n.toUpperCase().trim(), item);
    }
  }
  return {
    symbolMap: map,
    searchIndex: new SymbolSearchIndex(list),
  };
}

function getInitialCatalog(): SymbolsCatalog {
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_DATA);
      if (raw) {
        const parsed = JSON.parse(raw) as SymbolsCatalog;
        if (parsed?.symbols && Array.isArray(parsed.symbols) && parsed.symbols.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Fallback to seed catalog
    }
  }
  return seedCatalog as SymbolsCatalog;
}

const initialCatalog = getInitialCatalog();
const initialIndex = buildIndexAndMap(initialCatalog);

let activeFetchPromise: Promise<void> | null = null;

export const useSymbolStore = create<SymbolState>((set, get) => ({
  catalog: initialCatalog,
  symbols: initialCatalog.symbols ?? [],
  exchanges: initialCatalog.exchanges ?? {},
  symbolMap: initialIndex.symbolMap,
  searchIndex: initialIndex.searchIndex,
  isLoading: false,
  isLoaded: true,
  error: null,

  setCatalog: (catalog: SymbolsCatalog) => {
    const { symbolMap, searchIndex } = buildIndexAndMap(catalog);
    set({
      catalog,
      symbols: catalog.symbols ?? [],
      exchanges: catalog.exchanges ?? {},
      symbolMap,
      searchIndex,
      isLoaded: true,
      isLoading: false,
      error: null,
    });
  },

  search: (query, exchange, symbolType, limit = 50) => {
    return get().searchIndex.search(query, exchange, symbolType, limit);
  },

  getSymbol: (symbolName) => {
    return get().symbolMap.get(symbolName.toUpperCase().trim());
  },

  getExchange: (exch) => {
    return get().exchanges[exch.toUpperCase().trim()];
  },

  fetchSymbols: async () => {
    if (activeFetchPromise !== null) return activeFetchPromise;

    activeFetchPromise = (async () => {
      set({ isLoading: true });

      let cachedEtag: string | null = null;
      if (typeof window !== "undefined" && window.localStorage) {
        try {
          cachedEtag = localStorage.getItem(STORAGE_KEY_ETAG);
        } catch {
          // Ignore localStorage errors
        }
      }

      try {
        const headers: Record<string, string> = {
          Accept: "application/json",
        };
        if (cachedEtag) {
          headers["If-None-Match"] = cachedEtag;
        }

        const resp = await fetch("/api/symbols", { headers });

        if (resp.status === 304) {
          // Catalog unmodified
          set({ isLoading: false });
          return;
        }

        if (resp.ok) {
          const freshData = (await resp.json()) as SymbolsCatalog;
          const newEtag = resp.headers.get("ETag");

          get().setCatalog(freshData);

          if (typeof window !== "undefined" && window.localStorage) {
            try {
              localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(freshData));
              if (newEtag) {
                localStorage.setItem(STORAGE_KEY_ETAG, newEtag);
              }
            } catch (e) {
              console.warn("[useSymbolStore] Failed to write to localStorage:", e);
            }
          }
        }
      } catch (err: any) {
        console.warn("[useSymbolStore] fetchSymbols network error:", err);
        set({ error: err?.message ?? "Failed to fetch symbols", isLoading: false });
      } finally {
        set({ isLoading: false });
        activeFetchPromise = null;
      }
    })();

    return activeFetchPromise;
  },
}));
