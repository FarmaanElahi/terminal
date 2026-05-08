/**
 * End-of-day bar refresh — keeps the IDB candle cache up to date without
 * the user having to re-open the sidepanel and trigger a manual sync.
 *
 * Mirrors the manual `SyncDialog` → `bars-sync.syncAllBars` flow, just
 * SW-compatible:
 *
 *   1. **Discover** — for each preset scope the user has previously
 *      synced (cache file present in IDB symbols store), run `/scan`
 *      via the proxy's HTTP endpoint and rewrite the symbol cache.
 *      This refreshes the universe metadata (sector, market cap, etc.)
 *      and gives us the canonical list of symbols to fetch bars for.
 *   2. **Persist** — for each discovered symbol, fetch
 *      `FULL_REFRESH_COUNT` daily candles via HTTP `/bars` and write
 *      the typed-array record back to IDB. Concurrency-limited to
 *      8 parallel requests, same as the sidepanel's `persistBars`.
 *
 * Why mirror the manual flow rather than a separate one-off path?
 * The manual sync IS the canonical "make all this user's data fresh"
 * operation; running it on a schedule is what "auto-refresh" means.
 * Keeping the two paths in lockstep avoids bug-drift between them.
 *
 * Why HTTP instead of the WS chart-create flow? The WS path is keyed
 * by `req_id` → owning client (chart-hub) and is awkward to drive from
 * the SW's own internals. HTTP `/bars` and `/scan` are stateless,
 * idempotent, and exactly what a background job needs.
 */

import type { Preferences, ScanQuery } from "@terminal/shared";

import { httpOriginFromWs, type Bar } from "../lib/protocol.js";
import {
  readCandleFreshness,
  writeCandles,
} from "../lib/storage/candle-cache.js";
import { listKeys, STORE_SYMBOLS } from "../lib/storage/idb.js";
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
 * Concurrent /bars requests in flight at once. Same heuristic as the
 * sidepanel's `persistBars`: low enough not to stampede the proxy,
 * high enough that thousands of symbols finish in minutes.
 */
const REFRESH_CONCURRENCY = 8;
/** TV scanner page size — matches the manual `bars-sync.SCAN_PAGE_SIZE`. */
const SCAN_PAGE_SIZE = 5_000;
/**
 * Skip a per-symbol HTTP fetch when the IDB cache for that symbol was
 * written within this window. Anchored on the alarm cadence (hourly,
 * gated by `eodRefreshHourLocal`) and on typical manual-sync cadence.
 *
 * 6 h covers the common "I synced manually at noon, the 4 pm alarm
 * fires" case — the alarm finds every symbol fresh and stays silent.
 * It still reaches every symbol the next day when bars are stale.
 */
const REFRESH_FRESHNESS_MS = 6 * 60 * 60 * 1000;

/**
 * Mirror of `bars-sync.SYNC_PRESETS`. Duplicated here (rather than
 * imported) because that module pulls in the sidepanel-only bus client;
 * the SW can't import it without dragging the WS layer in too.
 *
 * Keep these in sync with `bars-sync.ts` — adding a market there means
 * adding it here so the EOD refresh covers the same scopes the user
 * can manually sync.
 */
const SYNC_PRESETS: ReadonlyArray<{ market: string; exchanges: string[] }> = [
  { market: "india", exchanges: ["NSE"] },
  { market: "india", exchanges: ["BSE"] },
  { market: "america", exchanges: ["NASDAQ"] },
  { market: "america", exchanges: ["NYSE"] },
];

/**
 * Wire up the recurring alarm. Idempotent — calling on every SW boot is
 * fine; `chrome.alarms.create` replaces an existing alarm of the same
 * name. The listener is attached at module top level so it survives SW
 * suspend/resume cycles.
 */
export function setupEodRefresh(getWsUrl: () => string): void {
  void scheduleAlarm();
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM_NAME) return;
    void onAlarmFired(getWsUrl);
  });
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
}

async function readRefreshSettings(): Promise<RefreshSettings> {
  try {
    const raw = await chrome.storage.local.get("terminal:prefs");
    const blob = raw["terminal:prefs"];
    if (typeof blob !== "string") return { enabled: true, hourLocal: 16 };
    const prefs = JSON.parse(blob) as Preferences;
    const s = prefs.settings;
    return {
      enabled: s.enableEodRefresh ?? true,
      hourLocal:
        typeof s.eodRefreshHourLocal === "number" &&
        s.eodRefreshHourLocal >= 0 &&
        s.eodRefreshHourLocal <= 23
          ? s.eodRefreshHourLocal
          : 16,
    };
  } catch {
    return { enabled: true, hourLocal: 16 };
  }
}

