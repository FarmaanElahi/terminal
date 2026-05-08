/**
 * Upstox-backed chart widget.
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
 *   - `resolveSymbol` → symbols-cache + Upstox instrument-key check.
 *     `null` for symbols Upstox can't serve (overlay shown).
 *   - `getBars`       → `fetchUpstoxBars` over the SW bus (V3 history
 *                       + intraday).
 *   - `bars` stream   → `subscribeUpstoxTicks` over the SW bus, filtered
 *                       by matching resolution. Only opens when realtime
 *                       is enabled (account selected, token fresh).
 *   - `symbolChanged` / `intervalChanged` → persisted to widget settings
 *                       and published on the channel bus.
 *   - `setSymbol`     → fired into the iframe whenever another widget
 *                       on the same channel publishes a new symbol.
 *   - `setTheme`      → fired on layout-store theme changes.
 */

import { CandlestickChart, RefreshCw } from "lucide-react";
import type React from "react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { WidgetProps } from "../../../types/layout.js";
import {
  ensureSymbolMeta,
  metaToResolved,
} from "./symbol-resolution.js";
import { toUpstoxInstrumentKey } from "../../../lib/upstox-instrument-key.js";
import { getBusClient } from "../../../lib/bus-client.js";
import { DEFAULT_WS_URL, httpOriginFromWs } from "../../../lib/protocol.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { useUpstoxStore } from "../../../stores/upstox-store.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import {
  accountKind,
  isTokenStale,
  type UpstoxAccount,
} from "../../../lib/upstox-credentials.js";
import { runUpstoxOauth } from "../../../lib/upstox-oauth.js";
import type {
  IframeMethods,
  IframeStreams,
  ParentMethods,
  ParentStreams,
  ResolvedSymbolOrNull,
} from "./chart-protocol.js";
import { MessageBridge } from "./message-bridge.js";
import { feedIntervalToUpstox, tvResolutionToUpstox } from "./tv-resolution.js";

interface ChartSettings {
  symbol?: string | null;
  interval?: string;
  realtimeAccountId?: string | null;
  /** Persisted TV chart state (drawings + indicators). */
  chartState?: object | null;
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
  const upstoxAccounts = useUpstoxStore((st) => st.accounts);

