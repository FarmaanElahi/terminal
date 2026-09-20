/**
 * Singleton scan scheduler — fans many `useScreenerData` consumers onto
 * a small number of shared `/scan` requests.
 *
 * Two surfaces:
 *
 *   1. **`subscribeSnapshot(spec, opts)`** — periodic OHLCV+ts snapshot poll
 *      keyed by universe identity. Two screeners on the same NSE universe
 *      share a single 10 s poll instead of each running its own. The result
 *      is fed into the global `bars-cache` via `applyScanSnapshot`, so every
 *      consumer (regardless of which scheduler subscriber kicked off the
 *      tick) sees the fresh data automatically.
 *
 *   2. **`coldLoadSystemScan(scanQuery, fieldOrder)`** — paginated symbols
 *      + static-fields walk used during cold-load when the on-disk symbol
 *      cache doesn't cover the requested fields. Inflight dedup: concurrent
 *      mounts (e.g. opening a second NSE screener while the first is still
 *      cold-loading) share one walk.
 *
 * Visibility + market-hours gating:
 *
 *   - While `document.visibilityState === "hidden"` all snapshot timers are
 *     paused. They re-arm on the next `visible` event with one immediate
 *     tick (so the user sees fresh data the moment they reopen the panel).
 *   - When all of a poller's markets are out of session, the loop runs
 *     **one closing tick** then pauses. While paused, a coarse 60 s wake-up
 *     re-evaluates session state; once any market re-opens, an immediate
 *     tick runs and the cadence resumes.
 *   - User-clicked `refreshNow()` always runs, regardless of session.
 */

import type { ScanQuery } from "../../../lib/protocol.js";
import { getBusClient } from "../../../lib/bus-client.js";

import { applyScanSnapshot } from "./bars-cache.js";
import { exchangeOf, isAnyMarketOpen } from "./market-sessions.js";

// ─── Snapshot poll types ────────────────────────────────────────────────

export type SnapshotSpec =
  | { kind: "system"; scanQuery: ScanQuery }
  | { kind: "tickers"; tickers: ReadonlyArray<string> };

export interface SnapshotSubscription {
  /** Drop this subscriber. Stops the shared loop when refCount hits 0. */
  dispose(): void;
  /**
   * Force an immediate tick. No-op if a tick is already in flight. Re-arms
   * the poller's interval so the next automatic tick is `cadenceMs` away.
   * Always runs even when out-of-session — manual refresh is the user's
   * explicit override of the off-hours pause.
   */
  refreshNow(): void;
  /** Fired on any poller state change (refreshing toggles, lastRunAt update). */
  subscribe(listener: () => void): () => void;
  getLastRunAt(): number | null;
  getRefreshing(): boolean;
}

// Constants — kept here as the scheduler is the single owner of snapshot
// request shape now.
const SNAPSHOT_COLUMNS = [
  "open",
  "high",
  "low",
  "close",
  "volume",
  "daily-bar.time",
] as const;
const SNAPSHOT_PAGE_SIZE = 5_000;
/** Coarse re-evaluation cadence while a poller is paused (off-hours). */
const PAUSED_RECHECK_MS = 60_000;

interface Subscriber {
  cadenceMs: number;
  listener: (() => void) | null;
}