async function onAlarmFired(getWsUrl: () => string): Promise<void> {
  const settings = await readRefreshSettings();
  if (!settings.enabled) return;

  const localHour = new Date().getHours();
  if (localHour < settings.hourLocal) return;

  const origin = httpOriginFromWs(getWsUrl());
  if (origin === "") {
    console.warn("[terminal:eod] no proxy origin — skipping refresh");
    return;
  }

  // Figure out which preset scopes the user has previously synced. We
  // only refresh those — fresh installs with no caches contribute
  // nothing here and stay quiet. Multi-market users get every market
  // they've touched refreshed automatically.
  const cachedKeys = await listKeys(STORE_SYMBOLS).catch(() => [] as string[]);
  const cachedKeySet = new Set(cachedKeys);
  const activeScopes = SYNC_PRESETS.filter((scope) =>
    cachedKeySet.has(
      cacheKeyForScanQuery({
        markets: [scope.market],
        exchanges: scope.exchanges,
      }),
    ),
  );
  if (activeScopes.length === 0) return;

  console.log(
    `[terminal:eod] starting refresh — ${activeScopes.length} scope(s)`,
  );
  const start = performance.now();

  // Phase 1 — discover. Re-runs /scan for each scope, refreshes the
  // metadata cache, returns the deduped symbol list across all scopes.
  let symbols: string[];
  try {
    symbols = await discoverSymbols(origin, activeScopes);
  } catch (err) {
    console.warn("[terminal:eod] discover failed:", err);
    return;
  }
  if (symbols.length === 0) {
    console.log("[terminal:eod] discover returned 0 symbols — nothing to do");
    return;
  }

  // Phase 2 — persist. Pull fresh bars per symbol, write to IDB.
  const stats = await persistBarsHttp(origin, symbols);
  const elapsedMs = Math.round(performance.now() - start);
  console.log(
    `[terminal:eod] refresh done — symbols=${symbols.length} ok=${stats.ok} skipped=${stats.skipped} failed=${stats.failed} elapsed=${elapsedMs}ms`,
  );
}

/**
 * Walk every preset scope, fetch the universe via HTTP `/scan`, and
 * write a fresh metadata cache. Returns the deduped list of symbols
 * across all scopes for the persist phase. Mirrors
 * `bars-sync.discoverSymbols` line-for-line, but uses fetch instead of
 * the WS bus.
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
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as ScanHttpResponse;
}

/**
 * For every symbol in `symbols`, fetch `REFRESH_COUNT` daily candles
 * over HTTP and write to IDB. Concurrency-limited via a tiny worker
 * pool — same shape (and same default of 8) as the sidepanel's
 * `persistBars`.
 */
async function persistBarsHttp(
  origin: string,
  symbols: string[],
): Promise<{ ok: number; failed: number; skipped: number }> {
  let next = 0;
  let ok = 0;
  let failed = 0;
  let skipped = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i >= symbols.length) return;
      const symbol = symbols[i]!;
      try {
        // Skip symbols with bars written recently — manual sync from a
        // sidepanel/tab earlier in the day already filled them, and
        // re-fetching wastes proxy round-trips and TV upstream credit.
        const updatedAt = await readCandleFreshness(symbol, "1D");
        if (
          updatedAt !== null &&
          Date.now() - updatedAt < REFRESH_FRESHNESS_MS
        ) {
          skipped++;
          continue;
        }
        const bars = await fetchBars(origin, symbol, "1D", REFRESH_COUNT);
        if (bars.length > 0) {
          await writeCandles(
            symbol,
            "1D",
            bars.map((b) => ({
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
    }
  };
  const pool = Math.min(REFRESH_CONCURRENCY, symbols.length);
  await Promise.all(Array.from({ length: pool }, () => worker()));
  return { ok, failed, skipped };
}

async function fetchBars(
  origin: string,
  symbol: string,
  resolution: string,
  count: number,
): Promise<Bar[]> {
  const url = new URL("/bars", origin);
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("resolution", resolution);
  url.searchParams.set("count", String(count));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { bars?: unknown };
  return Array.isArray(body.bars) ? (body.bars as Bar[]) : [];
}
