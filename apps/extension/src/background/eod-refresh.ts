/**
 * End-of-day bar refresh — keeps the IDB candle cache up to date without
 * the user having to re-open the sidepanel and trigger a manual sync.
 *
 * Two phases, same shape as the manual `SyncDialog` flow:
 *
 *   1. **Discover** — for every preset market scope (NSE, BSE, NASDAQ,
 *      NYSE), call the proxy's HTTP `/scan` to enumerate the symbol
 *      universe and rewrite the IDB symbol-metadata cache. Every market
 *      is covered on every run, regardless of whether the user has
 *      done a manual sync for it yet — the user wants the screener to
 *      have everything available.
 *   2. **Persist** — for each discovered symbol, open a chart upstream
 *      via the SW's WebSocket session (the same path the sidepanel's
 *      manual sync uses) and write the resulting daily candles to IDB.
 *      We use WS rather than HTTP because TradingView rate-limits HTTP
 *      `/bars` aggressively (each call creates a short-lived upstream
 *      session); the WS path reuses one long-lived TV session for every
 *      request, which is dramatically faster and stays under the
 *      per-session quota that the sidepanel already lives within.
 *
 * Status updates flow through `chrome.storage.local["terminal:eod-status"]`
 * (see `lib/eod-status-store.ts`) so the header dot and the
 * "Auto-refresh status" block in Settings stay live without polling.
 */

import type { Preferences, ScanQuery } from "@terminal/shared";

import {
  readEodStatus,
  writeEodStatus,
  type EodStatus,
} from "../lib/eod-status-store.js";
import { httpOriginFromWs, type Bar } from "../lib/protocol.js";
import {
  readCandleFreshness,
  writeCandles,
} from "../lib/storage/candle-cache.js";
import {
  cacheKeyForScanQuery,
  metaFromScanRow,
  STATIC_FIELD_ORDER,
  writeSymbolCache,
  type SymbolMeta,
} from "../lib/symbols-cache.js";

const ALARM_NAME = "terminal:eod-refresh";
const ALARM_INTERVAL_MIN = 60;
/** Bars to fetch per symbol on each refresh (matches sidepanel default). */
const REFRESH_COUNT = 5_000;
/**
 * Concurrent bar requests in flight at once. Matches the sidepanel's
 * `persistBars` default — same upstream TV session is doing the work,
 * so the same heuristic applies.
 */
const REFRESH_CONCURRENCY = 8;
/** TV scanner page size — matches the manual `bars-sync.SCAN_PAGE_SIZE`. */
const SCAN_PAGE_SIZE = 5_000;
/**
 * Skip a per-symbol bars fetch when IDB was written within this window.
 * Manual sync from the sidepanel earlier in the day, or the previous
 * EOD pass, would otherwise be re-fetched needlessly.
 */
const REFRESH_FRESHNESS_MS = 6 * 60 * 60 * 1000;

/**
 * Per-request timeouts. A swallowed TV reply (rate limit, transient
 * upstream loss) must not freeze the whole refresh — treat the symbol
 * as failed and move on. Same intent as the WS-side timeouts the
 * sidepanel sync uses.
 */
const SCAN_TIMEOUT_MS = 60_000;
const BARS_TIMEOUT_MS = 30_000;

/**
 * Every market the background refresh COULD cover. Cloned shape from
 * `bars-sync.SYNC_PRESETS` (we can't import that here — it pulls in the
 * sidepanel-only bus client). Keep both lists in sync — the `id` field
 * must match the preset IDs the SyncDialog uses, because the user-facing
 * `eodRefreshMarkets` setting stores those IDs.
 *
 * The actual set used per run is filtered by `Settings.eodRefreshMarkets`,
 * which is independent of the manual `SyncDialog` selection. Defaults to
 * all four.
 */
const SYNC_PRESETS: ReadonlyArray<{
  id: string;
  market: string;
  exchanges: string[];
}> = [
  { id: "india-nse", market: "india", exchanges: ["NSE"] },
  { id: "india-bse", market: "india", exchanges: ["BSE"] },
  { id: "america-nasdaq", market: "america", exchanges: ["NASDAQ"] },
  { id: "america-nyse", market: "america", exchanges: ["NYSE"] },
];

/** Default when `Settings.eodRefreshMarkets` is missing — every market. */
const DEFAULT_EOD_MARKETS = SYNC_PRESETS.map((p) => p.id);

/**
 * Dependencies the SW boot wires in. The chartHub calls let us drive
 * the upstream WebSocket from inside the SW without pretending to be a
 * sidepanel client — `createChartInternal` opens an upstream chart,
 * returns its bars on a Promise, and `closeChartInternal` releases the
 * upstream session.
 */
