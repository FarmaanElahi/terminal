/**
 * Singleton scan scheduler — fans many useScreenerData consumers onto
 * a small number of shared /api/scan requests.
 * Zero non-null assertions (!).
 */

import type { ScanQuery } from "@terminal/shared";
import { applyScanSnapshot } from "./bars-cache.js";
import { exchangeOf, isAnyMarketOpen } from "./market-sessions.js";

export interface ScanResponse {
  totalCount: number;
  data: Array<{ s: string; d: Array<unknown> }>;
}

export async function fetchScan(query: ScanQuery): Promise<ScanResponse> {
  const resp = await fetch("/api/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(query),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Scan failed: HTTP ${resp.status} ${text}`);
  }
  return (await resp.json()) as ScanResponse;
}

export type SnapshotSpec =
  | { kind: "system"; scanQuery: ScanQuery }
  | { kind: "tickers"; tickers: ReadonlyArray<string> };

export interface SnapshotSubscription {
  dispose(): void;
  refreshNow(): void;
  subscribe(listener: () => void): () => void;
  getLastRunAt(): number | null;
  getRefreshing(): boolean;
}

const SNAPSHOT_COLUMNS = [
  "open",
  "high",
  "low",
  "close",
  "volume",
  "daily-bar.time",
  "change",
  "change_abs",
] as const;

const SNAPSHOT_PAGE_SIZE = 5_000;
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
  inflight: Promise<void> | null;
  cancelCurrentTick: boolean;
  wasInSession: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

const pollers = new Map<string, Poller>();

function canonScanQuery(q: ScanQuery): Record<string, unknown> {
  return {
    m: q.markets !== undefined ? [...q.markets].sort() : [],
    e: q.exchanges !== undefined ? [...q.exchanges].sort() : [],
    s: q.sort_by ?? "",
    o: q.sort_order ?? "",
  };
}

function pollerKey(spec: SnapshotSpec): string {
  if (spec.kind === "system") {
    return JSON.stringify({ k: "sys", q: canonScanQuery(spec.scanQuery) });
  }
  const sorted = [...spec.tickers].sort();
  return JSON.stringify({ k: "tick", t: sorted });
}

function minCadence(p: Poller): number {
  let min = 10_000;
  for (const sub of p.subscribers) {
    if (sub.cadenceMs < min) min = sub.cadenceMs;
  }
  return Math.max(1_000, min);
}

function pollerInSession(spec: SnapshotSpec): boolean {
  if (spec.kind === "system") {
    return isAnyMarketOpen(
      spec.scanQuery.markets ?? [],
      spec.scanQuery.exchanges ?? [],
    );
  }
  const exchanges = new Set<string>();
  for (const sym of spec.tickers) {
    const x = exchangeOf(sym);
    if (x.length > 0) exchanges.add(x);
  }
  return isAnyMarketOpen([], [...exchanges]);
}

let documentHidden =
  typeof document !== "undefined" ? document.visibilityState === "hidden" : false;

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    const nextHidden = document.visibilityState === "hidden";
    if (nextHidden === documentHidden) return;
    documentHidden = nextHidden;
    if (documentHidden) {
      for (const p of pollers.values()) clearPollerTimer(p);
    } else {
      for (const p of pollers.values()) {
        if (p.subscribers.size > 0) scheduleTick(p, 0);
      }
    }
  });
}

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

function getOrCreatePoller(spec: SnapshotSpec): Poller {
  const key = pollerKey(spec);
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
      wasInSession: true,
      timer: null,
    };
    pollers.set(key, p);
  }
  return p;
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
    void runTick(p, false);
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
    scheduleTick(p, Math.min(PAUSED_RECHECK_MS, cadence * 6));
  }
  p.wasInSession = open;
}

async function runTick(p: Poller, manual: boolean): Promise<void> {
  if (p.subscribers.size === 0) return;
  if (p.inflight !== null) return;

  const open = pollerInSession(p.spec);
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
      const resp = await fetchScan(query);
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
    const resp = await fetchScan(query);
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
  const chp = d[6];
  const ch = d[7];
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
  applyScanSnapshot(symbol, {
    t,
    o,
    h,
    l,
    c,
    v,
    ch: typeof ch === "number" ? ch : undefined,
    chp: typeof chp === "number" ? chp : undefined,
  });
}

