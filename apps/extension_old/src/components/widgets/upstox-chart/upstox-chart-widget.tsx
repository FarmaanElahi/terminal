/**
 * TradingView-backed chart widget.
 *
 * (The `upstox-` folder/component name is historical — the chart's bar
 * data now comes entirely from TradingView via the `tv-realtime`
 * worker. Upstox is no longer involved here; it survives only in the
 * separate DOM/depth widget.)
 *
 * Hosts the proprietary TradingView Charting Library inside an iframe
 * served by the `tv-realtime` worker (`GET /widget`). The chart can't
 * run inside an MV3 sandbox extension page because Chrome forbids
 * `allow-same-origin` in extension sandbox CSP, and TradingView needs
 * same-origin child iframes. By hosting the chart at a real HTTPS
 * origin (the worker), all of TV's needs are satisfied naturally; the
 * worker also reverse-proxies the TV CDN at `/cl/*` so library chunks
 * load with CORS.
 *
 * Communication with the iframe is a typed RPC + event-stream bridge
 * (`message-bridge.ts`) — the parent registers handlers for the
 * methods the iframe will call (`resolveSymbol`, `getBars`, …) and
 * fires methods the iframe exposes (`init`, `setSymbol`, `setTheme`).
 * Future capabilities — Kite broker, alert bus, save/load — slot into
 * the same bridge as one new entry per side, no envelope changes.
 *
 * Responsibilities at the parent (extension) level:
 *   - `resolveSymbol` → symbols-cache for cosmetic metadata, falling
 *                       back to `minimalResolved` so any symbol TV
 *                       serves charts (no "unsupported" overlay).
 *   - `getBars`       → `bus.getBars` (initial) / `bus.loadMoreBars`
 *                       (scrollback) over the SW bus → TradingView. A
 *                       per-(symbol,resolution) `chartId` is tracked so
 *                       scrollback references the right chart session.
 *   - `bars` stream   → `bus.subscribeBars` over the SW bus — TradingView
 *                       streams the forming bar at the exact requested
 *                       resolution, so no client-side aggregation or
 *                       realtime token is needed.
 *   - `symbolChanged` / `intervalChanged` → persisted to widget settings
 *                       and published on the channel bus.
 *   - `setSymbol`     → fired into the iframe whenever another widget
 *                       on the same channel publishes a new symbol.
 *   - `setTheme`      → fired on layout-store theme changes.
 *
 * Note on bar timestamp units: the TradingView client path returns
 * `Bar` tuples in SECONDS, but the iframe's datafeed expects bar
 * `time` in MILLISECONDS — `barToSandbox` does the `*1000` conversion.
 */

import type { Alert } from "@terminal/shared";
import type React from "react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAlertsDialogStore } from "../../../stores/alerts-dialog-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";
import {
  ensureSymbolMeta,
  metaToResolved,
  minimalResolved,
} from "./symbol-resolution.js";
import { getBusClient } from "../../../lib/bus-client.js";
import {
  type Bar,
  DEFAULT_WS_URL,
  httpOriginFromWs,
} from "../../../lib/protocol.js";
import {
  metaFromScanRow,
  readSymbolCache,
  STATIC_FIELD_ORDER,
  type SymbolMeta,
} from "../../../lib/symbols-cache.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import type {
  AlertLine,
  IframeMethods,
  IframeStreams,
  ParentMethods,
  ParentStreams,
  SandboxBar,
  SearchHit,
} from "./chart-protocol.js";
import { MessageBridge } from "./message-bridge.js";

interface ChartSettings {
  symbol?: string | null;
  interval?: string;
}

/** Default bar count when TV doesn't pass a `countBack` hint. */
const DEFAULT_BAR_COUNT = 300;

/**
 * Convert a TradingView client-path `Bar` tuple (timestamp in SECONDS)
 * into the iframe's `SandboxBar` (timestamp in MILLISECONDS).
 */
