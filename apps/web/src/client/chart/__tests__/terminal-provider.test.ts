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
});
