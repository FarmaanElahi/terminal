/**
 * Unit tests for Scanner container class.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scanner } from "../scanner.js";
import { MatrixStore } from "../matrix-store.js";
import { ScanEvaluator } from "../scan-evaluator.js";
import { encodeBars } from "../candle-packer.js";
import type { CompactBarInput, ScanRequest } from "../types.js";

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
});