  const initialSymbol = useMemo(
    () => selectedSymbol ?? s.symbol ?? "NSE:RELIANCE",
    // Resolve once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [widgetUrl, setWidgetUrl] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const bridgeRef = useRef<ChartBridge | null>(null);
  const currentSymbolRef = useRef<string>(initialSymbol);

  const onSettingsChangeRef = useRef(onSettingsChange);
  onSettingsChangeRef.current = onSettingsChange;
  const setSelectedSymbolRef = useRef(setSelectedSymbol);
  setSelectedSymbolRef.current = setSelectedSymbol;

  const bus = useMemo(() => getBusClient(), []);

  // ── Realtime account selection ─────────────────────────────────────
  const realtimeAccount: UpstoxAccount | undefined = useMemo(() => {
    if (s.realtimeAccountId === null || s.realtimeAccountId === undefined) {
      return undefined;
    }
    return upstoxAccounts.find((a) => a.id === s.realtimeAccountId);
  }, [s.realtimeAccountId, upstoxAccounts]);

  const realtimeReady =
    realtimeAccount !== undefined &&
    realtimeAccount.accessToken !== undefined &&
    realtimeAccount.accessToken !== "" &&
    !isTokenStale(realtimeAccount);

  useEffect(() => {
    if (realtimeReady && realtimeAccount?.accessToken !== undefined) {
      bus.setUpstoxToken(realtimeAccount.accessToken);
    }
  }, [bus, realtimeReady, realtimeAccount?.accessToken]);

  /** Live `realtimeReady` snapshot for the bars-stream server below — it
   *  decides whether to open an upstream tick subscription based on the
   *  current value at the moment the iframe asks. */
  const realtimeReadyRef = useRef(realtimeReady);
  realtimeReadyRef.current = realtimeReady;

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
  }, [reloadNonce]);

  const onIframeLoad = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (win === null || win === undefined) return;
    if (bridgeRef.current !== null) {
      bridgeRef.current.dispose();
      bridgeRef.current = null;
    }

    const bridge: ChartBridge = new MessageBridge(win);
    bridgeRef.current = bridge;

    bridge.handle("resolveSymbol", async (symbol) => {
      const meta = await ensureSymbolMeta(symbol);
      if (meta === null) {
        setUnsupported(true);
        return null as ResolvedSymbolOrNull;
      }
      const key = toUpstoxInstrumentKey({
        symbol,
        type: meta.t ?? null,
        ticker: meta.n ?? null,
        isin: meta.isin ?? null,
      });
      if (key === null) {
        setUnsupported(true);
        return null as ResolvedSymbolOrNull;
      }
      setUnsupported(false);
      return metaToResolved(symbol, meta);
    });

    bridge.handle("getBars", async (args) => {
      const meta = await ensureSymbolMeta(args.symbol);
      const key =
        meta !== null
          ? toUpstoxInstrumentKey({
              symbol: args.symbol,
              type: meta.t ?? null,
              ticker: meta.n ?? null,
              isin: meta.isin ?? null,
            })
          : null;
      if (key === null) {
        return { bars: [], noData: true };
      }
      const result = await bus.fetchUpstoxBars({
        instrumentKey: key,
        resolution: args.resolution,
        fromSec: args.fromSec,
        toSec: args.toSec,
      });
      // `noData` is what TV uses to stop scrolling back. Set it when:
      //   1. Upstox returned nothing for the whole range (range is
      //      entirely before the symbol's listing); or
      //   2. The SW flagged `endOfData` — the oldest historical chunk
      //      we asked for came back empty, so we're at the start of
      //      the symbol's data even though more recent chunks had bars.
      // Without (2) the chart keeps requesting older windows for
      // symbols that just don't go back further (NSE/BSE daily data
      // typically starts ~Jan 2000).
      return {
        bars: result.bars.map((b) => ({
          ts: b.ts,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        })),
        noData: result.bars.length === 0 || result.endOfData,
      };
    });

    bridge.handleFire("symbolChanged", (symbol) => {
      if (symbol === currentSymbolRef.current) return;
      currentSymbolRef.current = symbol;
      onSettingsChangeRef.current({ symbol });
      setSelectedSymbolRef.current(symbol);
    });
    bridge.handleFire("intervalChanged", (interval) => {
      onSettingsChangeRef.current({ interval });
    });
    bridge.handleFire("saveState", (state) => {
      onSettingsChangeRef.current({ chartState: state });
    });
    const fireInit = (): void => {
      bridge.fire("init", {
        initialSymbol: currentSymbolRef.current,
        initialResolution:
          typeof s.interval === "string" && s.interval !== ""
            ? s.interval
            : "1D",
        theme: theme === "dark" ? "dark" : "light",
        savedState: s.chartState ?? null,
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
      if (!realtimeReadyRef.current) {
        // Realtime is off — return a no-op cancel; the iframe will
        // still see history via getBars but no live ticks.
        return () => {};
      }
      const wantedRes = tvResolutionToUpstox(args.resolution);
      // Resolve the instrument key asynchronously, then open the
      // Upstox tick subscription. We hold the cleanup in a closure
      // so the bridge can cancel either before or after resolution.
      let cleanupBus: (() => void) | null = null;
      let cancelled = false;
      void (async () => {
        const meta = await ensureSymbolMeta(args.symbol);
        if (cancelled || meta === null) return;
        const key = toUpstoxInstrumentKey({
          symbol: args.symbol,
          type: meta.t ?? null,
          ticker: meta.n ?? null,
          isin: meta.isin ?? null,
        });
        if (cancelled || key === null) return;
        cleanupBus = bus.subscribeUpstoxTicks(key, (_ik, tick) => {
          const incoming = feedIntervalToUpstox(tick.interval);
          if (
            wantedRes === null ||
            incoming === null ||
            incoming.unit !== wantedRes.unit ||
            incoming.num !== wantedRes.num
          ) {
            return;
          }
          emit({
            ts: tick.ts,
            open: tick.open,
            high: tick.high,
            low: tick.low,
            close: tick.close,
            volume: tick.volume,
          });
        });
      })();
      return () => {
        cancelled = true;
        if (cleanupBus !== null) {
          cleanupBus();
          cleanupBus = null;
        }
      };
    });

    // All handlers registered — kick off the chart. The iframe is
    // already loaded (we're inside its `load` callback) and its
    // bridge.txt registered its message listener synchronously before
    // the iframe finished, so this `init` reaches the iframe even
    // though we missed its initial `ready` ping.
    fireInit();
  }, [bus, s.chartState, s.interval, theme]);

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
    setUnsupported(false);
    bridgeRef.current?.fire("setSymbol", selectedSymbol);
    onSettingsChangeRef.current({ symbol: selectedSymbol });
  }, [selectedSymbol]);

  // ── Theme sync ─────────────────────────────────────────────────────
  useEffect(() => {
    bridgeRef.current?.fire("setTheme", theme === "dark" ? "dark" : "light");
  }, [theme]);

  // ── Cleanup on unmount ─────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (bridgeRef.current !== null) {
        bridgeRef.current.dispose();
        bridgeRef.current = null;
      }
    };
  }, []);

  const reload = useCallback(() => {
    if (bridgeRef.current !== null) {
      bridgeRef.current.dispose();
      bridgeRef.current = null;
    }
    setReloadNonce((n) => n + 1);
  }, []);

  const loginAsAccount = useCallback(async (accountId: string) => {
    const r = await runUpstoxOauth({ accountId });
    if (!r.ok) {
      console.warn("[upstox-chart] login failed:", r.error);
      return;
    }
    onSettingsChangeRef.current({ realtimeAccountId: accountId });
  }, []);

  return (
    <div className="relative flex h-full w-full flex-col">
      <ChartHeader
        accounts={upstoxAccounts}
        selectedAccountId={s.realtimeAccountId ?? null}
        realtimeReady={realtimeReady}
        onPickAccount={(id) =>
          onSettingsChangeRef.current({ realtimeAccountId: id })
        }
        onLogin={loginAsAccount}
        onReload={reload}
      />
      <div className="relative flex-1 min-h-0">
        {widgetUrl !== null ? (
          <iframe
            key={`${reloadNonce}|${widgetUrl}`}
            ref={iframeRef}
            src={widgetUrl}
            title="Upstox chart"
            onLoad={onIframeLoad}
            className="h-full w-full border-0"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[11px] text-muted-foreground">
            Loading chart…
          </div>
        )}
        {unsupported ? (
          <UnsupportedOverlay symbol={currentSymbolRef.current} />
        ) : null}
      </div>
    </div>
  );
}