function barToSandbox(b: Bar): SandboxBar {
  return {
    ts: b[0] * 1000,
    open: b[1],
    high: b[2],
    low: b[3],
    close: b[4],
    volume: b[5],
  };
}

const WS_URL_STORAGE_KEY = "terminal:ws-url";

/**
 * Resolve the chart-iframe URL from the user-configured WS URL (same
 * `chrome.storage.local["terminal:ws-url"]` setting that drives every
 * other derived endpoint — see `httpOriginFromWs` callers). Falls
 * through to the production worker URL when storage is empty or
 * unparseable.
 */
async function resolveWidgetUrl(): Promise<string> {
  const fallback = `${httpOriginFromWs(DEFAULT_WS_URL)}/widget`;
  try {
    const r = await chrome.storage.local.get(WS_URL_STORAGE_KEY);
    const wsUrl = r[WS_URL_STORAGE_KEY];
    const ws = typeof wsUrl === "string" && wsUrl !== "" ? wsUrl : DEFAULT_WS_URL;
    const origin = httpOriginFromWs(ws);
    return origin === "" ? fallback : `${origin}/widget`;
  } catch {
    return fallback;
  }
}

type ChartBridge = MessageBridge<
  ParentMethods,
  IframeMethods,
  ParentStreams,
  IframeStreams
>;

