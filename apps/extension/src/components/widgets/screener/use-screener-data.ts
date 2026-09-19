/**
 * Resolves a list id + a column set into rows of live screener data.
 *
 * Pipeline:
 *   1. Resolve the List by id — system preset or user-defined.
 *   2. POST /scan to materialise the symbol universe AND grab one-shot
 *      static columns from TradingView (sector, market cap, last close).
 *   3. Pre-compile every formula column (parse → AST + lookback).
 *   4. Subscribe to live quotes via the bus — per-symbol updates to
 *      `lp`, `chp`, `volume` etc. fill the built-in Last/Chg %/Volume
 *      columns. Quotes do NOT touch the bars cache.
 *   4b. Poll /scan every 10s with OHLCV + daily-bar.time columns and
 *      feed each row into the bars cache via `applyScanSnapshot`. This
 *      replaces the old quote-driven 1D-bar mutation: TV's per-symbol
 *      quote stream gets rate-limited at scale, and formulas only need
 *      near-realtime updates anyway.
 *   5. Open a streaming bars subscription per `(symbol × formula timeframe)`
 *      — initial bars + live `bar_update` push from the proxy keep the
 *      bars cache fresh at the actual requested timeframe.
 *   6. Render-time row builder reads `quote` + bars cache and computes every
 *      column's `value`.
 */

import type { List } from "@terminal/shared";
import {
  computeLookback,
  evaluate,
  evaluateLast,
  FormulaError,
  parse,
  tailSlice,
  type Node,
} from "@terminal/shared";
import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type { QuoteData, ScanQuery } from "../../../lib/protocol.js";
import {
  cacheKeyForScanQuery,
  enrichFromCache,
  readSymbolCache,
  readSymbolCacheByIndex,
  staticBagFromMeta,
  STATIC_FIELD_ORDER,
} from "../../../lib/symbols-cache.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";

import {
  applyQuotesSnapshot,
  getState as getBarsState,
  getSymbolVersion,
  getView,
  prefetchBars,
  refreshBars,
  subscribeBars,
  subscribeToCache,
  type BarsState,
} from "./bars-cache.js";
import { getBuiltInList, isBuiltInListId } from "./built-in-lists.js";
import {
  coldLoadSystemScan,
  subscribeSnapshot,
  type SnapshotSpec,
} from "./scan-scheduler.js";
import {
  type BuiltinField,
  type ColumnValue,
  type ScreenerColumn,
  type ScreenerSort,
} from "./types.js";

/**
 * Map of scan field → value for one row. Populated either from the on-disk
 * symbol cache (`staticBagFromMeta`) or from a paginated /scan response.
 *
 * The base set of fields lives in `STATIC_FIELD_ORDER` over in
 * `lib/symbols-cache.ts` — that's the single source of truth shared by
 * the SyncDialog runner and the screener data hook.
 */
type StaticBag = Record<string, string | number | null>;

export interface ScreenerRow {
  symbol: string;
  name: string;
  description: string;
  /** Live quote — partial; fields fill in as ticks arrive. */
  quote: QuoteData;
  /** One-shot static fields from /scan. */
  static: StaticBag;
  /** Computed value per column id. */
  values: Record<string, ColumnValue>;
  /**
   * Per-formula-column status — only populated for formula columns. Built-in
   * columns are always "loaded" and not tracked here.
   */
  cellStates: Record<string, BarsState | "compile-error">;
}

export type ScreenerStatus = "idle" | "loading" | "ready" | "error" | "empty";

export interface ScreenerData {
  rows: ScreenerRow[];
  status: ScreenerStatus;
  error?: string;
  listName: string | null;
  /**
   * Push the current viewport's visible symbol slice. The hook uses this to
   * scope the live-quote subscription to what the user can actually see.
   *
   * TradingView's WS upstream caps at ~1200 active quote symbols per
   * connection — subscribing to a 3 000-symbol universe silently drops
   * everything past the cap. The screener is virtualized (≤ 60 rows on
   * screen at once), so there's no point paying for quotes the user can't
   * see. Caller should debounce so scroll bursts don't churn subscriptions.
   */
  setVisibleSymbols: (symbols: ReadonlyArray<string>) => void;
  /**
   * `true` while the cold-load chunked build is still walking the
   * universe. Filter and sort do **not** apply to `rows` while this is
   * true — caller can show a "Building columns…" indicator so the user
   * understands the table will reflow once compute finishes.
   */
  building: boolean;
  /**
   * Size of the resolved universe *before* per-column filters are
   * applied. The widget pairs this with `rows.length` to render a
   * "filtered / total" status counter — so the user can tell at a
   * glance how many symbols their filter is hiding.
   */
  totalCount: number;
  /**
   * Count of rows passing the active filter. Held stable across
   * transient quote-tick lag (when the chunked build hasn't yet
   * recomputed for a fresh `baseRows` reference) so the footer
   * counter doesn't flicker between filtered and unfiltered values.
   */
  filteredCount: number;
  /**
   * `Date.now()` at the moment the most recent /scan snapshot finished.
   * `null` before the first snapshot completes, or after a list switch
   * resets it. The widget uses this to render "refreshed Ns ago".
   */
  lastSnapshotAt: number | null;
  /**
   * Resolved /scan poll interval in milliseconds (clamped against
   * `SNAPSHOT_INTERVAL_MIN/MAX_SECONDS`). Surfaces so the widget can
   * render a "next in Ms" countdown without re-doing the clamp.
   */
  snapshotIntervalMs: number;
  /**
   * `true` while a /scan snapshot is in flight. Used to drive the
   * "refreshing…" label and disable the manual refresh button.
   */
  refreshing: boolean;
  /**
   * Trigger an off-cycle /scan snapshot. No-op if a snapshot is
   * already in flight. Resets the auto-poll cadence so the next
   * automatic refresh happens `snapshotIntervalMs` after this manual
   * one — not sooner.
   */
  refreshNow: () => void;
}

interface CompiledFormula {
  ast: Node | null;
  lookback: number;
  error?: string;
}

interface CompiledColumns {
  columns: ScreenerColumn[];
  formulas: Map<string, CompiledFormula>;
}

function compileColumns(columns: ScreenerColumn[]): CompiledColumns {
  const formulas = new Map<string, CompiledFormula>();
  for (const col of columns) {
    if (col.kind !== "formula" && col.kind !== "condition") continue;
    try {
      const ast = parse(col.formula);
      const lookback = computeLookback(ast);
      formulas.set(col.id, { ast, lookback });
    } catch (err) {
      formulas.set(col.id, {
        ast: null,
        lookback: 0,
        error: err instanceof FormulaError ? err.userMessage : String(err),
      });
    }
  }
  return { columns, formulas };
}

function useResolvedList(listId: string | null) {
  const userLists = usePrefsStore((s) => s.lists);
  return useMemo(() => {
    if (listId === null) return null;
    if (isBuiltInListId(listId)) return getBuiltInList(listId) ?? null;
    return userLists.find((l) => l.id === listId) ?? null;
  }, [listId, userLists]);
}

