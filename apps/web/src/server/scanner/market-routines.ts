/**
 * MarketScheduleService — Encapsulates scheduled premarket and postmarket routines:
 * - 08:00 AM IST Premarket: holiday check, 500-day matrix date roll, and baseline R2 snapshot.
 * - Postmarket EOD: live feed teardown, R2 symbol sync, uncapped TradingView re-bootstrap, and delisting prune.
 * Zero non-null assertions (!).
 */

import type { Env } from "../env.js";
import type { BootstrapQueue, BootstrapStats } from "./bootstrap-queue.js";
import { getIsoWeekKey, getMonthKey } from "./candle-aggregator.js";
import { isTradingDay } from "./market-holiday-client.js";
import type { MatrixStorageService } from "./matrix-storage.js";
import type { MatrixStore } from "./matrix-store.js";
import type { SnapshotCache } from "./snapshot-cache.js";
import { syncSymbolsToR2 } from "./sync-symbols.js";

export interface MarketScheduleOptions {
  matrix: MatrixStore;
  storage: DurableObjectStorage;
  storageService: MatrixStorageService;
  snapshotCache: SnapshotCache;
  bootstrapQueue: BootstrapQueue;
  env: Env;
  onTeardownLive: () => void;
  onResetTelemetry: () => void;
}

export class MarketScheduleService {
  constructor(private readonly opts: MarketScheduleOptions) {}

  /**
   * Premarket 08:00 AM IST processing:
   * 1. Checks if today is an active trading session using Upstox Market Holidays API.
   * 2. If it is a holiday/weekend with no trading session, safely skips.
   * 3. If it is an active trading day:
   *    - Rolls daily ring buffer forward (bar 499 -> 498).
   *    - Checks if new ISO week has started; if so, rolls weekly ring buffer (bar 199 -> 198).
   *    - Checks if new calendar month has started; if so, rolls monthly ring buffer (bar 99 -> 98).
   *    - Updates lastRolledDate, lastRolledWeek, and lastRolledMonth in DO storage.
   *    - Bumps version, saves baseline snapshot to R2.
   */
  async runPremarketRoutine(
    market: string,
    dateStr?: string,
  ): Promise<{ ok: boolean; rolled: boolean; reason?: string }> {
    const tz = market === "india" ? "Asia/Kolkata" : "America/New_York";
    const targetDateStr = dateStr ?? new Date().toLocaleDateString("en-CA", { timeZone: tz });

    console.log(`[MarketScheduleService] Running premarket routine for market:${market} (${targetDateStr})...`);

    // 1. Check if target date is an active trading day for this market
    const tradingDay = await isTradingDay(targetDateStr, market);
    if (!tradingDay) {
      console.log(
        `[MarketScheduleService] ${targetDateStr} is NOT an active trading session for ${market}. Skipping premarket candle reset.`,
      );
      return { ok: true, rolled: false, reason: "not_a_trading_day" };
    }

    // 2. Prevent duplicate rolls on the same day
    const lastRolled = await this.opts.storage.get<string>("lastRolledDate");
    if (lastRolled === targetDateStr) {
      console.log(
        `[MarketScheduleService] Matrix already rolled for ${targetDateStr} (lastRolled=${lastRolled}). Skipping duplicate roll.`,
      );
      return { ok: true, rolled: false, reason: "already_rolled" };
    }

    // 3. Roll Daily buffer
    const [year, month, day] = targetDateStr.split("-").map(Number);
    const sessionOpenMs = Date.UTC(year ?? 2026, (month ?? 1) - 1, day ?? 1, 3, 45, 0); // 09:15 AM IST = 03:45 UTC
    const sessionOpenSec = Math.floor(sessionOpenMs / 1000);

    this.opts.matrix.rollAllStocks();
    await this.opts.storage.put("lastRolledDate", targetDateStr);

    // 4. Check & roll Weekly buffer on first trading session of ISO week (Monday-Sunday)
    const currentWeekKey = getIsoWeekKey(sessionOpenSec);
    const lastRolledWeek = await this.opts.storage.get<string>("lastRolledWeek");
    if (lastRolledWeek !== currentWeekKey) {
      console.log(
        `[MarketScheduleService] New ISO week detected (${currentWeekKey} vs last=${lastRolledWeek}). Rolling weekly candles...`,
      );
      this.opts.matrix.rollAllStocksWeekly();
      await this.opts.storage.put("lastRolledWeek", currentWeekKey);
    }

    // 5. Check & roll Monthly buffer on first trading session of calendar month
    const currentMonthKey = getMonthKey(sessionOpenSec);
    const lastRolledMonth = await this.opts.storage.get<number>("lastRolledMonth");
    if (lastRolledMonth !== currentMonthKey) {
      console.log(
        `[MarketScheduleService] New calendar month detected (${currentMonthKey} vs last=${lastRolledMonth}). Rolling monthly candles...`,
      );
      this.opts.matrix.rollAllStocksMonthly();
      await this.opts.storage.put("lastRolledMonth", currentMonthKey);
    }

    this.opts.snapshotCache.resetWatermark();
    this.opts.snapshotCache.bumpVersion();

    this.opts.onResetTelemetry();
    await this.opts.storageService.saveSnapshotToR2(market);

    console.log(
      `[MarketScheduleService] Successfully rolled multi-timeframe matrix for trading day ${targetDateStr}.`,
    );
    return { ok: true, rolled: true };
  }

  /**
   * Post-market EOD processing:
   * 1. Tears down live feeds and active scanners.
   * 2. Syncs active symbols to R2.
   * 3. Bootstraps full 500-day bars from TradingView across the universe.
   * 4. Prunes delisted stocks and saves matrix snapshot to R2.
   * 5. Updates lastEodDate marker in DO storage.
   */
  async runEodRoutine(
    market: string,
    runBootstrap: () => Promise<BootstrapStats & { prunedCount?: number }>,
    dateStr?: string,
  ): Promise<void> {
    const tz = market === "india" ? "Asia/Kolkata" : "America/New_York";
    const effectiveDateStr = dateStr ?? new Date().toLocaleDateString("en-CA", { timeZone: tz });
    console.log(
      `[MarketScheduleService] Running automated EOD routine for market ${market} (${effectiveDateStr})...`,
    );

    // Cleanly tear down live WebSocket feed and active scanners
    this.opts.onTeardownLive();

    try {
      if (this.opts.env.SYMBOLS_BUCKET) {
        console.log(`[MarketScheduleService] Syncing symbols to R2...`);
        await syncSymbolsToR2(this.opts.env);
      }
      console.log(`[MarketScheduleService] Running full bootstrap from TradingView for market:${market}...`);
      const stats = await runBootstrap();
      console.log(
        `[MarketScheduleService] EOD bootstrap completed: ${stats.succeeded}/${stats.total} succeeded, ${stats.failed} failed, ${stats.prunedCount ?? 0} pruned in ${stats.durationMs}ms`,
      );
      await this.opts.storage.put("lastEodDate", effectiveDateStr);
    } catch (err) {
      console.error(`[MarketScheduleService] EOD bootstrap failed:`, err);
    }
  }
}
