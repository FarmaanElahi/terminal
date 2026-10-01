import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScannerTransport } from "../scanner-transport.js";
import type { ScanRequest, ScanResponse } from "../../../../../server/scanner/types.js";

describe("ScannerTransport Singleton & Lifecycle", () => {
  beforeEach(() => {
    ScannerTransport.resetAll();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    ScannerTransport.resetAll();
  });

  it("returns identical singleton instance for the same market", () => {
    const t1 = ScannerTransport.getInstance("india");
    const t2 = ScannerTransport.getInstance("india");
    expect(t1).toBe(t2);
    expect(t1.market).toBe("india");

    const tUS = ScannerTransport.getInstance("us");
    expect(tUS).not.toBe(t1);
    expect(tUS.market).toBe("us");
  });

  it("preserves transport and cached state across subscriber unmounts", async () => {
    const transport = ScannerTransport.getInstance("india");

    const mockResponse: ScanResponse = {
      total: 2,
      filteredCount: 2,
      durationMs: 4,
      evalDurationMs: 2,
      rows: [
        { symbol: "NSE:RELIANCE", values: [2500, 1.2] },
        { symbol: "NSE:TCS", values: [3400, -0.5] },
      ],
      columns: ["_last", "_chg"],
    };

    // Simulate response received into transport
    // @ts-expect-error accessing private method for test simulation
    transport.handleMessage({
      type: "scan_result",
      ...mockResponse,
    });

    expect(transport.getLatestResponse()).toEqual(mockResponse);

    // Mount Tab 1: subscribe to transport
    const listenerTab1 = vi.fn();
    const unsubTab1 = transport.subscribe(listenerTab1);

    // Wait for microtask queue
    await new Promise((r) => setTimeout(r, 0));
    expect(listenerTab1).toHaveBeenCalledWith(mockResponse);

    // Unmount Tab 1 (user switches to Chart tab)
    unsubTab1();

    // Cache must remain intact in singleton
    expect(transport.getLatestResponse()).toEqual(mockResponse);

    // Mount Tab 2 (user switches back to Screener tab)
    const listenerTab2 = vi.fn();
    const unsubTab2 = transport.subscribe(listenerTab2);

    await new Promise((r) => setTimeout(r, 0));
    expect(listenerTab2).toHaveBeenCalledWith(mockResponse);

    unsubTab2();
  });

  it("sends scan request over WebSocket with correlated id and resolves response", async () => {
    const transport = ScannerTransport.getInstance("india");

    const mockResponse: ScanResponse = {
      total: 1,
      filteredCount: 1,
      durationMs: 5,
      rows: [{ symbol: "NSE:INFY", values: [1500] }],
      columns: ["_last"],
    };

    const mockWs = {
      readyState: 1, // WebSocket.OPEN
      send: vi.fn((msgStr: string) => {
        const parsed = JSON.parse(msgStr);
        queueMicrotask(() => {
          // @ts-expect-error accessing private method for test simulation
          transport.handleMessage({
            type: "scan_result",
            id: parsed.id,
            subId: parsed.subId,
            ...mockResponse,
          });
        });
      }),
      close: vi.fn(),
    };

    // @ts-expect-error mock private ws
    transport.ws = mockWs;

    const req: ScanRequest = {
      market: "india",
      conditions: [],
      liveFilter: false,
    };

    const res = await transport.scan(req, "pane-test");
    expect(res).toEqual(mockResponse);
    expect(mockWs.send).toHaveBeenCalledWith(
      expect.stringContaining('"type":"subscribe"'),
    );
    expect(transport.getLatestResponse("pane-test")).toEqual(mockResponse);
  });

  it("sends unsubscribe message over WebSocket when subscriber unmounts", () => {
    const transport = ScannerTransport.getInstance("india");

    const mockWs = {
      readyState: 1, // WebSocket.OPEN
      send: vi.fn(),
      close: vi.fn(),
    };

    // @ts-expect-error mock private ws
    transport.ws = mockWs;

    const unsub1 = transport.subscribe("pane-1", vi.fn());
    const unsub2 = transport.subscribe("pane-2", vi.fn());

    // Unsubscribing pane-1 sends unsubscribe with subId: "pane-1"
    unsub1();
    expect(mockWs.send).toHaveBeenCalledWith(JSON.stringify({ type: "unsubscribe", subId: "pane-1" }));

    // Unsubscribing pane-2 sends unsubscribe with subId: "pane-2"
    unsub2();
    expect(mockWs.send).toHaveBeenCalledWith(JSON.stringify({ type: "unsubscribe", subId: "pane-2" }));
  });

  it("isolates data updates between multiplexed subIds", () => {
    const transport = ScannerTransport.getInstance("india");

    const cb1 = vi.fn();
    const cb2 = vi.fn();

    transport.subscribe("pane-watchlist", cb1);
    transport.subscribe("pane-screener", cb2);

    const res1: ScanResponse = {
      total: 1,
      filteredCount: 1,
      durationMs: 2,
      rows: [{ symbol: "NSE:RELIANCE", values: [2500] }],
      columns: ["_last"],
    };

    const res2: ScanResponse = {
      total: 1,
      filteredCount: 1,
      durationMs: 2,
      rows: [{ symbol: "NSE:TCS", values: [3400] }],
      columns: ["_last"],
    };

    // @ts-expect-error test simulation
    transport.handleMessage({
      type: "scan_update",
      subId: "pane-watchlist",
      ...res1,
    });

    expect(cb1).toHaveBeenCalledWith(res1);
    expect(cb2).not.toHaveBeenCalled();

    // @ts-expect-error test simulation
    transport.handleMessage({
      type: "scan_update",
      subId: "pane-screener",
      ...res2,
    });

    expect(cb2).toHaveBeenCalledWith(res2);
    expect(cb1).toHaveBeenCalledTimes(1);

    // Verify per-subId cache isolation
    expect(transport.getLatestResponse("pane-watchlist")).toEqual(res1);
    expect(transport.getLatestResponse("pane-screener")).toEqual(res2);
  });

  it("merges updateType: diff into latestResponses cache so tab transitions preserve all rows", () => {
    const transport = ScannerTransport.getInstance("india");

    const initialFull: ScanResponse = {
      total: 2,
      filteredCount: 2,
      durationMs: 4,
      rows: [
        { symbol: "NSE:RELIANCE", values: [2500] },
        { symbol: "NSE:TCS", values: [3400] },
      ],
      columns: ["_last"],
      updateType: "full",
    };

    // 1. Initial full scan received
    // @ts-expect-error test simulation
    transport.handleMessage({
      type: "scan_result",
      subId: "test-pane",
      ...initialFull,
    });

    expect(transport.getLatestResponse("test-pane")).toEqual(initialFull);

    // 2. Differential update arrives: only RELIANCE ticked with new price 2550
    const diffUpdate: ScanResponse = {
      total: 2,
      filteredCount: 2,
      durationMs: 1,
      rows: [{ symbol: "NSE:RELIANCE", values: [2550] }],
      columns: ["_last"],
      updateType: "diff",
    };

    // @ts-expect-error test simulation
    transport.handleMessage({
      type: "scan_update",
      subId: "test-pane",
      ...diffUpdate,
    });

    // 3. Cached response must contain BOTH stocks with RELIANCE's updated price
    const merged = transport.getLatestResponse("test-pane");
    expect(merged?.rows.length).toBe(2);
    expect(merged?.rows.find((r) => r.symbol === "NSE:RELIANCE")?.values[0]).toBe(2550);
    expect(merged?.rows.find((r) => r.symbol === "NSE:TCS")?.values[0]).toBe(3400);
  });
});