interface Poller {
  key: string;
  spec: SnapshotSpec;
  subscribers: Set<Subscriber>;
  lastRunAt: number | null;
  refreshing: boolean;
  /** Currently-running tick promise. Used to short-circuit `refreshNow`. */
  inflight: Promise<void> | null;
  /**
   * Cancel-flag for the *current* tick — flipped when the poller goes empty
   * mid-tick. The fetch keeps running but `applyScanSnapshot` calls are
   * skipped after the flag flips, so a torn-down universe doesn't pollute
   * the bars cache.
   */
  cancelCurrentTick: boolean;
  /**
   * `true` if the most recent tick ran while at least one market was open.
   * Drives the "one final tick at session close" behavior.
   */
  wasInSession: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

const pollers = new Map<string, Poller>();

// ─── Universe key derivation ────────────────────────────────────────────

function canonScanQuery(q: ScanQuery): unknown {
  // Strip fields that don't change *which symbols are in scope* — columns,
  // range, sort, and lang are tick-shape concerns, not membership.
  return {
    markets: q.markets ? [...q.markets].sort() : undefined,
    exchanges: q.exchanges ? [...q.exchanges].sort() : undefined,
    symbols: q.symbols,
    filter: q.filter,
  };
}

function universeKey(spec: SnapshotSpec): string {
  if (spec.kind === "tickers") {
    const sorted = [...spec.tickers].sort();
    return "T:" + sorted.join(",");
  }
  return "S:" + JSON.stringify(canonScanQuery(spec.scanQuery));
}

// ─── Visibility gate ────────────────────────────────────────────────────

let documentHidden = false;
if (typeof document !== "undefined") {
  documentHidden = document.visibilityState === "hidden";
  document.addEventListener("visibilitychange", () => {
    documentHidden = document.visibilityState === "hidden";
    if (documentHidden) {
      for (const p of pollers.values()) clearPollerTimer(p);
    } else {
      // Resume — fire an immediate tick on every poller. They'll reschedule
      // themselves on completion.
      for (const p of pollers.values()) scheduleTick(p, 0);
    }
  });
}

// ─── Notifier ───────────────────────────────────────────────────────────

function notify(p: Poller): void {
  for (const sub of p.subscribers) {
    if (sub.listener !== null) {
      try {
        sub.listener();
      } catch (err) {
        console.error("[terminal:scan-scheduler] listener threw:", err);
      }
    }
  }
}

// ─── Poller lifecycle ───────────────────────────────────────────────────

function getOrCreatePoller(spec: SnapshotSpec): Poller {
  const key = universeKey(spec);
  let p = pollers.get(key);
  if (p === undefined) {
    p = {
      key,
      spec,
      subscribers: new Set(),
      lastRunAt: null,
      refreshing: false,
      inflight: null,
      cancelCurrentTick: false,
      wasInSession: pollerInSession(spec),
      timer: null,
    };
    pollers.set(key, p);
  }
  return p;
}

function pollerInSession(spec: SnapshotSpec): boolean {
  if (spec.kind === "system") {
    const markets = spec.scanQuery.markets ?? [];
    const exchanges = spec.scanQuery.exchanges ?? [];
    return isAnyMarketOpen(markets, exchanges);
  }
  // ticker-explicit: derive market set from `EXCHANGE:` prefixes.
  const exchanges = new Set<string>();
  for (const sym of spec.tickers) {
    const ex = exchangeOf(sym);
    if (ex !== "") exchanges.add(ex);
  }
  return isAnyMarketOpen([], [...exchanges]);
}

function minCadence(p: Poller): number {
  let min = Number.POSITIVE_INFINITY;
  for (const s of p.subscribers) if (s.cadenceMs < min) min = s.cadenceMs;
  return Number.isFinite(min) ? min : 10_000;
}

function clearPollerTimer(p: Poller): void {
  if (p.timer !== null) {
    clearTimeout(p.timer);
    p.timer = null;
  }
}

function scheduleTick(p: Poller, delayMs: number): void {
  clearPollerTimer(p);
  if (p.subscribers.size === 0) return;
  if (documentHidden) return;
  p.timer = setTimeout(() => {
    p.timer = null;
    void runTick(p, /* manual */ false);
  }, Math.max(0, delayMs));
}

function rearmAfterTick(p: Poller): void {
  if (p.subscribers.size === 0) {
    clearPollerTimer(p);
    return;
  }
  const cadence = minCadence(p);
  const open = pollerInSession(p.spec);
  if (open) {
    scheduleTick(p, cadence);
  } else {
    // Out of session — re-evaluate at a coarse cadence so we catch the
    // next session-open promptly without burning quota in between.
    scheduleTick(p, Math.min(PAUSED_RECHECK_MS, cadence * 6));
  }
  p.wasInSession = open;
}

async function runTick(p: Poller, manual: boolean): Promise<void> {
  if (p.subscribers.size === 0) return;
  if (p.inflight !== null) return;

  const open = pollerInSession(p.spec);
  // Off-hours gate. Skip the actual fetch unless:
  //   - the user clicked Refresh (manual override), OR
  //   - we just transitioned out-of-session and owe the pool one closing
  //     tick to capture the final close bar.
  if (!manual && !open && !p.wasInSession) {
    rearmAfterTick(p);
    return;
  }

  p.cancelCurrentTick = false;
  p.refreshing = true;
  notify(p);

  const job = (async () => {
    try {
      await fetchAndApply(p);
      if (p.cancelCurrentTick) return;
      p.lastRunAt = Date.now();
    } catch (err) {
      console.warn("[terminal:scan-scheduler] snapshot tick failed:", err);
    } finally {
      p.refreshing = false;
      p.inflight = null;
      notify(p);
      rearmAfterTick(p);
    }
  })();
  p.inflight = job;
  await job;
}

async function fetchAndApply(p: Poller): Promise<void> {
  const bus = getBusClient();
  if (p.spec.kind === "system") {
    let offset = 0;
    let totalCount = Number.POSITIVE_INFINITY;
    while (offset < totalCount) {
      if (p.cancelCurrentTick) return;
      const query: ScanQuery = {
        ...p.spec.scanQuery,
        columns: [...SNAPSHOT_COLUMNS],
        range: [offset, offset + SNAPSHOT_PAGE_SIZE],
      };
      const resp = await bus.scan(query);
      if (p.cancelCurrentTick) return;
      totalCount = resp.totalCount;
      for (const row of resp.data) applySnapshotRow(row.s, row.d);
      if (resp.data.length === 0) break;
      offset += resp.data.length;
    }
    return;
  }

  const tickers = p.spec.tickers;
  for (let offset = 0; offset < tickers.length; offset += SNAPSHOT_PAGE_SIZE) {
    if (p.cancelCurrentTick) return;
    const slice = tickers.slice(offset, offset + SNAPSHOT_PAGE_SIZE);
    const query: ScanQuery = {
      symbols: { tickers: [...slice] },
      columns: [...SNAPSHOT_COLUMNS],
      range: [0, slice.length],
    };
    const resp = await bus.scan(query);
    if (p.cancelCurrentTick) return;
    for (const row of resp.data) applySnapshotRow(row.s, row.d);
  }
}

function applySnapshotRow(symbol: string, d: ReadonlyArray<unknown>): void {
  const o = d[0];
  const h = d[1];
  const l = d[2];
  const c = d[3];
  const v = d[4];
  const t = d[5];
  if (
    typeof o !== "number" ||
    typeof h !== "number" ||
    typeof l !== "number" ||
    typeof c !== "number" ||
    typeof v !== "number" ||
    typeof t !== "number"
  ) {
    return;
  }
  applyScanSnapshot(symbol, { t, o, h, l, c, v });
}

// ─── Public API: subscribeSnapshot ──────────────────────────────────────

export function subscribeSnapshot(
  spec: SnapshotSpec,
  opts: { cadenceMs: number },
): SnapshotSubscription {
  const poller = getOrCreatePoller(spec);
  const sub: Subscriber = { cadenceMs: opts.cadenceMs, listener: null };
  poller.subscribers.add(sub);

  // First subscriber on this universe: kick off an immediate tick. Existing
  // subscribers see no change (the loop is already running on its own
  // cadence) but the new subscriber gets a quick first paint.
  const isFirst = poller.subscribers.size === 1;
  if (isFirst && !documentHidden) {
    scheduleTick(poller, 0);
  } else if (poller.lastRunAt !== null) {
    // Existing pool — surface the most recent run timestamp on the next
    // microtask so the new consumer's UI hydrates without waiting for the
    // next tick.
    queueMicrotask(() => {
      if (sub.listener !== null) sub.listener();
    });
  }

  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      poller.subscribers.delete(sub);
      if (poller.subscribers.size === 0) {
        clearPollerTimer(poller);
        poller.cancelCurrentTick = true;
        pollers.delete(poller.key);
      }
    },
    refreshNow() {
      if (poller.inflight !== null) return;
      // Manual ticks bypass the off-hours gate. They also re-arm the
      // interval so the next automatic tick is `cadenceMs` away — preventing
      // a quick double-fire when the click lands shortly before a scheduled
      // tick.
      clearPollerTimer(poller);
      void runTick(poller, /* manual */ true);
    },
    subscribe(listener) {
      sub.listener = listener;
      return () => {
        if (sub.listener === listener) sub.listener = null;
      };
    },
    getLastRunAt() {
      return poller.lastRunAt;
    },
    getRefreshing() {
      return poller.refreshing;
    },
  };
}

