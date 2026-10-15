import { beforeEach, describe, expect, it, vi } from "vitest";
import { UpstoxDataProvider } from "../upstox-provider.js";
import { parseTicker } from "../registry.js";
import type { Env } from "../../../env.js";

describe("UpstoxDataProvider", () => {
  let mockEnv: Env;
  let mockBucket: any;

  beforeEach(() => {
    mockBucket = {
      get: vi.fn().mockResolvedValue({
        json: async () => ({
          "NSE:RELIANCE": "NSE_EQ|INE002A01018",
          "NSE:TCS": "NSE_EQ|INE467B01029",
        }),
      }),
    };

    mockEnv = {
      SYMBOLS_BUCKET: mockBucket,
      UPSTOX_SECRET: "mock_upstox_token_123",
    } as unknown as Env;
  });

  it("supports only NSE and BSE symbols", () => {
    const provider = new UpstoxDataProvider();
    expect(provider.supports(parseTicker("NSE:RELIANCE"))).toBe(true);
    expect(provider.supports(parseTicker("BSE:SENSEX"))).toBe(true);
    expect(provider.supports(parseTicker("BINANCE:BTCUSDT"))).toBe(false);
    expect(provider.supports(parseTicker("NASDAQ:AAPL"))).toBe(false);
  });

  it("hydrates instrument keys from curated indices and R2", async () => {
    const provider = new UpstoxDataProvider({ env: mockEnv });
    await provider.ensureHydrated();

    expect(provider.resolveInstrumentKey(parseTicker("NSE:NIFTY"))).toBe("NSE_INDEX|Nifty 50");
    expect(provider.resolveInstrumentKey(parseTicker("BSE:SENSEX"))).toBe("BSE_INDEX|SENSEX");
    expect(provider.resolveInstrumentKey(parseTicker("NSE:RELIANCE"))).toBe("NSE_EQ|INE002A01018");
  });

  it("lists symbols formatted as SymbolDescriptors", async () => {
    const provider = new UpstoxDataProvider({ env: mockEnv });
    const symbols = await provider.listSymbols();

    expect(symbols.length).toBeGreaterThan(0);
    const nifty = symbols.find((s) => s.ticker === "NSE:NIFTY");
    expect(nifty).toBeDefined();
    expect(nifty?.type).toBe("index");
    expect(nifty?.exchange).toBe("NSE");

    const reliance = symbols.find((s) => s.ticker === "NSE:RELIANCE");
    expect(reliance).toBeDefined();
    expect(reliance?.type).toBe("equity");
  });

  it("fetches historical bars, sorts ascending, and aggregates when needed", async () => {
    const mockCandles = [
      ["2024-03-01T09:16:00+05:30", 2500, 2510, 2495, 2505, 100, 0],
      ["2024-03-01T09:15:00+05:30", 2490, 2500, 2485, 2500, 150, 0],
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: { candles: mockCandles },
      }),
    } as any);

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1m", {});

    expect(fetchSpy).toHaveBeenCalled();
    expect(bars.length).toBe(2);
    // Ascending sort check:
    expect(bars[0]?.time).toBeLessThan(bars[1]?.time ?? 0);
    expect(bars[0]?.open).toBe(2490);
    expect(bars[1]?.close).toBe(2505);

    fetchSpy.mockRestore();
  });

  it("handles live subscriptions and fan-out to tick callbacks", () => {
    const provider = new UpstoxDataProvider({ env: mockEnv });
    // Manually prime the symbol mapping for testing
    (provider as any).symbolToKey.set("NSE:RELIANCE", "NSE_EQ|INE002A01018");
    (provider as any).keyToSymbol.set("NSE_EQ|INE002A01018", "NSE:RELIANCE");

    const onTick1 = vi.fn();
    const onTick2 = vi.fn();

    const unsub1 = provider.subscribe(parseTicker("NSE:RELIANCE"), onTick1);
    const unsub2 = provider.subscribe(parseTicker("NSE:RELIANCE"), onTick2);

    // Simulate incoming tick
    (provider as any).handleUpstoxTick({
      instrumentKey: "NSE_EQ|INE002A01018",
      ltp: 2980.5,
      ltt: 1710000000000,
      ltq: 50,
    });

    expect(onTick1).toHaveBeenCalledWith({
      symbol: "NSE:RELIANCE",
      price: 2980.5,
      time: 1710000000000,
      volume: 50,
    });
    expect(onTick2).toHaveBeenCalledWith({
      symbol: "NSE:RELIANCE",
      price: 2980.5,
      time: 1710000000000,
      volume: 50,
    });

    unsub1();
    (provider as any).handleUpstoxTick({
      instrumentKey: "NSE_EQ|INE002A01018",
      ltp: 2985.0,
      ltt: 1710000001000,
      ltq: 10,
    });

    expect(onTick1).toHaveBeenCalledTimes(1);
    expect(onTick2).toHaveBeenCalledTimes(2);

    unsub2();
  });
});
