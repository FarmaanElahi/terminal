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
 *      columns. **Quotes do NOT update the bars cache** (they're
 *      1D-aligned; mixing them into multi-timeframe bars would be wrong).
 *   5. Open a streaming bars subscription per `(symbol × formula timeframe)`
 *      — initial bars + live `bar_update` push from the proxy keep the
 *      bars cache fresh at the actual requested timeframe.
 *   6. Render-time row builder reads `quote` + bars cache and computes every
 *      column's `value`.
 */

import type { List } from "@terminal/shared";
import {
  computeLookback,
  evaluateLast,
  FormulaError,
  parse,
  type Node,
} from "@terminal/shared";
import {
  startTransition,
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
  staticBagFromMeta,
  STATIC_FIELD_ORDER,
} from "../../../lib/symbols-cache.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";

import {
  applyQuote,
  getState as getBarsState,
  getView,
  subscribeBars,
  subscribeToCache,
  type BarsState,
} from "./bars-cache.js";
import { getBuiltInList, isBuiltInListId } from "./built-in-lists.js";
import type {
  BuiltinField,
  ColumnValue,
  ScreenerColumn,
  SortState,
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

  // Cache miss (or extra fields needed) — fall back to paginated /scan.
  const fieldOrder = uniq([
    ...(STATIC_FIELD_ORDER as ReadonlyArray<string>),
    ...extraScanFields,
  ]);
  const SCAN_PAGE_SIZE = 5_000;
  const bus = getBusClient();
  let offset = 0;
  while (!isCancelled()) {
    const page = await bus.scan({
      ...scanQuery,
      columns: fieldOrder,
      range: [offset, offset + SCAN_PAGE_SIZE],
    });
    if (isCancelled()) break;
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
}

function uniq<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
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
  sort: SortState | null = null,
  /** When true, all per-column `filter` states are ignored (FilterX toggle). */
  bypassFilters = false,
): ScreenerData {
  const list = useResolvedList(listId);
  const bus = useMemo(() => getBusClient(), []);
  const compiled = useMemo(() => compileColumns(columns), [columns]);
  // Combo resolution needs to traverse all known user lists; the system
  // catalog is a constant pulled inside `resolveUniverse`.
  const userLists = usePrefsStore((s) => s.lists);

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
  const [status, setStatus] = useState<ScreenerStatus>("idle");
  const [error, setError] = useState<string | undefined>(undefined);
  const symbolsRef = useRef<string[]>([]);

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
    const symbols = symbolsRef.current;
    if (symbols.length === 0) return;

    const unsubscribe = bus.subscribe(symbols, (symbol, data) => {
      // Quotes drive: (a) built-in Last / Chg % / Volume columns directly,
      // and (b) today's 1D bar via applyQuote — that's correct because `lp`
      // and `lp_time` are 1D-aligned by definition. Other timeframes are
      // NOT touched by quotes.
      applyQuote(symbol, data);

      // Quote ticks fire 10s of times per second across the universe. Mark
      // the resulting state update as a transition so React can interrupt
      // it for urgent input/scroll work — the screener is allowed to lag a
      // frame behind clicks rather than the other way around.
      startTransition(() => {
        setBaseRows((prev) => {
          let changed = false;
          const next = prev.map((row) => {
            if (row.symbol !== symbol) return row;
            const merged: QuoteData = { ...row.quote, ...data };
            if (sameQuote(row.quote, merged)) return row;
            changed = true;
            return { ...row, quote: merged };
          });
          return changed ? next : prev;
        });
      });
    });
    return unsubscribe;
  }, [status, bus]);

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

    // Open one streaming subscription per `(symbol, tf)`. The bars-cache
    // ref-counts these so multiple widgets / tabs share an upstream chart.
    const disposers: Array<() => void> = [];
    for (const symbol of symbols) {
      for (const [tf, lookback] of byTimeframe) {
        disposers.push(subscribeBars(symbol, tf, lookback));
      }
    }
    return () => {
      for (const dispose of disposers) dispose();
    };
  }, [status, compiled]);

  // ─── Step 5: tick on bars-cache mutation so we re-evaluate ───────────
  useBarsCacheTick();

  // ─── Step 6: build rows with computed column values + apply filters + sort ──
  const rows = useMemo<ScreenerRow[]>(() => {
    // Per-row memoized build: when a quote arrives `setBaseRows` returns a
    // new array but only the *changed* row's reference is fresh — every
    // other row is the same object identity. The `buildRow` cache uses
    // that identity as a WeakMap key so unaffected rows reuse their
    // previous `{values, cellStates}` instead of re-evaluating every
    // column on every tick. Bars updates and column edits invalidate via
    // the version + compiled args.
    const built = baseRows.map((row) =>
      buildRow(row, compiled, barsCacheVersion),
    );
    const filtered = bypassFilters ? built : filterRows(built, compiled.columns);
    if (sort === null) return filtered;
    return sortRows(filtered, sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRows, compiled, barsCacheVersion, sort, bypassFilters]);

  return {
    rows,
    status,
    error,
    listName: list?.name ?? null,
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
  barsVer: number;
  built: ScreenerRow;
}
const buildRowCache = new WeakMap<BaseRow, CachedRowBuild>();

function buildRow(
  row: BaseRow,
  compiled: CompiledColumns,
  barsVer: number,
): ScreenerRow {
  const cached = buildRowCache.get(row);
  if (
    cached !== undefined &&
    cached.compiled === compiled &&
    cached.barsVer === barsVer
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
      const v = row.static[col.field];
      values[col.id] = v ?? null;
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
    if (view === null || view.length < comp.lookback) {
      values[col.id] = null;
      continue;
    }
    try {
      const r = evaluateLast(comp.ast, view);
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
  buildRowCache.set(row, { compiled, barsVer, built });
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
  if (typeof fallback === "string" && fallback !== "") return fallback;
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
function sortRows(rows: ScreenerRow[], sort: SortState): ScreenerRow[] {
  const dir = sort.direction === "asc" ? 1 : -1;
  const out = [...rows];
  out.sort((a, b) => {
    const av = a.values[sort.columnId] ?? null;
    const bv = b.values[sort.columnId] ?? null;
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    if (typeof av === "number" && typeof bv === "number") {
      return (av - bv) * dir;
    }
    if (typeof av === "boolean" && typeof bv === "boolean") {
      return ((av ? 1 : 0) - (bv ? 1 : 0)) * dir;
    }
    return String(av).localeCompare(String(bv)) * dir;
  });
  return out;
}

/**
 * Drop rows that don't satisfy every column-level filter.
 *
 * Rules per column with `filter.state !== "off"`:
 *   - For numeric value columns with a threshold (`op` + `params[0]`):
 *     * `state === "active"`   → row passes when value op threshold is true
 *     * `state === "inactive"` → row passes when it's NOT true
 *   - For columns without a usable threshold (filter.op missing, value
 *     non-numeric, etc.): the filter is treated as off — row passes.
 *   - Rows whose value is `null` for an active filter column don't pass
 *     (the filter says "must match" and we have nothing to test).
 *
 * `bypassFilters` mode skips this entirely (handled by the caller).
 */
function filterRows(
  rows: ScreenerRow[],
  cols: ScreenerColumn[],
): ScreenerRow[] {
  const active = cols.filter((c) => (c.filter?.state ?? "off") !== "off");
  if (active.length === 0) return rows;
  return rows.filter((row) => {
    for (const col of active) {
      const f = col.filter;
      if (f === undefined || f.state === "off") continue;

      // Condition columns: filter on the boolean directly.
      // `active` keeps only TRUE rows, `inactive` keeps only FALSE rows.
      // Cells with null (still computing / errored) drop on a hard filter.
      if (col.kind === "condition") {
        const v = row.values[col.id];
        if (typeof v !== "boolean") return false;
        if (f.state === "active" && !v) return false;
        if (f.state === "inactive" && v) return false;
        continue;
      }

      // Numeric / formula columns: threshold compare.
      const op = f.op;
      const threshold = f.params?.[0];
      if (op === undefined || typeof threshold !== "number") continue;
      const v = row.values[col.id];
      if (typeof v !== "number") return false;
      const matches = op === "gt" ? v > threshold : v < threshold;
      if (f.state === "active" && !matches) return false;
      if (f.state === "inactive" && matches) return false;
    }
    return true;
  });
}
