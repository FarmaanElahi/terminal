/**
 * Screener data hook — resolves list ID and column set into live table rows.
 * Backed by high-performance server-side vector scanner (ScannerDO via WebSocket /api/screener/ws).
 * Zero non-null assertions (!).
 */

import type { List } from "@terminal/shared";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { usePrefsStore } from "../../../stores/prefs-store.js";
import { useSymbolStore } from "../../../stores/symbol-store.js";
import { getBuiltInList, isBuiltInListId } from "./built-in-lists.js";
import { ScannerTransport } from "./scanner-transport.js";
import type {
  BarsState,
  ColumnValue,
  QuoteData,
  ScreenerColumn,
  ScreenerRow,
  ScreenerSort,
  StaticBag,
} from "./types.js";
import type {
  ScanColumn,
  ScanCondition,
  ScanRequest,
  ScanResponse,
  ScanResultRow,
} from "../../../../server/scanner/types.js";

export type { ScreenerRow, StaticBag, BarsState, QuoteData };

/**
 * Sorts screener rows with support for:
 * 1. Tier 1: Flagged / Color partition (flagged symbols grouped first or last)
 * 2. Tier 2: Column sort (asc / desc, handling numeric, boolean, and string values, with nulls last)
 */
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
  evalDurationMs: number | null;
  durationMs: number | null;
}

const STANDARD_BUILTIN_FORMULAS: Record<string, string> = {
  _last: "C",
  _chg: "(C - C.1) / C.1 * 100",
  _vol: "V",
  _open: "O",
  _high: "H",
  _low: "L",
  _chg_abs: "C - C.1",
};

function buildUniverseParams(
  resolvedList: List | null,
  userLists: List[],
): { market: string; exchanges?: string[]; symbols?: string[] } {
  if (!resolvedList) return { market: "india" };

  if (resolvedList.type === "simple" || resolvedList.type === "color") {
    return { market: "india", symbols: resolvedList.symbols ?? [] };
  }

  if (resolvedList.type === "combo") {
    const sourceIds = resolvedList.sourceListIds ?? [];
    const seen = new Set<string>();
    const symbols: string[] = [];
    for (const sId of sourceIds) {
      const member = isBuiltInListId(sId)
        ? getBuiltInList(sId)
        : userLists.find((l) => l.id === sId);
      if (member) {
        for (const sym of member.symbols ?? []) {
          if (!seen.has(sym)) {
            seen.add(sym);
            symbols.push(sym);
          }
        }
      }
    }
    return { market: "india", symbols };
  }

  // System lists
  const query = resolvedList.scanQuery;
  const market = query?.markets?.[0] ?? "india";
  const exchanges = query?.exchanges ?? (market === "india" ? ["NSE"] : undefined);

  return { market, exchanges };
}

function normalizeTimeframe(tf?: string): "1D" | "1W" | "1M" {
  if (tf === "1W" || tf === "W") return "1W";
  if (tf === "1M" || tf === "M") return "1M";
  return "1D";
}

function buildConditions(
  columns: ScreenerColumn[],
  bypassFilters: boolean,
): ScanCondition[] {
  if (bypassFilters) return [];

  const conditions: ScanCondition[] = [];
  for (const col of columns) {
    const flt = col.filter;
    if (!flt || flt.state === "off") continue;

    if (col.kind === "condition" && col.formula) {
      const tf = normalizeTimeframe(col.timeframe);
      if (flt.state === "active") {
        conditions.push({
          formula: col.formula,
          timeframe: tf,
          trueWhen: col.trueWhen,
          trueWhenParam: col.trueWhenParam,
        });
      } else if (flt.state === "inactive") {
        conditions.push({
          formula: `NOT (${col.formula})`,
          timeframe: tf,
          trueWhen: col.trueWhen,
          trueWhenParam: col.trueWhenParam,
        });
      }
    } else if (col.kind === "formula" && col.formula) {
      const tf = normalizeTimeframe(col.timeframe);
      const threshold = flt.params?.[0] ?? 0;
      const op = flt.op === "lt" ? "<" : ">";
      if (flt.state === "active") {
        conditions.push({
          formula: `(${col.formula}) ${op} ${threshold}`,
          timeframe: tf,
        });
      } else if (flt.state === "inactive") {
        const invOp = flt.op === "lt" ? ">=" : "<=";
        conditions.push({
          formula: `(${col.formula}) ${invOp} ${threshold}`,
          timeframe: tf,
        });
      }
    }
  }
  return conditions;
}