/**
 * Resolve a list — system / simple / color / combo — into a flat universe
 * of symbols plus the static metadata bag used by scan-columns and pre-quote
 * fallbacks.
 *
 * The resolution path branches on `list.type`:
 *
 *   - **system**: prefer the on-disk symbol cache (written by SyncDialog);
 *     fall back to a paginated /scan when the cache is missing or the user
 *     has scan-columns outside `STATIC_FIELD_ORDER` (which the cache doesn't
 *     cover).
 *   - **simple / color**: the symbol list is authored directly by the user;
 *     no static bag is available (those lists don't ship metadata).
 *   - **combo**: recursively resolve each `sourceListIds` member and union
 *     the results. `visited` guards against accidental cycles.
 *
 * Returns `null` when `cancel()` flips true mid-resolution.
 */
async function resolveUniverse(
  list: List,
  args: {
    extraScanFields: ReadonlyArray<string>;
    /** All known user lists, for recursive combo resolution. */
    userLists: ReadonlyArray<List>;
    isCancelled: () => boolean;
    visited: Set<string>;
  },
): Promise<{
  symbols: string[];
  staticBySymbol: Map<string, StaticBag>;
} | null> {
  const { extraScanFields, userLists, isCancelled, visited } = args;
  if (visited.has(list.id)) {
    // Cycle in combo membership — bail with empty contribution.
    return { symbols: [], staticBySymbol: new Map() };
  }
  visited.add(list.id);

  // ── System lists: cache → /scan fallback ─────────────────────────
  if (list.type === "system" && list.scanQuery !== undefined) {
    // Index-filtered system list (sys:idx:*) — load the source-market's
    // symbol cache and filter client-side by `idx` membership. The
    // proxy can't filter on TV's `indexes` column directly; we get
    // around it by storing the array in our cache during sync.
    if (list.indexFilter !== undefined && list.indexCacheKey !== undefined) {
      return resolveIndexUniverse(
        list.indexFilter,
        list.indexCacheKey,
        isCancelled,
      );
    }
    return resolveSystemUniverse(list.scanQuery, extraScanFields, isCancelled);
  }

  // ── Combo lists: union of resolved members ───────────────────────
  if (list.type === "combo") {
    const members = list.sourceListIds ?? [];
    const seen = new Set<string>();
    const symbols: string[] = [];
    const staticBySymbol = new Map<string, StaticBag>();

    for (const memberId of members) {
      if (isCancelled()) return null;
      const memberList = isBuiltInListId(memberId)
        ? getBuiltInList(memberId) ?? null
        : userLists.find((l) => l.id === memberId) ?? null;
      if (memberList === null) continue;

      const result = await resolveUniverse(memberList, {
        extraScanFields,
        userLists,
        isCancelled,
        visited,
      });
      if (result === null) return null;

      for (const sym of result.symbols) {
        if (seen.has(sym)) continue;
        seen.add(sym);
        symbols.push(sym);
      }
      // Merge static bags — first member wins (system members usually carry
      // the metadata; user-curated members add to the universe but supply
      // none).
      for (const [sym, bag] of result.staticBySymbol) {
        if (!staticBySymbol.has(sym)) staticBySymbol.set(sym, bag);
      }
    }

    // Symbols contributed only by simple/color members (no system source
    // covering them) come back without metadata. Try the on-disk symbol
    // cache as a fallback so the Name column shows "Reliance Industries"
    // instead of "NSE:RELIANCE" when the user has previously synced.
    await enrichFromCache(symbols, staticBySymbol);

    return { symbols, staticBySymbol };
  }

  // ── Simple / color lists: direct symbol array, no static metadata ──
  // Same fallback as combo: pull from the symbol cache when available.
  const symbols = [...list.symbols];
  const staticBySymbol = new Map<string, StaticBag>();
  await enrichFromCache(symbols, staticBySymbol);
  return { symbols, staticBySymbol };
}

/**
 * Resolve an index-membership system list (e.g. `sys:idx:NIFTY 50`) by
 * filtering the local symbol cache. Requires `cacheKey`'s file to exist
 * — typically populated by SyncDialog. When the cache is missing or
 * empty for the requested index, we return an empty universe; the
 * screener UI surfaces an "empty" state and the user can be prompted
 * via the toolbar to run a sync.
 *
 * No network fallback: TV's scanner can't filter by `indexes` natively,
 * so the only path is the local cache.
 */
async function resolveIndexUniverse(
  indexName: string,
  cacheKey: string,
  isCancelled: () => boolean,
): Promise<{ symbols: string[]; staticBySymbol: Map<string, StaticBag> }> {
  const matched = await readSymbolCacheByIndex(cacheKey, indexName);
  const symbols: string[] = [];
  const staticBySymbol = new Map<string, StaticBag>();
  if (isCancelled() || matched === null) {
    return { symbols, staticBySymbol };
  }
  for (const meta of matched) {
    symbols.push(meta.s);
    staticBySymbol.set(meta.s, staticBagFromMeta(meta));
  }
  return { symbols, staticBySymbol };
}

/**
 * Walk a system list's scan query — cache-first, network-fallback.
 *
 * If the user has added scan columns outside the cached field set
 * (`STATIC_FIELD_ORDER`), we have no choice but to /scan, since the cache
 * doesn't carry those fields.
 */
async function resolveSystemUniverse(
  scanQuery: ScanQuery,
  extraScanFields: ReadonlyArray<string>,
  isCancelled: () => boolean,
): Promise<{ symbols: string[]; staticBySymbol: Map<string, StaticBag> }> {
  const symbols: string[] = [];
  const staticBySymbol = new Map<string, StaticBag>();

  const cacheCovers = extraScanFields.every((f) =>
    (STATIC_FIELD_ORDER as ReadonlyArray<string>).includes(f),
  );

  if (cacheCovers) {
    const key = cacheKeyForScanQuery(scanQuery);
    const cached = await readSymbolCache(key);
    if (isCancelled()) return { symbols, staticBySymbol };
    if (cached !== null && cached.symbols.length > 0) {
      for (const meta of cached.symbols) {
        symbols.push(meta.s);
        staticBySymbol.set(meta.s, staticBagFromMeta(meta));
      }
      return { symbols, staticBySymbol };
    }
  }

  // Cache miss (or extra fields needed) — fall back to paginated /scan
  // via the shared scheduler so concurrent mounts (e.g. opening a second
  // NSE screener while the first is still cold-loading) collapse to one
  // upstream walk.
  const fieldOrder = uniq([
    ...(STATIC_FIELD_ORDER as ReadonlyArray<string>),
    ...extraScanFields,
  ]);
  const result = await coldLoadSystemScan(scanQuery, fieldOrder);
  if (isCancelled()) return { symbols, staticBySymbol };
  for (const sym of result.symbols) symbols.push(sym);
  for (const [sym, bag] of result.staticBySymbol) {
    staticBySymbol.set(sym, { ...bag });
  }
  return { symbols, staticBySymbol };
}

function uniq<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}

// ─── Periodic /scan snapshot — keeps today's 1D bar fresh ────────────────
//
// Replaces the old quote-driven `applyQuote` path (which couldn't keep up
// with universes of 3 000+ symbols). The actual polling logic and request
// shaping live in `scan-scheduler.ts` — that module fans many widgets
// onto a single shared loop per universe so opening N screeners on the
// same NSE list pays one `/scan` per cycle instead of N. The hook here
// just registers a subscription and reflects the shared state into local
// React state for the UI.
//
// Cadence is user-configurable via `settings.screenerSnapshotRefreshSeconds`.