export function subscribeSnapshot(
  spec: SnapshotSpec,
  opts: { cadenceMs: number },
): SnapshotSubscription {
  const poller = getOrCreatePoller(spec);
  const sub: Subscriber = { cadenceMs: opts.cadenceMs, listener: null };
  poller.subscribers.add(sub);

  const isFirst = poller.subscribers.size === 1;
  if (isFirst && !documentHidden) {
    scheduleTick(poller, 0);
  } else if (poller.lastRunAt !== null) {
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
      clearPollerTimer(poller);
      void runTick(poller, true);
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

export function coldLoadSystemScan(
  scanQuery: ScanQuery,
  fieldOrder: ReadonlyArray<string>,
): Promise<ColdLoadResult> {
  const key = coldLoadKey(scanQuery, fieldOrder);
  const existing = inflightColdLoads.get(key);
  if (existing !== undefined) return existing.promise;

  const promise = (async (): Promise<ColdLoadResult> => {
    try {
      const symbols: string[] = [];
      const staticBySymbol = new Map<string, StaticBag>();
      const COLD_PAGE_SIZE = 5_000;
      let offset = 0;
      for (;;) {
        const page = await fetchScan({
          ...scanQuery,
          columns: [
            ...fieldOrder,
            "open",
            "high",
            "low",
            "close",
            "volume",
            "daily-bar.time",
            "change",
            "change_abs",
          ],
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

          const o = entry.d[fieldOrder.length];
          const h = entry.d[fieldOrder.length + 1];
          const l = entry.d[fieldOrder.length + 2];
          const c = entry.d[fieldOrder.length + 3];
          const v = entry.d[fieldOrder.length + 4];
          const t = entry.d[fieldOrder.length + 5];
          const chp = entry.d[fieldOrder.length + 6];
          const ch = entry.d[fieldOrder.length + 7];
          if (typeof t === "number" && typeof c === "number") {
            applyScanSnapshot(entry.s, {
              t,
              o: Number(o),
              h: Number(h),
              l: Number(l),
              c,
              v: Number(v),
              ch: typeof ch === "number" ? ch : undefined,
              chp: typeof chp === "number" ? chp : undefined,
            });
          }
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

export async function coldLoadTickersScan(
  tickers: ReadonlyArray<string>,
  fieldOrder: ReadonlyArray<string>,
): Promise<Map<string, StaticBag>> {
  const staticBySymbol = new Map<string, StaticBag>();
  if (tickers.length === 0) return staticBySymbol;

  const PAGE_SIZE = 5_000;
  for (let offset = 0; offset < tickers.length; offset += PAGE_SIZE) {
    const slice = tickers.slice(offset, offset + PAGE_SIZE);
    try {
      const resp = await fetchScan({
        symbols: { tickers: [...slice] },
        columns: [
          ...fieldOrder,
          "open",
          "high",
          "low",
          "close",
          "volume",
          "daily-bar.time",
          "change",
          "change_abs",
        ],
        range: [0, slice.length],
      });
      for (const entry of resp.data) {
        const fields: StaticBag = {};
        fieldOrder.forEach((field, i) => {
          const v = entry.d[i];
          if (typeof v === "string" || typeof v === "number" || v === null) {
            fields[field] = v;
          }
        });
        staticBySymbol.set(entry.s, fields);

        const o = entry.d[fieldOrder.length];
        const h = entry.d[fieldOrder.length + 1];
        const l = entry.d[fieldOrder.length + 2];
        const c = entry.d[fieldOrder.length + 3];
        const v = entry.d[fieldOrder.length + 4];
        const t = entry.d[fieldOrder.length + 5];
        const chp = entry.d[fieldOrder.length + 6];
        const ch = entry.d[fieldOrder.length + 7];
        if (typeof t === "number" && typeof c === "number") {
          applyScanSnapshot(entry.s, {
            t,
            o: Number(o),
            h: Number(h),
            l: Number(l),
            c,
            v: Number(v),
            ch: typeof ch === "number" ? ch : undefined,
            chp: typeof chp === "number" ? chp : undefined,
          });
        }
      }
    } catch (err) {
      console.warn("[scan-scheduler] coldLoadTickersScan failed:", err);
    }
  }
  return staticBySymbol;
}
