export interface SymbolSearchCategory {
  id: string;
  label: string;
}

export interface SymbolSearchCategoryCount extends SymbolSearchCategory {
  count: number;
}

export interface SymbolSearchItem {
  /** Ticker exactly as the chart feed expects it. */
  ticker: string;
  /** Human-readable instrument name or description. */
  name?: string;
  /** Listing venue, when known. */
  exchange?: string;
  /** Free-form provider instrument type, e.g. `equity`, `etf`, `crypto`. */
  type?: string;
  /** Optional explicit category override. */
  category?: string;
  /** Owning data provider, when known. */
  provider?: string;
  /** Provider-owned logo URL, when available. */
  iconUrl?: string;
  /** Additional search terms. */
  keywords?: readonly string[];
}

export interface SymbolSearchFilter {
  query?: string;
  category?: string;
}

/** Structural subset of a feed/provider descriptor accepted by the adapter. */
export interface SymbolDescriptorLike {
  ticker?: string;
  symbol?: string;
  description?: string;
  name?: string;
  type?: string;
  category?: string;
  exchange?: string;
  prefix?: string;
  provider?: string;
  group?: string;
  market?: string;
  currency?: string;
  baseCurrency?: string;
  iconUrl?: string;
}

export declare const SYMBOL_SEARCH_CATEGORIES: readonly SymbolSearchCategory[];

export declare const SYMBOL_SEARCH_TYPE_PRIORITY: readonly string[];

export interface SymbolSearchPage {
  items: SymbolSearchItem[];
  total: number;
}

export interface SymbolSearchIndex {
  items: SymbolSearchItem[];
  search(filter?: SymbolSearchFilter & { limit?: number }): SymbolSearchPage;
}

export declare function normalizeSymbolSearchItems(items: readonly unknown[]): SymbolSearchItem[];

export declare function symbolSearchCategory(item: Partial<SymbolSearchItem>): string;

export declare function symbolSearchCategoryTypes(category?: string): string[] | undefined;

export declare function categoryLabel(category: string): string;

export declare function symbolBadgeLabel(item: Partial<SymbolSearchItem>): string;

export declare function availableSymbolCategories(
  items: readonly Partial<SymbolSearchItem>[],
): SymbolSearchCategoryCount[];

export declare function createSymbolSearchIndex(
  items: readonly Partial<SymbolSearchItem>[],
): SymbolSearchIndex;

export declare function rankSymbolSearchItems(
  items: readonly Partial<SymbolSearchItem>[],
  query?: string,
): SymbolSearchItem[];

export declare function filterSymbolSearchItems(
  items: readonly Partial<SymbolSearchItem>[],
  filter?: SymbolSearchFilter & { limit?: number },
): SymbolSearchItem[];

export declare function symbolItemsFromDescriptors(
  descriptors: readonly unknown[],
  providerFallback?: string,
): SymbolSearchItem[];
