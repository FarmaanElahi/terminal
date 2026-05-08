/**
 * Upstox-backed chart widget.
 *
 * Hosts the proprietary TradingView Charting Library inside an iframe
 * served by the `tv-realtime` worker (`GET /widget`). The chart can't
 * run inside an MV3 sandbox extension page because Chrome forbids
 * `allow-same-origin` in extension sandbox CSP, and TradingView needs
 * same-origin child iframes. By hosting the chart at a real HTTPS
 * origin (the worker), all of TV's needs (inline scripts, blob
 * iframes, same-origin children, `new Function()`) are satisfied
 * naturally. The worker also reverse-proxies the TV CDN at <code>/cl/*</code>
 * so the library and its dynamically-imported chunks load with CORS.
 *
 * Responsibilities at the parent (extension) level:
 *   - Resolve symbols via the symbols-cache (carries ISIN now). If the
 *     symbol is non-NSE/BSE or has no ISIN, return `null` to the iframe
 *     and overlay a "not supported" placeholder.
 *   - Translate iframe getBars(from, to) → bus `fetchUpstoxBars` and
 *     return tuples shaped for TV.
 *   - Translate iframe subscribeBars(symbol, resolution) → bus tick
 *     subscription; filter ticks by the matching feed-side interval.
 *   - Channel symbol sync — when another widget on the same channel
 *     changes the symbol, post `set-symbol`; when the user changes it
 *     inside TV, publish via `setSelectedSymbol`.
 *   - Header button: "Login to Upstox" / "Live" — toggles realtime by
 *     calling `setUpstoxToken(...)` on the bus.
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
  isTokenStale,
  type UpstoxAccount,
} from "../../../lib/upstox-credentials.js";
import { runUpstoxOauth } from "../../../lib/upstox-oauth.js";
import type {
  ParentToSandbox,
  SandboxBar,
  SandboxToParent,
} from "./chart-protocol.js";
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

  // Resolve the iframe URL once per mount cycle from the user's WS-URL
  // setting. The reload button forces a remount via `reloadNonce`, so a
  // flipped Settings value takes effect on next reload without
  // rebuilding the extension.
  const [widgetUrl, setWidgetUrl] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const sandboxReadyRef = useRef(false);
  const [unsupported, setUnsupported] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const currentSymbolRef = useRef<string>(initialSymbol);
  const tickSubsRef = useRef<Map<string, () => void>>(new Map());
  const subDetailsRef = useRef<
    Map<string, { instrumentKey: string; tvResolution: string }>
  >(new Map());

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

  // ── Sandbox postMessage bridge ─────────────────────────────────────
  const post = useCallback((msg: ParentToSandbox): void => {
    const cw = iframeRef.current?.contentWindow;
    if (cw === null || cw === undefined) return;
    cw.postMessage(msg, "*");
  }, []);

  const handlerStateRef = useRef({ realtimeReady });
  handlerStateRef.current.realtimeReady = realtimeReady;

  useEffect(() => {
    const handler = async (ev: MessageEvent): Promise<void> => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data as SandboxToParent | undefined;
      if (data === undefined || typeof data !== "object" || data === null)
        return;
      switch (data.kind) {
        case "ready": {
          sandboxReadyRef.current = true;
          post({
            kind: "init",
            initialSymbol: currentSymbolRef.current,
            initialResolution:
              typeof s.interval === "string" && s.interval !== ""
                ? s.interval
                : "1D",
            theme: theme === "dark" ? "dark" : "light",
            savedState: s.chartState ?? null,
          });
          return;
        }
        case "resolve-symbol": {
          const meta = await ensureSymbolMeta(data.symbol);
          if (meta === null) {
            setUnsupported(true);
            post({ kind: "resolve-result", reqId: data.reqId, info: null });
            return;
          }
          const key = toUpstoxInstrumentKey({
            symbol: data.symbol,
            type: meta.t ?? null,
            ticker: meta.n ?? null,
            isin: meta.isin ?? null,
          });
          if (key === null) {
            setUnsupported(true);
            post({ kind: "resolve-result", reqId: data.reqId, info: null });
            return;
          }
          setUnsupported(false);
          post({
            kind: "resolve-result",
            reqId: data.reqId,
            info: metaToResolved(data.symbol, meta),
          });
          return;
        }
        case "get-bars": {
          const meta = await ensureSymbolMeta(data.symbol);
          const key =
            meta !== null
              ? toUpstoxInstrumentKey({
                  symbol: data.symbol,
                  type: meta.t ?? null,
                  ticker: meta.n ?? null,
                  isin: meta.isin ?? null,
                })
              : null;
          if (key === null) {
            post({
              kind: "bars-result",
              reqId: data.reqId,
              bars: [],
              noData: true,
            });
            return;
          }
          try {
            const bars = await bus.fetchUpstoxBars({
              instrumentKey: key,
              resolution: data.resolution,
              fromSec: data.fromSec,
              toSec: data.toSec,
            });
            post({
              kind: "bars-result",
              reqId: data.reqId,
              bars: bars.map((b) => ({
                ts: b.ts,
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
                volume: b.volume,
              })),
              noData: bars.length === 0,
            });
          } catch (err) {
            post({
              kind: "bars-result",
              reqId: data.reqId,
              bars: [],
              noData: true,
              error: err instanceof Error ? err.message : "fetch failed",
            });
          }
          return;
        }
        case "subscribe-bars": {
          if (!handlerStateRef.current.realtimeReady) return;
          const meta = await ensureSymbolMeta(data.symbol);
          const key =
            meta !== null
              ? toUpstoxInstrumentKey({
                  symbol: data.symbol,
                  type: meta.t ?? null,
                  ticker: meta.n ?? null,
                  isin: meta.isin ?? null,
                })
              : null;
          if (key === null) return;

          subDetailsRef.current.set(data.subId, {
            instrumentKey: key,
            tvResolution: data.resolution,
          });
          const wantedRes = tvResolutionToUpstox(data.resolution);
          const cleanup = bus.subscribeUpstoxTicks(key, (_ik, tick) => {
            const incoming = feedIntervalToUpstox(tick.interval);
            if (
              wantedRes === null ||
              incoming === null ||
              incoming.unit !== wantedRes.unit ||
              incoming.num !== wantedRes.num
            ) {
              return;
            }
            const bar: SandboxBar = {
              ts: tick.ts,
              open: tick.open,
              high: tick.high,
              low: tick.low,
              close: tick.close,
              volume: tick.volume,
            };
            post({ kind: "tick", subId: data.subId, bar });
          });
          tickSubsRef.current.set(data.subId, cleanup);
          return;
        }
        case "unsubscribe-bars": {
          const cleanup = tickSubsRef.current.get(data.subId);
          if (cleanup !== undefined) {
            cleanup();
            tickSubsRef.current.delete(data.subId);
          }
          subDetailsRef.current.delete(data.subId);
          return;
        }
        case "symbol-changed": {
          if (data.symbol === currentSymbolRef.current) return;
          currentSymbolRef.current = data.symbol;
          onSettingsChangeRef.current({ symbol: data.symbol });
          setSelectedSymbolRef.current(data.symbol);
          tickSubsRef.current.forEach((c) => c());
          tickSubsRef.current.clear();
          subDetailsRef.current.clear();
          return;
        }
        case "interval-changed": {
          onSettingsChangeRef.current({ interval: data.interval });
          tickSubsRef.current.forEach((c) => c());
          tickSubsRef.current.clear();
          subDetailsRef.current.clear();
          return;
        }
        case "save-state": {
          onSettingsChangeRef.current({ chartState: data.state });
          return;
        }
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [bus, post, s.chartState, s.interval, theme]);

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
    post({ kind: "set-symbol", symbol: selectedSymbol });
    onSettingsChangeRef.current({ symbol: selectedSymbol });
  }, [selectedSymbol, post]);

  // ── Theme sync ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!sandboxReadyRef.current) return;
    post({ kind: "set-theme", theme: theme === "dark" ? "dark" : "light" });
  }, [theme, post]);

  // ── Cleanup on unmount ─────────────────────────────────────────────
  useEffect(() => {
    return () => {
      tickSubsRef.current.forEach((c) => c());
      tickSubsRef.current.clear();
    };
  }, []);

  // ── Resolve the widget URL ─────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    void resolveWidgetUrl().then((url) => {
      if (!cancelled) setWidgetUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadNonce]);

  const reload = useCallback(() => {
    sandboxReadyRef.current = false;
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
            // No `sandbox` attribute: the iframe is a real cross-origin
            // page (the worker), so we want standard same-origin-to-
            // itself behavior. The page sets its own CSP via the
            // `Content-Security-Policy` response header from `/widget`.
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

      {selected !== undefined && status !== "live" ? (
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
