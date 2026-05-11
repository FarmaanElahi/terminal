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

import { AlertTriangle } from "lucide-react";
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
import {
  metaFromScanRow,
  readSymbolCache,
  STATIC_FIELD_ORDER,
  type SymbolMeta,
} from "../../../lib/symbols-cache.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { useUpstoxStore } from "../../../stores/upstox-store.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import {
  isTokenStale,
  type UpstoxAccount,
} from "../../../lib/upstox-credentials.js";
import type {
  IframeMethods,
  IframeStreams,
  ParentMethods,
  ParentStreams,
  ResolvedSymbolOrNull,
  SandboxBar,
  SearchHit,
  SubscribeBarsArgs,
} from "./chart-protocol.js";
import { MessageBridge } from "./message-bridge.js";
import { feedIntervalToUpstox, tvResolutionToUpstox } from "./tv-resolution.js";
import {
  bucketStrategyForResolution,
  istDayStart,
  minuteBucketStart,
  monthBucketStart,
  weekBucketStart,
} from "../../../background/upstox/bucket-boundaries.js";
import {
  LiveBaseBarBuilder,
  LiveBucketBuilder,
  type BaseBar,
} from "../../../background/upstox/live-bucket-builder.js";

interface ChartSettings {
  symbol?: string | null;
  interval?: string;
  realtimeAccountId?: string | null;
  /** Persisted TV chart state (drawings + indicators) — single blob
   *  per widget instance. CL serialises this on every
   *  `onAutoSaveNeeded` and we rehydrate via `saved_data` on next
   *  mount. No multi-layout adapter; this is the only persisted
   *  chart state. */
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

/**
 * Bookkeeping for one open `bars` stream from the iframe. Lives in a
 * Set inside the parent component so we can (re)attach the Upstox bus
 * subscription when the realtime token's readiness changes — without
 * tearing down TV's stream.
 */
interface BarsStreamEntry {
  args: SubscribeBarsArgs;
  emit: (bar: SandboxBar) => void;
  /** Cleanup returned by `bus.subscribeUpstoxTicks`, or null when the
   *  subscription isn't currently open (no token / not yet started). */
  cleanupBus: (() => void) | null;
  /** Monotonic counter bumped whenever the entry's subscription is
   *  (re)started or cancelled. The async `ensureSymbolMeta` resolve in
   *  the opener checks this against its captured version and aborts
   *  cleanly if the world moved on. */
  startVersion: number;
  cancelled: boolean;
}

// (The previous inline aggregator has been replaced by
// `LiveBucketBuilder` + bucket-boundary helpers. See:
//   apps/extension/src/background/upstox/live-bucket-builder.ts
//   apps/extension/src/background/upstox/bucket-boundaries.ts
// The bus client surfaces seed fetches via `fetchUpstoxSeed`.)

export function UpstoxChartWidget({
  instanceId,
  settings,
  onSettingsChange,
}: WidgetProps): React.ReactElement {
  const s = (settings ?? {}) as ChartSettings;
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(instanceId);
  const theme = useLayoutStore((st) => st.theme);
  const upstoxAccounts = useUpstoxStore((st) => st.accounts);
  const showKiteOrderDialog = useKiteOrderDialog((st) => st.show);

  const initialSymbol = useMemo(
    () => selectedSymbol ?? s.symbol ?? "NSE:RELIANCE",
    // Resolve once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [widgetUrl, setWidgetUrl] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const bridgeRef = useRef<ChartBridge | null>(null);
  const currentSymbolRef = useRef<string>(initialSymbol);

  const onSettingsChangeRef = useRef(onSettingsChange);
  onSettingsChangeRef.current = onSettingsChange;
  const setSelectedSymbolRef = useRef(setSelectedSymbol);
  setSelectedSymbolRef.current = setSelectedSymbol;

  const bus = useMemo(() => getBusClient(), []);

  // ── Realtime account selection ─────────────────────────────────────
  // Auto-fall through to the first available account when the chart
  // has nothing pinned. Means: as soon as the user adds an analytics
  // token to the Upstox dialog, every chart picks it up — no per-chart
  // setup. Per-chart pinning still wins when the user has explicitly
  // chosen one (multi-account workflows).
  const realtimeAccount: UpstoxAccount | undefined = useMemo(() => {
    if (s.realtimeAccountId !== null && s.realtimeAccountId !== undefined) {
      const pinned = upstoxAccounts.find((a) => a.id === s.realtimeAccountId);
      if (pinned !== undefined) return pinned;
    }
    return upstoxAccounts[0];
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

  // ── Bars-stream registry ───────────────────────────────────────────
  // TradingView opens one `bars` stream per (symbol, resolution) and
  // keeps it open for the chart's lifetime. The iframe usually opens
  // this stream during chart init — which races with the parent's
  // Upstox token load. If realtime isn't ready at the time the stream
  // is opened, we still register the entry here so we can attach the
  // Upstox subscription as soon as the token becomes available (and
  // detach it if the token later goes stale).
  const barsStreamsRef = useRef<Set<BarsStreamEntry>>(new Set());
  const openBarsStreamRef = useRef<(entry: BarsStreamEntry) => void>(() => {});

  useEffect(() => {
    openBarsStreamRef.current = (entry) => {
      if (entry.cancelled || entry.cleanupBus !== null) return;
      const version = ++entry.startVersion;
      const wantedRes = tvResolutionToUpstox(entry.args.resolution);
      const strategy = bucketStrategyForResolution(wantedRes);
      void (async () => {
        const meta = await ensureSymbolMeta(entry.args.symbol);
        if (
          entry.cancelled ||
          version !== entry.startVersion ||
          meta === null
        ) {
          return;
        }
        const key = toUpstoxInstrumentKey({
          symbol: entry.args.symbol,
          type: meta.t ?? null,
          ticker: meta.n ?? null,
          isin: meta.isin ?? null,
        });
        if (entry.cancelled || version !== entry.startVersion || key === null) {
          return;
        }

        // ── Decide builders + seed sources from the strategy ──
        //
        // Every strategy has a `LiveBaseBarBuilder` for the active
        // base bar (1m for sub-day, 1d for daily+). Aggregated
        // strategies (`minute-bucket` / `day-bucket`) additionally
        // have a `LiveBucketBuilder` that buckets the base bar into
        // the chart's resolution. Passthrough strategies emit the
        // live base bar directly.
        //
        // The base builder fuses two WS signals:
        //   • I1 / 1d frames (authoritative open + volume; merged
        //     high/low/close)
        //   • LTPC ticks (close + high/low fine-grained between
        //     frames — keeps the in-progress bar truly live)
        const nowMs = Date.now();
        const baseKind: "1m" | "1d" =
          strategy.kind === "passthrough-1m" ||
          strategy.kind === "minute-bucket"
            ? "1m"
            : "1d";
        const baseBuilder = new LiveBaseBarBuilder({
          bucketStartFor:
            baseKind === "1m"
              ? (ts) => minuteBucketStart(ts, 60_000)
              : (ts) => istDayStart(ts),
        });

        let bucketBuilder: LiveBucketBuilder | null = null;
        let seedKind:
          | { kind: "today-minutes" }
          | { kind: "today-daily" }
          | { kind: "daily-bucket"; bucketStartMs: number }
          | null = null;
        if (strategy.kind === "minute-bucket") {
          const bucketMs = strategy.bucketSizeMs ?? 60_000;
          bucketBuilder = new LiveBucketBuilder({
            bucketStartFor: (ts) => minuteBucketStart(ts, bucketMs),
          });
          seedKind = { kind: "today-minutes" };
        } else if (strategy.kind === "day-bucket") {
          if (strategy.weekly === true) {
            bucketBuilder = new LiveBucketBuilder({
              bucketStartFor: (ts) => weekBucketStart(ts),
            });
            seedKind = {
              kind: "daily-bucket",
              bucketStartMs: weekBucketStart(nowMs),
            };
          } else {
            const monthCount = strategy.monthCount ?? 1;
            bucketBuilder = new LiveBucketBuilder({
              bucketStartFor: (ts) => monthBucketStart(ts, monthCount),
            });
            seedKind = {
              kind: "daily-bucket",
              bucketStartMs: monthBucketStart(nowMs, monthCount),
            };
          }
        } else if (strategy.kind === "passthrough-1m") {
          // Even for 1m charts we want an in-progress seed so the
          // chart's last bar reflects today's current minute on open.
          seedKind = { kind: "today-minutes" };
        } else if (strategy.kind === "passthrough-1d") {
          seedKind = { kind: "today-daily" };
        }

        console.log(
          `[upstox-chart] bars stream OPEN sym=${entry.args.symbol} ` +
            `res=${entry.args.resolution} wantedRes=${
              wantedRes === null ? "null" : `${wantedRes.unit}/${wantedRes.num}`
            } strategy=${strategy.kind} baseKind=${baseKind} key=${key}`,
        );

        // Helper — push the latest aggregated bar to TV.
        const pushCurrent = (base: BaseBar): void => {
          if (bucketBuilder === null) {
            entry.emit({
              ts: base.ts,
              open: base.open,
              high: base.high,
              low: base.low,
              close: base.close,
              volume: base.volume,
            });
            return;
          }
          const result = bucketBuilder.addTick(base);
          if (result.closed !== undefined) entry.emit(result.closed);
          if (result.emit !== undefined) entry.emit(result.emit);
        };

        // ── Seed: both the base-bar builder AND (optionally) the
        //         bucket builder, from the matching Upstox endpoint.
        if (seedKind !== null) {
          try {
            const seedBars = await bus.fetchUpstoxSeed({
              instrumentKey: key,
              kind: seedKind.kind,
              ...("bucketStartMs" in seedKind
                ? { bucketStartMs: seedKind.bucketStartMs }
                : {}),
            });
            if (entry.cancelled || version !== entry.startVersion) return;

            // Bucket-builder seed (only present for aggregated
            // strategies). LiveBucketBuilder.seed() picks out the
            // most recent bucket's bars internally.
            if (bucketBuilder !== null) {
              bucketBuilder.seed(
                seedBars.map((b) => ({
                  ts: b.ts,
                  open: b.open,
                  high: b.high,
                  low: b.low,
                  close: b.close,
                  volume: b.volume,
                })),
              );
            }

            // Base-bar builder seed: the LAST bar from the seed
            // response is the in-progress 1m / 1d bar. For
            // passthrough this is the chart's last bar; for
            // aggregated it's the current minute that we'll fold
            // into the bucket as LTPs / I1 frames update it.
            const lastBase = seedBars[seedBars.length - 1];
            if (lastBase !== undefined) {
              baseBuilder.onAuthoritativeBar({
                ts: lastBase.ts,
                open: lastBase.open,
                high: lastBase.high,
                low: lastBase.low,
                close: lastBase.close,
                volume: lastBase.volume,
              });
            }

            console.log(
              `[upstox-chart] bars seed kind=${seedKind.kind} ` +
                `bars=${seedBars.length} ` +
                `baseTs=${baseBuilder.current()?.ts ?? "—"} ` +
                `bucketTs=${bucketBuilder?.currentEmit()?.ts ?? "—"}`,
            );

            // Emit the seeded in-progress bar immediately so TV's
            // last bar reflects today's data on stream open.
            const cur = baseBuilder.current();
            if (cur !== null) pushCurrent(cur);
          } catch (err) {
            console.warn("[upstox-chart] seed fetch failed:", err);
          }
        }

        // ── Subscribe to I1 / 1d WS frames ──────────────────────
        const cleanupTicks = bus.subscribeUpstoxTicks(key, (_ik, tick) => {
          if (entry.cancelled) return;
          const incoming = feedIntervalToUpstox(tick.interval);
          if (incoming === null) return;
          // Filter to the base bar's interval. For 1m base, only
          // I1; for 1d base, only `1d`.
          if (baseKind === "1m") {
            if (incoming.unit !== "minutes" || incoming.num !== "1") return;
          } else {
            if (incoming.unit !== "days" || incoming.num !== "1") return;
          }
          const updated = baseBuilder.onAuthoritativeBar({
            ts: tick.ts,
            open: tick.open,
            high: tick.high,
            low: tick.low,
            close: tick.close,
            volume: tick.volume,
          });
          if (updated !== null) pushCurrent(updated);
        });

        // ── Subscribe to LTPC depth ticks (LTP / LTT) ───────────
        // Phase-B depth wire already carries `ltp` + `ltt` for free
        // on the same upstream `mode: "full"` connection. Folding
        // each LTP into the base builder makes the in-progress bar
        // tick-by-tick live without waiting for the next I1 frame.
        const cleanupDepth = bus.subscribeUpstoxDepth(key, (snap) => {
          if (entry.cancelled) return;
          if (typeof snap.ltp !== "number" || typeof snap.ltt !== "number") {
            return;
          }
          const updated = baseBuilder.onLtp(snap.ltt, snap.ltp);
          if (updated !== null) pushCurrent(updated);
        });

        if (entry.cancelled || version !== entry.startVersion) {
          cleanupTicks();
          cleanupDepth();
          return;
        }
        entry.cleanupBus = () => {
          cleanupTicks();
          cleanupDepth();
        };
      })();
    };
  }, [bus]);

  // Fan-out when the token becomes ready / goes away. Each entry tracks
  // its own subscription state, so it's safe to walk the whole set here.
  useEffect(() => {
    const entries = barsStreamsRef.current;
    if (realtimeReady) {
      for (const entry of entries) openBarsStreamRef.current(entry);
    } else {
      // Token cleared — close subscriptions but keep entries around so
      // we can reopen them if a token shows up later. Bumping the
      // version cancels any in-flight start.
      for (const entry of entries) {
        ++entry.startVersion;
        if (entry.cleanupBus !== null) {
          entry.cleanupBus();
          entry.cleanupBus = null;
        }
      }
    }
  }, [realtimeReady]);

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
      const t0 = performance.now();
      console.log(
        `[t-getBars] parent enter ${args.symbol} res=${args.resolution} ` +
          `from=${args.fromSec} to=${args.toSec} firstReq=${args.firstRequest}`,
      );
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
      const tMeta = performance.now();
      if (key === null) {
        return { bars: [], noData: true };
      }
      const result = await bus.fetchUpstoxBars({
        instrumentKey: key,
        resolution: args.resolution,
        fromSec: args.fromSec,
        toSec: args.toSec,
      });
      const tBus = performance.now();
      console.log(
        `[t-getBars] parent done ${args.symbol} bars=${result.bars.length} ` +
          `meta=${(tMeta - t0).toFixed(0)}ms ` +
          `bus=${(tBus - tMeta).toFixed(0)}ms ` +
          `total=${(tBus - t0).toFixed(0)}ms`,
      );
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
      let size = 0;
      try {
        size = JSON.stringify(state ?? "").length;
      } catch {
        /* ignore */
      }
      console.log(`[upstox-chart] saveState received (size=${size})`);
      onSettingsChangeRef.current({ chartState: state });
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

    const fireInit = (): void => {
      let savedSize = 0;
      try {
        savedSize = JSON.stringify(s.chartState ?? "").length;
      } catch {
        /* ignore */
      }
      console.log(
        `[upstox-chart] firing init (chartState size=${savedSize}, ` +
          `interval=${s.interval ?? "1D"}, symbol=${currentSymbolRef.current})`,
      );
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
      // Register the stream in the shared set so the realtimeReady
      // effect can attach the Upstox subscription whenever the token
      // is ready — including async after the iframe opens the stream
      // (the common case on cold mount, before setUpstoxToken lands).
      const entry: BarsStreamEntry = {
        args,
        emit,
        cleanupBus: null,
        startVersion: 0,
        cancelled: false,
      };
      barsStreamsRef.current.add(entry);
      if (realtimeReadyRef.current) {
        openBarsStreamRef.current(entry);
      }
      return () => {
        entry.cancelled = true;
        ++entry.startVersion;
        barsStreamsRef.current.delete(entry);
        if (entry.cleanupBus !== null) {
          entry.cleanupBus();
          entry.cleanupBus = null;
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

  // Show the stale-token banner only when the user has an analytics
  // token registered AND it has expired. The "no token at all" case
  // is intentionally silent — the chart still works for history /
  // intraday via the public REST endpoints, and a banner there would
  // be noise for users who don't want realtime.
  const showStaleBanner =
    realtimeAccount !== undefined &&
    realtimeAccount.accessToken !== undefined &&
    realtimeAccount.accessToken !== "" &&
    !realtimeReady;

  return (
    <div className="relative flex h-full w-full flex-col">
      {showStaleBanner ? <StaleTokenBanner label={realtimeAccount.label} /> : null}
      <div className="relative flex-1 min-h-0">
        {widgetUrl !== null ? (
          <iframe
            key={widgetUrl}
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

function StaleTokenBanner({ label }: { label: string }): React.ReactElement {
  return (
    <div className="flex h-7 shrink-0 items-center gap-1.5 border-b border-warning/30 bg-warning/10 px-2 text-[11px] text-warning">
      <AlertTriangle className="h-3 w-3" />
      <span>
        Upstox analytics token for <strong>{label}</strong> has expired —
        replace it in <em>Upstox accounts</em> to resume realtime ticks.
        Historical and intraday candles still work.
      </span>
    </div>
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
