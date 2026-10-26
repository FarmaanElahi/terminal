import { describe, expect, it, vi } from "vitest";

import { BinanceProvider } from "../../src/providers/binance.js";
import type { WebSocketLike } from "../../src/providers/binance.js";
import { ProviderError } from "../../src/core/provider.js";

type Row = (string | number)[];

function row(open: number, close = open + 1): Row {
  return [
    open,
    String(open),
    String(Math.max(open, close) + 1),
    String(Math.min(open, close) - 1),
    String(close),
    "12.5",
    open + 59_999,
    "100",
    3,
    "5",
    "50",
    "0",
  ];
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fetchUrl(call: unknown): URL {
  return new URL(String(call));
}

class FakeSocket implements WebSocketLike {
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  closed = false;

  constructor(readonly url: string) {}

  close(): void {
    this.closed = true;
  }
}

describe("binance provider", () => {
  it("maps REST klines to normalized bars", async () => {
    const fetchMock = vi.fn(async (input: unknown) => {
      const limit = Number(fetchUrl(input).searchParams.get("limit"));
      return response([
        row(1_000, 1_005),
        row(1_000, 1_010),
        row(2_000, 2_010),
      ].slice(-limit));
    });
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });

    const bars = await provider.getBars("BTCUSDT", "1m", { limit: 2 });

    expect(bars).toEqual([
      { t: 1_000, o: 1_000, h: 1_011, l: 999, c: 1_010, v: 12.5 },
      { t: 2_000, o: 2_000, h: 2_011, l: 1_999, c: 2_010, v: 12.5 },
    ]);
    const url = fetchUrl(fetchMock.mock.calls[0]?.[0]);
    expect(url.pathname).toBe("/api/v3/klines");
    expect(url.searchParams.get("symbol")).toBe("BTCUSDT");
    expect(url.searchParams.get("interval")).toBe("1m");
    expect(url.searchParams.get("limit")).toBe("2");
    expect(url.searchParams.has("endTime")).toBe(false);
  });

  it("maps Atlas timeframes and honors the exclusive end", async () => {
    const fetchMock = vi.fn(async (_input: unknown) => response([row(3_600_000, 10)]));
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });

    await provider.getBars("BTCUSDT", "1h", { to: 7_200_000, limit: 1 });

    const url = fetchUrl(fetchMock.mock.calls[0]?.[0]);
    expect(url.searchParams.get("interval")).toBe("1h");
    expect(url.searchParams.get("endTime")).toBe("7199999");
  });

  it("passes a start time for ranged forward loads", async () => {
    const fetchMock = vi.fn(async (_input: unknown) => response([row(1_000, 10)]));
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });

    await provider.getBars("BTCUSDT", "1D", { from: 1_000, to: 90_000_000, limit: 5 });

    const url = fetchUrl(fetchMock.mock.calls[0]?.[0]);
    expect(url.searchParams.get("interval")).toBe("1d");
    expect(url.searchParams.get("startTime")).toBe("1000");
    expect(url.searchParams.get("endTime")).toBe("89999999");
  });

  it("paginates beyond the 1000-row REST cap", async () => {
    const first = Array.from({ length: 1000 }, (_, index) => row(100_000 + index, index));
    const second = Array.from({ length: 500 }, (_, index) => row(index, index));
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = fetchUrl(input);
      return response(url.searchParams.has("endTime") ? second : first);
    });
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });

    const bars = await provider.getBars("BTCUSDT", "1m", { limit: 1500 });

    expect(bars).toHaveLength(1500);
    expect(bars[0]?.t).toBe(0);
    expect(bars[1499]?.t).toBe(100_999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("paginates forward when a start time is supplied", async () => {
    const first = Array.from({ length: 1000 }, (_, index) => row(index, index + 1));
    const second = Array.from({ length: 500 }, (_, index) => row(61000 + index, index + 1));
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = fetchUrl(input);
      return response(url.searchParams.has("startTime") && url.searchParams.get("startTime") !== "0"
        ? second
        : first);
    });
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });

    const bars = await provider.getBars("BTCUSDT", "1m", { from: 0, limit: 1500 });

    expect(bars).toHaveLength(1500);
    expect(bars[0]?.t).toBe(0);
    expect(bars[1499]?.t).toBe(61499);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects unsupported timeframes", async () => {
    const provider = new BinanceProvider({ fetch: vi.fn() as unknown as typeof fetch });
    await expect(provider.getBars("BTCUSDT", "45m", { limit: 2 }))
      .rejects.toMatchObject({ code: "unsupported" });
  });

  it("maps rate limits and network failures", async () => {
    const limited = new BinanceProvider({
      fetch: vi.fn(async () => response({ msg: "Too many requests" }, 429)) as unknown as typeof fetch,
    });
    await expect(limited.getBars("BTCUSDT", "1m", { limit: 1 })).rejects.toMatchObject({
      code: "rate-limit",
      status: 429,
    });

    const offline = new BinanceProvider({
      fetch: vi.fn(async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
    });
    await expect(offline.getBars("BTCUSDT", "1m", { limit: 1 })).rejects.toMatchObject({
      code: "network",
    });
  });

  it("propagates abort signals as provider aborts", async () => {
    const fetchMock = vi.fn((_input: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        }, { once: true });
      })
    );
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });
    const controller = new AbortController();
    const pending = provider.getBars("BTCUSDT", "1m", {
      limit: 1,
      signal: controller.signal,
    });

    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "aborted" });
  });

  it("enumerates tradable spot symbols and caches the index", async () => {
    const fetchMock = vi.fn(async () => response({
      symbols: [
        {
          symbol: "BTCUSDT",
          status: "TRADING",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          isSpotTradingAllowed: true,
          filters: [{ filterType: "PRICE_FILTER", tickSize: "0.01000000" }],
        },
        {
          symbol: "OLDUSDT",
          status: "BREAK",
          baseAsset: "OLD",
          quoteAsset: "USDT",
          isSpotTradingAllowed: true,
        },
        {
          symbol: "MARGINUSDT",
          status: "TRADING",
          baseAsset: "MARGIN",
          quoteAsset: "USDT",
          isSpotTradingAllowed: false,
        },
      ],
    }));
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });

    const symbols = await provider.listSymbols();

    expect(symbols).toHaveLength(1);
    expect(symbols[0]).toMatchObject({
      ticker: "BTCUSDT",
      description: "BTC / USDT",
      type: "crypto",
      exchange: "BINANCE",
      currency: "USDT",
      baseCurrency: "BTC",
      minTick: 0.01,
      priceScale: 2,
    });
    await provider.listSymbols();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads single-symbol metadata without enumerating the full exchange", async () => {
    const fetchMock = vi.fn(async (_input: unknown) => response({
      symbols: [{
        symbol: "BTCUSDT",
        status: "TRADING",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        filters: [{ filterType: "PRICE_FILTER", tickSize: "0.00100000" }],
      }],
    }));
    const provider = new BinanceProvider({ fetch: fetchMock as unknown as typeof fetch });

    await expect(provider.getSymbolInfo("BTCUSDT")).resolves.toMatchObject({
      ticker: "BTCUSDT",
      description: "BTC / USDT",
      minTick: 0.001,
      priceScale: 3,
      dataStatus: "streaming",
    });
    const url = fetchUrl(fetchMock.mock.calls[0]?.[0]);
    expect(url.searchParams.get("symbol")).toBe("BTCUSDT");
    await provider.getSymbolInfo("BTCUSDT");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("maps kline WebSocket events and unsubscribes cleanly", () => {
    const sockets: FakeSocket[] = [];
    const provider = new BinanceProvider({
      fetch: vi.fn() as unknown as typeof fetch,
      webSocketFactory: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
      stallMs: 0,
    });
    const onBar = vi.fn();

    const unsubscribe = provider.subscribe("BTCUSDT", "1m", onBar);

    expect(sockets[0]?.url).toBe(
      "wss://stream.binance.com:9443/ws/btcusdt@kline_1m",
    );
    sockets[0]?.onmessage?.({
      data: JSON.stringify({
        e: "kline",
        k: { t: 1000, o: "1", h: "2", l: "0.5", c: "1.5", v: "10" },
      }),
    });
    expect(onBar).toHaveBeenCalledWith({
      t: 1000,
      o: 1,
      h: 2,
      l: 0.5,
      c: 1.5,
      v: 10,
    });
    unsubscribe();
    expect(sockets[0]?.closed).toBe(true);
  });

  it("reconnects after an unexpected socket close", () => {
    vi.useFakeTimers();
    try {
      const sockets: FakeSocket[] = [];
      const provider = new BinanceProvider({
        fetch: vi.fn() as unknown as typeof fetch,
        webSocketFactory: (url) => {
          const socket = new FakeSocket(url);
          sockets.push(socket);
          return socket;
        },
        stallMs: 0,
        reconnectDelayMs: 2000,
      });

      const unsubscribe = provider.subscribe("BTCUSDT", "1m", vi.fn());
      expect(sockets).toHaveLength(1);
      sockets[0]?.onclose?.({});
      vi.advanceTimersByTime(2000);
      expect(sockets).toHaveLength(2);
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to polling when an open socket stays silent", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(async (_input: unknown) => response([row(1000, 10)]));
      const provider = new BinanceProvider({
        fetch: fetchMock as unknown as typeof fetch,
        webSocketFactory: (url) => new FakeSocket(url),
        stallMs: 10,
        pollIntervalMs: 1000,
      });
      const onBar = vi.fn();

      const unsubscribe = provider.subscribe("BTCUSDT", "1m", onBar);
      await vi.advanceTimersByTimeAsync(10);

      expect(fetchMock).toHaveBeenCalled();
      expect(onBar).toHaveBeenCalled();
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("polls when no WebSocket implementation is available", async () => {
    const fetchMock = vi.fn(async () => response([row(1000, 10)]));
    const provider = new BinanceProvider({
      fetch: fetchMock as unknown as typeof fetch,
      webSocketFactory: () => null,
      pollIntervalMs: 1000,
    });
    const onBar = vi.fn();

    const unsubscribe = provider.subscribe("BTCUSDT", "1m", onBar);
    await vi.waitFor(() => expect(onBar).toHaveBeenCalled());
    unsubscribe();
  });

  it("exposes the supported provider contract", () => {
    const provider = new BinanceProvider({ fetch: vi.fn() as unknown as typeof fetch });
    expect(provider.info()).toMatchObject({
      name: "binance",
      displayName: "Binance",
      requiresApiKey: false,
      defaultTimeframe: "1h",
      capabilities: { enumerate: true, stream: true, symbolInfo: true },
    });
    expect(provider.info().supportedTimeframes).toContain("1D");
    expect(provider.info().supportedTimeframes).toContain("1M");
    expect(() => new ProviderError("x", { code: "unsupported" })).not.toThrow();
  });

  it("rejects unsupported live timeframes instead of returning a silent no-op", () => {
    const provider = new BinanceProvider({ fetch: vi.fn() as unknown as typeof fetch });
    expect(() => provider.subscribe("BTCUSDT", "45m", vi.fn())).toThrowError(ProviderError);
  });

  it("falls back to polling after exhausting reconnect attempts", async () => {
    vi.useFakeTimers();
    try {
      const sockets: FakeSocket[] = [];
      const fetchMock = vi.fn(async (_input: unknown) => response([row(1000, 10)]));
      const provider = new BinanceProvider({
        fetch: fetchMock as unknown as typeof fetch,
        webSocketFactory: (url) => {
          const socket = new FakeSocket(url);
          sockets.push(socket);
          return socket;
        },
        stallMs: 0,
        reconnectDelayMs: 10,
        maxReconnectDelayMs: 10,
        maxReconnectAttempts: 2,
        pollIntervalMs: 1000,
      });
      const onBar = vi.fn();
      const unsubscribe = provider.subscribe("BTCUSDT", "1m", onBar);

      sockets[0]?.onclose?.({});
      await vi.advanceTimersByTimeAsync(10);
      expect(sockets).toHaveLength(2);
      sockets[1]?.onclose?.({});
      await vi.advanceTimersByTimeAsync(0);

      expect(fetchMock).toHaveBeenCalled();
      unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resolves crypto logos from the base asset", () => {
    const provider = new BinanceProvider({ fetch: vi.fn() as unknown as typeof fetch });
    expect(provider.resolveSymbolIcon({
      ticker: "BTCUSDT",
      baseCurrency: "BTC",
      description: "BTC / USDT",
    })).toBe("https://crypto-icons.ledger.com/BTC.png");
    expect(provider.resolveSymbolIcon({ ticker: "ETHUSDT" })).toBe(
      "https://crypto-icons.ledger.com/ETH.png",
    );
  });
});
