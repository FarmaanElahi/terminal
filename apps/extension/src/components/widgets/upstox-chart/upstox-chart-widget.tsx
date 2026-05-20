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

import type { Alert } from "@terminal/shared";
import { AlertTriangle } from "lucide-react";
import type React from "react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAlertsDialogStore } from "../../../stores/alerts-dialog-store.js";
import { repairChartContent, usePrefsStore } from "../../../stores/prefs-store.js";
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
  AlertLine,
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
import { tvResolutionToUpstox, type UpstoxRes } from "./tv-resolution.js";
import {
  minuteBucketStart,
  monthBucketStart,
  toTvDailyTs,
  weekBucketStart,
} from "../../../background/upstox/bucket-boundaries.js";
import {
  LiveBucketBuilder,
} from "../../../background/upstox/live-bucket-builder.js";
import type { UpstoxLiveBar } from "../../../lib/bus-client.js";

interface ChartSettings {
  symbol?: string | null;
  interval?: string;
  realtimeAccountId?: string | null;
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
  /** Cleanup returned by `bus.subscribeUpstoxLiveSeries`, or null when
   *  the subscription isn't currently open (no token / not yet started). */
  cleanupBus: (() => void) | null;
  /** Monotonic counter bumped whenever the entry's subscription is
   *  (re)started or cancelled. The async `ensureSymbolMeta` resolve in
   *  the opener checks this against its captured version and aborts
   *  cleanly if the world moved on. */
  startVersion: number;
  cancelled: boolean;
  /** For `live-1d-bucket` routings: prior days in the active bucket,
   *  fetched once via `fetchUpstoxSeed` and reused across realtime-
   *  toggle re-attaches so we don't re-hit Upstox for the same range. */
  priorDailies: UpstoxLiveBar[] | null;
  /** Set once `fetchUpstoxSeed` for the daily bucket has been kicked
   *  off — guards against re-fetching when realtimeReady toggles. */
  seedFetched: boolean;
}

// ── Dynamic routing ────────────────────────────────────────────────
//
// `routeFor(res)` decodes whatever resolution string TV passes (any
// `Nm` / `Nh` / `D` / `Nd` / `Nw` / `NM` value the chart picker
// emits) into one of four runtime strategies. No hardcoded list of
// resolutions — adding a new picker entry requires no code change
// here.
type Routing =
  | { kind: "live-1m-passthrough" }
  | { kind: "live-1m-bucket"; bucketStartFor: (ts: number) => number }
  | { kind: "live-1d-passthrough" }
  | {
      kind: "live-1d-bucket";
      bucketStartFor: (ts: number) => number;
      /** Bucket-start at `Date.now()` — passed to the SW seed fetch. */
      currentBucketStartMs: number;
    }
  | { kind: "unsupported" };

