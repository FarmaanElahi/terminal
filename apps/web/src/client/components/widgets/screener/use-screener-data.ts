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

/**
 * Resolve the live-tick portion of a builtin field from a quote snapshot.
 * Returns null for fields that don't map to a quote value (symbol, name).
 * Used to inject display-only tick values without re-running filterRows.
 */
function resolveQuoteValue(field: BuiltinField, q: QuoteData): number | null {
  switch (field) {
    case "last":
      return q.lp ?? null;
    case "chg_pct":
      return q.chp ?? null;
    case "chg_abs":
      return q.ch ?? null;
    case "volume":
      return q.volume ?? null;
    default:
      return null;
  }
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

  // ── Quote state: ref-based, never triggers builtRows / filteredResult ──────
  //
  // WS quote ticks (lp, chp, ch, volume) are display-only values. They do NOT
  // drive formula evaluation or filter predicates — those both read from the
  // bars-cache (candle data, updated by the scan scheduler). Merging ticks
  // into `baseRows` state would cause builtRows + filteredResult to recompute
  // on every tick, unnecessarily reshuffling the filtered result set.
  //
  // Solution: ticks write to quoteMapRef (a plain Map in a ref, invisible to
  // React's change tracking) and bump quoteVersion (a cheap integer counter).
  // The display layer (displayRows below) reads from quoteMapRef once per
  // version bump — it's a cheap O(n_filtered) pass with no formula or filter
  // evaluation. builtRows and filteredResult are completely unaffected.
  const quoteMapRef = useRef(new Map<string, QuoteData>());
  const [quoteVersion, setQuoteVersion] = useState(0);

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
    // Clear stale quote ticks from the previous list so display cells don't
    // briefly flash the old list's prices before new quotes arrive.
    quoteMapRef.current = new Map();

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
          const rows: BaseRow[] = symbols.map((sym) => {
            const meta = symbolStore.getSymbol(sym);
            const bare = sym.includes(":") ? (sym.split(":")[1] ?? sym) : sym;
            return {
              symbol: sym,
              name: bare,
              description: meta?.d ?? "",
              quote: {},
              static: {
                name: bare,
                description: meta?.d ?? "",
                logoid: meta?.logoid ?? null,
              },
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
          const rows: BaseRow[] = combinedSymbols.map((sym) => {
            const meta = symbolStore.getSymbol(sym);
            const bare = sym.includes(":") ? (sym.split(":")[1] ?? sym) : sym;
            return {
              symbol: sym,
              name: bare,
              description: meta?.d ?? "",
              quote: {},
              static: {
                name: bare,
                description: meta?.d ?? "",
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
    // resolveKey is the only dep — it's a stable string fingerprint of the
    // current list's universe. Re-fires ONLY when THIS list's symbols actually
    // change; mutations to unrelated lists leave it unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveKey]);

  // ── Live quote subscription (visible symbols only) ────────────────────────
  //
  // Ticks write to quoteMapRef and bump quoteVersion.
  // setBaseRows is intentionally NOT called here.
  //
  // Incremental diffing: rather than tearing down all subscriptions on every
  // scroll event, we diff visibleSymbols against the currently-subscribed set
  // and only SUB newly-visible symbols and UNSUB symbols that scrolled away.
  //
  // The callback is stable (useCallback with [] deps) so it can be used as a
  // ref-counted identity in WsChartTransport's quoteSubscribers Map<sym, Set<fn>>.
  // Set.add is idempotent, which makes the "add-then-unsub" removal pattern safe.
  const onQuoteUpdate = useCallback(
    (quoteUpdate: QuoteUpdateMsg) => {
      const incoming: QuoteData = {
        lp: quoteUpdate.ltp,
        ch: quoteUpdate.ch,
        chp: quoteUpdate.chp,
        volume: quoteUpdate.volume,
        open_price: quoteUpdate.open,
        high_price: quoteUpdate.high,
        low_price: quoteUpdate.low,
        lp_time: Math.floor(quoteUpdate.ts / 1000),
      };
      const prev = quoteMapRef.current.get(quoteUpdate.symbol);
      quoteMapRef.current.set(
        quoteUpdate.symbol,
        prev !== undefined ? { ...prev, ...incoming } : incoming,
      );
      // Also update the bars-cache so formula columns can read the live last price.
      applyQuotesSnapshot(quoteUpdate.symbol, incoming);
      // Bump version to trigger a cheap display re-render.
      setQuoteVersion((v) => v + 1);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [], // stable — all mutations go through refs, never through closed-over state
  );

  // Tracks the set of symbols currently registered with WsChartTransport.
  // Must stay in sync with all subscribeQuotes/unsub calls below.
  const subscribedSymbolsRef = useRef<Set<string>>(new Set());

  // Incremental subscription update: runs on visibleKey changes but avoids
  // touching symbols that are in both old and new visible sets.
  useEffect(() => {
    const transport = WsChartTransport.getInstance();
    const newSet = new Set(status === "ready" ? visibleSymbols : []);
    const oldSet = subscribedSymbolsRef.current;

    const toAdd = [...newSet].filter((s) => !oldSet.has(s));
    const toRemove = [...oldSet].filter((s) => !newSet.has(s));

    if (toAdd.length > 0) {
      // Idempotent: Set.add deduplicates if onQuoteUpdate is already registered.
      transport.subscribeQuotes(toAdd, onQuoteUpdate);
    }
    if (toRemove.length > 0) {
      // subscribeQuotes(toRemove, onQuoteUpdate) is idempotent (already in Set).
      // The returned unsub() removes onQuoteUpdate from every symbol in toRemove;
      // when the subscriber set empties, unsub_quotes is sent to the server.
      const unsub = transport.subscribeQuotes(toRemove, onQuoteUpdate);
      unsub();
    }

    subscribedSymbolsRef.current = newSet;
    // No return cleanup here — lifetime is managed by the teardown effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, visibleKey, onQuoteUpdate]);

  // Teardown: unsubscribe everything when the component unmounts or the list
  // switches (the resolveKey effect clears quoteMapRef and triggers a new
  // visibleKey which the above effect handles incrementally).
  useEffect(() => {
    return () => {
      const transport = WsChartTransport.getInstance();
      const syms = [...subscribedSymbolsRef.current];
      if (syms.length > 0) {
        // Idempotent add + immediate unsub = clean removal of onQuoteUpdate.
        const unsub = transport.subscribeQuotes(syms, onQuoteUpdate);
        unsub();
      }
      subscribedSymbolsRef.current.clear();
    };
  }, [onQuoteUpdate]);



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

  // ── Historical bars for formula columns ───────────────────────────────────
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
      } catch {
        // prefetchBars already logs; fall through to per-symbol path.
      }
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

  // Subscribe to bars-cache change notifications so formula columns re-evaluate
  // when candle data arrives (scan poll, live bar updates).
  useSyncExternalStore(
    subscribeToCache,
    () => {
      let sum = 0;
      for (const r of baseRows) sum += getSymbolVersion(r.symbol);
      return sum;
    },
    () => 0,
  );

  // ── Row build & filter (candle-driven — never triggered by quote ticks) ────
  //
  // builtRows recomputes only when baseRows changes (list/membership change)
  // or compiled changes (column edit). Formula and filter evaluation are
  // based on the bars-cache, not on quote tick data.
  const builtRows = useMemo(() => {
    return baseRows.map((r) => buildRow(r, compiled));
  }, [baseRows, compiled]);

  // filteredResult holds the stable set of symbols that pass the active filters.
  // With liveFilter=false (the default), this set only changes when builtRows
  // changes — i.e. on candle data updates, not on every quote tick.
  const filteredResult = useMemo(() => {
    if (bypassFilters) {
      return { rows: builtRows, filteredCount: builtRows.length };
    }
    return filterRows(builtRows, compiled.columns);
  }, [builtRows, compiled.columns, bypassFilters]);

  // ── Display layer: inject live quote values (cheap, runs on every tick) ────
  //
  // filteredResult gives us a stable, candle-driven set of rows. Here we
  // overlay the live tick values (lp/chp/ch/volume) from quoteMapRef onto the
  // pre-built `values` map for builtin display columns — without re-running any
  // formula evaluation or filter predicates.
  //
  // This memo runs on every quoteVersion bump (i.e. every tick), but it is
  // intentionally cheap: it only iterates over already-filtered rows and does a
  // simple ref-map lookup + object spread. The virtualizer further narrows this
  // to ~30 visible rows, so the real work per tick is tiny.
  const displayRows = useMemo(() => {
    const qMap = quoteMapRef.current;
    // No ticks yet — return filteredResult as-is to avoid allocations.
    if (qMap.size === 0) return filteredResult.rows;
    return filteredResult.rows.map((row) => {
      const q = qMap.get(row.symbol);
      if (q === undefined) return row;
      const nextValues: typeof row.values = { ...row.values };
      let changed = false;
      for (const col of compiled.columns) {
        if (col.kind !== "builtin") continue;
        const live = resolveQuoteValue(col.field, q);
        if (live !== null) {
          nextValues[col.id] = live;
          changed = true;
        }
      }
      return changed ? { ...row, values: nextValues } : row;
    });
    // quoteVersion is the tick signal — re-runs cheaply on each quote update.
    // filteredResult and compiled.columns are the candle/structure signals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredResult, quoteVersion, compiled.columns]);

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
