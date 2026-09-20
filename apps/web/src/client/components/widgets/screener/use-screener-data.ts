/**
 * Screener data hook — resolves list ID and column set into live table rows.
 * Evaluates formulas locally via @terminal/shared and streams realtime quotes via WsChartTransport.
 * Zero non-null assertions (!).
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
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { WsChartTransport, type QuoteUpdateMsg } from "../../../chart/ws-chart-transport.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import { useSymbolStore } from "../../../stores/symbol-store.js";
import {
  applyQuotesSnapshot,
  getState as getBarsState,
  getSymbolVersion,
  getView,
  prefetchBars,
  subscribeBars,
  subscribeToCache,
  type BarsState,
  type QuoteData,
} from "./bars-cache.js";
import { getBuiltInList, isBuiltInListId } from "./built-in-lists.js";
import {
  coldLoadSystemScan,
  subscribeSnapshot,
  type SnapshotSpec,
} from "./scan-scheduler.js";
import {
  isNumericColumnDef,
  type BuiltinField,
  type ColumnValue,
  type ScreenerColumn,
  type ScreenerSort,
} from "./types.js";

type StaticBag = Record<string, string | number | null | undefined>;

export interface ScreenerRow {
  symbol: string;
  name: string;
  description: string;
  quote: QuoteData;
  static: StaticBag;
  values: Record<string, ColumnValue>;
  cellStates: Record<string, BarsState | "compile-error">;
}

export type ScreenerStatus = "idle" | "loading" | "ready" | "error" | "empty";

export interface ScreenerData {
  rows: ScreenerRow[];
  status: ScreenerStatus;
  error?: string;
  listName: string | null;
  setVisibleSymbols: (symbols: ReadonlyArray<string>) => void;
  unfilteredCount: number;
  totalCount: number;
  filteredCount: number;
  building: boolean;
  lastSnapshotAt: number | null;
  snapshotCadenceMs: number;
  snapshotIntervalMs: number;
  refreshingSnapshot: boolean;
  refreshing: boolean;
  refreshSnapshotNow: () => void;
  refreshNow: () => void;
}

const STATIC_FIELD_ORDER = [
  "name",
  "description",
  "sector",
  "industry",
  "country",
  "logoid",
  "close",
  "change",
  "change_abs",
  "volume",
] as const;

interface BaseRow {
  symbol: string;
  name: string;
  description: string;
  quote: QuoteData;
  static: StaticBag;
}

interface CompiledFormula {
  ast: Node;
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
    if (col.kind === "formula" || col.kind === "condition") {
      try {
        const ast = parse(col.formula);
        const lookback = computeLookback(ast);
        formulas.set(col.id, { ast, lookback });
      } catch (err) {
        formulas.set(col.id, {
          ast: { kind: "num", value: 0 },
          lookback: 0,
          error: err instanceof FormulaError ? err.message : String(err),
        });
      }
    }
  }
  return { columns, formulas };
}

function buildRow(base: BaseRow, compiled: CompiledColumns): ScreenerRow {
  const values: Record<string, ColumnValue> = {};
  const cellStates: Record<string, BarsState | "compile-error"> = {};

  for (const col of compiled.columns) {
    if (col.kind === "builtin") {
      values[col.id] = resolveBuiltinValue(base, col.field);
    } else if (col.kind === "scan") {
      values[col.id] = base.static[col.field] ?? null;
    } else if (col.kind === "formula" || col.kind === "condition") {
      const comp = compiled.formulas.get(col.id);
      if (!comp || comp.error) {
        cellStates[col.id] = "compile-error";
        values[col.id] = null;
        continue;
      }
      const st = getBarsState(base.symbol, col.timeframe);
      cellStates[col.id] = st;
      if (st !== "loaded") {
        values[col.id] = null;
        continue;
      }
      const view = getView(base.symbol, col.timeframe);
      if (!view || view.length === 0) {
        values[col.id] = null;
        continue;
      }
      try {
        let effectiveView = view;
        if (col.trueWhen === "x_bar_ago") {
          const ago = Math.max(1, col.trueWhenParam ?? 1);
          const end = view.length - ago;
          if (end > 0) {
            effectiveView = {
              length: end,
              open: view.open.subarray(0, end),
              high: view.high.subarray(0, end),
              low: view.low.subarray(0, end),
              close: view.close.subarray(0, end),
              volume: view.volume.subarray(0, end),
            };
          } else {
            effectiveView = {
              length: 0,
              open: new Float64Array(0),
              high: new Float64Array(0),
              low: new Float64Array(0),
              close: new Float64Array(0),
              volume: new Float64Array(0),
            };
          }
        }
        const res = evaluateLast(comp.ast, effectiveView);
        let n: number | null = null;
        if (typeof res === "number" && Number.isFinite(res)) {
          n = res;
        } else if (typeof res === "boolean") {
          n = res ? 1 : 0;
        }

        if (col.kind === "condition") {
          if (typeof res === "boolean") {
            values[col.id] = res;
          } else {
            values[col.id] = n !== null ? n > 0 : false;
          }
        } else {
          values[col.id] = n;
        }
      } catch {
        values[col.id] = null;
      }
    }
  }

  return {
    ...base,
    values,
    cellStates,
  };
}

function resolveBuiltinValue(base: BaseRow, field: BuiltinField): ColumnValue {
  switch (field) {
    case "symbol": {
      const idx = base.symbol.indexOf(":");
      return idx === -1 ? base.symbol : base.symbol.slice(idx + 1);
    }
    case "name":
      return base.description !== "" ? base.description : (base.name || base.symbol);
    case "last":
      return (
        base.quote.lp ??
        (typeof base.static.close === "number" ? base.static.close : null)
      );
    case "chg_pct":
      return (
        base.quote.chp ??
        (typeof base.static.change === "number" ? base.static.change : null)
      );
    case "chg_abs":
      return (
        base.quote.ch ??
        (typeof base.static.change_abs === "number" ? base.static.change_abs : null)
      );
    case "volume":
      return (
        base.quote.volume ??
        (typeof base.static.volume === "number" ? base.static.volume : null)
      );
  }
}

export function filterRows(
  rows: ScreenerRow[],
  columns: ScreenerColumn[],
): { rows: ScreenerRow[]; filteredCount: number } {
  const activeFilters = columns.filter(
    (c) => c.filter && c.filter.state !== "off",
  );
  if (activeFilters.length === 0) {
    return { rows, filteredCount: rows.length };
  }

  const passed: ScreenerRow[] = [];
  for (const row of rows) {
    let match = true;
    for (const col of activeFilters) {
      const flt = col.filter;
      if (!flt || flt.state === "off") continue;
      const val = row.values[col.id];

      if (col.kind === "condition") {
        const isTrue = val === true;
        if (flt.state === "active" && !isTrue) {
          match = false;
          break;
        }
        if (flt.state === "inactive" && isTrue) {
          match = false;
          break;
        }
      } else {
        if (typeof val !== "number" || !Number.isFinite(val)) {
          match = false;
          break;
        }
        const threshold = flt.params?.[0] ?? 0;
        const op = flt.op ?? "gt";
        const passes = op === "gt" ? val > threshold : val < threshold;
        if (flt.state === "active" && !passes) {
          match = false;
          break;
        }
        if (flt.state === "inactive" && passes) {
          match = false;
          break;
        }
      }
    }
    if (match) passed.push(row);
  }

  return { rows: passed, filteredCount: passed.length };
}

export function sortRows(
  rows: ScreenerRow[],
  sort: ScreenerSort,
  flaggedSymbols?: ReadonlySet<string>,
): ScreenerRow[] {
  if (rows.length <= 1) return rows;
  const colSort = sort.column;
  const colId = colSort?.columnId;
  const dir = colSort?.direction ?? "asc";
  const flagDir = sort.flagged;

  const out = [...rows];

  out.sort((a, b) => {
    // 1. Flagged partition tier
    if (flagDir !== null && flaggedSymbols !== undefined) {
      const aFlag = flaggedSymbols.has(a.symbol);
      const bFlag = flaggedSymbols.has(b.symbol);
      if (aFlag !== bFlag) {
        if (flagDir === "asc") {
          return aFlag ? -1 : 1;
        }
        return aFlag ? 1 : -1;
      }
    }

    // 2. Column tier
    if (!colId) return 0;
    const vA = a.values[colId];
    const vB = b.values[colId];

    if (vA === vB) return 0;
    if (vA === null || vA === undefined) return 1;
    if (vB === null || vB === undefined) return -1;

    let cmp = 0;
    if (typeof vA === "number" && typeof vB === "number") {
      cmp = vA - vB;
    } else if (typeof vA === "boolean" && typeof vB === "boolean") {
      cmp = vA === vB ? 0 : vA ? 1 : -1;
    } else {
      cmp = String(vA).localeCompare(String(vB));
    }

    return dir === "asc" ? cmp : -cmp;
  });

  return out;
}

export function useScreenerData(
  listId: string | null,
  columns: ScreenerColumn[],
  sort: ScreenerSort,
  bypassFilters = false,
  liveFilter = true,
): ScreenerData {
  const userLists = usePrefsStore((s) => s.lists);
  const snapshotSeconds = usePrefsStore(
    (s) => s.settings.screenerSnapshotRefreshSeconds,
  );
  const cadenceMs = Math.max(2_000, snapshotSeconds * 1_000);

  const resolvedList = useMemo<List | null>(() => {
    if (listId === null) return null;
    if (isBuiltInListId(listId)) {
      return getBuiltInList(listId) ?? null;
    }
    return userLists.find((l) => l.id === listId) ?? null;
  }, [listId, userLists]);

  const [baseRows, setBaseRows] = useState<BaseRow[]>([]);
  const [status, setStatus] = useState<ScreenerStatus>("idle");
  const [error, setError] = useState<string | undefined>(undefined);

  const [visibleSymbols, setVisibleSymbolsState] = useState<string[]>([]);
  const visibleKey = visibleSymbols.join(",");

  const compiled = useMemo(() => compileColumns(columns), [columns]);

  // Universe resolution
  useEffect(() => {
    if (resolvedList === null) {
      setBaseRows([]);
      setStatus("empty");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setError(undefined);

    void (async () => {
      try {
        if (resolvedList.type === "system" && resolvedList.scanQuery) {
          const result = await coldLoadSystemScan(
            resolvedList.scanQuery,
            STATIC_FIELD_ORDER,
          );
          if (cancelled) return;

          let symbols = result.symbols;
          if (resolvedList.indexFilter) {
            // Index lists are subset of India NSE
            symbols = symbols.slice(0, 50);
          }

          const rows: BaseRow[] = symbols.map((sym) => {
            const stat = result.staticBySymbol.get(sym) ?? {};
            return {
              symbol: sym,
              name: String(stat.name ?? sym.split(":")[1] ?? sym),
              description: String(stat.description ?? ""),
              quote: {},
              static: stat,
            };
          });

          setBaseRows(rows);
          setStatus(rows.length === 0 ? "empty" : "ready");
        } else if (
          resolvedList.type === "simple" ||
          resolvedList.type === "color"
        ) {
          const symbols = resolvedList.symbols ?? [];
          const symbolStore = useSymbolStore.getState();
          const rows: BaseRow[] = symbols.map((sym) => {
            const meta = symbolStore.getSymbol(sym);
            const bare = sym.includes(":") ? (sym.split(":")[1] ?? sym) : sym;
            return {
              symbol: sym,
              name: bare,
              description: meta?.d || "",
              quote: {},
              static: {
                name: bare,
                description: meta?.d || "",
                logoid: meta?.logoid ?? null,
              },
            };
          });
          setBaseRows(rows);
          setStatus(rows.length === 0 ? "empty" : "ready");
        } else if (resolvedList.type === "combo") {
          const sourceIds = resolvedList.sourceListIds ?? [];
          const symbolSets: Array<Set<string>> = [];

          for (const sId of sourceIds) {
            const member = isBuiltInListId(sId)
              ? getBuiltInList(sId)
              : userLists.find((l) => l.id === sId);
            if (member) {
              symbolSets.push(new Set(member.symbols ?? []));
            }
          }

          let combinedSymbols: string[] = [];
          if (symbolSets.length > 0 && symbolSets[0]) {
            const union = new Set<string>();
            for (const s of symbolSets) {
              for (const sym of s) union.add(sym);
            }
            combinedSymbols = Array.from(union);
          }

          const symbolStore = useSymbolStore.getState();
          const rows: BaseRow[] = combinedSymbols.map((sym) => {
            const meta = symbolStore.getSymbol(sym);
            const bare = sym.includes(":") ? (sym.split(":")[1] ?? sym) : sym;
            return {
              symbol: sym,
              name: bare,
              description: meta?.d || "",
              quote: {},
              static: {
                name: bare,
                description: meta?.d || "",
                logoid: meta?.logoid ?? null,
              },
            };
          });
          setBaseRows(rows);
          setStatus(rows.length === 0 ? "empty" : "ready");
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [resolvedList, userLists]);

  // Subscribe to WebSocket quotes for visible symbols
  useEffect(() => {
    if (status !== "ready" || visibleSymbols.length === 0) return;

    const transport = WsChartTransport.getInstance();
    const dispose = transport.subscribeQuotes(
      visibleSymbols,
      (quoteUpdate: QuoteUpdateMsg) => {
        setBaseRows((prev) => {
          let touched = false;
          const next = prev.map((r) => {
            if (r.symbol === quoteUpdate.symbol) {
              touched = true;
              const q: QuoteData = {
                lp: quoteUpdate.ltp,
                ch: quoteUpdate.ch,
                chp: quoteUpdate.chp,
                volume: quoteUpdate.volume,
                open_price: quoteUpdate.open,
                high_price: quoteUpdate.high,
                low_price: quoteUpdate.low,
                lp_time: Math.floor(quoteUpdate.ts / 1000),
              };
              applyQuotesSnapshot(r.symbol, q);
              return { ...r, quote: { ...r.quote, ...q } };
            }
            return r;
          });
          return touched ? next : prev;
        });
      },
    );

    return () => {
      dispose();
    };
  }, [status, visibleKey]);

  // 10s Snapshot scheduler poll
  const snapshotSpec = useMemo<SnapshotSpec | null>(() => {
    if (resolvedList === null || status !== "ready") return null;
    if (resolvedList.type === "system" && resolvedList.scanQuery) {
      return { kind: "system", scanQuery: resolvedList.scanQuery };
    }
    if (baseRows.length > 0) {
      return { kind: "tickers", tickers: baseRows.map((r) => r.symbol) };
    }
    return null;
  }, [resolvedList, status, baseRows]);

  const [lastSnapshotAt, setLastSnapshotAt] = useState<number | null>(null);
  const [refreshingSnapshot, setRefreshingSnapshot] = useState(false);
  const schedulerRef = useRef<ReturnType<typeof subscribeSnapshot> | null>(null);

  useEffect(() => {
    if (snapshotSpec === null) return;
    const sub = subscribeSnapshot(snapshotSpec, { cadenceMs });
    schedulerRef.current = sub;

    const unsubListener = sub.subscribe(() => {
      setLastSnapshotAt(sub.getLastRunAt());
      setRefreshingSnapshot(sub.getRefreshing());
    });

    return () => {
      unsubListener();
      sub.dispose();
      schedulerRef.current = null;
    };
  }, [snapshotSpec, cadenceMs]);

  const refreshSnapshotNow = useCallback(() => {
    schedulerRef.current?.refreshNow();
  }, []);

  // Pre-fetch & subscribe historical bars for formula columns
  useEffect(() => {
    if (status !== "ready" || baseRows.length === 0) return;
    const formulaTfs = new Map<string, number>();

    for (const col of compiled.columns) {
      if (col.kind === "formula" || col.kind === "condition") {
        const comp = compiled.formulas.get(col.id);
        if (comp && !comp.error) {
          const prev = formulaTfs.get(col.timeframe) ?? 0;
          if (comp.lookback > prev) formulaTfs.set(col.timeframe, comp.lookback);
        }
      }
    }

    if (formulaTfs.size === 0) return;

    let cancelled = false;
    const symbols = baseRows.map((r) => r.symbol);
    const disposers: Array<() => void> = [];

    void (async () => {
      try {
        await prefetchBars(symbols, [...formulaTfs.keys()]);
      } catch {}
      if (cancelled) return;
      for (const sym of symbols) {
        for (const [tf, lookback] of formulaTfs) {
          disposers.push(subscribeBars(sym, tf, lookback));
        }
      }
    })();

    return () => {
      cancelled = true;
      for (const d of disposers) d();
    };
  }, [status, baseRows, compiled]);

  // Subscribe to cache change notification for re-evaluating formula rows
  useSyncExternalStore(
    subscribeToCache,
    () => {
      let sum = 0;
      for (const r of baseRows) sum += getSymbolVersion(r.symbol);
      return sum;
    },
    () => 0,
  );

  // Row build & filter
  const builtRows = useMemo(() => {
    return baseRows.map((r) => buildRow(r, compiled));
  }, [baseRows, compiled]);

  const filteredResult = useMemo(() => {
    if (bypassFilters) {
      return { rows: builtRows, filteredCount: builtRows.length };
    }
    return filterRows(builtRows, compiled.columns);
  }, [builtRows, compiled, bypassFilters]);

  const setVisibleSymbols = useCallback(
    (symbols: ReadonlyArray<string>) => {
      setVisibleSymbolsState([...symbols]);
    },
    [],
  );

  return {
    rows: filteredResult.rows,
    status,
    error,
    listName: resolvedList?.name ?? null,
    setVisibleSymbols,
    unfilteredCount: baseRows.length,
    totalCount: baseRows.length,
    filteredCount: filteredResult.filteredCount,
    building: false,
    lastSnapshotAt,
    snapshotCadenceMs: cadenceMs,
    snapshotIntervalMs: cadenceMs,
    refreshingSnapshot,
    refreshing: refreshingSnapshot,
    refreshSnapshotNow,
    refreshNow: refreshSnapshotNow,
  };
}
