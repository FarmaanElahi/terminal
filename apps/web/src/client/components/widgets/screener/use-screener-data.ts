/**
 * Screener data hook — resolves list ID and column set into live table rows.
 * Backed by high-performance server-side vector scanner (ScannerDO via /api/screener/scan).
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
      if (flt.state === "active") {
        conditions.push({
          formula: col.formula,
          trueWhen: col.trueWhen,
          trueWhenParam: col.trueWhenParam,
        });
      } else if (flt.state === "inactive") {
        conditions.push({
          formula: `NOT (${col.formula})`,
          trueWhen: col.trueWhen,
          trueWhenParam: col.trueWhenParam,
        });
      }
    } else if (col.kind === "formula" && col.formula) {
      const threshold = flt.params?.[0] ?? 0;
      const op = flt.op === "lt" ? "<" : ">";
      if (flt.state === "active") {
        conditions.push({
          formula: `(${col.formula}) ${op} ${threshold}`,
        });
      } else if (flt.state === "inactive") {
        const invOp = flt.op === "lt" ? ">=" : "<=";
        conditions.push({
          formula: `(${col.formula}) ${invOp} ${threshold}`,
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
    reqCols.push({ id, formula });
    added.add(id);
  }

  for (const col of columns) {
    if (
      (col.kind === "formula" || col.kind === "condition") &&
      col.formula &&
      !added.has(col.id)
    ) {
      reqCols.push({ id: col.id, formula: col.formula });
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
  _liveFilter = true,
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

  const [rawRows, setRawRows] = useState<ScreenerRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [filteredCount, setFilteredCount] = useState(0);
  const [unfilteredCount, setUnfilteredCount] = useState(0);
  const [status, setStatus] = useState<ScreenerStatus>("idle");
  const [error, setError] = useState<string | undefined>(undefined);
  const [lastSnapshotAt, setLastSnapshotAt] = useState<number | null>(null);
  const [refreshingSnapshot, setRefreshingSnapshot] = useState(false);
  const [evalDurationMs, setEvalDurationMs] = useState<number | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);

  // Guard against race conditions and overlapping requests
  const scanSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  const setVisibleSymbols = useCallback((_symbols: ReadonlyArray<string>) => {
    // No-op for server-driven screener (ScreenerTable virtualizes all rows in memory)
  }, []);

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

  const wsRef = useRef<WebSocket | null>(null);
  const activePayloadRef = useRef<ScanRequest | null>(null);
  const requestedColumnsRef = useRef(requestedColumns);
  requestedColumnsRef.current = requestedColumns;

  const applyScanResponse = useCallback((data: ScanResponse, colIds: string[]) => {
    const mapped = mapScanRowsToScreenerRows(data.rows, colIds);
    setRawRows(mapped);
    setTotalCount(data.total);
    setFilteredCount(data.filteredCount ?? data.filterCount ?? mapped.length);
    setUnfilteredCount(data.total);
    setLastSnapshotAt(Date.now());
    setEvalDurationMs(data.evalDurationMs ?? null);
    setDurationMs(data.durationMs ?? null);
    setStatus(mapped.length === 0 ? "empty" : "ready");
    setRefreshingSnapshot(false);
    inFlightRef.current = false;
  }, []);

  // Establish persistent WebSocket connection for real-time streaming updates
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let pingInterval: ReturnType<typeof setInterval> | null = null;
    let isDisposed = false;

    const connect = () => {
      if (isDisposed) return;
      try {
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${protocol}//${window.location.host}/api/screener/ws?market=${encodeURIComponent(market)}`;
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          // Send active query subscription as soon as socket connects
          if (activePayloadRef.current && ws?.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: "subscribe",
                req: activePayloadRef.current,
              }),
            );
          }
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === "scan_result" || msg.type === "scan_update") {
              const res = (msg.result ?? msg) as ScanResponse;
              const colIds = res.columns ?? requestedColumnsRef.current.map((c) => c.id);
              applyScanResponse(res, colIds);
            }
          } catch (e) {
            console.error("[use-screener-data] WS message error:", e);
          }
        };

        ws.onclose = () => {
          wsRef.current = null;
          if (!isDisposed) {
            reconnectTimeout = setTimeout(connect, 3000);
          }
        };

        ws.onerror = (e) => {
          console.warn("[use-screener-data] WS error:", e);
        };
      } catch (err) {
        console.warn("[use-screener-data] WS connection failed:", err);
      }
    };

    connect();

    pingInterval = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "ping" }));
      }
    }, 25_000);

    return () => {
      isDisposed = true;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (pingInterval) clearInterval(pingInterval);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [market, applyScanResponse]);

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
        setStatus("loading");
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
        };
        activePayloadRef.current = payload;

        // If WebSocket stream is connected, send query over socket for instant evaluation
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: "subscribe",
              id: String(currentSeq),
              req: payload,
            }),
          );
          return;
        }

        // Fallback to HTTP POST if WebSocket is offline or connecting
        const resp = await fetch("/api/screener/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!resp.ok) {
          const text = await resp.text().catch(() => "");
          throw new Error(`Scan request failed: HTTP ${resp.status} ${text}`);
        }

        // Drop out-of-order response if a newer scan was started
        if (currentSeq !== scanSeqRef.current) {
          return;
        }

        const data = (await resp.json()) as ScanResponse;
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
    [resolvedList, universeParams, conditions, requestedColumns, sortParam, applyScanResponse],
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

  // Periodic polling for live quotes at standard configured refresh interval
  useEffect(() => {
    if (status !== "ready" && status !== "empty") return;

    const timer = setInterval(() => {
      void executeScan(true);
    }, cadenceMs);

    return () => {
      clearInterval(timer);
    };
  }, [executeScan, cadenceMs, status]);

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
