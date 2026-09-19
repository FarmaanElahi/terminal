import { describe, expect, it } from "vitest";
import { decode, encode, encodeHeartbeatEcho } from "./tv-framing";
import { TradingViewProvider } from "./tradingview-provider";
import { ProviderRouter } from "../provider-router";

describe("TradingView Protocol Framing", () => {
  it("encodes single and array messages with ~m~ length prefix", () => {
    const single = encode({ m: "set_auth_token", p: ["test_token"] });
    expect(single).toContain("~m~");
    expect(single).toContain('{"m":"set_auth_token","p":["test_token"]}');

    const multi = encode([
      { m: "set_auth_token", p: ["token"] },
      { m: "set_locale", p: ["en", "IN"] },
    ]);
    expect(multi).toContain("set_auth_token");
    expect(multi).toContain("set_locale");
  });

  it("encodes heartbeat echo properly", () => {
    const echo = encodeHeartbeatEcho("~h~123");
    expect(echo).toBe("~m~6~m~~h~123");
  });

  it("decodes messages and heartbeats from framed stream", () => {
    const raw = "~m~6~m~~h~456~m~37~m~{\"m\":\"symbol_resolved\",\"p\":[\"cs_1\"]}";
    const frames = Array.from(decode(raw));
    expect(frames).toHaveLength(2);
    expect(frames[0]).toEqual({ kind: "heartbeat", raw: "~h~456" });
    expect(frames[1]).toEqual({
      kind: "message",
      data: { m: "symbol_resolved", p: ["cs_1"] },
    });
  });
});

describe("TradingViewProvider & Fallback Routing", () => {
  it("supports all exchanges as a universal fallback provider", () => {
    const mockTvClient: any = {
      fetchBars: async () => [],
    };
    const tvProvider = new TradingViewProvider(mockTvClient);

    expect(tvProvider.supportsExchange("NSE")).toBe(true);
    expect(tvProvider.supportsExchange("NASDAQ")).toBe(true);
    expect(tvProvider.supportsExchange("BINANCE")).toBe(true);
    expect(tvProvider.supportsExchange("FOREX")).toBe(true);

    expect(
      tvProvider.resolveInstrumentKey({
        s: "NASDAQ:AAPL",
        n: "AAPL",
        d: "Apple",
        type: "stock",
        exch: "NASDAQ",
      }),
    ).toBe("NASDAQ:AAPL");
  });

  it("routes NSE/BSE to Upstox and global/unsupported exchanges to TradingView fallback", () => {
    const mockTvClient: any = { fetchBars: async () => [] };
    const tvProvider = new TradingViewProvider(mockTvClient);

    const router = new ProviderRouter({ fallbackProvider: tvProvider });

    // NSE stock should use specialist UpstoxProvider
    const nseProvider = router.getProviderForSymbol({
      s: "NSE:RELIANCE",
      n: "RELIANCE",
      d: "Reliance",
      type: "stock",
      exch: "NSE",
    });
    expect(nseProvider?.id).toBe("upstox");

    // NASDAQ stock should fall back to TradingViewProvider
    const nasdaqProvider = router.getProviderForSymbol({
      s: "NASDAQ:AAPL",
      n: "AAPL",
      d: "Apple",
      type: "stock",
      exch: "NASDAQ",
    });
    expect(nasdaqProvider?.id).toBe("tradingview");

    // Crypto should fall back to TradingViewProvider
    const cryptoProvider = router.getProviderForSymbol({
      s: "BINANCE:BTCUSDT",
      n: "BTCUSDT",
      d: "Bitcoin",
      type: "crypto",
      exch: "BINANCE",
    });
    expect(cryptoProvider?.id).toBe("tradingview");
  });

  it("fetches historical candles translating units and forwarding countBack", async () => {
    let requestedRes = "";
    let requestedSymbol = "";
    let requestedCount = 0;
    const mockTvClient: any = {
      fetchBars: async (sym: string, res: string, count: number) => {
        requestedSymbol = sym;
        requestedRes = res;
        requestedCount = count;
        return [
          { time: 1730000000000, open: 100, high: 105, low: 99, close: 104, volume: 500 },
        ];
      },
    };
    const tvProvider = new TradingViewProvider(mockTvClient);

    const bars15m = await tvProvider.fetchHistoricalCandles("NASDAQ:AAPL", "minutes", 15, "2024-03-01", false, 600);
    expect(requestedSymbol).toBe("NASDAQ:AAPL");
    expect(requestedRes).toBe("15");
    expect(requestedCount).toBe(600);
    expect(bars15m).toHaveLength(1);

    await tvProvider.fetchHistoricalCandles("BINANCE:BTCUSDT", "days", 1, "2024-03-01", true);
    expect(requestedSymbol).toBe("BINANCE:BTCUSDT");
    expect(requestedRes).toBe("1D");
    expect(requestedCount).toBe(300); // defaults to 300 when omitted
  });
});