const SNAPSHOT_INTERVAL_MIN_SECONDS = 5;
const SNAPSHOT_INTERVAL_MAX_SECONDS = 300;

/**
 * True when the list defines a TV market scope (markets/exchanges) we can
 * pass to `/scan` directly. All system lists carry a `scanQuery` that
 * describes the underlying universe — including index-filtered ones like
 * `sys:idx:NIFTY 50`, whose scanQuery is the full NSE/india market. We
 * refresh against the *whole* market scope rather than enumerating the
 * 50 index members, so:
 *   - the bars cache fills for the entire market in one pass (other
 *     screener panels covering NSE benefit from the same refresh);
 *   - we don't pay per-ticker pagination cost for narrow index lists.
 *
 * User-curated lists (simple / color / combo) don't define a market —
 * they're an arbitrary basket of tickers — so those still go through
 * the ticker-explicit `tickers: [...]` path.
 */
function listUsesSystemScope(list: List): boolean {
  return list.type === "system" && list.scanQuery !== undefined;
}

/**
 * Build the `SnapshotSpec` the scheduler keys its poller off. System-scope
 * lists pool with every other widget that resolves to the same scanQuery;
 * ticker-explicit lists pool by sorted ticker set.
 */
function snapshotSpecFor(
  list: List,
  symbols: ReadonlyArray<string>,
): SnapshotSpec | null {
  if (listUsesSystemScope(list)) {
    return { kind: "system", scanQuery: list.scanQuery! };
  }
  if (symbols.length === 0) return null;
  return { kind: "tickers", tickers: symbols };
}

// Module-level "version" counter — bumped on every bars-cache notify.
let barsCacheVersion = 0;
subscribeToCache(() => {
  barsCacheVersion++;
});
function getBarsCacheVersion(): number {
  return barsCacheVersion;
}

/** Force a re-render whenever the bars cache mutates. */
function useBarsCacheTick(): number {
  return useSyncExternalStore(
    subscribeToCache,
    getBarsCacheVersion,
    getBarsCacheVersion,
  );
}

interface BaseRow {
  symbol: string;
  name: string;
  description: string;
  quote: QuoteData;
  static: StaticBag;
}

