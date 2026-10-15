import { beforeEach, describe, expect, it, vi } from "vitest";
import { TerminalDataProvider } from "../terminal-provider.js";

// Mock WebSocket
class MockClientWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSING = 2;
  static CLOSED = 3;

  static instances: MockClientWebSocket[] = [];
  readyState = 0; // CONNECTING
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((err: any) => void) | null = null;

  constructor(public url: string) {
    MockClientWebSocket.instances.push(this);
    setTimeout(() => {
      this.readyState = 1; // OPEN
      this.onopen?.();
    }, 0);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

describe("TerminalDataProvider", () => {
  beforeEach(() => {
    MockClientWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockClientWebSocket);
  });

  it("fetches historical bars over WebSocket", async () => {
    const provider = new TerminalDataProvider({ wsUrl: "ws://test/ws/chart" });

    const barsPromise = provider.getBars("NSE:RELIANCE", "5m");

    // Wait for mock WS open
    await new Promise((r) => setTimeout(r, 10));

    const ws = MockClientWebSocket.instances[0];
    expect(ws).toBeDefined();
    expect(ws?.sent.length).toBe(1);

    const sentMsg = JSON.parse(ws?.sent[0] ?? "{}");
    expect(sentMsg.type).toBe("get_bars");
    expect(sentMsg.ticker).toBe("NSE:RELIANCE");
    expect(sentMsg.timeframe).toBe("5m");

    // Simulate server response
    const mockBars = [
      { time: 1710000000000, open: 2500, high: 2510, low: 2490, close: 2505, volume: 100 },
    ];
    ws?.onmessage?.({
      data: JSON.stringify({
        type: "bars",
        req_id: sentMsg.req_id,
        ticker: "NSE:RELIANCE",
        timeframe: "5m",
        bars: mockBars,
      }),
    });

    const result = await barsPromise;
    expect(result).toEqual(mockBars);
  });

  it("subscribes, receives real-time updates, and unsubscribes cleanly", async () => {
    const provider = new TerminalDataProvider({ wsUrl: "ws://test/ws/chart" });

    const onBar = vi.fn();
    const unsub = provider.subscribe("NSE:RELIANCE", "1m", onBar);

    await new Promise((r) => setTimeout(r, 10));

    const ws = MockClientWebSocket.instances[0];
    expect(ws?.sent.length).toBe(1);
    const subMsg = JSON.parse(ws?.sent[0] ?? "{}");
    expect(subMsg.type).toBe("subscribe");
    expect(subMsg.ticker).toBe("NSE:RELIANCE");

    // Simulate bar update from server
    const bar = { time: 1710000000000, open: 2500, high: 2515, low: 2500, close: 2515, volume: 50 };
    ws?.onmessage?.({
      data: JSON.stringify({
        type: "bar_update",
        ticker: "NSE:RELIANCE",
        timeframe: "1m",
        bar,
      }),
    });

    expect(onBar).toHaveBeenCalledWith(bar);

    // Unsubscribe
    unsub();
    expect(ws?.sent.length).toBe(2);
    const unsubMsg = JSON.parse(ws?.sent[1] ?? "{}");
    expect(unsubMsg.type).toBe("unsubscribe");
    expect(unsubMsg.ticker).toBe("NSE:RELIANCE");
  });

  it("fetches symbols catalog via REST and caches result", async () => {
    const mockSymbols = [
      { ticker: "NSE:RELIANCE", name: "RELIANCE", description: "Reliance", exchange: "NSE", type: "equity" },
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => mockSymbols,
    } as any);

    const provider = new TerminalDataProvider({ apiUrl: "http://test" });
    const symbols1 = await provider.listSymbols();
    const symbols2 = await provider.listSymbols();

    expect(symbols1).toEqual(mockSymbols);
    expect(symbols2).toEqual(mockSymbols);
    // Cached: fetch called only once
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    fetchSpy.mockRestore();
  });

  it("reports symbolInfo capability as true in info()", () => {
    const provider = new TerminalDataProvider({ apiUrl: "http://test" });
    const info = provider.info();
    expect(info.capabilities.symbolInfo).toBe(true);
    expect(info.capabilities.stream).toBe(true);
    expect(info.capabilities.enumerate).toBe(true);
  });

  it("fetches calendar via REST and computes trading windows", async () => {
    const mockCalendar = [
      {
        exchange: "NSE",
        timezone: "Asia/Kolkata",
        isOpen: true,
        session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
        holidays: [],
      },
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => mockCalendar,
    } as any);

    const provider = new TerminalDataProvider({ apiUrl: "http://test" });
    const fromMs = Date.UTC(2026, 2, 9, 0, 0, 0); // Monday
    const toMs = Date.UTC(2026, 2, 10, 23, 59, 59); // Tuesday

    const windows = await provider.getCalendar("NSE:RELIANCE", [fromMs, toMs]);
    expect(windows.length).toBeGreaterThan(0);
    // Check that window start and end match session hours (9:15 to 15:30)
    const [startMs, endMs] = windows[0] ?? [0, 0];
    const durationMins = (endMs - startMs) / 60_000;
    expect(durationMins).toBe(6 * 60 + 15); // 9:15 to 15:30 is 6h 15m = 375m

    fetchSpy.mockRestore();
  });

  it("handles regular vs extended trading sessions and excludes holidays/weekends in getCalendar", async () => {
    const mockCalendar = [
      {
        exchange: "NSE",
        timezone: "Asia/Kolkata",
        isOpen: true,
        session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
        holidays: [{ date: "2026-03-10", description: "Holi" }],
      },
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => mockCalendar,
    } as any);

    const provider = new TerminalDataProvider({ apiUrl: "http://test" });
    // Mon Mar 9 2026 to Wed Mar 11 2026
    const fromMs = new Date("2026-03-09T00:00:00+05:30").getTime();
    const toMs = new Date("2026-03-11T23:59:59+05:30").getTime();

    // 1. Regular session: 09:15 to 15:30 (375 mins)
    const regWindows = await provider.getCalendar("INFY", { from: fromMs, to: toMs, session: "regular" });
    // Mar 9 is trading, Mar 10 is Holi holiday (excluded), Mar 11 is trading -> exactly 2 windows
    expect(regWindows.length).toBe(2);
    const [rStart, rEnd] = regWindows[0] ?? [0, 0];
    expect((rEnd - rStart) / 60_000).toBe(375);

    // 2. Extended session: 09:00 to 15:30 (390 mins)
    const extWindows = await provider.getCalendar("INFY", { from: fromMs, to: toMs, session: "extended" });
    expect(extWindows.length).toBe(2);
    const [eStart, eEnd] = extWindows[0] ?? [0, 0];
    expect((eEnd - eStart) / 60_000).toBe(390);

    // 3. Weekend check: Sat Mar 14 to Sun Mar 15 2026
    const weekendFrom = new Date("2026-03-14T00:00:00+05:30").getTime();
    const weekendTo = new Date("2026-03-15T23:59:59+05:30").getTime();
    const weekendWindows = await provider.getCalendar("INFY", { from: weekendFrom, to: weekendTo });
    expect(weekendWindows.length).toBe(0);

    fetchSpy.mockRestore();
  });

  it("derives symbolInfo dynamically from provider calendar and symbol metadata", async () => {
    const mockCalendar = [
      {
        exchange: "NSE",
        timezone: "Asia/Kolkata",
        isOpen: true,
        session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
        holidays: [],
      },
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => mockCalendar,
    } as any);

    const provider = new TerminalDataProvider({ apiUrl: "http://test" });
    const info = await provider.getSymbolInfo("INFY");

    expect(info).toBeDefined();
    expect(info?.ticker).toBe("INFY");
    expect(info?.session).toBe("0915-1530");
    expect(info?.session_extended).toBe("0900-1530");
    expect(info?.timezone).toBe("Asia/Kolkata");
    expect(info?.pricescale).toBe(100);

    fetchSpy.mockRestore();
  });

  it("resolves symbol icon URLs via /proxy/tv/logo/:slug.svg", async () => {
    const { useSymbolStore } = await import("../../stores/symbol-store.js");
    useSymbolStore.getState().setCatalog({
      exchanges: {},
      symbols: [
        {
          s: "NSE:RELIANCE",
          n: "RELIANCE",
          d: "Reliance Industries",
          type: "stock",
          exch: "NSE",
          logoid: "reliance-industries",
        },
      ],
    });

    const provider = new TerminalDataProvider({ apiUrl: "http://test" });

    // With explicit logoid
    const icon1 = provider.resolveSymbolIcon({
      ticker: "INFY",
      logoid: "infosys",
    });
    expect(icon1).toBe("/proxy/tv/logo/infosys.svg");

    // Without logoid but present in seed catalog (e.g. RELIANCE has logoid in seed catalog)
    const icon2 = provider.resolveSymbolIcon({
      ticker: "RELIANCE",
    });
    // RELIANCE in seed symbols catalog has logoid: "reliance-industries"
    expect(icon2).toBe("/proxy/tv/logo/reliance-industries.svg");

    // Unknown symbol returns undefined (falls back to initials badge)
    const iconUnknown = provider.resolveSymbolIcon({
      ticker: "UNKNOWNXYZ",
    });
    expect(iconUnknown).toBeUndefined();
  });

  it("normalizes duplicate prefixes in resolveTicker", () => {
    const provider = new TerminalDataProvider({ apiUrl: "http://test" });
    // Access private method for testing
    const resolve = (provider as any).resolveTicker.bind(provider);

    expect(resolve("NSE:NSE:INFY")).toBe("NSE:INFY");
    expect(resolve("NSE:INFY")).toBe("NSE:INFY");
    expect(resolve("BSE:BSE:TCS")).toBe("BSE:TCS");
    expect(resolve("INFY")).toBe("NSE:INFY");
  });
});