export interface EodDeps {
  getWsUrl: () => string;
  fetchBarsViaWs: (
    symbol: string,
    resolution: string,
    count: number,
  ) => Promise<{ chartId: string; bars: Bar[] }>;
  closeChartViaWs: (chartId: string) => void;
  /**
   * Optional — when present we wait for the WS to report "connected"
   * before starting the bars phase. Avoids burning timeouts on the
   * first alarm fire after SW boot, when the WS hasn't finished
   * handshaking with the proxy yet.
   */
  getWsStatus?: () => "connecting" | "connected" | "disconnected";
}

/**
 * Wire up the recurring alarm. Idempotent — calling on every SW boot is
 * fine; `chrome.alarms.create` replaces an existing alarm of the same
 * name. The listener is attached at module top level so it survives SW
 * suspend/resume cycles.
 */
export function setupEodRefresh(deps: EodDeps): void {
  void scheduleAlarm();
  void recoverStaleStatus();
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM_NAME) return;
    void onAlarmFired(deps);
  });
  // UI can ask us to run a refresh immediately (the "Run now" button in
  // Settings → Screener). Fire-and-forget — status updates flow back
  // through `chrome.storage.local["terminal:eod-status"]`.
  chrome.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
    if (raw === null || typeof raw !== "object") return undefined;
    const m = raw as { type?: unknown };
    if (m.type !== "eod-trigger") return undefined;
    void runEodRefreshNow(deps);
    sendResponse({ ok: true });
    return undefined;
  });
}

/**
 * The hourly alarm-driven refresh, manually invokable as well. Bypasses
 * the schedule gates (enable toggle, hour-of-day) since the user
 * clicking "Run now" is itself the gate.
 */
export async function runEodRefreshNow(deps: EodDeps): Promise<void> {
  await runRefresh(deps, { manual: true });
}

/**
 * MV3 SWs get reaped after ~30 s idle. If a previous refresh was
 * mid-flight when the SW died, the status payload still reads `discovering`
 * or `fetching` — the header dot would spin forever. On every SW boot,
 * detect that case and reset to idle with a marker error.
 */
async function recoverStaleStatus(): Promise<void> {
  try {
    const cur = await readEodStatus();
    if (cur.state === "idle") return;
    const ageMs = Date.now() - cur.startedAt;
    // 1 h is comfortably longer than any normal refresh run (typical runs
    // finish in minutes); anything older than that is from a dead SW.
    if (ageMs < 60 * 60 * 1000) return;
    await writeEodStatus({
      state: "idle",
      lastError: "previous run interrupted by SW restart",
    });
  } catch (err) {
    console.warn("[terminal:eod] stale status recovery failed:", err);
  }
}

async function scheduleAlarm(): Promise<void> {
  try {
    await chrome.alarms.create(ALARM_NAME, {
      periodInMinutes: ALARM_INTERVAL_MIN,
      // First fire ~1 minute after install/upgrade so the user doesn't
      // wait until the next hour boundary on a fresh load.
      delayInMinutes: 1,
    });
  } catch (err) {
    console.warn("[terminal:eod] failed to create alarm:", err);
  }
}

interface RefreshSettings {
  enabled: boolean;
  hourLocal: number;
  marketIds: string[];
}

async function readRefreshSettings(): Promise<RefreshSettings> {
  try {
    const raw = await chrome.storage.local.get("terminal:prefs");
    const blob = raw["terminal:prefs"];
    if (typeof blob !== "string") {
      return { enabled: true, hourLocal: 16, marketIds: DEFAULT_EOD_MARKETS };
    }
    const prefs = JSON.parse(blob) as Preferences;
    const s = prefs.settings;
    const marketIds = Array.isArray(s.eodRefreshMarkets)
      ? s.eodRefreshMarkets.filter((id): id is string => typeof id === "string")
      : DEFAULT_EOD_MARKETS;
    return {
      enabled: s.enableEodRefresh ?? true,
      hourLocal:
        typeof s.eodRefreshHourLocal === "number" &&
        s.eodRefreshHourLocal >= 0 &&
        s.eodRefreshHourLocal <= 23
          ? s.eodRefreshHourLocal
          : 16,
      marketIds,
    };
  } catch {
    return { enabled: true, hourLocal: 16, marketIds: DEFAULT_EOD_MARKETS };
  }
}

async function onAlarmFired(deps: EodDeps): Promise<void> {
  await runRefresh(deps, { manual: false });
}

