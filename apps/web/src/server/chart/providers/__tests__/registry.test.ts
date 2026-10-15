import { describe, expect, it, vi } from "vitest";
import { parseTicker, UpstreamProviderRegistry } from "../registry.js";
import type {
  BarRange,
  ExchangeCalendarInfo,
  IUpstreamDataProvider,
  OHLCV,
  ParsedSymbol,
  SymbolDescriptor,
  UpstreamTick,
} from "../types.js";

function createMockProvider(
  id: string,
  supportedExchanges: string[],
  symbols: SymbolDescriptor[] = [],
  calendars: ExchangeCalendarInfo[] = [],
): IUpstreamDataProvider {
  return {
    id,
    supportedExchanges,
    supports: (sym: ParsedSymbol) => supportedExchanges.includes(sym.exchange),
    listSymbols: vi.fn().mockResolvedValue(symbols),
    getCalendar: vi.fn().mockResolvedValue(calendars),
    getBars: vi.fn().mockResolvedValue([]),
    subscribe: vi.fn().mockReturnValue(() => {}),
    dispose: vi.fn().mockResolvedValue(undefined),
  };
}

describe("parseTicker", () => {
  it("parses standard exchange-qualified equity tickers", () => {
    const res = parseTicker("NSE:RELIANCE");
    expect(res).toEqual({
      exchange: "NSE",
      ticker: "RELIANCE",
      raw: "NSE:RELIANCE",
      assetClass: "equity",
    });
  });

  it("parses BSE index tickers", () => {
    const res = parseTicker("BSE:SENSEX");
    expect(res).toEqual({
      exchange: "BSE",
      ticker: "SENSEX",
      raw: "BSE:SENSEX",
      assetClass: "index",
    });
  });

  it("parses Crypto tickers from Binance or Coinbase", () => {
    const res1 = parseTicker("BINANCE:BTCUSDT");
    expect(res1).toEqual({
      exchange: "BINANCE",
      ticker: "BTCUSDT",
      raw: "BINANCE:BTCUSDT",
      assetClass: "crypto",
    });

    const res2 = parseTicker("CRYPTO:ETH");
    expect(res2).toEqual({
      exchange: "CRYPTO",
      ticker: "ETH",
      raw: "CRYPTO:ETH",
      assetClass: "crypto",
    });
  });

  it("parses Futures tickers", () => {
    const res = parseTicker("NSE_FO:NIFTY24OCTFUT");
    expect(res).toEqual({
      exchange: "NSE_FO",
      ticker: "NIFTY24OCTFUT",
      raw: "NSE_FO:NIFTY24OCTFUT",
      assetClass: "futures",
    });
  });

  it("defaults to NSE equity when no exchange prefix is provided", () => {
    const res = parseTicker("TCS");
    expect(res).toEqual({
      exchange: "NSE",
      ticker: "TCS",
      raw: "NSE:TCS",
      assetClass: "equity",
    });
  });
});

describe("UpstreamProviderRegistry", () => {
  it("registers multiple providers and routes requests by exchange", () => {
    const registry = new UpstreamProviderRegistry();

    const upstoxProvider = createMockProvider("upstox", ["NSE", "BSE"]);
    const binanceProvider = createMockProvider("binance", ["BINANCE", "CRYPTO"]);
    const ibkrProvider = createMockProvider("ibkr", ["NASDAQ", "NYSE"]);

    registry.register(upstoxProvider);
    registry.register(binanceProvider);
    registry.register(ibkrProvider);

    expect(registry.getProviderFor(parseTicker("NSE:RELIANCE"))?.id).toBe("upstox");
    expect(registry.getProviderFor(parseTicker("BSE:SENSEX"))?.id).toBe("upstox");
    expect(registry.getProviderFor(parseTicker("BINANCE:BTCUSDT"))?.id).toBe("binance");
    expect(registry.getProviderFor(parseTicker("CRYPTO:ETHUSDT"))?.id).toBe("binance");
    expect(registry.getProviderFor(parseTicker("NASDAQ:AAPL"))?.id).toBe("ibkr");
    expect(registry.getProviderFor(parseTicker("UNKNOWN:XYZ"))).toBeUndefined();
  });

  it("aggregates symbols across all registered providers", async () => {
    const registry = new UpstreamProviderRegistry();

    const upstox = createMockProvider("upstox", ["NSE"], [
      {
        ticker: "NSE:RELIANCE",
        name: "RELIANCE",
        description: "Reliance Ind",
        exchange: "NSE",
        type: "equity",
      },
    ]);
    const binance = createMockProvider("binance", ["BINANCE"], [
      {
        ticker: "BINANCE:BTCUSDT",
        name: "BTCUSDT",
        description: "Bitcoin / Tether",
        exchange: "BINANCE",
        type: "crypto",
      },
    ]);

    registry.register(upstox);
    registry.register(binance);

    const symbols = await registry.getAllSymbols();
    expect(symbols.length).toBe(2);
    expect(symbols.map((s) => s.ticker)).toEqual(["NSE:RELIANCE", "BINANCE:BTCUSDT"]);
  });

  it("aggregates calendar data across all registered providers", async () => {
    const registry = new UpstreamProviderRegistry();

    const upstox = createMockProvider(
      "upstox",
      ["NSE"],
      [],
      [
        {
          exchange: "NSE",
          timezone: "Asia/Kolkata",
          isOpen: true,
          session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
          holidays: [],
        },
      ],
    );

    const binance = createMockProvider(
      "binance",
      ["BINANCE"],
      [],
      [
        {
          exchange: "BINANCE",
          timezone: "UTC",
          isOpen: true,
          session: { openHour: 0, openMinute: 0, closeHour: 23, closeMinute: 59 },
          holidays: [],
        },
      ],
    );

    registry.register(upstox);
    registry.register(binance);

    const calendars = await registry.getAllCalendars();
    expect(calendars.length).toBe(2);
    expect(calendars.map((c) => c.exchange)).toEqual(["NSE", "BINANCE"]);
  });

  it("handles unregister and disposeAll gracefully", async () => {
    const registry = new UpstreamProviderRegistry();
    const upstox = createMockProvider("upstox", ["NSE"]);
    registry.register(upstox);

    expect(registry.listProviders().length).toBe(1);
    registry.unregister("upstox");
    expect(registry.listProviders().length).toBe(0);

    registry.register(upstox);
    await registry.disposeAll();
    expect(upstox.dispose).toHaveBeenCalled();
    expect(registry.listProviders().length).toBe(0);
  });
});
