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

  it("falls back to HTTP POST when WebSocket is offline", async () => {
    const transport = ScannerTransport.getInstance("india");

    const mockResponse: ScanResponse = {
      total: 1,
      filteredCount: 1,
      durationMs: 5,
      rows: [{ symbol: "NSE:INFY", values: [1500] }],
      columns: ["_last"],
    };

    // Mock global fetch
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
    } as unknown as Response);

    const req: ScanRequest = {
      market: "india",
      conditions: [],
    };

    const res = await transport.scan(req);
    expect(res).toEqual(mockResponse);
    expect(global.fetch).toHaveBeenCalledWith("/api/screener/scan", expect.objectContaining({
      method: "POST",
      body: JSON.stringify(req),
    }));
    expect(transport.getLatestResponse()).toEqual(mockResponse);
  });
});
