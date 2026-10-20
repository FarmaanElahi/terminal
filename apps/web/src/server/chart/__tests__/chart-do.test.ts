import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChartDO } from "../ChartDO.js";
import type { Env } from "../../env.js";
import type {
  ExchangeCalendarInfo,
  IUpstreamDataProvider,
  OHLCV,
  ParsedSymbol,
  SymbolDescriptor,
  UpstreamTick,
} from "../providers/types.js";

// Mock WebSocket
class MockWebSocket {
  readyState = 1; // OPEN
  sent: string[] = [];

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3; // CLOSED
  }
}

describe("ChartDO", () => {
  let mockState: any;
  let mockEnv: Env;
  let chartDO: ChartDO;
  let mockProvider: IUpstreamDataProvider;
  let onUpstreamTickCallback: ((tick: UpstreamTick) => void) | null = null;
  const mockUnsub = vi.fn();

  beforeEach(() => {
    onUpstreamTickCallback = null;
    mockUnsub.mockClear();

    mockState = {
      storage: {
        get: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
      },
      acceptWebSocket: vi.fn(),
      blockConcurrencyWhile: vi.fn(async (fn: () => Promise<any>) => fn()),
    };

    mockEnv = {} as Env;

    mockProvider = {
      id: "mock_provider",
      supportedExchanges: ["NSE", "BSE"],
      supports: (sym: ParsedSymbol) => sym.exchange === "NSE" || sym.exchange === "BSE",
      listSymbols: vi.fn().mockResolvedValue([
        {
          ticker: "NSE:RELIANCE",
          name: "RELIANCE",
          description: "Reliance Ind",
          exchange: "NSE",
          type: "equity",
        },
      ]),
      getCalendar: vi.fn().mockResolvedValue([
        {
          exchange: "NSE",
          timezone: "Asia/Kolkata",
          isOpen: true,
          session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
          holidays: [],
        },
      ]),
      getBars: vi.fn().mockResolvedValue([
        { time: 1710000000000, open: 2500, high: 2510, low: 2490, close: 2505, volume: 100 },
      ]),
      subscribe: vi.fn((_sym: ParsedSymbol, onTick: (tick: UpstreamTick) => void) => {
        onUpstreamTickCallback = onTick;
        return mockUnsub;
      }),
      dispose: vi.fn(),
    };

    chartDO = new ChartDO(mockState, mockEnv);
    // Register mock provider into ChartDO's internal registry for clean testing
    (chartDO as any).registry.register(mockProvider);
  });

  it("returns symbols via getSymbols RPC", async () => {
    const symbols = await chartDO.getSymbols();
    expect(symbols.length).toBeGreaterThan(0);
    expect(symbols.some((s) => s.ticker === "NSE:RELIANCE")).toBe(true);
  });

  it("returns calendar info via getCalendar RPC", async () => {
    const calendars = await chartDO.getCalendar();
    expect(calendars.length).toBeGreaterThan(0);
    expect(calendars.some((c) => c.exchange === "NSE")).toBe(true);
  });

  it("returns bars via getBars RPC directly", async () => {
    const bars = await chartDO.getBars("NSE:RELIANCE", "15m", { limit: 100 });
    expect(mockProvider.getBars).toHaveBeenCalled();
    expect(bars.length).toBe(1);
    expect(bars[0]?.close).toBe(2505);
  });

  it("handles get_bars over WebSocket", async () => {
    const ws = new MockWebSocket() as any;
    const msg = JSON.stringify({
      type: "get_bars",
      req_id: "req_123",
      ticker: "NSE:RELIANCE",
      timeframe: "1m",
    });

    await chartDO.webSocketMessage(ws, msg);

    expect(mockProvider.getBars).toHaveBeenCalled();
    expect(ws.sent.length).toBe(1);
    const parsed = JSON.parse(ws.sent[0]);
    expect(parsed.type).toBe("bars");
    expect(parsed.req_id).toBe("req_123");
    expect(parsed.bars.length).toBe(1);
  });

  it("handles subscribe, multiplexes upstream, and fans out forming bars on ticks", async () => {
    const ws1 = new MockWebSocket() as any;
    const ws2 = new MockWebSocket() as any;

    // Client 1 subscribes to 1m
    await chartDO.webSocketMessage(
      ws1,
      JSON.stringify({
        type: "subscribe",
        ticker: "NSE:RELIANCE",
        timeframe: "1m",
      }),
    );

    // Provider should be subscribed upstream
    expect(mockProvider.subscribe).toHaveBeenCalledTimes(1);

    // Client 2 subscribes to 1m
    await chartDO.webSocketMessage(
      ws2,
      JSON.stringify({
        type: "subscribe",
        ticker: "NSE:RELIANCE",
        timeframe: "1m",
      }),
    );

    // Provider should NOT be subscribed again (ref-counted)
    expect(mockProvider.subscribe).toHaveBeenCalledTimes(1);

    // Simulate incoming tick from upstream
    expect(onUpstreamTickCallback).not.toBeNull();
    onUpstreamTickCallback!({
      symbol: "NSE:RELIANCE",
      price: 2510,
      time: 1710000010000,
      volume: 25,
    });

    // Both clients should receive the bar_update
    expect(ws1.sent.length).toBe(1);
    expect(ws2.sent.length).toBe(1);

    const update1 = JSON.parse(ws1.sent[0]);
    expect(update1.type).toBe("bar_update");
    expect(update1.bar.close).toBe(2510);

    const update2 = JSON.parse(ws2.sent[0]);
    expect(update2.type).toBe("bar_update");
    expect(update2.bar.close).toBe(2510);

    // Unsubscribe client 1
    await chartDO.webSocketMessage(
      ws1,
      JSON.stringify({
        type: "unsubscribe",
        ticker: "NSE:RELIANCE",
        timeframe: "1m",
      }),
    );
    expect(mockUnsub).not.toHaveBeenCalled(); // client 2 still listening

    // Disconnect client 2
    await chartDO.webSocketClose(ws2);
    // All subscribers gone: upstream subscription torn down
    expect(mockUnsub).toHaveBeenCalledTimes(1);
  });

  it("releases upstream providers when the last client disconnects", async () => {
    const ws = new MockWebSocket() as any;

    await chartDO.webSocketMessage(
      ws,
      JSON.stringify({
        type: "subscribe",
        ticker: "NSE:RELIANCE",
        timeframe: "1m",
      }),
    );
    expect(mockProvider.subscribe).toHaveBeenCalledTimes(1);
    expect(mockProvider.dispose).not.toHaveBeenCalled();

    await chartDO.webSocketClose(ws);

    // No subscribers left: upstream unsubscribed and the provider feed released
    // so the Durable Object can hibernate.
    expect(mockUnsub).toHaveBeenCalledTimes(1);
    expect(mockProvider.dispose).toHaveBeenCalledTimes(1);
  });

  it("processes simulated ticks via simulateTick and updates forming candle", async () => {
    const ws = new MockWebSocket();
    await chartDO.webSocketMessage(
      ws as any,
      JSON.stringify({
        type: "subscribe",
        ticker: "NSE:RELIANCE",
        timeframe: "1m",
      }),
    );

    const bar = await chartDO.simulateTick("NSE:RELIANCE", 2525.5, 50);
    expect(bar.close).toBe(2525.5);

    // Verify WebSocket subscriber received bar_update
    expect(ws.sent.length).toBeGreaterThan(0);
    const lastMsg = JSON.parse(ws.sent[ws.sent.length - 1] ?? "{}");
    expect(lastMsg.type).toBe("bar_update");
    expect(lastMsg.bar.close).toBe(2525.5);
  });
});
