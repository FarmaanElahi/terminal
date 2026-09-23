import { describe, expect, it } from "vitest";
import { decodeBars, encodeBars } from "../candle-packer.js";
import { MatrixStore } from "../matrix-store.js";
import { BYTES_PER_STOCK, type CompactBarInput } from "../types.js";

describe("matrix-store", () => {
  it("allocates indices and manages symbol buffers in memory", () => {
    const store = new MatrixStore();

    expect(store.size).toBe(0);
    const idx0 = store.allocateOrGetIndex("NSE:RELIANCE");
    const idx1 = store.allocateOrGetIndex("NSE:TCS");

    expect(idx0).toBe(0);
    expect(idx1).toBe(1);
    expect(store.size).toBe(2);
    expect(store.getIndex("NSE:RELIANCE")).toBe(0);
    expect(store.getIndex("NSE:TCS")).toBe(1);

    // Re-allocation returns existing index
    expect(store.allocateOrGetIndex("NSE:RELIANCE")).toBe(0);
  });

  it("sets and exports stock buffer from contiguous matrix", () => {
    const store = new MatrixStore();
    const mockCandles: CompactBarInput[] = [
      { t: 100, o: 50, h: 55, l: 45, c: 52, v: 1000 },
    ];
    const buffer = encodeBars(mockCandles);

    store.setStockBuffer("NSE:INFY", buffer);
    expect(store.has("NSE:INFY")).toBe(true);

    const exported = store.exportStockBuffer("NSE:INFY");
    expect(exported).not.toBeNull();
    expect(exported?.byteLength).toBe(BYTES_PER_STOCK);

    const offset = store.getByteOffsetForSymbol("NSE:INFY");
    expect(offset).toBe(0);
  });

  it("lists stored symbols", () => {
    const store = new MatrixStore();
    store.allocateOrGetIndex("SYM1");
    store.allocateOrGetIndex("SYM2");

    expect(store.getSymbols()).toEqual(["SYM1", "SYM2"]);
  });

  it("dynamically resizes buffer when exceeding initial capacity", () => {
    const store = new MatrixStore(10);
    expect(store.capacity).toBe(10);
    expect(store.byteLength).toBe(10 * BYTES_PER_STOCK);

    const mockCandles: CompactBarInput[] = [
      { t: 100, o: 50, h: 55, l: 45, c: 52, v: 1000 },
    ];
    const initialBuffer = encodeBars(mockCandles);
    store.setStockBuffer("SYM0", initialBuffer);

    // Fill up to 25 symbols (exceeding initial 10)
    for (let i = 1; i < 25; i++) {
      store.allocateOrGetIndex(`SYM${i}`);
    }

    expect(store.size).toBe(25);
    expect(store.capacity).toBeGreaterThanOrEqual(25);
    expect(store.byteLength).toBe(store.capacity * BYTES_PER_STOCK);

    // Verify SYM0's data is intact after buffer reallocation
    const exported0 = store.exportStockBuffer("SYM0");
    expect(exported0).not.toBeNull();
    const candles = decodeBars(exported0 as ArrayBuffer);
    expect(candles.length).toBe(1);
    expect(candles[0]?.t).toBe(100);
    expect(candles[0]?.c).toBe(52);
  });

  it("ensureCapacity expands capacity proactively", () => {
    const store = new MatrixStore(50);
    expect(store.capacity).toBe(50);

    store.ensureCapacity(3000);
    expect(store.capacity).toBeGreaterThanOrEqual(3000);
    expect(store.byteLength).toBe(store.capacity * BYTES_PER_STOCK);

    // ensureCapacity with smaller or equal number does nothing
    const currentCap = store.capacity;
    store.ensureCapacity(100);
    expect(store.capacity).toBe(currentCap);
  });

  it("exports snapshot and hydrates directly into another MatrixStore", () => {
    const sourceStore = new MatrixStore(20);
    const mockCandles: CompactBarInput[] = [
      { t: 1700000000, o: 100, h: 105, l: 95, c: 102, v: 5000 },
    ];
    const buf = encodeBars(mockCandles);

    sourceStore.setStockBuffer("SYM_A", buf);
    sourceStore.setStockBuffer("SYM_B", buf);
    expect(sourceStore.size).toBe(2);

    const snapshot = sourceStore.exportSnapshot();
    expect(snapshot.symbols).toEqual(["SYM_A", "SYM_B"]);
    expect(snapshot.buffer.byteLength).toBe(2 * BYTES_PER_STOCK);

    const targetStore = new MatrixStore();
    targetStore.hydrateFromSnapshot(snapshot.buffer, snapshot.symbols);

    expect(targetStore.size).toBe(2);
    expect(targetStore.has("SYM_A")).toBe(true);
    expect(targetStore.has("SYM_B")).toBe(true);
    expect(targetStore.getIndex("SYM_A")).toBe(0);
    expect(targetStore.getIndex("SYM_B")).toBe(1);

    const exportedA = targetStore.exportStockBuffer("SYM_A");
    expect(exportedA).not.toBeNull();
    const decoded = decodeBars(exportedA as ArrayBuffer);
    expect(decoded.length).toBe(1);
    expect(decoded[0]?.c).toBe(102);
  });

  it("rolls all stocks forward and tracks latest bar date", () => {
    const store = new MatrixStore();
    const candles: CompactBarInput[] = [];
    // 2026-09-22 09:15 IST = 1790048700
    const sep22Ts = 1790048700;

    for (let i = 0; i < 500; i++) {
      candles.push({
        t: sep22Ts - (499 - i) * 86400,
        o: 100 + i,
        h: 105 + i,
        l: 95 + i,
        c: 102 + i,
        v: 1000,
      });
    }

    const buffer = encodeBars(candles);
    store.setStockBuffer("NSE:RELIANCE", buffer);
    store.setStockBuffer("NSE:TCS", buffer);

    expect(store.getLatestBarDate("india")).toBe("2026-09-22");

    // Roll for Sep 23 session (2026-09-23 09:15 IST = 1790135100)
    const sep23Ts = 1790135100;
    store.rollAllStocks(sep23Ts);

    expect(store.getLatestBarDate("india")).toBe("2026-09-23");

    // Verify Reliance bar 498 holds Sep 22's close (102 + 499 = 601)
    const relBuf = store.exportStockBuffer("NSE:RELIANCE");
    expect(relBuf).not.toBeNull();
    const relBars = decodeBars(relBuf as ArrayBuffer);
    expect(relBars.length).toBe(500);

    const prevBar = relBars[498];
    expect(prevBar?.t).toBe(sep22Ts);
    expect(prevBar?.c).toBeCloseTo(601);

    const todayBar = relBars[499];
    expect(todayBar?.t).toBe(sep23Ts);
    expect(todayBar?.c).toBeCloseTo(601);
    expect(todayBar?.v).toBe(0);
  });
});