async function runRefresh(
  deps: EodDeps,
  opts: { manual: boolean },
): Promise<void> {
  const settings = await readRefreshSettings();
  // Manual "Run now" bypasses the schedule gates (toggle / hour) — the
  // user explicitly asked for it. Scheduled fires still check both.
  if (!opts.manual) {
    if (!settings.enabled) return;
    const localHour = new Date().getHours();
    if (localHour < settings.hourLocal) return;
  }

  // Filter to the market presets the user opted into. The market
  // selection IS honored on manual runs too — the "Run now" button
  // means "do my configured refresh now", not "ignore my market
  // settings".
  const allowedIds = new Set(settings.marketIds);
  const activeScopes = SYNC_PRESETS.filter((p) => allowedIds.has(p.id));
  if (activeScopes.length === 0) {
    if (opts.manual) {
      await writeEodStatus({
        state: "idle",
        lastRunAt: Date.now(),
        lastError:
          "no markets selected for auto-refresh — pick at least one in Settings",
      });
    }
    return;
  }

  // Prevent overlapping runs: an alarm fire while the previous one is
  // still in flight would double-pressure the proxy and confuse the
  // status indicator. Read the current status — if not idle, bail.
  const existing = await readEodStatus();
  if (existing.state !== "idle") {
    console.log("[terminal:eod] previous run still in flight — skipping");
    return;
  }

  const origin = httpOriginFromWs(deps.getWsUrl());
  if (origin === "") {
    console.warn("[terminal:eod] no proxy origin — skipping refresh");
    if (opts.manual) {
      await writeEodStatus({
        state: "idle",
        lastError: "no proxy origin configured",
      });
    }
    return;
  }

  // Bars come over WS — if the proxy isn't connected yet we'd waste
  // every per-symbol timeout. Wait briefly for the socket to come up
  // before bailing.
  if (deps.getWsStatus !== undefined) {
    const ready = await waitForWsReady(deps.getWsStatus, 15_000);
    if (!ready) {
      console.warn("[terminal:eod] WS not connected — skipping refresh");
      if (opts.manual) {
        await writeEodStatus({
          state: "idle",
          lastError: "data feed not connected",
        });
      }
      return;
    }
  }

  console.log(
    `[terminal:eod] starting refresh — ${activeScopes.length} scope(s): ${activeScopes
      .map((s) => s.id)
      .join(", ")}`,
  );
  const start = performance.now();
  const startedAt = Date.now();

  await writeEodStatus({ state: "discovering", startedAt });

  // Phase 1 — discover. Re-runs /scan for each scope, refreshes the
  // metadata cache, returns the deduped symbol list across all scopes.
  let symbols: string[];
  try {
    symbols = await discoverSymbols(origin, activeScopes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[terminal:eod] discover failed:", err);
    await writeEodStatus({
      state: "idle",
      lastRunAt: Date.now(),
      lastError: `discover failed: ${msg}`,
    });
    return;
  }
  if (symbols.length === 0) {
    console.log("[terminal:eod] discover returned 0 symbols — nothing to do");
    await writeEodStatus({
      state: "idle",
      lastRunAt: Date.now(),
      lastSymbols: 0,
      lastOk: 0,
      lastFailed: 0,
      lastSkipped: 0,
      lastElapsedMs: Math.round(performance.now() - start),
    });
    return;
  }

  await writeEodStatus({
    state: "fetching",
    startedAt,
    done: 0,
    total: symbols.length,
  });

  // Phase 2 — persist. Pull fresh bars per symbol via the SW's WS
  // session and write each symbol to IDB.
  const stats = await persistBarsWs(deps, symbols, (done, total) => {
    void writeEodStatus({ state: "fetching", startedAt, done, total });
  });
  const elapsedMs = Math.round(performance.now() - start);
  console.log(
    `[terminal:eod] refresh done — symbols=${symbols.length} ok=${stats.ok} skipped=${stats.skipped} failed=${stats.failed} elapsed=${elapsedMs}ms`,
  );

  const finalStatus: EodStatus = {
    state: "idle",
    lastRunAt: Date.now(),
    lastSymbols: symbols.length,
    lastOk: stats.ok,
    lastFailed: stats.failed,
    lastSkipped: stats.skipped,
    lastElapsedMs: elapsedMs,
  };
  await writeEodStatus(finalStatus);
}

async function waitForWsReady(
  getStatus: () => "connecting" | "connected" | "disconnected",
  timeoutMs: number,
): Promise<boolean> {
  if (getStatus() === "connected") return true;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(250);
    if (getStatus() === "connected") return true;
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Walk every preset scope, fetch the universe via HTTP `/scan`, and
 * write a fresh metadata cache. Returns the deduped list of symbols
 * across all scopes for the persist phase. Mirrors
 * `bars-sync.discoverSymbols` line-for-line.
 */
async function discoverSymbols(
  origin: string,
  scopes: ReadonlyArray<{ market: string; exchanges: string[] }>,
): Promise<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const scope of scopes) {
    const scopeMeta: SymbolMeta[] = [];
    const scopeQuery: ScanQuery = {
      markets: [scope.market],
      exchanges: scope.exchanges,
      columns: [...STATIC_FIELD_ORDER],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    };

    let offset = 0;
    let total = Number.POSITIVE_INFINITY;
    while (offset < total) {
      const response = await scanHttp(origin, {
        ...scopeQuery,
        range: [offset, offset + SCAN_PAGE_SIZE],
      });

      total = response.totalCount;
      for (const entry of response.data) {
        const meta = metaFromScanRow(entry);
        if (meta === null) continue;
        scopeMeta.push(meta);
        if (seen.has(meta.s)) continue;
        seen.add(meta.s);
        out.push(meta.s);
      }
      if (response.data.length === 0) break;
      offset += response.data.length;
    }

    // Atomic per-scope cache rewrite — partial pages stayed in
    // `scopeMeta`, only flush after the scope is fully paged in.
    if (scopeMeta.length > 0) {
      const key = cacheKeyForScanQuery(scopeQuery);
      try {
        await writeSymbolCache(key, scopeMeta);
      } catch (err) {
        console.warn("[terminal:eod] symbol cache write failed:", err);
      }
    }
  }

  return out;
}