// ─── Public API: cold-load dedup ────────────────────────────────────────

export type StaticBag = Record<string, string | number | null>;

export interface ColdLoadResult {
  symbols: ReadonlyArray<string>;
  staticBySymbol: ReadonlyMap<string, StaticBag>;
}

interface InflightColdLoad {
  promise: Promise<ColdLoadResult>;
}

const inflightColdLoads = new Map<string, InflightColdLoad>();

function coldLoadKey(scanQuery: ScanQuery, fieldOrder: ReadonlyArray<string>): string {
  return JSON.stringify({ q: canonScanQuery(scanQuery), f: fieldOrder });
}

/**
 * Paginated `/scan` walk with inflight dedup. Two concurrent callers with
 * the same canonical scanQuery + field order share one walk.
 *
 * The walk runs to completion regardless of any single caller bailing; the
 * shared promise has no per-caller cancellation. Callers should check their
 * own `isCancelled` after `await` and discard the result if needed — the
 * cost of finishing a redundant walk is one-shot per universe and far
 * cheaper than the recurring snapshot polling this scheduler dedupes.
 */
export function coldLoadSystemScan(
  scanQuery: ScanQuery,
  fieldOrder: ReadonlyArray<string>,
): Promise<ColdLoadResult> {
  const key = coldLoadKey(scanQuery, fieldOrder);
  const existing = inflightColdLoads.get(key);
  if (existing !== undefined) return existing.promise;

  const promise = (async (): Promise<ColdLoadResult> => {
    try {
      const bus = getBusClient();
      const symbols: string[] = [];
      const staticBySymbol = new Map<string, StaticBag>();
      const COLD_PAGE_SIZE = 5_000;
      let offset = 0;
      for (;;) {
        const page = await bus.scan({
          ...scanQuery,
          columns: [...fieldOrder],
          range: [offset, offset + COLD_PAGE_SIZE],
        });
        for (const entry of page.data) {
          const fields: StaticBag = {};
          fieldOrder.forEach((field, i) => {
            const v = entry.d[i];
            if (typeof v === "string" || typeof v === "number" || v === null) {
              fields[field] = v;
            }
          });
          staticBySymbol.set(entry.s, fields);
          symbols.push(entry.s);
        }
        offset += page.data.length;
        if (page.data.length === 0 || symbols.length >= page.totalCount) break;
      }
      return { symbols, staticBySymbol };
    } finally {
      inflightColdLoads.delete(key);
    }
  })();

  inflightColdLoads.set(key, { promise });
  return promise;
}
