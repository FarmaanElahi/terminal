/**
 * Unit tests for Scanner container class.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scanner } from "../scanner.js";
import { MatrixStore } from "../matrix-store.js";
import { ScanEvaluator } from "../scan-evaluator.js";
import { encodeBars } from "../candle-packer.js";
import { OFFSET_CLOSE, type CompactBarInput, type ScanRequest } from "../types.js";

function createCandles(count: number, basePrice = 100): CompactBarInput[] {
  const bars: CompactBarInput[] = [];
  const baseTs = 1711956000;
  for (let i = 0; i < count; i++) {
    bars.push({
      t: baseTs + i * 86400,
      o: basePrice + i,
      h: basePrice + i + 5,
      l: basePrice + i - 2,
      c: basePrice + i + 3,
      v: 1000 * (i + 1),
    });
  }
  return bars;
}

describe("Scanner Container", () => {
  let matrix: MatrixStore;
  let evaluator: ScanEvaluator;
  let mockWs: { send: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.useFakeTimers();
    matrix = new MatrixStore(10);
    evaluator = new ScanEvaluator();
    mockWs = { send: vi.fn() };

    // Populate matrix with two stocks
    const relBars = encodeBars(createCandles(50, 2500));
    matrix.setStockBuffer("NSE:RELIANCE", relBars);

    const tcsBars = encodeBars(createCandles(50, 3800));
    matrix.setStockBuffer("NSE:TCS", tcsBars);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends immediate scan_update on start() and arms backpressure interval", async () => {
    const req: ScanRequest = {
      conditions: [{ formula: "close > 2000" }],
      columns: [{ id: "c", formula: "close" }],
    };

    const scanner = new Scanner({
      subId: "test-sub-1",
      req,
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      intervalMs: 5000,
    });

    await scanner.start();

    expect(mockWs.send).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(mockWs.send.mock.calls[0]![0] as string);
    expect(sent.type).toBe("scan_update");
    expect(sent.subId).toBe("test-sub-1");
    expect(sent.rows.length).toBe(2);

    scanner.dispose();
  });

  it("does not re-evaluate on tick() if not dirty", async () => {
    const req: ScanRequest = {
      conditions: [{ formula: "close > 2000" }],
    };

    const scanner = new Scanner({
      subId: "test-sub-2",
      req,
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    // Fast-forward 5 seconds without markDirty()
    vi.advanceTimersByTime(5000);
    expect(mockWs.send).toHaveBeenCalledTimes(1); // Still 1, skipped

    scanner.dispose();
  });

  it("re-evaluates on tick() when marked dirty and resets dirty flag", async () => {
    const req: ScanRequest = {
      conditions: [{ formula: "close > 2000" }],
    };

    const scanner = new Scanner({
      subId: "test-sub-3",
      req,
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    // Mark dirty
    scanner.markDirty();

    // Advance interval
    vi.advanceTimersByTime(5000);
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    // Next interval without markDirty should NOT evaluate
    vi.advanceTimersByTime(5000);
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    scanner.dispose();
  });

  it("updates request and pushes immediate results on updateRequest()", () => {
    const req1: ScanRequest = {
      conditions: [{ formula: "close > 3000" }],
    };

    const scanner = new Scanner({
      subId: "test-sub-4",
      req: req1,
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
    });

    const req2: ScanRequest = {
      conditions: [{ formula: "close > 2000" }],
    };

    scanner.updateRequest(req2);
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(mockWs.send.mock.calls[0]![0] as string);
    expect(sent.rows.length).toBe(2);

    scanner.dispose();
  });

  it("identifies matching WebSocket with belongsTo()", () => {
    const otherWs = { send: vi.fn() };
    const scanner = new Scanner({
      subId: "test-sub-5",
      req: {},
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
    });

    expect(scanner.belongsTo(mockWs as unknown as WebSocket)).toBe(true);
    expect(scanner.belongsTo(otherWs as unknown as WebSocket)).toBe(false);

    scanner.dispose();
  });

  it("cleans up timers and ignores ticks after dispose()", async () => {
    const scanner = new Scanner({
      subId: "test-sub-6",
      req: {},
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.dispose();

    scanner.markDirty();
    vi.advanceTimersByTime(10000);

    // No further sends after dispose
    expect(mockWs.send).toHaveBeenCalledTimes(1);
  });

  it("freezes symbol membership when liveFilter is false and only updates column values", async () => {
    // Condition: close > 2000. Initially, RELIANCE (2500) and TCS (3500) match.
    const scanner = new Scanner({
      subId: "test-livefilter-off",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
        liveFilter: false,
      },
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    const initial = JSON.parse(mockWs.send.mock.calls[0]![0] as string);
    expect(initial.rows.map((r: any) => r.symbol).sort()).toEqual(["NSE:RELIANCE", "NSE:TCS"]);

    // Update matrix: drop RELIANCE price to 1000 (no longer satisfies close > 2000)
    const relOffset = matrix.getByteOffsetForSymbol("NSE:RELIANCE")!;
    const relClose = new Float32Array(matrix.buffer, relOffset + OFFSET_CLOSE, 500);
    relClose[499] = 1000;

    scanner.markDirty();
    vi.advanceTimersByTime(5000);

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    const update = JSON.parse(mockWs.send.mock.calls[1]![0] as string);
    // RELIANCE is STILL in the rows because liveFilter is false (membership frozen)
    expect(update.rows.map((r: any) => r.symbol).sort()).toEqual(["NSE:RELIANCE", "NSE:TCS"]);
    // But RELIANCE's close value updated to 1000!
    const relRow = update.rows.find((r: any) => r.symbol === "NSE:RELIANCE");
    expect(relRow.values[0]).toBe(1000);

    scanner.dispose();
  });

  it("dynamically re-filters symbol membership when liveFilter is true", async () => {
    // Drop RELIANCE to 1000 so only TCS (3800) matches initially
    const relOffset = matrix.getByteOffsetForSymbol("NSE:RELIANCE")!;
    const relClose = new Float32Array(matrix.buffer, relOffset + OFFSET_CLOSE, 500);
    relClose[499] = 1000;

    const scanner = new Scanner({
      subId: "test-livefilter-on",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
        liveFilter: true,
      },
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    const initial = JSON.parse(mockWs.send.mock.calls[0]![0] as string);
    // Only TCS (3800) matches since RELIANCE is currently 1000
    expect(initial.rows.map((r: any) => r.symbol)).toEqual(["NSE:TCS"]);

    // Now raise RELIANCE back to 2500 (satisfies close > 2000 again)
    relClose[499] = 2500;

    scanner.markDirty();
    vi.advanceTimersByTime(5000);

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    const update = JSON.parse(mockWs.send.mock.calls[1]![0] as string);
    // RELIANCE is dynamically re-admitted because liveFilter is true!
    expect(update.rows.map((r: any) => r.symbol).sort()).toEqual(["NSE:RELIANCE", "NSE:TCS"]);

    scanner.dispose();
  });

  it("sends updateType: diff with only ticked matching symbols on periodic broadcast", async () => {
    const scanner = new Scanner({
      subId: "test-diff-updates",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
      },
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    const initial = JSON.parse(mockWs.send.mock.calls[0]![0] as string);
    expect(initial.updateType).toBe("full");
    expect(initial.rows.length).toBe(2);

    // Only RELIANCE ticks
    const relOffset = matrix.getByteOffsetForSymbol("NSE:RELIANCE")!;
    const relClose = new Float32Array(matrix.buffer, relOffset + OFFSET_CLOSE, 500);
    relClose[499] = 2600;

    scanner.markDirty("NSE:RELIANCE");
    expect(scanner.currentDirtyCount).toBe(1);

    // Advance 2 seconds
    vi.advanceTimersByTime(2000);

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    const diff = JSON.parse(mockWs.send.mock.calls[1]![0] as string);
    expect(diff.updateType).toBe("diff");
    // Only RELIANCE was computed and sent!
    expect(diff.rows.length).toBe(1);
    expect(diff.rows[0].symbol).toBe("NSE:RELIANCE");
    expect(diff.rows[0].values[0]).toBe(2600);
    expect(scanner.currentDirtyCount).toBe(0);

    // Fast-forward another 2 seconds without any ticks: NO send should occur
    vi.advanceTimersByTime(2000);
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    scanner.dispose();
  });

  it("ignores ticks for non-matching symbols in broadcast cycle", async () => {
    const scanner = new Scanner({
      subId: "test-non-matching-ticks",
      req: {
        conditions: [{ formula: "close > 2000" }],
      },
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    // Tick arrives for a symbol not in the matching set
    scanner.markDirty("NSE:INFY");
    expect(scanner.currentDirtyCount).toBe(0);

    vi.advanceTimersByTime(2000);
    // Broadcast skipped because no matching symbols were dirty
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.dispose();
  });

  it("dispatches full broadcast with source when fallback occurs", async () => {
    let currentSource: "upstox" | "tradingview" = "upstox";
    const scanner = new Scanner({
      subId: "test-tv-fallback",
      req: {
        conditions: [{ formula: "close > 2000" }],
      },
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      getSource: () => currentSource,
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    const initial = JSON.parse(mockWs.send.mock.calls[0]![0] as string);
    expect(initial.source).toBe("upstox");

    // TradingView fallback: source switches and markDirty() called without sym
    currentSource = "tradingview";
    scanner.markDirty();

    vi.advanceTimersByTime(2000);

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    const fallbackUpdate = JSON.parse(mockWs.send.mock.calls[1]![0] as string);
    expect(fallbackUpdate.updateType).toBe("full");
    expect(fallbackUpdate.source).toBe("tradingview");
    expect(fallbackUpdate.rows.length).toBe(2);

    scanner.dispose();
  });
});
