/**
 * In-memory manager for contiguous ArrayBuffer holding stock candlestick data.
 * Dynamically resizes as stocks are added to minimize RAM consumption.
 * Zero non-null assertions (!).
 */

import { BYTES_PER_STOCK } from "./types.js";

export class MatrixStore {
  private matrixBuffer: ArrayBuffer;
  private readonly symbolToIndex = new Map<string, number>();
  private readonly indexToSymbol: string[] = [];
  private nextFreeIndex = 0;
  private currentCapacity: number;

  constructor(initialCapacity = 500) {
    this.currentCapacity = Math.max(10, initialCapacity);
    this.matrixBuffer = new ArrayBuffer(this.currentCapacity * BYTES_PER_STOCK);
  }

  get buffer(): ArrayBuffer {
    return this.matrixBuffer;
  }

  get size(): number {
    return this.symbolToIndex.size;
  }

  get capacity(): number {
    return this.currentCapacity;
  }

  get byteLength(): number {
    return this.matrixBuffer.byteLength;
  }

  /**
   * Ensures the buffer has enough capacity to hold at least `neededStocks`.
   * Grows the buffer automatically if needed, preserving all existing data.
   */
  ensureCapacity(neededStocks: number): void {
    if (neededStocks <= this.currentCapacity) return;
    const newCapacity = Math.max(neededStocks + 64, Math.ceil(this.currentCapacity * 1.25));
    const newBuffer = new ArrayBuffer(newCapacity * BYTES_PER_STOCK);
    new Uint8Array(newBuffer).set(new Uint8Array(this.matrixBuffer));
    this.matrixBuffer = newBuffer;
    this.currentCapacity = newCapacity;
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
   * Dynamically resizes buffer if capacity is reached.
   */
  allocateOrGetIndex(symbol: string): number {
    const existing = this.symbolToIndex.get(symbol);
    if (existing !== undefined) return existing;

    this.ensureCapacity(this.nextFreeIndex + 1);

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

  /**
   * Directly hydrates the matrix store from a pre-allocated contiguous snapshot and symbol list.
   * Runs in O(N) memory with zero per-stock buffer allocations or parsing overhead (< 1 ms).
   */
  hydrateFromSnapshot(buffer: ArrayBuffer, symbols: readonly string[]): void {
    this.matrixBuffer = buffer;
    this.currentCapacity = Math.max(symbols.length, Math.floor(buffer.byteLength / BYTES_PER_STOCK));
    this.symbolToIndex.clear();
    this.indexToSymbol.length = 0;
    this.nextFreeIndex = symbols.length;

    for (let i = 0; i < symbols.length; i++) {
      const sym = symbols[i];
      if (sym) {
        this.symbolToIndex.set(sym, i);
        this.indexToSymbol[i] = sym;
      }
    }
  }

  /**
   * Exports a compact snapshot containing the contiguous binary buffer for all active stocks
   * and the ordered symbol array, ready for direct R2 persistence.
   */
  exportSnapshot(): { buffer: ArrayBuffer; symbols: string[] } {
    const activeCount = this.symbolToIndex.size;
    const activeBytes = activeCount * BYTES_PER_STOCK;
    const cleanBuffer = this.matrixBuffer.slice(0, activeBytes);
    return {
      buffer: cleanBuffer,
      symbols: [...this.indexToSymbol.slice(0, activeCount)],
    };
  }

  clear(): void {
    this.symbolToIndex.clear();
    this.indexToSymbol.length = 0;
    this.nextFreeIndex = 0;
    new Uint8Array(this.matrixBuffer).fill(0);
  }
}
