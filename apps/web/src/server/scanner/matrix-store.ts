/**
 * In-memory manager for the contiguous 40.05 MB ArrayBuffer holding all 3,500 stocks.
 * Zero non-null assertions (!).
 */

import {
  BYTES_PER_STOCK,
  MATRIX_TOTAL_BYTES,
  MAX_STOCKS,
} from "./types.js";

export class MatrixStore {
  private readonly matrixBuffer: ArrayBuffer;
  private readonly symbolToIndex = new Map<string, number>();
  private readonly indexToSymbol: string[] = [];
  private nextFreeIndex = 0;

  constructor() {
    this.matrixBuffer = new ArrayBuffer(MATRIX_TOTAL_BYTES);
  }

  get buffer(): ArrayBuffer {
    return this.matrixBuffer;
  }

  get size(): number {
    return this.symbolToIndex.size;
  }

  has(symbol: string): boolean {
    return this.symbolToIndex.has(symbol);
  }

  getIndex(symbol: string): number | undefined {
    return this.symbolToIndex.get(symbol);
  }

  getByteOffset(index: number): number {
    return index * BYTES_PER_STOCK;
  }

  getByteOffsetForSymbol(symbol: string): number | undefined {
    const idx = this.symbolToIndex.get(symbol);
    return idx !== undefined ? this.getByteOffset(idx) : undefined;
  }

  getSymbols(): readonly string[] {
    return this.indexToSymbol.filter(Boolean);
  }

  /**
   * Allocates an index slot for a symbol or returns its existing index.
   */
  allocateOrGetIndex(symbol: string): number {
    const existing = this.symbolToIndex.get(symbol);
    if (existing !== undefined) return existing;

    if (this.nextFreeIndex >= MAX_STOCKS) {
      throw new Error(`MatrixStore full: cannot allocate beyond ${MAX_STOCKS} stocks`);
    }

    const idx = this.nextFreeIndex++;
    this.symbolToIndex.set(symbol, idx);
    this.indexToSymbol[idx] = symbol;
    return idx;
  }

  /**
   * Sets the 12,000-byte block for a symbol directly in the matrix buffer.
   */
  setStockBuffer(symbol: string, stockBuffer: ArrayBuffer): number {
    const idx = this.allocateOrGetIndex(symbol);
    const destOffset = this.getByteOffset(idx);
    const srcU8 = new Uint8Array(stockBuffer, 0, Math.min(stockBuffer.byteLength, BYTES_PER_STOCK));
    const destU8 = new Uint8Array(this.matrixBuffer, destOffset, BYTES_PER_STOCK);
    destU8.set(srcU8);
    return idx;
  }

  /**
   * Extracts a copy of a single stock's 12,000-byte buffer for SQLite backup or export.
   */
  exportStockBuffer(symbol: string): ArrayBuffer | null {
    const offset = this.getByteOffsetForSymbol(symbol);
    if (offset === undefined) return null;
    return this.matrixBuffer.slice(offset, offset + BYTES_PER_STOCK);
  }

  clear(): void {
    this.symbolToIndex.clear();
    this.indexToSymbol.length = 0;
    this.nextFreeIndex = 0;
    new Uint8Array(this.matrixBuffer).fill(0);
  }
}
