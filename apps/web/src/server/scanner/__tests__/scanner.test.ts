/**
 * Unit tests for Scanner container class.
 * Uses an injected clock so cadence is deterministic without fake timers.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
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
  let clock: number;

  beforeEach(() => {
    clock = 1_000_000;
    matrix = new MatrixStore(10);
    evaluator = new ScanEvaluator();
    mockWs = { send: vi.fn() };

    // Populate matrix with two stocks
    const relBars = encodeBars(createCandles(50, 2500));
    matrix.setStockBuffer("NSE:RELIANCE", relBars);

    const tcsBars = encodeBars(createCandles(50, 3800));
    matrix.setStockBuffer("NSE:TCS", tcsBars);
  });

  function makeScanner(opts: {
    subId: string;
    req: ScanRequest;
    intervalMs?: number;
    filterIntervalMs?: number;
    broadcastIntervalMs?: number;
    getSource?: () => "upstox" | "tradingview";
    deferInitialEvaluation?: boolean;
  }): Scanner {
    return new Scanner({
      subId: opts.subId,
      req: opts.req,
      ws: mockWs as unknown as WebSocket,
      matrix,
      evaluator,
      getCandleVersion: () => 1,
      now: () => clock,
      ...(opts.intervalMs !== undefined ? { intervalMs: opts.intervalMs } : {}),
      ...(opts.filterIntervalMs !== undefined
        ? { filterIntervalMs: opts.filterIntervalMs }
        : {}),
      ...(opts.broadcastIntervalMs !== undefined
        ? { broadcastIntervalMs: opts.broadcastIntervalMs }
        : {}),
      ...(opts.getSource !== undefined ? { getSource: opts.getSource } : {}),
      ...(opts.deferInitialEvaluation === true ? { deferInitialEvaluation: true } : {}),
    });
  }

  function sentAt(index: number): any {
    const call = mockWs.send.mock.calls[index];
    if (!call) throw new Error(`Expected a send at index ${index}`);
    return JSON.parse(call[0] as string);
  }

  function closeView(symbol: string): Float32Array {
    const byteOffset = matrix.getByteOffsetForSymbol(symbol);
    if (byteOffset === undefined) throw new Error(`Missing matrix row for ${symbol}`);
    return new Float32Array(matrix.buffer, byteOffset + OFFSET_CLOSE, 500);
  }

  it("sends an immediate scan_update on start()", async () => {
    const scanner = makeScanner({
      subId: "test-sub-1",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
      },
      intervalMs: 5000,
    });

    await scanner.start();

    expect(mockWs.send).toHaveBeenCalledTimes(1);
    const sent = sentAt(0);
    expect(sent.type).toBe("scan_update");
    expect(sent.subId).toBe("test-sub-1");
    expect(sent.rows.length).toBe(2);

    scanner.dispose();
  });

  it("does not send before the broadcast interval elapses", async () => {
    const scanner = makeScanner({
      subId: "test-sub-not-due",
      req: { conditions: [{ formula: "close > 2000" }] },
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.markDirty("NSE:RELIANCE");
    clock += 1_000;
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    clock += 1_000;
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    scanner.dispose();
  });

  it("does not send when the interval elapses without dirty state", async () => {
    const scanner = makeScanner({
      subId: "test-sub-2",
      req: { conditions: [{ formula: "close > 2000" }] },
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    clock += 5_000;
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.dispose();
  });

  it("re-evaluates when marked dirty and resets the dirty flag", async () => {
    const scanner = makeScanner({
      subId: "test-sub-3",
      req: { conditions: [{ formula: "close > 2000" }] },
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.markDirty();
    clock += 5_000;
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    // No new dirty state: the next flush must not send.
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    scanner.dispose();
  });

  it("force-flushes dirty state without waiting for the interval", async () => {
    const scanner = makeScanner({
      subId: "test-sub-force",
      req: { conditions: [{ formula: "close > 2000" }] },
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.markDirty("NSE:RELIANCE");
    scanner.flush(clock, true);
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    scanner.dispose();
  });

  it("updates request and pushes immediate results on updateRequest()", () => {
    const scanner = makeScanner({
      subId: "test-sub-4",
      req: { conditions: [{ formula: "close > 3000" }] },
    });

    scanner.updateRequest({ conditions: [{ formula: "close > 2000" }] });
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    expect(sentAt(0).rows.length).toBe(2);

    scanner.dispose();
  });

  it("identifies matching WebSocket with belongsTo()", () => {
    const otherWs = { send: vi.fn() };
    const scanner = makeScanner({
      subId: "test-sub-5",
      req: {},
    });

    expect(scanner.belongsTo(mockWs as unknown as WebSocket)).toBe(true);
    expect(scanner.belongsTo(otherWs as unknown as WebSocket)).toBe(false);

    scanner.dispose();
  });

  it("ignores ticks after dispose()", async () => {
    const scanner = makeScanner({
      subId: "test-sub-6",
      req: {},
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.dispose();

    scanner.markDirty();
    clock += 10_000;
    scanner.flush();

    expect(mockWs.send).toHaveBeenCalledTimes(1);
  });

  it("freezes symbol membership when liveFilter is false and only updates column values", async () => {
    const scanner = makeScanner({
      subId: "test-livefilter-off",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
        liveFilter: false,
      },
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    expect(sentAt(0).rows.map((r: any) => r.symbol).sort()).toEqual([
      "NSE:RELIANCE",
      "NSE:TCS",
    ]);

    // Drop RELIANCE below the condition threshold.
    closeView("NSE:RELIANCE")[499] = 1000;

    scanner.markDirty();
    clock += 5_000;
    scanner.flush();

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    const update = sentAt(1);
    // Membership is frozen because liveFilter is false.
    expect(update.rows.map((r: any) => r.symbol).sort()).toEqual([
      "NSE:RELIANCE",
      "NSE:TCS",
    ]);
    const relRow = update.rows.find((r: any) => r.symbol === "NSE:RELIANCE");
    expect(relRow.values[0]).toBe(1000);

    scanner.dispose();
  });

  it("dynamically re-filters symbol membership when liveFilter is true", async () => {
    // Drop RELIANCE to 1000 so only TCS matches initially.
    closeView("NSE:RELIANCE")[499] = 1000;

    const scanner = makeScanner({
      subId: "test-livefilter-on",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
        liveFilter: true,
      },
      intervalMs: 5000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    expect(sentAt(0).rows.map((r: any) => r.symbol)).toEqual(["NSE:TCS"]);

    // Raise RELIANCE back above the threshold.
    closeView("NSE:RELIANCE")[499] = 2500;

    scanner.markDirty();
    clock += 5_000;
    scanner.flush();

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    expect(sentAt(1).rows.map((r: any) => r.symbol).sort()).toEqual([
      "NSE:RELIANCE",
      "NSE:TCS",
    ]);

    scanner.dispose();
  });

  it("sends updateType: diff with only ticked matching symbols", async () => {
    const scanner = makeScanner({
      subId: "test-diff-updates",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
      },
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    const initial = sentAt(0);
    expect(initial.updateType).toBe("full");
    expect(initial.rows.length).toBe(2);

    closeView("NSE:RELIANCE")[499] = 2600;
    scanner.markDirty("NSE:RELIANCE");
    expect(scanner.currentDirtyCount).toBe(1);

    clock += 2_000;
    scanner.flush();

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    const diff = sentAt(1);
    expect(diff.updateType).toBe("diff");
    expect(diff.rows.length).toBe(1);
    expect(diff.rows[0].symbol).toBe("NSE:RELIANCE");
    expect(diff.rows[0].values[0]).toBe(2600);
    expect(scanner.currentDirtyCount).toBe(0);

    // Another interval without ticks must not send.
    clock += 2_000;
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(2);

    scanner.dispose();
  });

  it("ignores ticks for non-matching symbols", async () => {
    const scanner = makeScanner({
      subId: "test-non-matching-ticks",
      req: { conditions: [{ formula: "close > 2000" }] },
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.markDirty("NSE:INFY");
    expect(scanner.currentDirtyCount).toBe(0);

    clock += 2_000;
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(1);

    scanner.dispose();
  });

  it("dispatches a full broadcast with source when fallback occurs", async () => {
    let currentSource: "upstox" | "tradingview" = "upstox";
    const scanner = makeScanner({
      subId: "test-tv-fallback",
      req: { conditions: [{ formula: "close > 2000" }] },
      getSource: () => currentSource,
      broadcastIntervalMs: 2000,
    });

    await scanner.start();
    expect(sentAt(0).source).toBe("upstox");

    // TradingView fallback: source switches and markDirty() is called without a symbol.
    currentSource = "tradingview";
    scanner.markDirty();

    clock += 2_000;
    scanner.flush();

    expect(mockWs.send).toHaveBeenCalledTimes(2);
    const fallbackUpdate = sentAt(1);
    expect(fallbackUpdate.updateType).toBe("full");
    expect(fallbackUpdate.source).toBe("tradingview");
    expect(fallbackUpdate.rows.length).toBe(2);

    scanner.dispose();
  });

  it("defers the initial evaluation when restoring a hibernated socket", async () => {
    const scanner = makeScanner({
      subId: "test-deferred",
      req: { conditions: [{ formula: "close > 2000" }] },
      broadcastIntervalMs: 2000,
      deferInitialEvaluation: true,
    });

    // start() must not evaluate or send: the client keeps its cached view.
    await scanner.start();
    expect(mockWs.send).not.toHaveBeenCalled();

    // The first genuine flush produces a full update, not a diff.
    scanner.markDirty();
    clock += 2_000;
    scanner.flush();
    expect(mockWs.send).toHaveBeenCalledTimes(1);
    expect(sentAt(0).updateType).toBe("full");
    expect(sentAt(0).rows.length).toBe(2);

    scanner.dispose();
  });
});
