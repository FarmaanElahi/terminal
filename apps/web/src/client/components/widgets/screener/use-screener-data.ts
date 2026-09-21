/**
 * Screener data hook — resolves list ID and column set into live table rows.
 * Evaluates formulas locally via @terminal/shared and streams realtime quotes via WsChartTransport.
 * Zero non-null assertions (!).
 *
 * Data-flow architecture:
 *
 *   baseRows       — structural data only (symbol, name, static bag, quote: {}).
 *                    Updated by: universe resolution (list switch, symbol add/remove).
 *                    Never updated by quote ticks.
 *
 *   quoteMapRef    — live tick data (lp, chp, ch, volume) per symbol.
 *                    Written by the WS quote handler. A ref, not state, so ticks
 *                    do NOT cause builtRows / filteredResult to recompute.
 *
 *   quoteVersion   — cheap integer bumped on each tick to trigger a re-render
 *                    for the display layer only.
 *
 *   builtRows      — formula + filter values computed from baseRows + bars-cache.
 *                    Recomputes only on candle-data changes (list switch, scan poll,
 *                    bars update). Never on ticks.
 *
 *   filteredResult — stable filtered membership. Recomputes only when builtRows
 *                    or filter settings change. Never on ticks.
 *
 *   displayRows    — filteredResult rows with live quote values injected for
 *                    display-only builtin columns (last / chg% / chg_abs / volume).
 *                    Recomputes on quoteVersion changes — cheap (just a map over
 *                    already-filtered rows; no formula or filter evaluation).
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

import { usePrefsStore } from "../../../stores/prefs-store.js";
import { useSymbolStore } from "../../../stores/symbol-store.js";
import {
  getSymbolVersion,
  prefetchBars,
  subscribeBars,
  subscribeToCache,
} from "./bars-cache.js";
import { getBuiltInList, isBuiltInListId } from "./built-in-lists.js";
import {
  coldLoadSystemScan,
  coldLoadTickersScan,
  subscribeSnapshot,
  type SnapshotSpec,
} from "./scan-scheduler.js";
import {
  buildRow,
  compileColumns,
  filterRows,
  sortRows,
  type BaseRow,
  type ScreenerRow,
  type StaticBag,
} from "./screener-engine.js";
import type {
  BuiltinField,
  ColumnValue,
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

  // Always-fresh ref so the universe-resolution effect can read userLists
  // for combo member traversal without making it a dep. This is crucial:
  // userLists gets a new array reference on every list mutation (e.g. adding
  // a symbol to any watchlist). If it were a dep of the universe effect, that
  // effect would re-fire — wiping baseRows and re-fetching — on every mutation,
  // even mutations to completely unrelated lists.
  const userListsRef = useRef(userLists);
  userListsRef.current = userLists;

  const resolvedList = useMemo<List | null>(() => {
    if (listId === null) return null;
    if (isBuiltInListId(listId)) return getBuiltInList(listId) ?? null;
    return userLists.find((l) => l.id === listId) ?? null;
  }, [listId, userLists]);

  /**
   * Stable string fingerprint of "what would change the resolved universe
   * for the currently-active list". Re-computing only when:
   *   - The list id or type changes (list switch).
   *   - For simple/color lists: the symbol membership changes.
   *   - For combo lists: any member list's symbol membership changes.
   *   - For system lists: never (universe is defined by scanQuery, fixed by id).
   *
   * Mutations to *other* user lists (e.g. toggling a color tag on a list the
   * screener is NOT showing) produce the same key → the universe effect does
   * NOT re-fire → no blank-out / re-fetch.
   */
  const resolveKey = useMemo(() => {
    if (resolvedList === null) return "null";
    const parts: string[] = [resolvedList.id, resolvedList.type];
    if (resolvedList.type === "simple" || resolvedList.type === "color") {
      // Include the symbol array so an add/remove on THIS list re-triggers.
      parts.push(resolvedList.symbols.join("|"));
    } else if (resolvedList.type === "combo") {
      parts.push((resolvedList.sourceListIds ?? []).join("|"));
      // Include each member's symbol fingerprint so combo re-resolves when a
      // source list changes, but stays stable for unrelated list mutations.
      for (const memberId of resolvedList.sourceListIds ?? []) {
        const member = isBuiltInListId(memberId)
          ? getBuiltInList(memberId)
          : userLists.find((l) => l.id === memberId);
        if (!member) continue;
        if (member.type === "simple" || member.type === "color") {
          parts.push(`${memberId}#${member.symbols.join(",")}`);
        }
      }
    }
    // System lists: scanQuery is fixed by id; no extra fingerprint needed.
    return parts.join("•");
  }, [resolvedList, userLists]);

  // Structural base rows — never include quote tick data.
  // Updated only by universe resolution (list switch / symbol add/remove).
  const [baseRows, setBaseRows] = useState<BaseRow[]>([]);
  const [status, setStatus] = useState<ScreenerStatus>("idle");
  const [error, setError] = useState<string | undefined>(undefined);

  const [visibleSymbols, setVisibleSymbolsState] = useState<string[]>([]);
  const visibleKey = visibleSymbols.join(",");

  const compiled = useMemo(() => compileColumns(columns), [columns]);

  // ── Universe resolution ───────────────────────────────────────────────────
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
        // Read userLists from the ref — always fresh, not a dep.
        const userLists = userListsRef.current;

        if (resolvedList.type === "system" && resolvedList.scanQuery) {
          const result = await coldLoadSystemScan(
            resolvedList.scanQuery,
            STATIC_FIELD_ORDER,
          );
          if (cancelled) return;

          let symbols = result.symbols;
          if (resolvedList.indexFilter) {
            // Index lists are a subset of a broader market scan.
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
          const staticBySymbol = await coldLoadTickersScan(symbols, STATIC_FIELD_ORDER);
          if (cancelled) return;

          const rows: BaseRow[] = symbols.map((sym) => {
            const meta = symbolStore.getSymbol(sym);
            const bare = sym.includes(":") ? (sym.split(":")[1] ?? sym) : sym;
            const stat = staticBySymbol.get(sym) ?? {
              name: bare,
              description: meta?.d ?? "",
              logoid: meta?.logoid ?? null,
            };
            return {
              symbol: sym,
              name: String(stat.name ?? bare),
              description: String(stat.description ?? meta?.d ?? ""),
              quote: {},
              static: stat,
            };
          });
          setBaseRows(rows);
          setStatus(rows.length === 0 ? "empty" : "ready");
        } else if (resolvedList.type === "combo") {
          const sourceIds = resolvedList.sourceListIds ?? [];
          const seen = new Set<string>();
          const combinedSymbols: string[] = [];

          for (const sId of sourceIds) {
            const member = isBuiltInListId(sId)
              ? getBuiltInList(sId)
              : userLists.find((l) => l.id === sId);
            if (member) {
              for (const sym of member.symbols ?? []) {
                if (!seen.has(sym)) {
                  seen.add(sym);
                  combinedSymbols.push(sym);
                }
              }
            }
          }

          const symbolStore = useSymbolStore.getState();
          const staticBySymbol = await coldLoadTickersScan(combinedSymbols, STATIC_FIELD_ORDER);
          if (cancelled) return;

          const rows: BaseRow[] = combinedSymbols.map((sym) => {
            const meta = symbolStore.getSymbol(sym);
            const bare = sym.includes(":") ? (sym.split(":")[1] ?? sym) : sym;
            const stat = staticBySymbol.get(sym) ?? {
              name: bare,
              description: meta?.d ?? "",
              logoid: meta?.logoid ?? null,
            };
            return {
              symbol: sym,
              name: String(stat.name ?? bare),
              description: String(stat.description ?? meta?.d ?? ""),
              quote: {},
              static: stat,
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
    // resolveKey is the only dep — it's a stable string fingerprint of the
    // current list's universe. Re-fires ONLY when THIS list's symbols actually
    // change; mutations to unrelated lists leave it unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveKey]);



  // ── Scan-snapshot scheduler ───────────────────────────────────────────────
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
  const schedulerRef = useRef<ReturnType<typeof subscribeSnapshot> | null>(
    null,
  );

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

  // ── Server-side vector formula scan integration ─────────────────────────
  const [serverFormulaValues, setServerFormulaValues] = useState<
    Map<string, Record<string, ColumnValue>>
  >(() => new Map());

  const formulaColumns = useMemo(() => {
    return compiled.columns.filter(
      (col): col is ScreenerColumn & { formula: string } =>
        (col.kind === "formula" || col.kind === "condition") &&
        "formula" in col &&
        typeof col.formula === "string" &&
        col.formula.length > 0,
    );
  }, [compiled.columns]);

  useEffect(() => {
    if (status !== "ready" || baseRows.length === 0 || formulaColumns.length === 0) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const payload = {
          symbols: baseRows.map((r) => r.symbol),
          columns: formulaColumns.map((c) => ({ id: c.id, formula: c.formula })),
        };
        const resp = await fetch("/api/screener/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!resp.ok) return;
        const data = (await resp.json()) as {
          columns?: string[];
          rows?: Array<{
            symbol: string;
            values: Array<number | boolean | null> | Record<string, ColumnValue>;
          }>;
        };
        if (cancelled || !data || !Array.isArray(data.rows)) return;

        const colIds = data.columns ?? formulaColumns.map((c) => c.id);
        const valMap = new Map<string, Record<string, ColumnValue>>();

        for (const r of data.rows) {
          if (!r.symbol || !r.values) continue;
          if (Array.isArray(r.values)) {
            const rowVal: Record<string, ColumnValue> = {};
            for (let i = 0; i < colIds.length; i++) {
              const id = colIds[i];
              if (id !== undefined) {
                rowVal[id] = r.values[i] ?? null;
              }
            }
            valMap.set(r.symbol, rowVal);
          } else if (typeof r.values === "object") {
            valMap.set(r.symbol, r.values);
          }
        }
        setServerFormulaValues(valMap);
      } catch (err) {
        console.warn("[use-screener-data] server scan fetch failed:", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [status, baseRows.length, formulaColumns]);

  // Subscribe to bars-cache change notifications so formula columns re-evaluate
  // when candle data arrives (scan poll, live bar updates).
  const cacheVersion = useSyncExternalStore(
    subscribeToCache,
    () => {
      let sum = 0;
      for (const r of baseRows) sum += getSymbolVersion(r.symbol);
      return sum;
    },
    () => 0,
  );

  // ── Row build & filter (driven by server scan, bars-cache, and scan snapshot)
  const builtRows = useMemo(() => {
    return baseRows.map((r) =>
      buildRow(r, compiled, serverFormulaValues.get(r.symbol)),
    );
  }, [baseRows, compiled, cacheVersion, serverFormulaValues]);

  // filteredResult holds the set of symbols that pass active filters.
  const filteredResult = useMemo(() => {
    if (bypassFilters) {
      return { rows: builtRows, filteredCount: builtRows.length };
    }
    return filterRows(builtRows, compiled.columns);
  }, [builtRows, compiled.columns, bypassFilters]);

  const displayRows = filteredResult.rows;

  const setVisibleSymbols = useCallback(
    (symbols: ReadonlyArray<string>) => {
      setVisibleSymbolsState([...symbols]);
    },
    [],
  );

  return {
    rows: displayRows,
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
