/**
 * Screener data hook — resolves list ID and column set into live table rows.
 * Evaluates formulas locally via @terminal/shared and streams realtime quotes via WsChartTransport.
 * Zero non-null assertions (!).
 */

import type { List } from "@terminal/shared";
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
  getSymbolVersion,
  prefetchBars,
  subscribeBars,
  subscribeToCache,
  type QuoteData,
} from "./bars-cache.js";
import { getBuiltInList, isBuiltInListId } from "./built-in-lists.js";
import {
  coldLoadSystemScan,
  subscribeSnapshot,
  type SnapshotSpec,
} from "./scan-scheduler.js";
import {
  compileColumns,
  buildRow,
  filterRows,
  sortRows,
  type BaseRow,
  type ScreenerRow,
  type StaticBag,
} from "./screener-engine.js";
import type {
  ScreenerColumn,
  ScreenerSort,
} from "./types.js";

export { filterRows, sortRows, type ScreenerRow, type BaseRow, type StaticBag };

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