export function UpstoxChartWidget({
  instanceId,
  settings,
  onSettingsChange,
}: WidgetProps): React.ReactElement {
  const s = (settings ?? {}) as ChartSettings;
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(instanceId);
  const theme = useLayoutStore((st) => st.theme);
  const showKiteOrderDialog = useKiteOrderDialog((st) => st.show);

  const initialSymbol = useMemo(
    () => selectedSymbol ?? s.symbol ?? "NSE:RELIANCE",
    // Resolve once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [widgetUrl, setWidgetUrl] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const bridgeRef = useRef<ChartBridge | null>(null);
  /** Bumped each time a new bridge is wired up via `onIframeLoad`.
   *  Effects that depend on `bridgeRef.current` (the overlay-fanout
   *  and auto-line effects) include this in their deps so they
   *  re-run the moment the bridge becomes available — otherwise
   *  the very first run happens before the iframe loads, bails out
   *  on `bridge === null`, and never seeds `previousDrawingIdsRef`.
   *  Subsequent prefs changes would then diff against an empty
   *  baseline and skip `removeDrawing` for pre-existing alerts. */
  const [bridgeTick, setBridgeTick] = useState(0);
  const currentSymbolRef = useRef<string>(initialSymbol);
  /** Reactive mirror of `currentSymbolRef` — drives the alert-line
   *  effect (which can't depend on a ref). Updated whenever the
   *  iframe or the widget channel changes the chart's symbol. */
  const [chartSymbol, setChartSymbol] = useState<string>(initialSymbol);

  const onSettingsChangeRef = useRef(onSettingsChange);
  onSettingsChangeRef.current = onSettingsChange;
  const setSelectedSymbolRef = useRef(setSelectedSymbol);
  setSelectedSymbolRef.current = setSelectedSymbol;


  const bus = useMemo(() => getBusClient(), []);

  // ── Chart-session tracking ─────────────────────────────────────────
  // TradingView bars come from the SW bus's chart-session path: a
  // `bus.getBars` opens a session and returns its `chartId` plus the
  // most-recent bars; `bus.loadMoreBars(chartId, …)` paginates older
  // bars for scrollback. We remember the `chartId` per
  // `"symbol|resolution"` so a scrollback `getBars` (firstRequest =
  // false) references the right session, and close them all on unmount.
  const chartIdsRef = useRef<Map<string, string>>(new Map());

  // ── Bridge wiring ──────────────────────────────────────────────────

  /** Resolve the iframe URL once per mount cycle. */
  useEffect(() => {
    let cancelled = false;
    void resolveWidgetUrl().then((url) => {
      if (!cancelled) setWidgetUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onIframeLoad = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (win === null || win === undefined) return;
    if (bridgeRef.current !== null) {
      bridgeRef.current.dispose();
      bridgeRef.current = null;
    }

    const bridge: ChartBridge = new MessageBridge(win);
    bridgeRef.current = bridge;
    // Signal effects that depend on the bridge being available.
    setBridgeTick((n) => n + 1);

    bridge.handle("resolveSymbol", async (symbol) => {
      // TradingView serves the bars regardless of whether our scanner
      // has a row for the symbol, so always resolve: use the scanner
      // metadata when available (nicer name / logo), otherwise fall
      // back to a minimal descriptor built from the symbol string.
      const meta = await ensureSymbolMeta(symbol);
      return meta !== null ? metaToResolved(symbol, meta) : minimalResolved(symbol);
    });

    // Symbol picker / spotlight search. Strategy:
    //   1. Filter the local IDB symbols cache (`india_NSE` +
    //      `india_BSE`) — instant when a sync has run.
    //   2. If the cache yields zero hits (empty cache, fresh
    //      install, or query that doesn't match a synced symbol),
    //      fall back to a live `bus.scan` against the proxy
    //      scanner (same path `ensureSymbolMeta` uses for single
    //      symbols).
    // Hits are NSE / BSE only — Upstox can't serve anything else.
    bridge.handle("searchSymbols", async (args) => {
      const q = (args.query ?? "").toLowerCase().trim();
      if (q === "") return [];
      const wantedExchange = (args.exchange ?? "").toUpperCase();

      // ── Cache pass ──────────────────────────────────────────
      const sources = await Promise.all([
        readSymbolCache("india_NSE"),
        readSymbolCache("india_BSE"),
      ]);
      const cached = [
        ...(sources[0]?.symbols ?? []),
        ...(sources[1]?.symbols ?? []),
      ];
      const out: SearchHit[] = [];
      for (const m of cached) {
        const hit = symbolMetaToHit(m, q, wantedExchange);
        if (hit !== null) {
          out.push(hit);
          if (out.length >= 30) break;
        }
      }

      // ── Live scan fallback ──────────────────────────────────
      // When the cache is empty / sparse (user hasn't run a sync
      // for the matching exchange yet), hit the scanner directly.
      // The scanner's `name = match` filter does a server-side
      // prefix match; we don't get description-based matches
      // from this path, but it covers the common "type the
      // ticker" case.
      if (out.length === 0) {
        const exchanges =
          wantedExchange === "NSE" || wantedExchange === "BSE"
            ? [wantedExchange]
            : ["NSE", "BSE"];
        try {
          const scanRes = await bus.scan({
            markets: ["india"],
            exchanges,
            columns: [...STATIC_FIELD_ORDER],
            filter: [{ left: "name", operation: "match", right: q }],
            range: [0, 30],
          });
          for (const row of scanRes.data) {
            const meta = metaFromScanRow(row);
            if (meta === null) continue;
            const hit = symbolMetaToHit(meta, q, wantedExchange);
            if (hit !== null) {
              out.push(hit);
              if (out.length >= 30) break;
            }
          }
          console.log(
            `[upstox-chart] searchSymbols scan-fallback q="${q}" → ${out.length}`,
          );
        } catch (err) {
          console.warn("[upstox-chart] searchSymbols scan failed:", err);
        }
      }

      // Prefix-match ranking — typing "REL" should surface
      // RELIANCE before things that merely contain "rel".
      out.sort((a, b) => {
        const ap = a.symbol.toLowerCase().startsWith(q) ? 0 : 1;
        const bp = b.symbol.toLowerCase().startsWith(q) ? 0 : 1;
        if (ap !== bp) return ap - bp;
        return a.symbol.localeCompare(b.symbol);
      });
      console.log(
        `[upstox-chart] searchSymbols q="${q}" exchange="${wantedExchange}" → ${out.length}`,
      );
      return out;
    });

    bridge.handle("getBars", async (args) => {
      // TradingView's datafeed calls this for both the first chart
      // load and every scrollback. We map it onto the SW bus's
      // chart-session model:
      //   - firstRequest → open a fresh session via `bus.getBars`,
      //     remember its `chartId` keyed by `"symbol|resolution"`.
      //   - scrollback   → `bus.loadMoreBars(chartId, …)` against the
      //     remembered session to fetch older bars.
      // `noData: true` tells TV to stop scrolling back; we return it
      // when the session yields zero bars (listing date reached) or
      // on any error so the loading spinner never hangs.
      const key = `${args.symbol}|${args.resolution}`;
      const count =
        args.countBack !== undefined && args.countBack > 0
          ? args.countBack
          : DEFAULT_BAR_COUNT;
      try {
        if (args.firstRequest) {
          // Drop any stale session for this key before reopening.
          const stale = chartIdsRef.current.get(key);
          if (stale !== undefined) {
            bus.closeChart(stale);
            chartIdsRef.current.delete(key);
          }
          const { chartId, bars } = await bus.getBars(
            args.symbol,
            args.resolution,
            count,
          );
          chartIdsRef.current.set(key, chartId);
          return { bars: bars.map(barToSandbox), noData: bars.length === 0 };
        }
        const chartId = chartIdsRef.current.get(key);
        if (chartId === undefined) {
          // No live session to paginate (e.g. after a reconnect) —
          // tell TV there's nothing more rather than hanging.
          return { bars: [], noData: true };
        }
        const older = await bus.loadMoreBars(chartId, count);
        return { bars: older.map(barToSandbox), noData: older.length === 0 };
      } catch (err) {
        console.warn(`[upstox-chart] getBars failed for ${key}:`, err);
        return { bars: [], noData: true };
      }
    });

    bridge.handleFire("symbolChanged", (symbol) => {
      if (symbol === currentSymbolRef.current) return;
      currentSymbolRef.current = symbol;
      setChartSymbol(symbol);
      onSettingsChangeRef.current({ symbol });
      setSelectedSymbolRef.current(symbol);
    });
    bridge.handleFire("intervalChanged", (interval) => {
      onSettingsChangeRef.current({ interval });
    });

    // ── Right-click trade ────────────────────────────────────────
    // CL fires `openKiteTrade` from `tv.onContextMenu` when the user
    // picks the "Trade ..." entry. We hand the symbol + clicked price
    // straight to `kite-order-dialog.tsx`, which the user can review
    // / submit.
    bridge.handleFire("openKiteTrade", (args) => {
      // Round defensively — the iframe rounds at the source too, but
      // an older cached bridge.txt might still ship a raw chart-coord
      // float (6+ decimals). Kite tick size on NSE/BSE equities is
      // 0.05 so 2dp is the right precision for the LIMIT input.
      const rounded =
        typeof args.price === "number" && isFinite(args.price) && args.price > 0
          ? Math.round(args.price * 100) / 100
          : null;
      console.log(
        `[upstox-chart] openKiteTrade symbol=${args.symbol} price=${rounded ?? "—"}`,
      );
      showKiteOrderDialog({
        symbol: args.symbol,
        ...(rounded !== null ? { lastPrice: rounded } : {}),
      });
    });

    // ── Alerts integration ────────────────────────────────────────
    // Right-click on empty chart → pop the alerts dialog in formula
    // mode pre-filled with `C >= X` / `C <= X`. The iframe rounds
    // price to 2dp; we round defensively again here.
    bridge.handleFire("requestCreateFormulaAlert", (args) => {
      const rounded =
        typeof args.price === "number" && isFinite(args.price) && args.price > 0
          ? Math.round(args.price * 100) / 100
          : null;
      if (rounded === null) return;
      const opText = args.op === ">=" ? ">=" : "<=";
      useAlertsDialogStore.getState().showFormula({
        prefill: {
          symbol: args.symbol,
          timeframe: args.timeframe,
          formula: `C ${opText} ${rounded.toFixed(2)}`,
          // Stamp the owning chart so the new alert auto-draws a
          // dashed line via the auto-line effect below.
          chartInstanceId: instanceId,
        },
      });
    });

    // Right-click on a supported TV drawing → pop the alerts dialog
    // in drawing mode with the iframe-extracted geometry. The dialog
    // writes the alert with `kind: "drawing"` and `drawingId` bound
    // to the TV shape.
    bridge.handleFire("requestCreateDrawingAlert", (args) => {
      useAlertsDialogStore.getState().showDrawing({
        prefill: {
          symbol: args.symbol,
          timeframe: args.timeframe,
          drawingId: args.drawingId,
          drawingType: args.drawingType,
          geometry: args.geometry,
          chartInstanceId: args.chartInstanceId,
        },
      });
    });

    // Drawing moved / resized / properties changed — update the
    // linked alert's condition so the runner re-arms against the
    // new geometry on next reconcile. We update all alerts bound
    // to this drawing (typically one, but the model allows more).
    bridge.handleFire("notifyDrawingMoved", (args) => {
      const store = usePrefsStore.getState();
      for (const a of store.alerts) {
        if (a.drawingId === args.drawingId && a.kind === "drawing") {
          // Preserve the alert's chosen trigger when the user just
          // moved the shape — only the geometry coordinates change.
          const next = { ...args.geometry };
          if (a.condition !== undefined) {
            // `trigger` is part of DrawingCondition discriminated
            // unions; keep the one the user originally picked.
            (next as unknown as { trigger: string }).trigger =
              (a.condition as unknown as { trigger: string }).trigger;
          }
          store.updateAlert(a.id, { condition: next });
        }
      }
    });

    // Drawing removed from the chart — delete every alert bound to
    // it. The overlay-fanout effect below will not fire `removeDrawing`
    // back (the shape is already gone).
    bridge.handleFire("notifyDrawingRemoved", (args) => {
      const store = usePrefsStore.getState();
      const ids = store.alerts
        .filter((a) => a.drawingId === args.drawingId)
        .map((a) => a.id);
      for (const id of ids) store.deleteAlert(id);
    });

    // ── Chart storage (TV save_load_adapter backing) ──────────────
    // The iframe's adapter loads the snapshot once on init and
    // flushes the whole thing back ≤ 1×/s when dirty. Chart and
    // study-template `content` fields are parsed objects (not JSON
    // strings) — the iframe-side adapter does JSON.parse on save
    // and JSON.stringify on read, which also implicitly rejects
    // any structurally broken blobs TV occasionally produces.
    bridge.handle("chartStorageLoad", async () => {
      return usePrefsStore.getState().chartStorage;
    });
    bridge.handle("chartStorageSave", async ({ snapshot }) => {
      usePrefsStore.getState().setChartStorage(snapshot);
    });

    // Chart layout / template persistence is owned end-to-end by the
    // iframe's localStorage-backed save_load_adapter (see bridge.txt).
    // No parent-side RPC handlers are needed; TV's Save/Load dialog
    // reads and writes the iframe's window.localStorage directly.

    const fireInit = (): void => {
      console.log(
        `[upstox-chart] firing init (interval=${s.interval ?? "1D"}, ` +
          `symbol=${currentSymbolRef.current})`,
      );
      bridge.fire("init", {
        initialSymbol: currentSymbolRef.current,
        initialResolution:
          typeof s.interval === "string" && s.interval !== ""
            ? s.interval
            : "1D",
        theme: theme === "dark" ? "dark" : "light",
        // Auto-restore is owned by TradingView's load_last_chart +
        // our save_load_adapter — no per-instance state is passed in.
        savedState: null,
        chartInstanceId: instanceId,
      });
    };
    // The iframe's `ready` fire happens at the end of bridge.txt — which
    // executes BEFORE the iframe's `load` event reaches us. By the time
    // we register handlers below, that initial `ready` is already past.
    // Fix: send `init` directly (the iframe is loaded and listening for
    // it by definition of `load`) and keep `ready` as a defensive
    // re-trigger. The iframe-side `init` handler is idempotent.
    bridge.handleFire("ready", fireInit);

    bridge.handleStream("bars", (args, emit) => {
      // TradingView streams the forming bar at the EXACT requested
      // resolution (1/5/15/30/60/1D/1W/1M), so we just forward
      // `subscribeBars` updates — no client-side aggregation, no
      // realtime token. `onInitial` is ignored: the iframe already
      // seeded history via `getBars`, and TV de-dupes by time anyway.
      const unsub = bus.subscribeBars(args.symbol, args.resolution, DEFAULT_BAR_COUNT, {
        onInitial: () => {},
        onUpdate: (bars) => {
          for (const b of bars) emit(barToSandbox(b));
        },
      });
      return unsub;
    });

    // All handlers registered — kick off the chart. The iframe is
    // already loaded (we're inside its `load` callback) and its
    // bridge.txt registered its message listener synchronously before
    // the iframe finished, so this `init` reaches the iframe even
    // though we missed its initial `ready` ping.
    fireInit();
  }, [bus, s.interval, theme]);

  // ── Channel symbol sync ────────────────────────────────────────────
  useEffect(() => {
    if (
      selectedSymbol === undefined ||
      selectedSymbol === "" ||
      selectedSymbol === currentSymbolRef.current
    ) {
      return;
    }
    currentSymbolRef.current = selectedSymbol;
    setChartSymbol(selectedSymbol);
    bridgeRef.current?.fire("setSymbol", selectedSymbol);
    onSettingsChangeRef.current({ symbol: selectedSymbol });
  }, [selectedSymbol]);

  // ── Theme sync ─────────────────────────────────────────────────────
  useEffect(() => {
    bridgeRef.current?.fire("setTheme", theme === "dark" ? "dark" : "light");
  }, [theme]);

  // ── Alert-line fanout ──────────────────────────────────────────────
  //
  // Compute the full set of dashed alert lines that should be on the
  // chart right now for the current symbol and push it wholesale to
  // the iframe on every relevant change (alerts changed, symbol
  // changed, bridge became available). Mirrors terminal-data's
  // chart-widget redraw model — the iframe owns the
  // `Map<alertId, entityId>` and handles `createShape`'s Promise
  // resolution.
  const allAlerts = usePrefsStore((s) => s.alerts);
  const alertLines: AlertLine[] = useMemo(() => {
    const symUpper = chartSymbol.toUpperCase();
    const out: AlertLine[] = [];
    for (const a of allAlerts) {
      if (a.status !== "active") continue;
      // List-target alerts have no chart shape — they fan out to N
      // symbols and aren't bound to one chart instance.
      if (a.symbol === undefined) continue;
      if (a.symbol.toUpperCase() !== symUpper) continue;
      const spec = extractAlertLineSpec(a);
      if (spec === null) continue;
      out.push({ alertId: a.id, ...spec });
    }
    return out;
  }, [allAlerts, chartSymbol]);

  useEffect(() => {
    const bridge = bridgeRef.current;
    if (bridge === null) return;
    void bridgeTick;
    bridge.fire("setAlertLines", { lines: alertLines });
  }, [alertLines, bridgeTick]);

  // ── Cleanup on unmount ─────────────────────────────────────────────
  useEffect(() => {
    // Capture the ref so the cleanup closure reads the live Map.
    const chartIds = chartIdsRef.current;
    const busClient = bus;
    return () => {
      if (bridgeRef.current !== null) {
        bridgeRef.current.dispose();
        bridgeRef.current = null;
      }
      // Close every chart session this widget opened so the SW hub
      // doesn't leak upstream TradingView charts.
      for (const chartId of chartIds.values()) busClient.closeChart(chartId);
      chartIds.clear();
    };
  }, [bus]);

  return (
    <div className="relative flex h-full w-full flex-col">
      <div className="relative flex-1 min-h-0">
        {widgetUrl !== null ? (
          <iframe
            key={widgetUrl}
            ref={iframeRef}
            src={widgetUrl}
            title="Chart"
            onLoad={onIframeLoad}
            className="h-full w-full border-0"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[11px] text-muted-foreground">
            Loading chart…
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Project a `SymbolMeta` into the TV `SearchHit` shape, applying:
 *   - exchange filter (`""` = NSE+BSE both; otherwise must match)
 *   - NSE/BSE-only restriction (Upstox can't serve anything else)
 *   - case-insensitive substring match on ticker + description
 * Returns null when any check fails.
 */
function symbolMetaToHit(
  m: SymbolMeta,
  query: string,
  wantedExchange: string,
): SearchHit | null {
  const colon = m.s.indexOf(":");
  if (colon < 0) return null;
  const exchange = m.s.slice(0, colon);
  if (exchange !== "NSE" && exchange !== "BSE") return null;
  if (
    (wantedExchange === "NSE" || wantedExchange === "BSE") &&
    wantedExchange !== exchange
  ) {
    return null;
  }
  const ticker = m.s.slice(colon + 1);
  const description = m.d ?? m.n ?? ticker;
  const haystack = `${ticker} ${description}`.toLowerCase();
  if (!haystack.includes(query)) return null;
  return {
    symbol: ticker,
    full_name: m.s,
    description,
    exchange,
    ticker: m.s,
    type: m.t ?? "stock",
    logo_urls:
      typeof m.logo === "string" && m.logo.length > 0
        ? [`https://s3-symbol-logo.tradingview.com/${m.logo}.svg`]
        : undefined,
  };
}

/**
 * Pattern for formula alerts that should auto-draw a horizontal line.
 * Anything matching `C OP NUMBER` (with `OP` one of `>`, `>=`, `<`,
 * `<=`) qualifies; everything else is left without a visual.
 */
const PRICE_LINE_RE = /^\s*C\s*([><]=?)\s*([\d.]+)\s*$/;

/**
 * For each alert, decide whether it gets a dashed line on the chart
 * and (if so) where + what colour. Mirrors the terminal-data
 * `extractPrice` + colour logic:
 *
 *  - Formula alerts with a parseable `C OP price` get a green line
 *    for `>` / `>=`, red for `<` / `<=`.
 *  - Drawing alerts with `shape: "hline"` get a green line for
 *    `crosses_above`, red for `crosses_below`.
 *  - Trendline / rectangle drawing alerts use the user's drawing
 *    directly — return null so we don't double-draw.
 */
function extractAlertLineSpec(
  alert: Alert,
): { price: number; color: string; label: string } | null {
  let price: number | null = null;
  let isBelow = false;
  if (alert.kind === "drawing" && alert.condition !== undefined) {
    if (alert.condition.shape !== "hline") return null;
    price = alert.condition.price;
    isBelow = alert.condition.trigger === "crosses_below";
  } else if (alert.formula !== undefined) {
    const m = PRICE_LINE_RE.exec(alert.formula);
    if (m === null) return null;
    price = Number(m[2]);
    isBelow = m[1] === "<" || m[1] === "<=";
  }
  if (price === null || !Number.isFinite(price)) return null;
  const color = isBelow ? "#ef4444" : "#22c55e";
  const label =
    alert.name !== undefined && alert.name !== ""
      ? alert.name
      : `Alert @ ${price.toFixed(2)}`;
  return { price, color, label };
}