function buildRequestedColumns(columns: ScreenerColumn[]): ScanColumn[] {
  const reqCols: ScanColumn[] = [];
  const added = new Set<string>();

  for (const [id, formula] of Object.entries(STANDARD_BUILTIN_FORMULAS)) {
    reqCols.push({ id, formula, timeframe: "1D" });
    added.add(id);
  }

  for (const col of columns) {
    if (
      (col.kind === "formula" || col.kind === "condition") &&
      col.formula &&
      !added.has(col.id)
    ) {
      reqCols.push({
        id: col.id,
        formula: col.formula,
        timeframe: normalizeTimeframe(col.timeframe),
      });
      added.add(col.id);
    }
  }

  return reqCols;
}

function mapScanRowsToScreenerRows(
  rows: ScanResultRow[],
  colIds: string[],
): ScreenerRow[] {
  const symbolStore = useSymbolStore.getState();

  return rows.map((r) => {
    const sym = r.symbol;
    const meta = symbolStore.getSymbol(sym);
    const bare = sym.includes(":") ? (sym.split(":")[1] ?? sym) : sym;
    const name = meta?.d || bare;
    const description = meta?.d ?? "";

    const values: Record<string, ColumnValue> = {
      _sym: bare,
      _name: name,
    };

    if (Array.isArray(r.values)) {
      for (let i = 0; i < colIds.length; i++) {
        const id = colIds[i];
        if (id !== undefined) {
          values[id] = r.values[i] ?? null;
        }
      }
    }

    const cellStates: Record<string, BarsState | "compile-error"> = {};
    for (const id of colIds) {
      cellStates[id] = "loaded";
    }

    const lastVal = typeof values["_last"] === "number" ? values["_last"] : undefined;
    const chgVal = typeof values["_chg"] === "number" ? values["_chg"] : undefined;
    const volVal = typeof values["_vol"] === "number" ? values["_vol"] : undefined;

    const quote: QuoteData = {
      lp: lastVal,
      chp: chgVal,
      volume: volVal,
    };

    const staticData: StaticBag = {
      name,
      description,
      logoid: meta?.logoid,
      close: lastVal ?? null,
      change: chgVal ?? null,
      volume: volVal ?? null,
    };

    return {
      symbol: sym,
      name,
      description,
      quote,
      static: staticData,
      values,
      cellStates,
    };
  });
}