function ChartHeader({
  accounts,
  selectedAccountId,
  realtimeReady,
  onPickAccount,
  onLogin,
  onReload,
}: {
  accounts: UpstoxAccount[];
  selectedAccountId: string | null;
  realtimeReady: boolean;
  onPickAccount: (id: string | null) => void;
  onLogin: (id: string) => Promise<void>;
  onReload: () => void;
}): React.ReactElement {
  const selected = accounts.find((a) => a.id === selectedAccountId);
  const status: "off" | "stale" | "live" = !realtimeReady
    ? selected !== undefined && selected.accessToken !== undefined
      ? "stale"
      : "off"
    : "live";
  return (
    <div className="flex h-7 shrink-0 items-center gap-1.5 border-b border-border bg-card px-1.5 text-[11px]">
      <CandlestickChart className="h-3 w-3 text-muted-foreground" />
      <span className="text-muted-foreground">Chart</span>
      <span className="ml-auto" />

      {accounts.length > 0 ? (
        <select
          className="h-5 rounded-sm border border-border bg-input px-1 text-[11px]"
          value={selectedAccountId ?? ""}
          onChange={(e) =>
            onPickAccount(e.target.value === "" ? null : e.target.value)
          }
        >
          <option value="">No realtime</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-[10px] text-muted-foreground">
          Add an Upstox account to enable realtime
        </span>
      )}

      <StatusPill status={status} />

      {selected !== undefined &&
      status !== "live" &&
      accountKind(selected) === "oauth" ? (
        <button
          type="button"
          onClick={() => void onLogin(selected.id)}
          className="rounded-sm bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground hover:opacity-90"
        >
          {status === "stale" ? "Re-login" : "Login"}
        </button>
      ) : null}

      <button
        type="button"
        onClick={onReload}
        title="Reload chart"
        className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <RefreshCw className="h-3 w-3" />
      </button>
    </div>
  );
}

function StatusPill({
  status,
}: {
  status: "off" | "stale" | "live";
}): React.ReactElement {
  if (status === "live") {
    return (
      <span className="rounded-sm bg-success/15 px-1 py-0.5 text-[10px] font-medium text-success">
        Live
      </span>
    );
  }
  if (status === "stale") {
    return (
      <span className="rounded-sm bg-warning/15 px-1 py-0.5 text-[10px] font-medium text-warning">
        Token expired
      </span>
    );
  }
  return (
    <span className="rounded-sm bg-muted px-1 py-0.5 text-[10px] font-medium text-muted-foreground">
      No token
    </span>
  );
}

function UnsupportedOverlay({
  symbol,
}: {
  symbol: string;
}): React.ReactElement {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/95 p-4 text-center">
      <div className="max-w-sm">
        <h3 className="text-sm font-semibold text-foreground">
          {symbol} is not supported by Upstox
        </h3>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Upstox keys instruments by ISIN and only covers NSE / BSE. Indices,
          futures, and non-Indian symbols cannot be charted here. Pick an
          NSE / BSE equity from the screener to draw a chart.
        </p>
      </div>
    </div>
  );
}
