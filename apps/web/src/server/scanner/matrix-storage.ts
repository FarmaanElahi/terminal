/**
 * MatrixStorageService — Manages binary snapshot persistence and hydration in Cloudflare R2.
 * Handles contiguous matrix.bin, symbols.json, and instruments.json.
 * Zero non-null assertions (!).
 */

import type { Env } from "../env.js";
import type { MatrixStore } from "./matrix-store.js";
import {
  harvestTvInstruments,
  loadInstrumentsFromR2,
  saveInstrumentsToR2,
} from "./upstox-instrument-mapper.js";

export interface SnapshotHydrationResult {
  readonly loaded: boolean;
  readonly stockCount: number;
  readonly instruments: Record<string, string> | null;
}

export class MatrixStorageService {
  constructor(
    private readonly env: Env,
    private readonly matrix: MatrixStore,
  ) {}

  /**
   * Hydrates the MatrixStore and instrument mappings from R2.
   * Runs in O(N) memory with zero per-stock buffer allocations.
   */
  async loadSnapshotFromR2(market: string): Promise<SnapshotHydrationResult> {
    try {
      if (!this.env.SYMBOLS_BUCKET) {
        return { loaded: false, stockCount: 0, instruments: null };
      }

      const [matrixObj, symbolsObj, instrumentsMapping] = await Promise.all([
        this.env.SYMBOLS_BUCKET.get(`scanner/${market}/matrix.bin`),
        this.env.SYMBOLS_BUCKET.get(`scanner/${market}/symbols.json`),
        loadInstrumentsFromR2(this.env.SYMBOLS_BUCKET, market),
      ]);

      if (!matrixObj || !symbolsObj) {
        return {
          loaded: false,
          stockCount: 0,
          instruments: instrumentsMapping,
        };
      }

      const buffer = await matrixObj.arrayBuffer();
      const symbols = (await symbolsObj.json()) as string[];

      if (buffer.byteLength === 0 || symbols.length === 0) {
        return {
          loaded: false,
          stockCount: 0,
          instruments: instrumentsMapping,
        };
      }

      this.matrix.hydrateFromSnapshot(buffer, symbols);
      console.log(
        `[MatrixStorage] Hydrated ${symbols.length} stocks from R2 (${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB)`,
      );

      return {
        loaded: true,
        stockCount: symbols.length,
        instruments: instrumentsMapping,
      };
    } catch (err) {
      console.warn(`[MatrixStorage] Failed to hydrate from R2:`, err);
      return { loaded: false, stockCount: 0, instruments: null };
    }
  }

  /**
   * Exports and writes the compact binary matrix snapshot and symbols array to R2.
   */
  async saveSnapshotToR2(market: string): Promise<{ ok: boolean; stockCount: number }> {
    try {
      if (!this.env.SYMBOLS_BUCKET) return { ok: false, stockCount: 0 };
      const snapshot = this.matrix.exportSnapshot();
      if (snapshot.symbols.length === 0) return { ok: false, stockCount: 0 };

      await Promise.all([
        this.env.SYMBOLS_BUCKET.put(`scanner/${market}/matrix.bin`, snapshot.buffer, {
          customMetadata: {
            stockCount: String(snapshot.symbols.length),
            updatedAt: String(Date.now()),
          },
        }),
        this.env.SYMBOLS_BUCKET.put(
          `scanner/${market}/symbols.json`,
          JSON.stringify(snapshot.symbols),
        ),
      ]);

      console.log(
        `[MatrixStorage] Saved ${snapshot.symbols.length} stocks snapshot to R2 for market:${market}`,
      );
      return { ok: true, stockCount: snapshot.symbols.length };
    } catch (err) {
      console.error(`[MatrixStorage] Failed to save snapshot to R2:`, err);
      return { ok: false, stockCount: 0 };
    }
  }

  /**
   * Discovers and saves Upstox instruments to R2 for the target market.
   */
  async syncInstruments(market: string): Promise<Record<string, string>> {
    const instruments = await harvestTvInstruments(market);
    if (this.env.SYMBOLS_BUCKET) {
      await saveInstrumentsToR2(this.env.SYMBOLS_BUCKET, market, instruments);
    }
    return instruments;
  }
}