export function useScreenerData(
  listId: string | null,
  columns: ScreenerColumn[],
  sort: ScreenerSort,
  bypassFilters = false,
  liveFilter = false,
  instanceId?: string,
): ScreenerData {
  const userLists = usePrefsStore((s) => s.lists);
  const symbolCatalog = useSymbolStore((s) => s.symbols);
  const snapshotSeconds = usePrefsStore(
    (s) => s.settings.screenerSnapshotRefreshSeconds,
  );
  const cadenceMs = Math.max(2_000, (snapshotSeconds ?? 10) * 1_000);

  const userListsRef = useRef(userLists);
  userListsRef.current = userLists;

  const resolvedList = useMemo<List | null>(() => {
    if (listId === null) return null;
    if (isBuiltInListId(listId)) return getBuiltInList(listId) ?? null;
    return userLists.find((l) => l.id === listId) ?? null;
  }, [listId, userLists]);

  const universeParams = useMemo(() => {
    return buildUniverseParams(resolvedList, userListsRef.current);
  }, [resolvedList, userLists]);

  const conditions = useMemo(() => {
    return buildConditions(columns, bypassFilters);
  }, [columns, bypassFilters]);

  const requestedColumns = useMemo(() => {
    return buildRequestedColumns(columns);
  }, [columns]);

  const sortParam = useMemo(() => {
    if (!sort || !sort.column) return undefined;
    const by = sort.column.columnId === "_sym" ? "symbol" : sort.column.columnId;
    return { by, order: sort.column.direction ?? "asc" };
  }, [sort]);

  const market = universeParams.market ?? "india";
  const subId = instanceId ?? (listId !== null ? `screener:${listId}` : "screener:default");

  const [rawRows, setRawRows] = useState<ScreenerRow[]>(() => {
    const cached = ScannerTransport.getInstance(market).getLatestResponse(subId);
    if (!cached) return [];
    const colIds = cached.columns ?? requestedColumns.map((c) => c.id);
    return mapScanRowsToScreenerRows(cached.rows, colIds);
  });
  const [totalCount, setTotalCount] = useState(() => {
    return ScannerTransport.getInstance(market).getLatestResponse(subId)?.total ?? 0;
  });
  const [filteredCount, setFilteredCount] = useState(() => {
    const cached = ScannerTransport.getInstance(market).getLatestResponse(subId);
    return cached?.filteredCount ?? cached?.filterCount ?? cached?.rows.length ?? 0;
  });
  const [unfilteredCount, setUnfilteredCount] = useState(() => {
    return ScannerTransport.getInstance(market).getLatestResponse(subId)?.total ?? 0;
  });
  const [status, setStatus] = useState<ScreenerStatus>(() => {
    const cached = ScannerTransport.getInstance(market).getLatestResponse(subId);
    return cached ? (cached.rows.length === 0 ? "empty" : "ready") : "idle";
  });
  const [error, setError] = useState<string | undefined>(undefined);
  const [lastSnapshotAt, setLastSnapshotAt] = useState<number | null>(() => {
    return ScannerTransport.getInstance(market).getLatestResponse(subId) ? Date.now() : null;
  });
  const [refreshingSnapshot, setRefreshingSnapshot] = useState(false);
  const [evalDurationMs, setEvalDurationMs] = useState<number | null>(() => {
    return ScannerTransport.getInstance(market).getLatestResponse(subId)?.evalDurationMs ?? null;
  });
  const [durationMs, setDurationMs] = useState<number | null>(() => {
    return ScannerTransport.getInstance(market).getLatestResponse(subId)?.durationMs ?? null;
  });

  // Guard against race conditions and overlapping requests
  const scanSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  const setVisibleSymbols = useCallback((_symbols: ReadonlyArray<string>) => {
    // No-op for server-driven screener (ScreenerTable virtualizes all rows in memory)
  }, []);

  const requestedColumnsRef = useRef(requestedColumns);
  requestedColumnsRef.current = requestedColumns;

  const applyScanResponse = useCallback((data: ScanResponse, colIds: string[]) => {
    if (data.updateType === "diff") {
      setRawRows((prev) => {
        if (prev.length === 0) {
          return mapScanRowsToScreenerRows(data.rows, colIds);
        }
        const incoming = mapScanRowsToScreenerRows(data.rows, colIds);
        const incomingBySym = new Map(incoming.map((r) => [r.symbol, r]));
        let hasChanges = false;
        const next = prev.map((row) => {
          const updated = incomingBySym.get(row.symbol);
          if (updated) {
            hasChanges = true;
            return updated;
          }
          return row;
        });
        return hasChanges ? next : prev;
      });
    } else {
      const mapped = mapScanRowsToScreenerRows(data.rows, colIds);
      setRawRows(mapped);
      setTotalCount(data.total);
      setFilteredCount(data.filteredCount ?? data.filterCount ?? mapped.length);
      setUnfilteredCount(data.total);
      setStatus(mapped.length === 0 ? "empty" : "ready");
    }

    setLastSnapshotAt(Date.now());
    setEvalDurationMs(data.evalDurationMs ?? null);
    setDurationMs(data.durationMs ?? null);
    setRefreshingSnapshot(false);
    inFlightRef.current = false;
  }, []);

  // Connect to persistent singleton ScannerTransport across tab switches
  useEffect(() => {
    const transport = ScannerTransport.getInstance(market);
    const unsubscribe = transport.subscribe(subId, (data) => {
      const colIds = data.columns ?? requestedColumnsRef.current.map((c) => c.id);
      applyScanResponse(data, colIds);
    });
    return unsubscribe;
  }, [market, subId, applyScanResponse]);

  const executeScan = useCallback(
    async (isRefresh = false) => {
      if (!resolvedList) {
        setRawRows([]);
        setStatus("empty");
        setTotalCount(0);
        setFilteredCount(0);
        setUnfilteredCount(0);
        return;
      }

      // Avoid overlapping requests if one is still in-flight
      if (inFlightRef.current && isRefresh) {
        return;
      }

      const currentSeq = ++scanSeqRef.current;
      inFlightRef.current = true;

      if (isRefresh) {
        setRefreshingSnapshot(true);
      } else {
        setStatus((prev) => (prev === "ready" ? "ready" : "loading"));
        setError(undefined);
      }

      try {
        const payload: ScanRequest = {
          market: universeParams.market,
          exchanges: universeParams.exchanges,
          symbols: universeParams.symbols,
          conditions,
          conditionalLogic: "and",
          columns: requestedColumns,
          sort: sortParam,
          liveFilter,
        };

        const transport = ScannerTransport.getInstance(market);
        const data = await transport.scan(payload, subId);

        // Drop out-of-order response if a newer scan was started
        if (currentSeq !== scanSeqRef.current) {
          return;
        }

        const colIds = data.columns ?? requestedColumns.map((c) => c.id);
        applyScanResponse(data, colIds);
      } catch (err) {
        if (currentSeq === scanSeqRef.current) {
          console.warn("[use-screener-data] executeScan error:", err);
          setError(err instanceof Error ? err.message : String(err));
          setStatus("error");
        }
      } finally {
        if (currentSeq === scanSeqRef.current) {
          setRefreshingSnapshot(false);
          inFlightRef.current = false;
        }
      }
    },
    [resolvedList, universeParams, conditions, requestedColumns, sortParam, market, liveFilter, applyScanResponse],
  );

  // Initial scan or list/filter/sort change
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!cancelled) {
        await executeScan(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [executeScan]);

  // Re-map rows with latest metadata (e.g. logos, company names) when symbol catalog loads/updates
  useEffect(() => {
    if (rawRows.length === 0 || symbolCatalog.length === 0) return;
    setRawRows((current) =>
      current.map((r) => {
        const meta = useSymbolStore.getState().getSymbol(r.symbol);
        if (!meta) return r;
        const bare = r.symbol.includes(":") ? (r.symbol.split(":")[1] ?? r.symbol) : r.symbol;
        const name = r.name || meta.d || bare;
        return {
          ...r,
          name,
          description: meta.d ?? r.description,
          static: {
            ...r.static,
            name,
            description: meta.d ?? r.description,
            logoid: meta.logoid ?? r.static.logoid,
          },
          values: {
            ...r.values,
            _name: name,
          },
        };
      }),
    );
  }, [symbolCatalog]);

  const refreshSnapshotNow = useCallback(() => {
    void executeScan(true);
  }, [executeScan]);

  return {
    rows: rawRows,
    status,
    error,
    listName: resolvedList?.name ?? null,
    setVisibleSymbols,
    unfilteredCount: unfilteredCount > 0 ? unfilteredCount : totalCount,
    totalCount,
    filteredCount,
    building: false,
    lastSnapshotAt,
    snapshotCadenceMs: cadenceMs,
    snapshotIntervalMs: cadenceMs,
    refreshingSnapshot,
    refreshing: refreshingSnapshot,
    refreshSnapshotNow,
    refreshNow: refreshSnapshotNow,
    evalDurationMs,
    durationMs,
  };
}