export function useScreenerData(
  listId: string | null,
  columns: ScreenerColumn[],
  sort: ScreenerSort | null = null,
  /** When true, all per-column `filter` states are ignored (FilterX toggle). */
  bypassFilters = false,
  /**
   * When `false`, filter membership is frozen: the symbols passing the
   * filter at the moment of the transition (or the next time the filter
   * columns change while frozen) are snapshotted, and subsequent ticks
   * keep that membership instead of re-running the predicates. Cell
   * values still update live. Default `true` (historical behaviour).
   */
  liveFilter = true,
): ScreenerData {
  const list = useResolvedList(listId);
  const bus = useMemo(() => getBusClient(), []);
  const compiled = useMemo(() => compileColumns(columns), [columns]);
  // Combo resolution needs to traverse all known user lists; the system
  // catalog is a constant pulled inside `resolveUniverse`.
  const userLists = usePrefsStore((s) => s.lists);
  const snapshotRefreshSeconds = usePrefsStore(
    (s) => s.settings.screenerSnapshotRefreshSeconds,
  );

  // Stable string fingerprint of "what would change the resolved universe".
  // Used as the effect dep so the universe-resolution + quote-subscription
  // chain doesn't re-fire on every unrelated `userLists` change (e.g. a
  // color-ribbon click on a different row would otherwise tear down and
  // re-establish every quote subscription on the screener — observed as
  // "Last/Chg %/Volume stay '—' for simple/combo lists").
  const resolveKey = useMemo(() => {
    if (list === null) return "null";
    const parts: string[] = [list.id, list.type];
    if (list.type === "simple" || list.type === "color") {
      parts.push(list.symbols.join("|"));
    } else if (list.type === "combo") {
      parts.push((list.sourceListIds ?? []).join("|"));
      // Include each member's content fingerprint — that way the combo
      // re-resolves when a source list's symbols change (e.g. ribbon-add a
      // symbol to a color list that the combo includes), but stays stable
      // for unrelated user-list mutations.
      for (const memberId of list.sourceListIds ?? []) {
        const member = isBuiltInListId(memberId)
          ? getBuiltInList(memberId) ?? null
          : userLists.find((l) => l.id === memberId) ?? null;
        if (member === null) continue;
        if (member.type === "system") {
          // System member: scanQuery is fixed by id, no fingerprint needed.
          continue;
        }
        parts.push(`${memberId}#${member.symbols.join(",")}`);
      }
    }
    // System lists: scanQuery is fixed by id; no extra fingerprint needed.
    return parts.join("•");
  }, [list, userLists]);

  const [baseRows, setBaseRows] = useState<BaseRow[]>([]);
  const baseRowsRef = useRef<BaseRow[]>(baseRows);
  baseRowsRef.current = baseRows;
  const [status, setStatus] = useState<ScreenerStatus>("idle");
  const [error, setError] = useState<string | undefined>(undefined);
  const symbolsRef = useRef<string[]>([]);

  // Symbols currently in the rendered viewport — drives the live-quote
  // subscription. Stored as a sorted CSV so we can use it as an effect dep
  // without needing structural array compares.
  const [visibleKey, setVisibleKey] = useState<string>("");
  const visibleSymbolsRef = useRef<readonly string[]>([]);
  const setVisibleSymbols = useCallback(
    (symbols: ReadonlyArray<string>) => {
      const sorted = [...new Set(symbols)].sort();
      const key = sorted.join(",");
      if (key === visibleSymbolsRef.current.join(",")) return;
      visibleSymbolsRef.current = sorted;
      setVisibleKey(key);
    },
    [],
  );

  // ─── Steps 1 & 2: resolve universe + static columns ──────────────────
  useEffect(() => {
    if (list === null) {
      setStatus("idle");
      setBaseRows([]);
      return;
    }
    let cancelled = false;
    setStatus("loading");
    setError(undefined);

    const run = async (): Promise<void> => {
      try {
        // User-added scan columns. The cache covers `STATIC_FIELD_ORDER`;
        // anything outside that triggers a /scan inside `resolveUniverse`.
        const extraScanFields: string[] = [];
        for (const col of compiled.columns) {
          if (col.kind === "scan") extraScanFields.push(col.field);
        }

        const resolved = await resolveUniverse(list, {
          extraScanFields,
          userLists,
          isCancelled: () => cancelled,
          visited: new Set<string>(),
        });
        if (cancelled || resolved === null) return;

        const { symbols: universe, staticBySymbol } = resolved;

        const rows: BaseRow[] = universe.map((symbol) => {
          const stat = staticBySymbol.get(symbol) ?? {};
          return {
            symbol,
            name: typeof stat.name === "string" ? stat.name : symbol,
            description:
              typeof stat.description === "string" ? stat.description : "",
            quote: {},
            static: stat,
          };
        });

        if (rows.length === 0) {
          setStatus("empty");
          setBaseRows([]);
          symbolsRef.current = [];
          return;
        }

        symbolsRef.current = universe;
        setBaseRows(rows);
        setStatus("ready");
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setError(err instanceof Error ? err.message : "scan failed");
        setBaseRows([]);
        symbolsRef.current = [];
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
    // Deps:
    //   - resolveKey:    universe fingerprint (cheap string). Re-fires only
    //                    when the actual symbol set would change.
    //   - scanFieldsKey: re-fire when the user adds/removes a scan column.
    //   - bus:           singleton, never changes — included for lint hygiene.
    // `userLists` is intentionally NOT a dep — it changes on every prefs
    // mutation (e.g. ribbon clicks); resolveKey already captures the parts
    // we care about.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveKey, compiledScanFieldsKey(compiled), bus]);

  // ─── Step 3: subscribe to live quotes; mutate bars cache + base rows ─
  useEffect(() => {
    if (status !== "ready") return;
    const symbols = visibleSymbolsRef.current;
    if (symbols.length === 0) return;

    // Quote ticks fire 10s of times per second across the universe. Without
    // batching, each tick allocates a fresh 3 000-row array via `prev.map`,
    // and `startTransition` ends up perpetually deferring commits — the UI
    // looks frozen on big lists. Batch all incoming quote merges into a
    // single per-frame flush so each animation frame produces exactly one
    // O(N) pass regardless of how many ticks landed in that frame.
    const pending = new Map<string, QuoteData>();
    let rafId: number | null = null;
    const flush = (): void => {
      rafId = null;
      if (pending.size === 0) return;
      const snapshot = new Map(pending);
      pending.clear();
      applyQuotesSnapshot(snapshot);
      startTransition(() => {
        setBaseRows((prev) => {
          let changed = false;
          const next = prev.map((row) => {
            const data = snapshot.get(row.symbol);
            if (data === undefined) return row;
            const merged: QuoteData = { ...row.quote, ...data };
            if (sameQuote(row.quote, merged)) return row;
            changed = true;
            return { ...row, quote: merged };
          });
          return changed ? next : prev;
        });
      });
    };

    const hints: Record<
      string,
      { isin?: string | null; type?: string | null; ticker?: string | null }
    > = {};
    const baseRows = baseRowsRef.current;
    const rowBySym = new Map<string, BaseRow>();
    for (const r of baseRows) {
      rowBySym.set(r.symbol, r);
    }
    for (const sym of symbols) {
      const row = rowBySym.get(sym);
      if (row) {
        const isin =
          typeof row.static.isin === "string" && row.static.isin.length > 0
            ? row.static.isin
            : undefined;
        const type =
          typeof row.static.type === "string" && row.static.type.length > 0
            ? row.static.type
            : undefined;
        const ticker = row.name || undefined;
        if (isin || type || ticker) {
          hints[sym] = { isin, type, ticker };
        }
      }
    }

    const unsubscribe = bus.subscribe(
      symbols,
      (symbol, data) => {
        // Quotes drive the built-in Last / Chg % / Volume row columns and feed
        // directly into the bars cache for live 1D candle & formula updates.
        const prev = pending.get(symbol);
        pending.set(symbol, prev !== undefined ? { ...prev, ...data } : data);
        if (rafId === null) {
          rafId =
            typeof requestAnimationFrame !== "undefined"
              ? requestAnimationFrame(flush)
              : (setTimeout(flush, 16) as unknown as number);
        }
      },
      hints,
    );
    return () => {
      unsubscribe();
      if (rafId !== null) {
        if (typeof cancelAnimationFrame !== "undefined") {
          cancelAnimationFrame(rafId);
        } else {
          clearTimeout(rafId);
        }
        rafId = null;
      }
      pending.clear();
    };
    // visibleKey changes when the viewport's symbol set changes — that's
    // the signal to tear down the old subscription and bind a new one.
  }, [status, bus, visibleKey]);

  // ─── Step 4: stream bars per (symbol × formula timeframe) ──────────
  useEffect(() => {
    if (status !== "ready") return;
    const symbols = symbolsRef.current;
    if (symbols.length === 0) return;
    if (compiled.formulas.size === 0) return;

    // Maximum lookback we need per timeframe across all formula columns.
    // Condition columns evaluate the same expression engine, so they need
    // the same bar history.
    const byTimeframe = new Map<string, number>();
    for (const col of compiled.columns) {
      if (col.kind !== "formula" && col.kind !== "condition") continue;
      const comp = compiled.formulas.get(col.id);
      if (comp === undefined || comp.error !== undefined) continue;
      const prev = byTimeframe.get(col.timeframe) ?? 0;
      if (comp.lookback > prev) byTimeframe.set(col.timeframe, comp.lookback);
    }

    // Warm IDB cache in a single transaction before opening per-symbol
    // subscriptions. Without this, each `subscribeBars` call below opens
    // its own IDB transaction (3000+ symbols × N timeframes = thousands of
    // round-trips, observed as multi-second cold-load lag for formula
    // columns). The batch read populates entries as "loaded" so the
    // subsequent `subscribeBars` calls short-circuit without re-reading.
    let cancelled = false;
    const disposers: Array<() => void> = [];
    void (async () => {
      try {
        await prefetchBars(symbols, [...byTimeframe.keys()]);
      } catch {
        // prefetchBars already logs; swallow and fall through to per-symbol path.
      }
      if (cancelled) return;
      for (const symbol of symbols) {
        for (const [tf, lookback] of byTimeframe) {
          disposers.push(subscribeBars(symbol, tf, lookback));
        }
      }
    })();
    return () => {
      cancelled = true;
      for (const dispose of disposers) dispose();
    };
  }, [status, compiled]);

  // ─── Step 4b: poll /scan to refresh today's 1D bar ─────────────────
  //
  // Replaces the old `applyQuote`-driven 1D bar mutation. One bulk request
  // per cycle keeps formulas near-realtime without subscribing to a quote
  // stream per symbol (which TV rate-limits at scale). Runs whenever the
  // screener is mounted with a resolved universe — no market-hours gate.
  // Cadence is configurable via `settings.screenerSnapshotRefreshSeconds`.
  const snapshotIntervalMs = useMemo(
    () =>
      Math.min(
        SNAPSHOT_INTERVAL_MAX_SECONDS,
        Math.max(SNAPSHOT_INTERVAL_MIN_SECONDS, snapshotRefreshSeconds),
      ) * 1000,
    [snapshotRefreshSeconds],
  );
  const [lastSnapshotAt, setLastSnapshotAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Holds the active scheduler subscription so `refreshNow` can fire it
  // without the consumer needing to wire up an effect. Identity is stable
  // across re-renders; the effect below installs and tears it down based
  // on universe + cadence.
  const subscriptionRef = useRef<ReturnType<typeof subscribeSnapshot> | null>(
    null,
  );

  useEffect(() => {
    if (status !== "ready") return;
    if (list === null) return;
    if (symbolsRef.current.length === 0) return;

    const spec = snapshotSpecFor(list, symbolsRef.current);
    if (spec === null) return;

    const subscription = subscribeSnapshot(spec, {
      cadenceMs: snapshotIntervalMs,
    });
    subscriptionRef.current = subscription;

    const sync = (): void => {
      setLastSnapshotAt(subscription.getLastRunAt());
      setRefreshing(subscription.getRefreshing());
    };
    const off = subscription.subscribe(sync);
    sync();

    return () => {
      off();
      subscription.dispose();
      if (subscriptionRef.current === subscription) {
        subscriptionRef.current = null;
      }
    };
    // `resolveKey` re-fires when the universe identity changes;
    // `snapshotIntervalMs` re-fires when the user retunes cadence.
    // `list` and `symbolsRef` are read at subscribe-time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, resolveKey, snapshotIntervalMs]);

  // Reset snapshot freshness state when the universe changes — a stale
  // "refreshed Ns ago" referring to the previous list would mislead the
  // user. The subscriber's first sync will set it again from the shared
  // poller (which may already have a fresh `lastRunAt` from another
  // widget that was open first).
  useEffect(() => {
    setLastSnapshotAt(null);
    setRefreshing(false);
  }, [resolveKey]);

  const refreshNow = useCallback(() => {
    const subscription = subscriptionRef.current;
    if (subscription === null) return;
    subscription.refreshNow();
  }, []);

  // ─── Step 5: tick on bars-cache mutation so we re-evaluate ───────────
  useBarsCacheTick();

  // ─── Step 6: build rows with computed column values + apply filters + sort ──
  //
  // The `buildRow` pass costs ~one `evaluateLast` per (row × formula column).
  // For 3 000 symbols × 4 formulas that's 12 000 AST walks on cold load —
  // synchronously this blocked paint for several seconds. We chunk the build
  // with a per-frame time budget so the main thread stays responsive: each
  // batch runs until it has consumed ~`FRAME_BUDGET_MS`, then yields via
  // `setTimeout(0)` and resumes on the next macrotask.
  //
  // Per-row identity caching (`buildRowCache`, keyed on row + symbolVer)
  // makes incremental ticks cheap — only the changed symbol's row recomputes,
  // every other row is a cache hit. So this loop is fast on subsequent runs
  // and effectively only chunks during the genuine cold load.

  /**
   * Last successfully-built `ScreenerRow` per symbol. Used as the fallback
   * for rows the chunked build hasn't reached yet — instead of emitting
   * empty placeholders (which made cells flicker to "—" during scroll),
   * we surface whatever values the row had at the previous full build.
   *
   * Keyed by symbol (not BaseRow identity) so it survives `setBaseRows`
   * replacements that produce fresh BaseRow instances for the same
   * universe. Tied to a `compiled` snapshot — when the column set changes,
   * cached rows are invalid (different columns / formulas) and the map
   * gets cleared.
   *
   * Declared *before* `placeholderRows` because the latter reads it during
   * its own initialisation; reversing the order trips a TDZ
   * `ReferenceError`.
   */
  const everBuiltRef = useRef<{
    compiled: CompiledColumns | null;
    rows: Map<string, ScreenerRow>;
  }>({ compiled: null, rows: new Map() });

  // Synchronous placeholders for the current `baseRows`. When the user
  // switches lists, `baseRows` changes in the same render the table renders
  // — without these, the consumer would briefly see the *previous* list's
  // computed rows (the chunked-build state below trails by at least one
  // microtask). Each slot prefers the symbol's last successful build (so
  // re-visits to a symbol keep their values instead of going back to "—"),
  // falling back to an empty-cell row for first-time symbols.
  //
  // Crucial: only reuse the cached row when its *compiled* snapshot matches
  // the currently-rendered column set. Otherwise the cached row's
  // `values` are keyed by the previous compile's column IDs, and the new
  // table tries to read fields that don't exist — `row.values[newId]`
  // comes back `undefined`, which crashed `formatValue` downstream.
  // Adding mini-chart (which calls `useScreenerData` with `[]` columns,
  // a different `compiled` reference) was the trigger.
  const placeholderRows = useMemo<ScreenerRow[]>(() => {
    const everBuiltState = everBuiltRef.current;
    const reuseCache = everBuiltState.compiled === compiled;
    return baseRows.map((row) => {
      if (reuseCache) {
        const cached = everBuiltState.rows.get(row.symbol);
        if (cached !== undefined) return cached;
      }
      return { ...row, values: {}, cellStates: {} };
    });
  }, [baseRows, compiled]);

  // Stable signature of `baseRows`'s symbol *set + order*. Tick mutations
  // preserve length and symbol order (only `quote` fields swap), so this
  // string is constant across quote ticks but flips on a real list switch
  // or universe change. Pairs with `computed.forSymbolSig` so the consumer
  // sees `computed.rows` even when `baseRows` got a fresh array reference
  // from a tick — instead of falling back to placeholders and forcing the
  // "X of Y symbols match" counter to flicker between filtered & unfiltered.
  const baseRowsSig = useMemo(() => {
    if (baseRows.length === 0) return "0";
    const last = baseRows.length - 1;
    return `${baseRows.length}|${baseRows[0]!.symbol}|${baseRows[last >> 1]!.symbol}|${baseRows[last]!.symbol}`;
  }, [baseRows]);

  const [computed, setComputed] = useState<{
    forBaseRows: BaseRow[] | null;
    /** Symbol-set signature for `forBaseRows`. See `baseRowsSig` above. */
    forSymbolSig: string | null;
    /**
     * The `compiled` snapshot the latest result was built against. Used to
     * decide whether the result is genuinely stale (column set changed,
     * cold-load not yet complete) vs just lagging by one tick because
     * `baseRows` swapped while the async build was in flight. The latter
     * happens on every quote tick during market hours and must NOT flip
     * the "building" flag — otherwise the indicator flashes constantly.
     */
    forCompiled: CompiledColumns | null;
    rows: ScreenerRow[];
    /**
     * `true` while the chunked build is still in progress. Filter/sort do
     * not apply during this window because partial results misrepresent
     * which rows pass the filter (an unbuilt row's value is `null`,
     * making it look like a fail-the-filter row when it might actually
     * match once evaluated). The widget can surface this as a "Building…"
     * indicator if it wants.
     */
    building: boolean;
  }>({
    forBaseRows: null,
    forSymbolSig: null,
    forCompiled: null,
    rows: [],
    building: false,
  });

  // Live-filter freeze: when `liveFilter` is false we snapshot the set of
  // symbols passing the filter at the moment of the transition and reuse
  // that membership on subsequent ticks. Re-snapshot when the user edits
  // their filter columns (compiled identity changes) or the universe
  // changes (sig flip on list switch). Cleared when liveFilter flips back
  // to true so the next tick recomputes membership normally.
  const frozenFilterSymbolsRef = useRef<Set<string> | null>(null);
  const frozenFilterCompiledRef = useRef<CompiledColumns | null>(null);
  const frozenFilterSigRef = useRef<string | null>(null);

  useEffect(() => {
    if (baseRows.length === 0) {
      setComputed({
        forBaseRows: baseRows,
        forSymbolSig: baseRowsSig,
        forCompiled: compiled,
        rows: [],
        building: false,
      });
      return;
    }
    let cancelled = false;
    const FRAME_BUDGET_MS = 8;
    const apply = (built: ScreenerRow[]): ScreenerRow[] => {
      const filtered = bypassFilters
        ? built
        : filterRows(built, compiled.columns).rows;
      // Column tier only. Flag membership lives in the widget (it comes
      // from the user's colour lists, not from row data), so the widget's
      // `displayRows` is the authoritative ordering and re-sorts with both
      // tiers. Sorting the partition here without membership would just be
      // work that gets thrown away.
      if (sort === null || sort.column === null) return filtered;
      return sortRows(filtered, { flagged: null, column: sort.column });
    };

    // Build order: visible viewport first, then everything else. The
    // visible window is what the user is staring at — finishing those
    // formula evaluations first means the table appears responsive even
    // though the long tail of off-screen rows is still being built.
    const visible = new Set(visibleSymbolsRef.current);
    const order: number[] = new Array(baseRows.length);
    let head = 0;
    let tail = baseRows.length;
    for (let i = 0; i < baseRows.length; i++) {
      if (visible.has(baseRows[i]!.symbol)) order[head++] = i;
      else order[--tail] = i;
    }

    // Sparse build buffer: each slot is filled by `buildRow` as the loop
    // visits it. Placeholders are *not* eagerly allocated — on the
    // common tick path the loop completes in one synchronous chunk
    // (cache hits) and the buffer ends fully populated. We only
    // materialise placeholders if we yield, and only for slots not yet
    // visited — saves ~3 000 object allocations per quote tick.
    //
    // Reset `everBuiltRef` on column-set change — the cached rows are
    // invalid for the new compiled set (different columns / formulas).
    if (everBuiltRef.current.compiled !== compiled) {
      everBuiltRef.current = { compiled, rows: new Map() };
    }
    const everBuilt = everBuiltRef.current.rows;

    const built: Array<ScreenerRow | undefined> = new Array(baseRows.length);

    // No intermediate setComputed — pushing partial state mid-build was
    // the source of the "filtering shows a building list and then snaps
    // to the real list" flicker. We yield to keep the main thread
    // responsive (so scroll/clicks don't freeze during the build), but
    // *don't* swap rows on screen until the build finishes. The user
    // keeps seeing the previous state until the new state is fully
    // ready, with no transient unfiltered-universe view.
    void (async () => {
      let lastYield = performance.now();
      for (let k = 0; k < order.length; k++) {
        const idx = order[k]!;
        const row = buildRow(baseRows[idx]!, compiled);
        built[idx] = row;
        everBuilt.set(baseRows[idx]!.symbol, row);
        const now = performance.now();
        if (now - lastYield > FRAME_BUDGET_MS && k + 1 < order.length) {
          await new Promise<void>((r) => setTimeout(r, 0));
          if (cancelled) return;
          lastYield = performance.now();
        }
      }
      if (cancelled) return;
      // Final pass — every row has real values. Decide whether to re-run
      // filter+sort (expensive, reorders the table) or reuse the order
      // from the previous apply (cheap, table stays stable while cells
      // continue to flash). Filter is *always* fresh — only the sort
      // reorder is throttled, so rows that newly match the filter
      // appear (at the end), and rows that no longer match disappear,
      // every tick.
      const allBuilt = built as ScreenerRow[];
      let filtered: ScreenerRow[];
      if (bypassFilters) {
        // FilterX toggle wins over live/frozen filter — show every row.
        // Drop the frozen membership too: the next un-bypass should
        // re-snapshot against the user's then-current filter, not stale
        // membership from before they hit FilterX.
        filtered = allBuilt;
        frozenFilterSymbolsRef.current = null;
        frozenFilterCompiledRef.current = null;
        frozenFilterSigRef.current = null;
      } else if (liveFilter) {
        // Live: re-run the predicates on every tick. Drop any frozen
        // snapshot so a subsequent freeze captures fresh membership.
        filtered = filterRows(allBuilt, compiled.columns).rows;
        frozenFilterSymbolsRef.current = null;
        frozenFilterCompiledRef.current = null;
        frozenFilterSigRef.current = null;
      } else {
        // Frozen. Re-snapshot when:
        //   - we have no captured set yet (just transitioned to frozen);
        //   - the user edited filter columns (compiled identity changed);
        //   - the universe identity changed (list switch);
        //   - the last snapshot was taken while cells were still loading.
        //
        // That last case is the important one. `filterRows` deliberately
        // keeps rows whose filter cells are still `idle`/`loading`, so a
        // snapshot taken right after a list opens captures very nearly the
        // whole universe — and because neither `compiled` nor `baseRowsSig`
        // changes afterwards, that permissive membership used to stick
        // forever. The filter looked broken until the user toggled a filter
        // off and on, which changed `compiled` and forced a re-snapshot
        // against loaded data. Marking the snapshot provisional while any
        // cell is pending makes it converge on its own as bars arrive.
        const needsSnapshot =
          frozenFilterSymbolsRef.current === null ||
          frozenFilterCompiledRef.current !== compiled ||
          frozenFilterSigRef.current !== baseRowsSig;
        if (needsSnapshot) {
          const res = filterRows(allBuilt, compiled.columns);
          filtered = res.rows;
          frozenFilterSymbolsRef.current = new Set(
            filtered.map((r) => r.symbol),
          );
          frozenFilterCompiledRef.current = compiled;
          // Leaving the signature null keeps `needsSnapshot` true, so the
          // next build re-filters instead of freezing incomplete data.
          frozenFilterSigRef.current = res.sawPending ? null : baseRowsSig;
        } else {
          const set = frozenFilterSymbolsRef.current!;
          filtered = allBuilt.filter((r) => set.has(r.symbol));
        }
      }

      // useScreenerData no longer owns sort ordering. The screener-widget
      // now manages its own `frozenSortKey` (a list of symbols in
      // sorted order, captured at click time and held until the user
      // re-sorts). That gives the user the explicit "snap once, freeze
      // forever" behaviour they asked for: sort indicator can fade out
      // independently of the actual row order, and quote ticks here
      // pass through filtered rows in natural order — the widget
      // reorders them for display using its frozen key. This hook is
      // now strictly: build → filter → return. Sort is a UI concern.
      const finalRows = filtered;

      // Skip the state update when the result is element-wise identical
      // to what's already on screen. Saves a downstream React render +
      // virtualizer recompute when nothing actually changed for the
      // viewport (e.g. a quote arrived for a row whose cell values
      // didn't move and whose filter membership didn't change).
      setComputed((prev) => {
        if (
          prev.forBaseRows === baseRows &&
          !prev.building &&
          prev.rows.length === finalRows.length
        ) {
          let same = true;
          for (let i = 0; i < finalRows.length; i++) {
            if (prev.rows[i] !== finalRows[i]) {
              same = false;
              break;
            }
          }
          if (same) return prev;
        }
        return {
          forBaseRows: baseRows,
          forSymbolSig: baseRowsSig,
          forCompiled: compiled,
          rows: finalRows,
          building: false,
        };
      });
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRows, compiled, sort, bypassFilters, barsCacheVersion, liveFilter]);

  // If the symbol-set signature matches, `computed.rows` is valid for the
  // *current* universe — even when `computed.forBaseRows !== baseRows`
  // (which happens on every quote tick because `setBaseRows` always swaps
  // the array ref). On a genuine list switch the signature flips and we
  // fall back to `placeholderRows` so the user never sees the previous
  // list's symbols in the new list's window. The `forBaseRows === baseRows`
  // legacy check kept in OR so an exact-array match always wins (covers
  // the freshly-set empty-universe case where sig is "0" both sides).
  const sigMatch =
    computed.forBaseRows === baseRows ||
    computed.forSymbolSig === baseRowsSig;
  const rows = sigMatch ? computed.rows : placeholderRows;

  // Hold the last filtered count across the brief lag between a quote
  // tick mutating `baseRows` and the chunked build's `setComputed` —
  // without this, the widget footer would flash universe-count → filtered
  // for one paint per tick. Resets when the universe changes (sig flip).
  const lastFilteredCountRef = useRef<number>(0);
  const lastFilteredSigRef = useRef<string | null>(null);
  if (sigMatch && computed.forSymbolSig !== null) {
    lastFilteredCountRef.current = computed.rows.length;
    lastFilteredSigRef.current = computed.forSymbolSig;
  } else if (lastFilteredSigRef.current !== baseRowsSig) {
    // Universe changed — drop the stale filtered count so the footer
    // doesn't briefly show "47 of 3000" for a list that no longer
    // contains any of those filtered symbols.
    lastFilteredCountRef.current = baseRows.length;
    lastFilteredSigRef.current = baseRowsSig;
  }
  const filteredCount = sigMatch
    ? computed.rows.length
    : lastFilteredCountRef.current;

  // Building is keyed on `compiled`, not `baseRows`. `baseRows` gets a
  // fresh array reference on every quote tick (each `setBaseRows` produces
  // new objects for changed symbols), so identity-checking it would flip
  // `building` to `true` between every tick render and the trailing
  // setComputed — flashing the "Building columns…" banner continuously
  // during market hours. `compiled` only changes on column edit/add/remove,
  // which is the only time a genuine cold-rebuild happens.
  const building = computed.forCompiled !== compiled;

  return {
    rows,
    status,
    error,
    listName: list?.name ?? null,
    setVisibleSymbols,
    building,
    totalCount: baseRows.length,
    filteredCount,
    lastSnapshotAt,
    snapshotIntervalMs,
    refreshing,
    refreshNow,
  };
}

/**
 * Per-row build cache. Keyed on the `BaseRow` *object identity* — each
 * BaseRow is replaced with a fresh reference only when its quote changes,
 * so unchanged rows hit the cache. Cache value carries the `compiled` and
 * `barsVer` snapshots used to compute it, both checked on lookup so column
 * edits and bar updates correctly invalidate.
 *
 * WeakMap keys auto-clean: when a row falls out of `baseRows` (universe
 * shrank, list switched), the entry becomes garbage-collectable without
 * any explicit reset.
 */
interface CachedRowBuild {
  compiled: CompiledColumns;
  /** Bars version of `row.symbol` at build time (per-symbol counter from
   *  bars-cache). Cache is reused only when the symbol's bars are
   *  unchanged — a quote on AAPL won't invalidate MSFT's row. */
  symbolVer: number;
  built: ScreenerRow;
}
const buildRowCache = new WeakMap<BaseRow, CachedRowBuild>();

function buildRow(
  row: BaseRow,
  compiled: CompiledColumns,
): ScreenerRow {
  const symbolVer = getSymbolVersion(row.symbol);
  const cached = buildRowCache.get(row);
  if (
    cached !== undefined &&
    cached.compiled === compiled &&
    cached.symbolVer === symbolVer
  ) {
    return cached.built;
  }

  const values: Record<string, ColumnValue> = {};
  const cellStates: Record<string, BarsState | "compile-error"> = {};

  for (const col of compiled.columns) {
    if (col.kind === "builtin") {
      values[col.id] = builtinValue(row, col.field);
      continue;
    }
    if (col.kind === "scan") {
      const raw = row.static[col.field];
      if (typeof raw === "number" && Number.isFinite(raw)) {
        values[col.id] = raw;
      } else if (typeof raw === "string" && raw !== "") {
        const n = Number(raw);
        values[col.id] = Number.isFinite(n) ? n : raw;
      } else {
        values[col.id] = raw ?? null;
      }
      continue;
    }
    // formula | condition — same evaluator, different coercion at the end.
    const comp = compiled.formulas.get(col.id);
    if (comp === undefined || comp.error !== undefined || comp.ast === null) {
      values[col.id] = null;
      cellStates[col.id] = "compile-error";
      continue;
    }
    const barsState = getBarsState(row.symbol, col.timeframe);
    cellStates[col.id] = barsState;
    const view = getView(row.symbol, col.timeframe);
    const trueWhen = col.trueWhen ?? "now";
    const trueWhenParam = col.trueWhenParam ?? 1;
    const extraBars = trueWhen !== "now" ? trueWhenParam : 0;

    // Use loaded bar view if available. If no bars loaded in store yet,
    // synthesize a 1-bar fallback view from quote / static data so single-bar
    // and constant expressions (e.g. "1 == 1", "C > 0", "C > 100") evaluate immediately.
    let effectiveView = view;
    if (effectiveView === null || effectiveView.length === 0) {
      const close =
        typeof row.quote.lp === "number" && Number.isFinite(row.quote.lp)
          ? row.quote.lp
          : typeof row.static.close === "number" && Number.isFinite(row.static.close)
            ? row.static.close
            : typeof row.static.close === "string" && Number.isFinite(Number(row.static.close))
              ? Number(row.static.close)
              : null;
      if (close !== null) {
        const vol =
          typeof row.quote.volume === "number" && Number.isFinite(row.quote.volume)
            ? row.quote.volume
            : typeof row.static.volume === "number" && Number.isFinite(row.static.volume)
              ? row.static.volume
              : typeof row.static.volume === "string" && Number.isFinite(Number(row.static.volume))
                ? Number(row.static.volume)
                : 0;
        const op =
          typeof row.quote.open_price === "number" && row.quote.open_price > 0
            ? row.quote.open_price
            : close;
        const hp =
          typeof row.quote.high_price === "number" && row.quote.high_price > 0
            ? Math.max(row.quote.high_price, close)
            : close;
        const lp =
          typeof row.quote.low_price === "number" && row.quote.low_price > 0
            ? Math.min(row.quote.low_price, close)
            : close;
        effectiveView = {
          length: 1,
          open: new Float64Array([op]),
          high: new Float64Array([hp]),
          low: new Float64Array([lp]),
          close: new Float64Array([close]),
          volume: new Float64Array([vol]),
        };
      }
    }

    if (effectiveView === null || effectiveView.length === 0 || effectiveView.length <= extraBars) {
      values[col.id] = null;
      continue;
    }
    try {
      let r: number | boolean | null;
      if (trueWhen === "x_bar_ago") {
        const res = evaluate(comp.ast, effectiveView);
        const i = res.values.length - 1 - trueWhenParam;
        if (i < 0) {
          r = null;
        } else if (res.dtype === "bool") {
          r = res.values[i] === 1;
        } else {
          const v = res.values[i]!;
          r = Number.isFinite(v) ? v : null;
        }
      } else if (trueWhen === "within_last" && col.kind === "condition") {
        // True if the condition held in ANY bar within the last N bars.
        const res = evaluate(comp.ast, effectiveView);
        const start = Math.max(0, res.values.length - trueWhenParam);
        let found = false;
        if (res.dtype === "bool") {
          for (let i = start; i < res.values.length; i++) {
            if (res.values[i] === 1) {
              found = true;
              break;
            }
          }
        } else {
          for (let i = start; i < res.values.length; i++) {
            const v = res.values[i]!;
            if (Number.isFinite(v) && v > 0) {
              found = true;
              break;
            }
          }
        }
        r = found;
      } else {
        const slice = tailSlice(effectiveView, comp.lookback + extraBars);
        r = evaluateLast(comp.ast, slice);
      }
      if (col.kind === "condition") {
        // Condition columns expose booleans directly. Truthiness rule:
        //   - boolean   → as-is
        //   - number    → > 0  (so "C - SMAC50" works as "above 50dma?")
        //   - anything else → null (no value yet)
        if (typeof r === "boolean") values[col.id] = r;
        else if (typeof r === "number" && Number.isFinite(r)) values[col.id] = r > 0;
        else values[col.id] = null;
      } else {
        // formula columns continue to coerce booleans to 1/0 for sort/filter.
        if (typeof r === "number" && Number.isFinite(r)) values[col.id] = r;
        else if (typeof r === "boolean") values[col.id] = r ? 1 : 0;
        else values[col.id] = null;
      }
    } catch {
      values[col.id] = null;
    }
  }
  const built: ScreenerRow = { ...row, values, cellStates };
  buildRowCache.set(row, { compiled, symbolVer, built });
  return built;
}

function builtinValue(row: BaseRow, field: BuiltinField): ColumnValue {
  switch (field) {
    case "symbol": {
      const idx = row.symbol.indexOf(":");
      return idx === -1 ? row.symbol : row.symbol.slice(idx + 1);
    }
    case "name":
      return row.description !== "" ? row.description : row.name;
    case "last":
      return numberOr(row.quote.lp, row.static.close);
    case "chg_pct":
      return numberOr(row.quote.chp, row.static.change);
    case "chg_abs":
      return numberOr(row.quote.ch, row.static.change_abs);
    case "volume":
      return numberOr(row.quote.volume, row.static.volume);
  }
}

function numberOr(
  primary: unknown,
  fallback: string | number | null | undefined,
): ColumnValue {
  if (typeof primary === "number" && Number.isFinite(primary)) return primary;
  if (typeof fallback === "number" && Number.isFinite(fallback)) return fallback;
  if (typeof fallback === "string" && fallback !== "") {
    const n = Number(fallback);
    return Number.isFinite(n) ? n : fallback;
  }
  return null;
}

function sameQuote(a: QuoteData, b: QuoteData): boolean {
  if (a === b) return true;
  const keys = Object.keys(b);
  for (const k of keys) {
    if (a[k] !== b[k]) return false;
  }
  return Object.keys(a).length === keys.length;
}

/** A stable string key over the scan-column field set used by the scan effect. */
function compiledScanFieldsKey(compiled: CompiledColumns): string {
  const fields: string[] = [];
  for (const c of compiled.columns) {
    if (c.kind === "scan") fields.push(c.field);
  }
  fields.sort();
  return fields.join(",");
}

/**
 * Sort rows by the value of the requested column. Numeric values sort
 * numerically; strings sort lexicographically; nulls sort last regardless of
 * direction (so unfilled cells don't outrank real data).
 */
export function sortRows(
  rows: ScreenerRow[],
  sort: ScreenerSort,
  flaggedSymbols?: ReadonlySet<string>,
): ScreenerRow[] {
  if (sort.flagged === null && sort.column === null) return rows;

  // Flagged tier: asc = flagged-first (membership=true outranks false),
  // desc = unflagged-first. Inverts the natural boolean ordering so the
  // menu item "Sort: flagged first" reads as it sounds.
  const fdir = sort.flagged === "asc" ? 1 : -1;
  const col = sort.column;
  const cdir = col !== null && col.direction === "asc" ? 1 : -1;

  const out = [...rows];
  out.sort((a, b) => {
    // Partition first; only fall through to the column tier within a
    // partition. This is what lets "unflagged first, then by market cap"
    // mean both things at once.
    if (sort.flagged !== null) {
      const fa = flaggedSymbols?.has(a.symbol) ?? false;
      const fb = flaggedSymbols?.has(b.symbol) ?? false;
      const d = ((fb ? 1 : 0) - (fa ? 1 : 0)) * fdir;
      if (d !== 0) return d;
    }
    if (col === null) return 0;
    return compareCellValues(a.values[col.columnId], b.values[col.columnId], cdir);
  });
  return out;
}

/**
 * Compare two cell values. Numerics sort numerically, strings
 * lexicographically, and nulls sort last regardless of direction so unfilled
 * cells never outrank real data.
 */
function compareCellValues(
  rawA: ScreenerRow["values"][string] | undefined,
  rawB: ScreenerRow["values"][string] | undefined,
  dir: number,
): number {
  const av = rawA ?? null;
  const bv = rawB ?? null;
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
  if (typeof av === "boolean" && typeof bv === "boolean") {
    return ((av ? 1 : 0) - (bv ? 1 : 0)) * dir;
  }
  return String(av).localeCompare(String(bv)) * dir;
}

/**
 * Drop rows that don't satisfy every column-level filter.
 *
 * Pending vs. failing distinction is critical here. A row's formula cell
 * can be `null` for two very different reasons:
 *
 *   1. **Pending** — the symbol's bars haven't finished loading yet (cell
 *      state is `idle` or `loading`). The formula was never evaluated, so
 *      we don't actually know whether it would pass the filter. Dropping
 *      these rows used to make filtered views *systematically miss
 *      symbols* until the user scrolled them into view (which triggered
 *      bars/quotes and finally produced a value). We now keep pending
 *      rows in the result with empty cells — they'll either stay (pass)
 *      or drop out (fail) once their bars finish loading and the next
 *      build reflects the real value.
 *
 *   2. **Evaluated to null** — bars are loaded but the formula yielded
 *      `null` (e.g. divide by zero, lookback exceeds available history,
 *      compile error). These genuinely fail the filter and are dropped.
 *
 * `bypassFilters` mode skips this entirely (handled by the caller).
 */
function filterRows(
  rows: ScreenerRow[],
  cols: ScreenerColumn[],
): { rows: ScreenerRow[]; sawPending: boolean } {
  const active = cols.filter((c) => (c.filter?.state ?? "off") !== "off");
  if (active.length === 0) return { rows, sawPending: false };
  // Tracks whether any row survived *only* because a filter-relevant cell
  // hadn't loaded yet. Callers that cache membership must not treat such a
  // result as final — see the frozen-filter branch.
  let sawPending = false;
  const out = rows.filter((row) => {
    for (const col of active) {
      const f = col.filter;
      if (f === undefined || f.state === "off") continue;

      // Condition columns: filter on the boolean directly.
      // `active` keeps only TRUE rows, `inactive` keeps only FALSE rows.
      if (col.kind === "condition") {
        const v = row.values[col.id];
        if (typeof v !== "boolean") {
          // Pending bars → keep; evaluated-to-null → drop.
          const state = row.cellStates[col.id];
          if (state === "idle" || state === "loading") {
            sawPending = true;
            continue;
          }
          return false;
        }
        if (f.state === "active" && !v) return false;
        if (f.state === "inactive" && v) return false;
        continue;
      }

      // Numeric / formula columns: threshold compare.
      const op = f.op;
      const threshold = f.params?.[0];
      if (op === undefined || typeof threshold !== "number") continue;
      const v = row.values[col.id];
      if (typeof v !== "number") {
        // Same pending-vs-failed distinction as above.
        const state = row.cellStates[col.id];
        if (state === "idle" || state === "loading") {
          sawPending = true;
          continue;
        }
        return false;
      }
      const matches = op === "gt" ? v > threshold : v < threshold;
      if (f.state === "active" && !matches) return false;
      if (f.state === "inactive" && matches) return false;
    }
    return true;
  });
  return { rows: out, sawPending };
}