function routeFor(res: UpstoxRes | null): Routing {
  if (res === null) return { kind: "unsupported" };
  if (res.unit === "minutes") {
    if (res.num === "1") return { kind: "live-1m-passthrough" };
    const n = Number(res.num);
    if (Number.isFinite(n) && n > 0) {
      const sizeMs = n * 60_000;
      return {
        kind: "live-1m-bucket",
        bucketStartFor: (ts) => minuteBucketStart(ts, sizeMs),
      };
    }
  }
  if (res.unit === "hours") {
    const n = Number(res.num);
    if (Number.isFinite(n) && n > 0) {
      const sizeMs = n * 60 * 60_000;
      return {
        kind: "live-1m-bucket",
        bucketStartFor: (ts) => minuteBucketStart(ts, sizeMs),
      };
    }
  }
  if (res.unit === "days" && res.num === "1") {
    return { kind: "live-1d-passthrough" };
  }
  if (res.unit === "weeks") {
    const now = Date.now();
    return {
      kind: "live-1d-bucket",
      bucketStartFor: (ts) => weekBucketStart(ts),
      currentBucketStartMs: weekBucketStart(now),
    };
  }
  if (res.unit === "months") {
    const n = Number(res.num);
    if (Number.isFinite(n) && n > 0) {
      const now = Date.now();
      return {
        kind: "live-1d-bucket",
        bucketStartFor: (ts) => monthBucketStart(ts, n),
        currentBucketStartMs: monthBucketStart(now, n),
      };
    }
  }
  return { kind: "unsupported" };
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
      const routing = routeFor(wantedRes);
      if (routing.kind === "unsupported") {
        console.warn(
          `[upstox-chart] unsupported resolution ${entry.args.resolution}`,
        );
        return;
      }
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

        console.log(
          `[upstox-chart] bars stream OPEN sym=${entry.args.symbol} ` +
            `res=${entry.args.resolution} wantedRes=${
              wantedRes === null ? "null" : `${wantedRes.unit}/${wantedRes.num}`
            } routing=${routing.kind} key=${key}`,
        );

        // ── live-1d-bucket: prefetch prior-days in the active
        //                    bucket ONCE per stream lifetime ──
        //
        // We seed `entry.priorDailies` here so that on every
        // `daily-tick` we can re-fold (priorDailies + liveDaily) into
        // the active week / N-month bar. The fetch is skipped if a
        // previous `openBarsStreamRef.current` invocation for this
        // entry already populated it (realtimeReady toggle).
        if (
          routing.kind === "live-1d-bucket" &&
          !entry.seedFetched &&
          entry.priorDailies === null
        ) {
          entry.seedFetched = true;
          try {
            const priorBars = await bus.fetchUpstoxSeed({
              instrumentKey: key,
              kind: "daily-bucket",
              bucketStartMs: routing.currentBucketStartMs,
            });
            if (entry.cancelled || version !== entry.startVersion) return;
            entry.priorDailies = priorBars.map((b) => ({
              ts: b.ts,
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              volume: b.volume,
            }));
            console.log(
              `[upstox-chart] day-bucket prior fetch bars=${entry.priorDailies.length} ` +
                `bucketStart=${routing.currentBucketStartMs}`,
            );
          } catch (err) {
            console.warn("[upstox-chart] day-bucket seed failed:", err);
          }
        }

        // ── Build the optional minute-bucket aggregator. For
        //     `live-1m-bucket` we keep a `LiveBucketBuilder` that
        //     folds today's 1m bars + each subsequent minute tick
        //     into the chart's bucket. We replace the builder on
        //     every snapshot so the walk of today's bars is
        //     authoritative — minute events that arrived BEFORE
        //     the snapshot may have advanced state to a later
        //     bucket, which would cause `addTick` to silently
        //     reject "older" bars when we replay the snapshot. For
        //     the other routings the emission is direct (no
        //     aggregator). ──
        let minuteBucketBuilder: LiveBucketBuilder | null =
          routing.kind === "live-1m-bucket"
            ? new LiveBucketBuilder({
                bucketStartFor: routing.bucketStartFor,
              })
            : null;

        // Emit the active week / N-month bar built from prior days
        // + current live daily. Folds at the routing's boundary —
        // priorDailies are guaranteed to fall in the active bucket
        // (the SW seed honoured `bucketStartMs`).
        const emitDayBucket = (liveDaily: UpstoxLiveBar | null): void => {
          if (routing.kind !== "live-1d-bucket") return;
          const all: UpstoxLiveBar[] = entry.priorDailies !== null
            ? [...entry.priorDailies]
            : [];
          if (liveDaily !== null) all.push(liveDaily);
          if (all.length === 0) return;
          // Fold into a single bar at the bucket boundary. All bars
          // are expected to share `bucketStartFor(ts)` === routing
          // bucket; if a stale one slips through we keep the most
          // recent bucket's open/high/low/close per the routing.
          //
          // Re-anchor `ts` to 12:00 UTC of the bucket's IST start
          // date — same convention as daily bars from `getBars` so
          // TV identifies the week / month consistently regardless
          // of the chart's display timezone.
          const bucketTs = toTvDailyTs(routing.bucketStartFor(all[0]!.ts));
          let open = all[0]!.open;
          let high = all[0]!.high;
          let low = all[0]!.low;
          let close = all[all.length - 1]!.close;
          let volume = 0;
          for (const b of all) {
            if (b.high > high) high = b.high;
            if (b.low < low) low = b.low;
            volume += b.volume;
            close = b.close;
          }
          entry.emit({ ts: bucketTs, open, high, low, close, volume });
        };

        // ── Subscribe to the SW's live-series channel ──────────
        //
        // The live-series channel owns ONLY the in-progress bar
        // (and updates to it). Today's already-completed bars are
        // delivered via `getBars` (which now hits Upstox's
        // intraday endpoint when the range includes today). TV's
        // `subscribeBars` will reject bars older than its current
        // last bar, so we never try to back-fill history here.
        //
        // On every snapshot we re-seed the bucket builder so the
        // most-recent bucket reflects all of today's 1m bars in
        // the hub's state, then emit just the active bucket /
        // latest minute / today's daily.
        const cleanupLive = bus.subscribeUpstoxLiveSeries(key, (event) => {
          if (entry.cancelled) return;
          if (event.kind === "snapshot") {
            if (routing.kind === "live-1m-passthrough") {
              const last = event.minuteBars[event.minuteBars.length - 1];
              if (last !== undefined) entry.emit(last);
              return;
            }
            if (routing.kind === "live-1m-bucket") {
              if (event.minuteBars.length === 0) return;
              // Reset the builder so we re-seed cleanly even if
              // earlier minute events advanced its state past the
              // bars in this snapshot (the builder would otherwise
              // silently drop them as "older").
              minuteBucketBuilder = new LiveBucketBuilder({
                bucketStartFor: routing.bucketStartFor,
              });
              minuteBucketBuilder.seed(event.minuteBars);
              const cur = minuteBucketBuilder.currentEmit();
              if (cur !== null) entry.emit(cur);
              return;
            }
            if (routing.kind === "live-1d-passthrough") {
              if (event.dailyBar !== null) entry.emit(event.dailyBar);
              return;
            }
            if (routing.kind === "live-1d-bucket") {
              emitDayBucket(event.dailyBar);
              return;
            }
            return;
          }
          if (event.kind === "minute") {
            if (routing.kind === "live-1m-passthrough") {
              entry.emit(event.bar);
              return;
            }
            if (routing.kind === "live-1m-bucket") {
              const r = minuteBucketBuilder!.addTick(event.bar);
              if (r.closed !== undefined) entry.emit(r.closed);
              if (r.emit !== undefined) entry.emit(r.emit);
              return;
            }
            // Daily routings ignore minute ticks — the SW's LTPC
            // synthesis already updates today's daily bar and emits
            // `daily` events.
            return;
          }
          if (event.kind === "daily") {
            if (routing.kind === "live-1d-passthrough") {
              entry.emit(event.bar);
              return;
            }
            if (routing.kind === "live-1d-bucket") {
              emitDayBucket(event.bar);
              return;
            }
            // Minute routings ignore daily events.
            return;
          }
        });

        if (entry.cancelled || version !== entry.startVersion) {
          cleanupLive();
          return;
        }
        entry.cleanupBus = () => {
          cleanupLive();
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
    // Signal effects that depend on the bridge being available.
    setBridgeTick((n) => n + 1);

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
      // ── TV UDF contract: returning OLDER bars than requested is
      // fine — the library merges them into its bar cache for
      // future scrollback. Returning bars NEWER than `to` is not:
      // TV's incremental-update logic treats future bars as
      // out-of-range. So we clip only the upper bound (drop bars
      // with `ts > to`) and pass every older bar through. This
      // matches TV's expectation of "more than requested is OK,
      // less than requested only if end of data".
      //
      // The SW always pre-fetches `chunkDays` of history per call,
      // so a single `getBars` typically returns enough older bars
      // that scrolling back stays inside the chart's bar cache and
      // never fires another network request until the user passes
      // the SW's pre-fetched window.
      const toMs =
        args.toSec !== undefined && Number.isFinite(args.toSec)
          ? args.toSec * 1000
          : Infinity;
      const bars = result.bars.filter((b) => b.ts <= toMs);
      console.log(
        `[t-getBars] parent done ${args.symbol} bars=${result.bars.length} ` +
          `dropped-future=${result.bars.length - bars.length} ` +
          `meta=${(tMeta - t0).toFixed(0)}ms ` +
          `bus=${(tBus - tMeta).toFixed(0)}ms ` +
          `total=${(tBus - t0).toFixed(0)}ms`,
      );
      // `noData` is what TV uses to stop scrolling back. Set true
      // only when we've genuinely run out of historical data —
      // i.e. zero bars in the response AND the SW flagged that
      // the oldest chunk it asked for came back empty (signal of
      // past listing date). The pre-fetch guarantees that on any
      // working symbol the response is non-empty for any
      // reasonable `to`, so a zero-bar response is a strong
      // "end of data" signal.
      return {
        bars: bars.map((b) => ({
          ts: b.ts,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        })),
        noData: bars.length === 0 || result.endOfData,
      };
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

    // ── TV save_load_adapter handlers ────────────────────────────
    // The iframe builds an IExternalSaveLoadAdapter that proxies each
    // method through one of these RPCs. Each handler reads/writes
    // prefs.chartStorage so named layouts persist across sessions and
    // show up in TV's Save/Load dialog (header_saveload).

    bridge.handle("getAllCharts", async () => {
      const layouts = usePrefsStore.getState().chartStorage.layouts;
      return layouts.map((l) => ({
        id: l.id,
        name: l.name,
        symbol: l.symbol,
        resolution: l.resolution,
        timestamp: Math.floor(l.modified / 1000),
      }));
    });

    bridge.handle("getChartContent", async ({ chartId }) => {
      const store = usePrefsStore.getState();
      const layout = store.chartStorage.layouts.find(
        (l) => String(l.id) === String(chartId),
      );
      const content = layout?.content;
      if (typeof content !== "string" || content === "") return "";
      // Repair on read: replace any `"undefined"` string in the
      // chart blob with null so TV's loadChart doesn't crash on
      // JSON.parse. Persist the repaired version back so we don't
      // re-walk the same blob every load.
      const repaired = repairChartContent(content);
      if (repaired === null) {
        console.warn(
          `[upstox-chart] getChartContent: layout ${chartId} unrepairable — removing`,
        );
        store.chartStorageRemoveLayout(String(chartId));
        return "";
      }
      if (layout !== undefined && repaired !== content) {
        console.log(
          `[upstox-chart] getChartContent: layout ${chartId} repaired ` +
            `(${content.length}B → ${repaired.length}B)`,
        );
        store.chartStorageSaveLayout({
          id: String(layout.id),
          name: layout.name,
          symbol: layout.symbol,
          resolution: layout.resolution,
          content: repaired,
        });
      }
      return repaired;
    });

    bridge.handle("saveChart", async ({ chartData }) => {
      const store = usePrefsStore.getState();
      // chartData.id can be null when the iframe's first auto-save
      // hasn't been assigned an id yet — only forward defined+non-null
      // ids so chartStorageSaveLayout generates a fresh one.
      const id =
        chartData.id !== undefined && chartData.id !== null
          ? String(chartData.id)
          : undefined;
      // Repair on write — if TV's serialization included a stray
      // `"undefined"` string somewhere in the blob, scrub it now
      // (replace with null) instead of refusing the save. Better
      // to keep the user's drawings/indicators with one broken
      // input than lose the whole layout.
      let content = chartData.content;
      if (typeof content === "string" && content !== "") {
        const repaired = repairChartContent(content);
        if (repaired !== null && repaired !== content) {
          console.log(
            `[upstox-chart] saveChart: incoming content repaired ` +
              `(${content.length}B → ${repaired.length}B)`,
          );
          content = repaired;
        }
      }
      const saved = store.chartStorageSaveLayout({
        ...(id !== undefined ? { id } : {}),
        name: chartData.name,
        symbol: chartData.symbol,
        resolution: chartData.resolution,
        content,
      });
      return saved;
    });

    bridge.handle("removeChart", async ({ id }) => {
      usePrefsStore.getState().chartStorageRemoveLayout(String(id));
    });

    bridge.handle("getAllStudyTemplates", async () => {
      return usePrefsStore
        .getState()
        .chartStorage.studyTemplates.map((t) => ({ name: t.name }));
    });

    bridge.handle("getStudyTemplateContent", async ({ name }) => {
      const t = usePrefsStore
        .getState()
        .chartStorage.studyTemplates.find((t) => t.name === name);
      return t?.content ?? "";
    });

    bridge.handle("saveStudyTemplate", async ({ name, content }) => {
      usePrefsStore.getState().chartStorageSaveStudyTemplate({ name, content });
    });

    bridge.handle("removeStudyTemplate", async ({ name }) => {
      usePrefsStore.getState().chartStorageRemoveStudyTemplate(name);
    });

    bridge.handle("getAllChartTemplates", async () => {
      return (
        usePrefsStore.getState().chartStorage.chartTemplates ?? []
      ).map((t) => t.name);
    });

    bridge.handle("getChartTemplateContent", async ({ name }) => {
      const t = (
        usePrefsStore.getState().chartStorage.chartTemplates ?? []
      ).find((t) => t.name === name);
      return t?.content ?? "";
    });

    bridge.handle("saveChartTemplate", async ({ name, content }) => {
      usePrefsStore.getState().chartStorageSaveChartTemplate({ name, content });
    });

    bridge.handle("removeChartTemplate", async ({ name }) => {
      usePrefsStore.getState().chartStorageRemoveChartTemplate(name);
    });

    bridge.handle("getDrawingTemplates", async ({ toolName }) => {
      return usePrefsStore
        .getState()
        .chartStorage.drawingTemplates.filter((t) => t.toolName === toolName)
        .map((t) => t.name);
    });

    bridge.handle("loadDrawingTemplate", async ({ toolName, templateName }) => {
      const t = usePrefsStore
        .getState()
        .chartStorage.drawingTemplates.find(
          (t) => t.toolName === toolName && t.name === templateName,
        );
      return t?.content ?? "";
    });

    bridge.handle(
      "saveDrawingTemplate",
      async ({ toolName, templateName, content }) => {
        usePrefsStore.getState().chartStorageSaveDrawingTemplate({
          toolName,
          name: templateName,
          content,
        });
      },
    );

    bridge.handle(
      "removeDrawingTemplate",
      async ({ toolName, templateName }) => {
        usePrefsStore
          .getState()
          .chartStorageRemoveDrawingTemplate(toolName, templateName);
      },
    );

    bridge.handle(
      "loadLineToolsAndGroups",
      async ({ layoutId, chartId }) => {
        const key = `${layoutId ?? ""}|${String(chartId)}`;
        const entry = (
          usePrefsStore.getState().chartStorage.lineToolsAndGroups ?? []
        ).find((e) => e.key === key);
        return entry?.state ?? {};
      },
    );

    bridge.handle(
      "saveLineToolsAndGroups",
      async ({ layoutId, chartId, state }) => {
        const key = `${layoutId ?? ""}|${String(chartId)}`;
        usePrefsStore.getState().chartStorageSaveLineTools({ key, state });
      },
    );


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
        priorDailies: null,
        seedFetched: false,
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
    setUnsupported(false);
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
