import { describe, expect, it } from "vitest";
import {
  availableSymbolCategories,
  categoryLabel,
  createSymbolSearchIndex,
  filterSymbolSearchItems,
  normalizeSymbolSearchItems,
  rankSymbolSearchItems,
  symbolBadgeLabel,
  symbolItemsFromDescriptors,
  symbolSearchCategory,
} from "../../ui/symbol-catalog.js";
import type { SymbolSearchItem } from "../../ui/symbol-catalog.js";

const ITEMS: SymbolSearchItem[] = [
  { ticker: "NVDA", name: "NVIDIA Corp.", exchange: "NASDAQ", type: "equity", provider: "demo", keywords: ["gpu", "semiconductor"] },
  { ticker: "AAPL", name: "Apple Inc.", exchange: "NASDAQ", type: "equity", provider: "demo", keywords: ["iphone"] },
  { ticker: "MSFT", name: "Microsoft Corp.", exchange: "NASDAQ", type: "equity", provider: "demo" },
  { ticker: "SPY", name: "SPDR S&P 500 ETF", exchange: "NYSE Arca", type: "etf", provider: "demo", keywords: ["s&p 500"] },
  { ticker: "BTCUSD", name: "Bitcoin / US Dollar", exchange: "Binance", type: "crypto", provider: "demo", keywords: ["btc", "bitcoin"] },
  { ticker: "ETHUSD", name: "Ethereum / US Dollar", exchange: "Coinbase", type: "crypto", provider: "demo" },
  { ticker: "ES1!", name: "E-mini S&P 500", exchange: "CME", type: "future", provider: "demo" },
  { ticker: "EURUSD", name: "Euro / US Dollar", exchange: "FX", type: "forex", provider: "demo" },
  { ticker: "XAUUSD", name: "Gold Spot", exchange: "OTC", type: "commodity", provider: "demo" },
];

function tickers(items: readonly { ticker: string }[]): string[] {
  return items.map((item) => item.ticker);
}