interface ScanRow {
  s: string;
  d: Array<string | number | null>;
}
interface ScanHttpResponse {
  totalCount: number;
  data: ScanRow[];
}

async function scanHttp(
  origin: string,
  query: ScanQuery,
): Promise<ScanHttpResponse> {
  const res = await fetch(`${origin}/scan`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(query),
    signal: AbortSignal.timeout(SCAN_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as ScanHttpResponse;
}

/**
 * Pull `REFRESH_COUNT` daily candles for each symbol over the SW's
 * existing upstream WS session and write to IDB. Concurrency-limited
 * worker pool — same shape (and same default of 8) as the sidepanel's
 * `persistBars`. Each worker fetches → writes → closes the upstream
 * chart before moving on; the proxy refcounts upstream sessions so the
 * close is idempotent.
 */
async function persistBarsWs(
  deps: EodDeps,
  symbols: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ ok: number; failed: number; skipped: number }> {
  let next = 0;
  let ok = 0;
  let failed = 0;
  let skipped = 0;
  let completed = 0;
  // Throttle status writes: persisting every symbol would burn
  // chrome.storage write quota and re-render the UI thousands of times.
  // Every ~50 symbols is plenty smooth for a progress bar.
  const PROGRESS_WRITE_EVERY = 50;
  const reportProgress = (): void => {
    completed++;
    if (
      onProgress !== undefined &&
      (completed % PROGRESS_WRITE_EVERY === 0 || completed === symbols.length)
    ) {
      onProgress(completed, symbols.length);
    }
  };
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i >= symbols.length) return;
      const symbol = symbols[i]!;
      try {
        const updatedAt = await readCandleFreshness(symbol, "1D");
        if (
          updatedAt !== null &&
          Date.now() - updatedAt < REFRESH_FRESHNESS_MS
        ) {
          skipped++;
          reportProgress();
          continue;
        }
        const result = await withTimeout(
          deps.fetchBarsViaWs(symbol, "1D", REFRESH_COUNT),
          BARS_TIMEOUT_MS,
          `bars timeout for ${symbol}`,
        );
        // Release the upstream chart immediately — we don't need the
        // session for streaming, just the historical pull.
        try {
          deps.closeChartViaWs(result.chartId);
        } catch {
          // best-effort
        }
        if (result.bars.length > 0) {
          await writeCandles(
            symbol,
            "1D",
            result.bars.map((b) => ({
              t: b[0],
              o: b[1],
              h: b[2],
              l: b[3],
              c: b[4],
              v: b[5],
            })),
          );
          ok++;
        } else {
          failed++;
        }
      } catch (err) {
        failed++;
        console.warn(`[terminal:eod] refresh ${symbol} failed:`, err);
      }
      reportProgress();
    }
  };
  const pool = Math.min(REFRESH_CONCURRENCY, symbols.length);
  await Promise.all(Array.from({ length: pool }, () => worker()));
  return { ok, failed, skipped };
}

function withTimeout<T>(
  p: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
