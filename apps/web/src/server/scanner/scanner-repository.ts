/**
 * SQLite persistence layer for ScannerDO using ctx.storage.sql.
 * Zero non-null assertions (!).
 */

import type { MatrixStore } from "./matrix-store.js";
import type { StockCandleRow } from "./types.js";

export class ScannerRepository {
  constructor(private readonly sql: DurableObjectStorage["sql"]) {}

  /**
   * Initializes the stock_candles table and index if not already present.
   */
  initSchema(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS stock_candles (
        symbol TEXT PRIMARY KEY,
        stock_index INTEGER UNIQUE,
        name TEXT,
        exchange TEXT,
        sector TEXT,
        updated_at INTEGER,
        bars BLOB
      );
      CREATE INDEX IF NOT EXISTS idx_stock_index ON stock_candles(stock_index);
    `);
  }

  /**
   * Reads all stocks from SQLite and hydrates MatrixStore in memory.
   * Returns total count of hydrated stocks.
   */
  hydrateMatrix(store: MatrixStore): number {
    const cursor = this.sql.exec(`
      SELECT symbol, stock_index, bars 
      FROM stock_candles 
      ORDER BY stock_index ASC
    `);

    let count = 0;
    for (const row of cursor) {
      const symbol = typeof row.symbol === "string" ? row.symbol : "";
      const rawBlob = row.bars as ArrayBuffer;
      if (symbol && rawBlob && rawBlob.byteLength > 0) {
        store.setStockBuffer(symbol, rawBlob);
        count++;
      }
    }
    return count;
  }

  /**
   * Saves or replaces a single stock candle buffer in SQLite.
   */
  saveStock(
    symbol: string,
    stockIndex: number,
    bars: ArrayBuffer,
    name = "",
    exchange = "",
    sector = "",
  ): void {
    const now = Date.now();
    this.sql.exec(
      `
      INSERT OR REPLACE INTO stock_candles (symbol, stock_index, name, exchange, sector, updated_at, bars)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      symbol,
      stockIndex,
      name,
      exchange,
      sector,
      now,
      bars,
    );
  }

  /**
   * Saves a batch of stock candle buffers in a single SQLite transaction.
   */
  saveBatch(
    stocks: ReadonlyArray<{
      symbol: string;
      stockIndex: number;
      bars: ArrayBuffer;
      name?: string;
      exchange?: string;
      sector?: string;
    }>,
  ): void {
    if (stocks.length === 0) return;
    const now = Date.now();

    for (const s of stocks) {
      this.sql.exec(
        `
        INSERT OR REPLACE INTO stock_candles (symbol, stock_index, name, exchange, sector, updated_at, bars)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
        s.symbol,
        s.stockIndex,
        s.name ?? "",
        s.exchange ?? "",
        s.sector ?? "",
        now,
        s.bars,
      );
    }
  }

  /**
   * Gets total number of persisted stocks in SQLite.
   */
  getCount(): number {
    const cursor = this.sql.exec("SELECT COUNT(*) AS c FROM stock_candles");
    for (const row of cursor) {
      return typeof row.c === "number" ? row.c : 0;
    }
    return 0;
  }

  /**
   * Retrieves single stock row by symbol.
   */
  getStock(symbol: string): StockCandleRow | null {
    const cursor = this.sql.exec(
      `
      SELECT symbol, stock_index, name, exchange, sector, updated_at, bars 
      FROM stock_candles 
      WHERE symbol = ?
    `,
      symbol,
    );

    for (const row of cursor) {
      return {
        symbol: String(row.symbol),
        stockIndex: Number(row.stock_index),
        name: String(row.name ?? ""),
        exchange: String(row.exchange ?? ""),
        sector: String(row.sector ?? ""),
        updatedAt: Number(row.updated_at ?? 0),
        bars: row.bars as ArrayBuffer,
      };
    }
    return null;
  }

  /**
   * Retrieves all symbol names currently stored in SQLite.
   */
  getAllSymbols(): string[] {
    const cursor = this.sql.exec("SELECT symbol FROM stock_candles");
    const symbols: string[] = [];
    for (const row of cursor) {
      if (typeof row.symbol === "string" && row.symbol.length > 0) {
        symbols.push(row.symbol);
      }
    }
    return symbols;
  }

  /**
   * Deletes a list of symbols from SQLite (e.g. delisted or suspended tickers).
   * Returns count of deleted stocks.
   */
  deleteStocks(symbols: ReadonlyArray<string>): number {
    if (symbols.length === 0) return 0;
    let deleted = 0;
    for (const sym of symbols) {
      if (!sym) continue;
      this.sql.exec("DELETE FROM stock_candles WHERE symbol = ?", sym);
      deleted++;
    }
    return deleted;
  }
}
