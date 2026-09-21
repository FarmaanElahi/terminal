import { describe, expect, it } from "vitest";
import { encodeBars } from "../candle-packer.js";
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
});