describe("symbol catalog", () => {
  it("normalizes provider types into the product categories", () => {
    expect(symbolSearchCategory({ ticker: "NVDA", type: "equity" })).toBe("stocks");
    expect(symbolSearchCategory({ ticker: "SPY", type: "etf" })).toBe("etfs");
    expect(symbolSearchCategory({ ticker: "BTCUSD", type: "crypto" })).toBe("crypto");
    expect(symbolSearchCategory({ ticker: "ES1!", type: "future" })).toBe("futures");
    expect(symbolSearchCategory({ ticker: "EURUSD", type: "fx" })).toBe("forex");
    expect(symbolSearchCategory({ ticker: "XAUUSD", type: "commodities" })).toBe("commodities");
    expect(symbolSearchCategory({ ticker: "NIFTY 50", type: "index" })).toBe("indices");
    expect(availableSymbolCategories([{ ticker: "NIFTY 50", type: "index" }]).map((item) => item.id)).toEqual([
      "all",
      "indices",
    ]);
    expect(symbolSearchCategory({ ticker: "ABC", type: "prediction-market" })).toBe("other");
    expect(symbolSearchCategory({ ticker: "TEST", type: "prediction", category: "crypto" })).toBe("crypto");
  });

  it("suppresses option contracts from the ordinary symbol catalog", () => {
    expect(normalizeSymbolSearchItems([
      { ticker: "RELIANCE", type: "equity" },
      { ticker: "RELIANCE 3000 CE 29 DEC 26", type: "CE" },
      { ticker: "RELIANCE 2800 PE 29 DEC 26", type: "put" },
    ]).map((item) => item.ticker)).toEqual(["RELIANCE"]);
  });

  it("orders the catalog by stocks, ETFs, crypto, indices, futures, forex, commodities", () => {
    const items = [
      { ticker: "GOLD", type: "commodity" },
      { ticker: "ES1!", type: "future" },
      { ticker: "EURUSD", type: "forex" },
      { ticker: "NIFTY 50", type: "index" },
      { ticker: "BTCUSD", type: "crypto" },
      { ticker: "SPY", type: "etf" },
      { ticker: "NVDA", type: "equity" },
    ];
    expect(tickers(rankSymbolSearchItems(items, ""))).toEqual([
      "NVDA",
      "SPY",
      "BTCUSD",
      "NIFTY 50",
      "ES1!",
      "EURUSD",
      "GOLD",
    ]);
  });

  it("renders badges and category labels from the same vocabulary", () => {
    expect(symbolBadgeLabel({ ticker: "NVDA", type: "equity" })).toBe("Stock");
    expect(symbolBadgeLabel({ ticker: "SPY", type: "etf" })).toBe("ETF");
    expect(symbolBadgeLabel({ ticker: "XAUUSD", type: "commodity" })).toBe("Commodity");
    expect(symbolBadgeLabel({ ticker: "ABC", type: "prediction-market" })).toBe("Prediction Market");
    expect(categoryLabel("etfs")).toBe("ETFs");
    expect(categoryLabel("unknown")).toBe("Unknown");
  });

  it("publishes only populated categories, in fixed order", () => {
    const available = availableSymbolCategories(ITEMS);
    expect(available.map((category) => category.id)).toEqual([
      "all",
      "stocks",
      "etfs",
      "crypto",
      "futures",
      "forex",
      "commodities",
    ]);
    expect(available.map((category) => category.count)).toEqual([9, 3, 1, 2, 1, 1, 1]);

    const compact = availableSymbolCategories(ITEMS.slice(0, 4));
    expect(compact.map((category) => category.id)).toEqual(["all", "stocks", "etfs"]);
    expect(availableSymbolCategories([])).toEqual([]);
  });

  it("keeps unknown provider types searchable under All without inventing a chip", () => {
    const items = [{ ticker: "ABC", name: "Prediction market", type: "prediction-market" }];
    expect(availableSymbolCategories(items).map((category) => category.id)).toEqual(["all"]);
    expect(tickers(filterSymbolSearchItems(items, { category: "other" }))).toEqual(["ABC"]);
  });

  it("ranks exact ticker matches ahead of prefixes and name matches", () => {
    expect(tickers(rankSymbolSearchItems(ITEMS, "aapl"))).toEqual(["AAPL"]);
    expect(tickers(rankSymbolSearchItems(ITEMS, "btc"))[0]).toBe("BTCUSD");
    expect(tickers(rankSymbolSearchItems(ITEMS, "bitcoin"))[0]).toBe("BTCUSD");
    expect(tickers(rankSymbolSearchItems(ITEMS, "s&p"))[0]).toBe("SPY");
  });

  it("prefers a ticker prefix over a name substring", () => {
    const items = [
      { ticker: "ZZZ", name: "Snapple Corp.", type: "equity" },
      { ticker: "APP", name: "AppLovin Corp.", type: "equity" },
    ];
    expect(tickers(rankSymbolSearchItems(items, "app"))).toEqual(["APP", "ZZZ"]);
  });

  it("matches keywords, venues, and multi-token queries", () => {
    expect(tickers(rankSymbolSearchItems(ITEMS, "binance"))).toEqual(["BTCUSD"]);
    expect(tickers(rankSymbolSearchItems(ITEMS, "semiconductor"))).toEqual(["NVDA"]);
    expect(tickers(rankSymbolSearchItems(ITEMS, "bitcoin usd"))[0]).toBe("BTCUSD");
    expect(rankSymbolSearchItems(ITEMS, "zzzzzzz")).toEqual([]);
  });

  it("filters by category before ranking", () => {
    expect(tickers(filterSymbolSearchItems(ITEMS, { category: "crypto" }))).toEqual(["BTCUSD", "ETHUSD"]);
    expect(tickers(filterSymbolSearchItems(ITEMS, { category: "crypto", query: "ethereum" }))).toEqual(["ETHUSD"]);
    expect(tickers(filterSymbolSearchItems(ITEMS, { category: "stocks", query: "corp" }))).toEqual([
      "NVDA",
      "MSFT",
    ]);
    expect(filterSymbolSearchItems(ITEMS, { category: "commodities", query: "bitcoin" })).toEqual([]);
  });

  it("builds a reusable index with bounded results and total matches", () => {
    const index = createSymbolSearchIndex(ITEMS);
    const page = index.search({ query: "", category: "all", limit: 3 });
    expect(page.total).toBe(ITEMS.length);
    expect(page.items.map((item) => item.ticker)).toEqual(["NVDA", "AAPL", "MSFT"]);

    const crypto = index.search({ category: "crypto", limit: 1 });
    expect(crypto.total).toBe(2);
    expect(crypto.items.map((item) => item.ticker)).toEqual(["BTCUSD"]);
  });

  it("treats an empty category or query as All and preserves curated order", () => {
    expect(tickers(filterSymbolSearchItems(ITEMS, { category: "" }))).toEqual(tickers(ITEMS));
    expect(tickers(filterSymbolSearchItems(ITEMS, { category: "all" }))).toEqual(tickers(ITEMS));
    expect(tickers(rankSymbolSearchItems(ITEMS, "   "))).toEqual(tickers(ITEMS));
  });

  it("deduplicates by provider, venue, and ticker without merging cross-venue rows", () => {
    const normalized = normalizeSymbolSearchItems([
      { ticker: " NVDA ", name: " NVIDIA Corp. ", exchange: " NASDAQ ", type: "equity", keywords: ["gpu", "GPU"] },
      { ticker: "nvda", name: "Duplicate", exchange: "nasdaq", type: "equity" },
      { ticker: "BTCUSD", name: "Bitcoin", exchange: "Binance", type: "crypto", provider: "binance" },
      { ticker: "BTCUSD", name: "Bitcoin", exchange: "Coinbase", type: "crypto", provider: "coinbase" },
      { ticker: "" },
      null,
      "not an item",
    ]);
    expect(normalized).toHaveLength(3);
    expect(normalized[0]).toMatchObject({ ticker: "NVDA", name: "NVIDIA Corp.", exchange: "NASDAQ" });
    expect(normalized[0]?.keywords).toEqual(["gpu"]);
    expect(normalized.slice(1).map((item) => item.exchange)).toEqual(["Binance", "Coinbase"]);
  });

  it("maps provider descriptors into the same neutral index", () => {
    const items = symbolItemsFromDescriptors([
      {
        ticker: "BTCUSDT",
        description: "Bitcoin / TetherUS",
        type: "crypto",
        prefix: "Binance",
        provider: "binance",
        group: "Crypto",
        market: "spot",
        currency: "USDT",
        baseCurrency: "BTC",
        iconUrl: "https://crypto-icons.ledger.com/BTC.png",
      },
      {
        ticker: "AAPL",
        name: "Apple Inc.",
        exchange: "NASDAQ",
        type: "equity",
        currency: "USD",
      },
      { ticker: "" },
      null,
    ], "feed");

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      ticker: "BTCUSDT",
      name: "Bitcoin / TetherUS",
      exchange: "Binance",
      type: "crypto",
      provider: "binance",
      iconUrl: "https://crypto-icons.ledger.com/BTC.png",
    });
    expect(items[0]?.keywords).toEqual(expect.arrayContaining(["Crypto", "spot", "USDT", "BTC", "Binance"]));
    expect(items[1]).toMatchObject({
      ticker: "AAPL",
      name: "Apple Inc.",
      exchange: "NASDAQ",
      provider: "feed",
    });
    expect(symbolSearchCategory(items[0]!)).toBe("crypto");
    expect(symbolSearchCategory(items[1]!)).toBe("stocks");
  });
});
