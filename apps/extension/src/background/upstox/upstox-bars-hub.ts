/**
 * Ref-counted dispatcher between bus clients and `UpstoxFeed`.
 *
 *   - `instrumentKey → Set<clientId>` for live ticks (`subs`) and
 *     depth (`quoteSubs`).
 *   - `instrumentKey → lastBar` / `lastQuote` for snapshot-on-subscribe.
 *   - `dropClient(id)` cleans up everything the client was watching.
 *
 * Bar ticks and depth share ONE upstream subscription per key (both
 * `full` and `full_d30` carry the OHLC stream — they differ only in
 * depth book size). The hub picks the mode that satisfies every active
 * consumer for the key:
 *   - `full_d30` when at least one depth subscriber is active on an
 *     NSE_EQ / BSE_EQ key — 30 levels for the DOM, OHLC for the chart.
 *   - `full` otherwise — 5 levels, OHLC.
 * The mode is upgraded in place when a DOM subscriber arrives on a key
 * already streaming on `full`; once upgraded it stays on `full_d30`
 * until the upstream unsubscribe fires (no flap on DOM-widget toggle).
 *
 * REST candle fetches are stateless and routed through `fetchBars`
 * directly — the hub doesn't need to ref-count those, the REST module's
 * cache + in-flight dedup handle pile-on already.
 */

import {
  fetchBars,
  fetchTodayDailyBar,
  fetchTodayMinuteBars,
  type FetchBarsArgs,
  type FetchBarsResult,
  type UpstoxBar,
} from "./upstox-rest.js";
import { toTvDailyTs } from "./bucket-boundaries.js";
import { UpstoxFeed, type UpstoxFeedMode } from "./upstox-feed.js";
import type {
  UpstoxDepthLevel,
  UpstoxLtpc,
  UpstoxOhlc,
} from "./feed-decoder.js";

type ClientId = string;

/** Snapshot of the latest depth + LTPC for one instrument. */
export interface UpstoxQuoteSnapshot {
  instrumentKey: string;
  depth: UpstoxDepthLevel[];
  ltpc?: UpstoxLtpc;
}

/**
 * One bar of the live 1m / 1d series the hub maintains per active
 * instrument. Wire shape — the chart-widget rebuilds whatever
 * higher resolution it wants from these.
 */
export interface LiveBarFrame {
  /** Epoch ms — bucket start (1-minute or trading-day boundary). */
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Volume for this bucket. Always integer; may be 0 pre-print. */
  volume: number;
}

export interface UpstoxLiveSnapshot {
  instrumentKey: string;
  minuteBars: LiveBarFrame[];
  dailyBar: LiveBarFrame | null;
}

export interface UpstoxBarsHubDeps {
  /**
   * Fired for every bar tick the feed delivers. Wire to
   * `bus.sendTo(clientId, …)` for the matching bar-tick subscriber.
   */
  onTick: (
    clientId: ClientId,
    instrumentKey: string,
    ohlc: UpstoxOhlc,
  ) => void;
  /**
   * Fired whenever the depth book or LTPC for an instrument changes.
   * Wire to `bus.sendTo(clientId, …)` for the matching depth /
   * quote subscriber. Phase B.
   */
  onQuote: (
    clientId: ClientId,
    snapshot: UpstoxQuoteSnapshot,
  ) => void;
  /** Fired once per `subscribeLiveSeries` call to deliver the
   *  current full state of today's 1m series + today's 1d bar to
   *  the new subscriber. */
  onLiveSnapshot: (
    clientId: ClientId,
    snapshot: UpstoxLiveSnapshot,
  ) => void;
  /** Fired on every minute-bar change (LTPC tick → synthesised
   *  in-progress 1m, or I1 → authoritative 1m close). The bar's
   *  `ts` identifies which minute it replaces in the snapshot. */
  onLiveMinute: (
    clientId: ClientId,
    instrumentKey: string,
    bar: LiveBarFrame,
  ) => void;
  /** Fired on every today's-daily-bar update. */
  onLiveDaily: (
    clientId: ClientId,
    instrumentKey: string,
    bar: LiveBarFrame,
  ) => void;
  /** Connection-state changes for the UI badge. */
  onStatus?: (status: "connecting" | "connected" | "disconnected") => void;
}

/** Upstox only delivers 30-level depth for cash-segment equities. */
function keyEligibleForD30(instrumentKey: string): boolean {
  return (
    instrumentKey.startsWith("NSE_EQ|") || instrumentKey.startsWith("BSE_EQ|")
  );
}

/**
 * Per-key state used to synthesize the in-progress 1m candle from
 * LTPC ticks. Upstox's WS feed only emits an `I1` OHLC entry once the
 * minute has closed, so without this synthesizer the chart's current
 * bar would stay frozen at the previous minute's close until the next
 * minute boundary. The synthesizer emits a candle every time the LTP
 * moves; when the authoritative `I1` arrives we overwrite our
 * estimate and reset state for the next minute.
 */
interface FormingI1Bar {
  /** Epoch ms at the start of the minute this bar covers. */
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** vtt observed at the moment we opened this bar — minute volume is
   *  `vtt_now - vttAtOpen`. Undefined for indices (no vtt). */
  vttAtOpen?: number;
  /** Latest minute volume (cumulative vtt delta since `vttAtOpen`). */
  vol: number;
}

const MINUTE_MS = 60_000;

/**
 * Flip to `true` when debugging the LTPC → synthetic 1m bar
 * pipeline. Default off — LTPC ticks arrive several times per
 * second per active symbol; logging each one drowns out
 * everything else in the SW console.
 */
const UPSTOX_LTPC_TRACE = false;

function minuteStart(epochMs: number): number {
  return Math.floor(epochMs / MINUTE_MS) * MINUTE_MS;
}

/** REST `UpstoxBar` → wire-shape `LiveBarFrame`. Drops `oi`. */
function upstoxBarToLiveFrame(b: UpstoxBar): LiveBarFrame {
  return {
    ts: b.ts,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  };
}

export class UpstoxBarsHub {
  // Bar-tick subscribers (one set per instrument key).
  private readonly subs = new Map<string, Set<ClientId>>();
  private readonly byClient = new Map<ClientId, Set<string>>();
  private readonly lastBar = new Map<string, UpstoxOhlc>();

  // Depth / quote subscribers — independent sets, shared upstream.
  private readonly quoteSubs = new Map<string, Set<ClientId>>();
  private readonly quoteByClient = new Map<ClientId, Set<string>>();
  private readonly lastQuote = new Map<string, UpstoxQuoteSnapshot>();

  // Live-series subscribers — chart widget reads today's 1m series
  // and today's 1d bar from here. Snapshot pushed on subscribe;
  // deltas on every WS-driven state change.
  private readonly liveSubs = new Map<string, Set<ClientId>>();
  private readonly liveByClient = new Map<ClientId, Set<string>>();
  /** Per-instrument today's 1m series — keyed by minute bucket ts. */
  private readonly todayMinuteBars = new Map<string, Map<number, LiveBarFrame>>();
  /** Per-instrument today's 1d bar (single bucket, live). */
  private readonly todayDailyBar = new Map<string, LiveBarFrame>();
  /** Seed-fetch in-flight guard. While a seed is in flight we
   *  don't fire a duplicate; once it lands subsequent subscribers
   *  read from `todayMinuteBars` / `todayDailyBar` directly via
   *  snapshot. */
  private readonly liveSeedInflight = new Map<string, Promise<void>>();

  /**
   * The mode currently in effect upstream per instrument key. Absent
   * means "no upstream subscription yet"; `"full"` is the default
   * once any subscriber arrives; `"full_d30"` appears only after a
   * depth subscriber for an eligible EQ key upgrades it. Once
   * upgraded the key stays on `"full_d30"` until the upstream
   * unsubscribe fires — we don't downgrade when only the DOM widget
   * closes.
   */
  private readonly currentMode = new Map<string, UpstoxFeedMode>();

  /** In-progress 1m candle per key (see `FormingI1Bar`). */
  private readonly formingBars = new Map<string, FormingI1Bar>();
  /** Keys we've already kicked off a REST seed for, so subscribers
   *  joining the same upstream sub don't re-fetch. Cleared when the
   *  upstream subscription is dropped. */
  private readonly seededFormingKeys = new Set<string>();

  private readonly feed: UpstoxFeed;

  constructor(private readonly deps: UpstoxBarsHubDeps) {
    this.feed = new UpstoxFeed({
      onUpdate: (update) => {
        const key = update.instrumentKey;

        // ── Bar-tick fan-out ──
        if (update.ohlc.length > 0) {
          // Cache the most-recent OHLC per resolution. We keep the
          // last one here for `subscribe` snapshot-on-subscribe; for
          // multi-resolution feeds the consumer filters by interval.
          this.lastBar.set(key, update.ohlc[update.ohlc.length - 1]!);
          const clients = this.subs.get(key);
          if (clients !== undefined) {
            for (const clientId of clients) {
              for (const ohlc of update.ohlc) {
                try {
                  this.deps.onTick(clientId, key, ohlc);
                } catch (err) {
                  console.warn("[upstox-bars-hub] tick handler threw:", err);
                }
              }
            }
          }
          // Reset the forming bar ONLY when the authoritative `I1`
          // closes the minute we were building (or a later one).
          // Upstox attaches the most recently closed `I1` to every
          // frame as a snapshot — same `ts` repeated for the entire
          // following minute — so blindly clearing here would reset
          // on every tick and force o=h=l=c=ltp every time. We
          // tolerate a forward-skip (forming.ts > ohlc.ts means
          // we're already past that close, keep the current forming).
          const forming = this.formingBars.get(key);
          if (forming !== undefined) {
            for (const ohlc of update.ohlc) {
              if (ohlc.interval === "I1" && ohlc.ts >= forming.ts) {
                this.formingBars.delete(key);
                break;
              }
            }
          }
        }

        // ── Live 1m candle synthesis ──
        // Upstox only emits `I1` OHLC at the minute close, so we
        // synthesize the in-progress bar from LTPC and re-emit it as
        // a synthetic bar tick. The chart-widget's interval filter
        // accepts it like any other `I1` tick; TV replaces the bar
        // with the same `ts`.
        if (update.ltpc !== undefined) {
          const synthetic = this.advanceFormingBar(
            key,
            update.ltpc,
            update.vtt,
          );
          const clients = this.subs.get(key);
          // LTPC ticks arrive multiple times per second per active
          // symbol — logging each one floods the SW console. Quiet
          // by default; flip to `true` here when debugging the
          // synth path.
          if (UPSTOX_LTPC_TRACE) {
            console.log(
              `[upstox-bars-hub] LTPC ltp=${update.ltpc.ltp} ltt=${update.ltpc.ltt} ` +
                `vtt=${update.vtt ?? "—"} synth=${
                  synthetic === null
                    ? "null"
                    : `{ts=${synthetic.ts},o=${synthetic.open},h=${synthetic.high},` +
                      `l=${synthetic.low},c=${synthetic.close},v=${synthetic.vol}}`
                } subs=${clients?.size ?? 0} key=${key}`,
            );
          }
          if (synthetic !== null) {
            this.lastBar.set(key, synthetic);
            if (clients !== undefined) {
              for (const clientId of clients) {
                try {
                  this.deps.onTick(clientId, key, synthetic);
                } catch (err) {
                  console.warn(
                    "[upstox-bars-hub] synthetic tick handler threw:",
                    err,
                  );
                }
              }
            }
          }
        }

        // ── Depth / quote fan-out ──
        if (update.depth.length > 0 || update.ltpc !== undefined) {
          // Merge: keep the latest non-empty depth and the latest
          // LTPC. Some frames arrive with only one slot populated
          // (e.g. bar tick alone, or LTPC only).
          const prev = this.lastQuote.get(key);
          const snap: UpstoxQuoteSnapshot = {
            instrumentKey: key,
            depth: update.depth.length > 0 ? update.depth : (prev?.depth ?? []),
            ltpc: update.ltpc ?? prev?.ltpc,
          };
          this.lastQuote.set(key, snap);
          const clients = this.quoteSubs.get(key);
          if (clients !== undefined) {
            for (const clientId of clients) {
              try {
                this.deps.onQuote(clientId, snap);
              } catch (err) {
                console.warn("[upstox-bars-hub] quote handler threw:", err);
              }
            }
          }
        }

        // ── Live-series fan-out (today's 1m + 1d) ─────────────
        // Built from the same WS frame: I1 / 1d in `update.ohlc`
        // are authoritative bucket-close events; LTPC updates the
        // in-progress 1m + today's daily.
        if (this.liveSubs.has(key) && this.liveSubs.get(key)!.size > 0) {
          let minuteMap = this.todayMinuteBars.get(key);
          if (minuteMap === undefined) {
            minuteMap = new Map();
            this.todayMinuteBars.set(key, minuteMap);
          }
          const liveClients = this.liveSubs.get(key)!;

          // (1) I1 / 1d OHLC entries — authoritative finalisation.
          if (update.ohlc.length > 0) {
            for (const ohlc of update.ohlc) {
              if (ohlc.interval === "I1") {
                const frame: LiveBarFrame = {
                  ts: ohlc.ts,
                  open: ohlc.open,
                  high: ohlc.high,
                  low: ohlc.low,
                  close: ohlc.close,
                  volume: ohlc.vol,
                };
                minuteMap.set(frame.ts, frame);
                for (const clientId of liveClients) {
                  try {
                    this.deps.onLiveMinute(clientId, key, frame);
                  } catch (err) {
                    console.warn("[upstox-bars-hub] onLiveMinute threw:", err);
                  }
                }
              } else if (ohlc.interval === "1d") {
                // Re-anchor to 12:00 UTC of the IST trading day so
                // TV identifies this bar with the same date the
                // historical / intraday endpoints produce.
                const frame: LiveBarFrame = {
                  ts: toTvDailyTs(ohlc.ts),
                  open: ohlc.open,
                  high: ohlc.high,
                  low: ohlc.low,
                  close: ohlc.close,
                  volume: ohlc.vol,
                };
                this.todayDailyBar.set(key, frame);
                for (const clientId of liveClients) {
                  try {
                    this.deps.onLiveDaily(clientId, key, frame);
                  } catch (err) {
                    console.warn("[upstox-bars-hub] onLiveDaily threw:", err);
                  }
                }
              }
            }
          }

          // (2) LTPC tick — update the in-progress 1m bar AND
          //     today's daily's close/high/low.
          if (update.ltpc !== undefined && update.ltpc.ltp > 0) {
            const ltp = update.ltpc.ltp;
            const ltt = update.ltpc.ltt > 0 ? update.ltpc.ltt : Date.now();
            const bucketTs = minuteStart(ltt);
            const existing = minuteMap.get(bucketTs);
            // Re-use the volume that `advanceFormingBar` (run a few
            // lines above for the same LTPC tick) already computed
            // from `vtt - vttAtMinuteOpen`. This is the canonical
            // in-progress minute volume — without it the live-series
            // 1m bar would stay at volume=0 (for a fresh bucket) or
            // frozen at the I1-frame's stale value (for a bucket
            // that's been finalised) for the entire forming window.
            const forming = this.formingBars.get(key);
            const formingVol =
              forming !== undefined && forming.ts === bucketTs
                ? forming.vol
                : undefined;
            const liveMinute: LiveBarFrame =
              existing === undefined
                ? {
                    ts: bucketTs,
                    open: ltp,
                    high: ltp,
                    low: ltp,
                    close: ltp,
                    volume: formingVol ?? 0,
                  }
                : {
                    ts: bucketTs,
                    open: existing.open,
                    high: Math.max(existing.high, ltp),
                    low: existing.low > 0 ? Math.min(existing.low, ltp) : ltp,
                    close: ltp,
                    // Prefer the freshly-computed forming volume;
                    // fall back to the existing entry only when no
                    // forming bar matches this bucket (rare — e.g.
                    // first tick after I1 finalisation cleared it).
                    volume: formingVol ?? existing.volume,
                  };
            minuteMap.set(bucketTs, liveMinute);
            for (const clientId of liveClients) {
              try {
                this.deps.onLiveMinute(clientId, key, liveMinute);
              } catch (err) {
                console.warn("[upstox-bars-hub] onLiveMinute threw:", err);
              }
            }
            const existingDaily = this.todayDailyBar.get(key);
            // `vtt` is "volume traded today" — cumulative from the
            // session open. That IS today's daily volume; no
            // accumulator needed. When `vtt` is missing (e.g. some
            // index feeds) we keep whatever the previous frame /
            // daily seed had so the bar doesn't lurch backward.
            const dailyVol = update.vtt ?? existingDaily?.volume ?? 0;
            const liveDaily: LiveBarFrame =
              existingDaily === undefined
                ? {
                    // 12:00 UTC of the IST trading day containing
                    // this trade — matches `getBars` / intraday
                    // normalisation so the chart's running daily
                    // bar overlays the right historical slot.
                    ts: toTvDailyTs(ltt),
                    open: ltp,
                    high: ltp,
                    low: ltp,
                    close: ltp,
                    volume: dailyVol,
                  }
                : {
                    ts: existingDaily.ts,
                    open: existingDaily.open,
                    high: Math.max(existingDaily.high, ltp),
                    low:
                      existingDaily.low > 0
                        ? Math.min(existingDaily.low, ltp)
                        : ltp,
                    close: ltp,
                    volume: dailyVol,
                  };
            this.todayDailyBar.set(key, liveDaily);
            for (const clientId of liveClients) {
              try {
                this.deps.onLiveDaily(clientId, key, liveDaily);
              } catch (err) {
                console.warn("[upstox-bars-hub] onLiveDaily threw:", err);
              }
            }
          }
        }
      },
      onStatus: (s) => this.deps.onStatus?.(s),
    });
  }

  /**
   * Hand the feed the user's access token. Pass `null` to clear it
   * (e.g. on logout / token expiry).
   */
  setToken(token: string | null): void {
    if (token === null || token === "") {
      this.feed.clearToken();
    } else {
      this.feed.setToken(token);
      // If anyone is currently subscribed, re-establish the connection.
      if (this.subs.size > 0) this.feed.ensureStarted();
    }
  }

  /**
   * Fold an incoming LTPC tick into the in-progress 1m bar for `key`
   * and return the synthetic OHLC tick the chart should render.
   * Returns null if the LTPC is unusable (zero ltp, e.g. malformed
   * frame).
   *
   * When the LTPC's `ltt` crosses a minute boundary, the previous
   * forming bar is closed locally and a fresh one is opened. The
   * authoritative `I1` from Upstox will overwrite it at the next
   * minute close; until then the chart sees a live-updating bar.
   */
  private advanceFormingBar(
    key: string,
    ltpc: UpstoxLtpc,
    vtt: number | undefined,
  ): UpstoxOhlc | null {
    const ltp = ltpc.ltp;
    if (!Number.isFinite(ltp) || ltp <= 0) return null;
    // Some feeds (occasionally indexes) ship `ltt === 0`. Fall back to
    // `Date.now()` so the bar at least lands in the current minute.
    const tradeTs = ltpc.ltt > 0 ? ltpc.ltt : Date.now();
    const mStart = minuteStart(tradeTs);

    let forming = this.formingBars.get(key);
    if (forming === undefined || forming.ts !== mStart) {
      forming = {
        ts: mStart,
        open: ltp,
        high: ltp,
        low: ltp,
        close: ltp,
        vttAtOpen: vtt,
        vol: 0,
      };
    } else {
      if (ltp > forming.high) forming.high = ltp;
      if (ltp < forming.low) forming.low = ltp;
      forming.close = ltp;
      // If vtt has shown up since we opened (e.g. the first frame
      // after a fresh subscription was LTPC-only, or we seeded from
      // REST without a vtt anchor), set the anchor so the current
      // `vol` is preserved and future deltas continue monotonically.
      if (vtt !== undefined) {
        if (forming.vttAtOpen === undefined) {
          forming.vttAtOpen = vtt - forming.vol;
        }
        const delta = vtt - forming.vttAtOpen;
        // Guard against rollovers / out-of-order vtt — never let
        // minute volume go backwards within the same bar.
        if (delta >= forming.vol) forming.vol = delta;
      }
    }
    this.formingBars.set(key, forming);

    return {
      interval: "I1",
      open: forming.open,
      high: forming.high,
      low: forming.low,
      close: forming.close,
      vol: forming.vol,
      ts: forming.ts,
    };
  }

  /**
   * Async best-effort: fetch the current minute's intraday 1m candle
   * via REST so the forming bar reflects the FULL minute from 0:00,
   * not just the moments since the chart was opened. Without this, a
   * mid-minute subscribe shows incorrect open/high/low on the
   * in-progress bar until the next minute close.
   *
   * If REST returns a partial bar matching the current minute, merge:
   * REST's `open` wins (authoritative for the actual minute start),
   * `high`/`low` widen, `vol` floors. The next LTPC continues from
   * there. If REST doesn't return a current-minute partial bar (i.e.
   * Upstox only returns completed minutes), we silently no-op and
   * accept the existing imprecision.
   */
  private async seedFormingBarFromRest(key: string): Promise<void> {
    if (this.seededFormingKeys.has(key)) return;
    this.seededFormingKeys.add(key);
    let result;
    try {
      result = await fetchBars({ instrumentKey: key, resolution: "1" });
    } catch (err) {
      console.warn(`[upstox-bars-hub] seed forming for ${key} failed:`, err);
      return;
    }
    // Subscription may have dropped while we were awaiting REST.
    if ((this.subs.get(key)?.size ?? 0) === 0) return;
    const mStart = minuteStart(Date.now());
    const bar = result.bars[result.bars.length - 1];
    if (bar === undefined) return;
    const barTsMs = bar.ts; // already ms in our REST types
    if (barTsMs !== mStart) {
      // Latest REST bar is the previous (already-closed) minute. We
      // can't anchor the current forming bar — leave it to LTPC.
      return;
    }
    const existing = this.formingBars.get(key);
    const merged: FormingI1Bar =
      existing !== undefined && existing.ts === mStart
        ? {
            ts: mStart,
            // REST.open is the authoritative minute open; we overwrite
            // the LTPC-derived value.
            open: bar.open,
            high: Math.max(existing.high, bar.high),
            low: Math.min(existing.low, bar.low),
            close: existing.close, // LTPC is fresher than REST's close
            vol: Math.max(existing.vol, bar.volume),
            vttAtOpen: existing.vttAtOpen,
          }
        : {
            ts: mStart,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            vol: bar.volume,
            // No vtt anchor yet — the next LTPC carrying vtt will
            // back-anchor it so future deltas keep `vol` monotonic.
            vttAtOpen: undefined,
          };
    this.formingBars.set(key, merged);
    const synthetic: UpstoxOhlc = {
      interval: "I1",
      open: merged.open,
      high: merged.high,
      low: merged.low,
      close: merged.close,
      vol: merged.vol,
      ts: merged.ts,
    };
    this.lastBar.set(key, synthetic);
    const clients = this.subs.get(key);
    if (clients !== undefined) {
      for (const clientId of clients) {
        try {
          this.deps.onTick(clientId, key, synthetic);
        } catch (err) {
          console.warn("[upstox-bars-hub] seed tick handler threw:", err);
        }
      }
    }
  }

  /**
   * The upstream Upstox feed has one subscription per instrument
   * regardless of whether the consumer wants bars or depth — we share
   * it here. Returns true iff this is the first subscriber overall
   * (across both bar + quote sets).
   */
  private isFirstUpstreamSub(key: string): boolean {
    return (
      (this.subs.get(key)?.size ?? 0) === 0 &&
      (this.quoteSubs.get(key)?.size ?? 0) === 0 &&
      (this.liveSubs.get(key)?.size ?? 0) === 0
    );
  }
  private isLastUpstreamSub(key: string): boolean {
    return (
      (this.subs.get(key)?.size ?? 0) === 0 &&
      (this.quoteSubs.get(key)?.size ?? 0) === 0 &&
      (this.liveSubs.get(key)?.size ?? 0) === 0
    );
  }

  subscribe(clientId: ClientId, instrumentKeys: readonly string[]): void {
    let clientSet = this.byClient.get(clientId);
    if (clientSet === undefined) {
      clientSet = new Set();
      this.byClient.set(clientId, clientSet);
    }
    const fresh: string[] = [];
    for (const key of instrumentKeys) {
      if (clientSet.has(key)) continue;
      clientSet.add(key);
      const wasFirst = this.isFirstUpstreamSub(key);
      let symSubs = this.subs.get(key);
      if (symSubs === undefined) {
        symSubs = new Set();
        this.subs.set(key, symSubs);
      }
      symSubs.add(clientId);
      if (wasFirst) fresh.push(key);

      const cached = this.lastBar.get(key);
      if (cached !== undefined) {
        try {
          this.deps.onTick(clientId, key, cached);
        } catch (err) {
          console.warn("[upstox-bars-hub] snapshot handler threw:", err);
        }
      }
    }
    if (fresh.length > 0) {
      // Bar-tick subscribers are happy with 5-level depth; don't
      // downgrade a key that depth has already upgraded to full_d30.
      for (const key of fresh) {
        if (!this.currentMode.has(key)) this.currentMode.set(key, "full_d30");
      }
      this.feed.subscribe(fresh, "full_d30");
      // Seed the forming 1m bar so a mid-minute subscribe shows the
      // correct open/high/low from the start of the minute, not just
      // from the moment we opened the WS sub.
      for (const key of fresh) {
        void this.seedFormingBarFromRest(key);
      }
    }
  }

  unsubscribe(clientId: ClientId, instrumentKeys: readonly string[]): void {
    const clientSet = this.byClient.get(clientId);
    if (clientSet === undefined) return;
    const drop: string[] = [];
    for (const key of instrumentKeys) {
      if (!clientSet.delete(key)) continue;
      const symSubs = this.subs.get(key);
      if (symSubs === undefined) continue;
      symSubs.delete(clientId);
      if (symSubs.size === 0) this.subs.delete(key);
      if (this.isLastUpstreamSub(key)) {
        drop.push(key);
        this.currentMode.delete(key);
        this.formingBars.delete(key);
        this.seededFormingKeys.delete(key);
      }
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
    if (clientSet.size === 0) this.byClient.delete(clientId);
  }

  /**
   * Depth / quote subscription. Shares the upstream feed with bar-tick
   * subscribers. For NSE_EQ / BSE_EQ keys we ask Upstox for 30-level
   * depth (`full_d30`), upgrading the upstream subscription in place
   * if a bar-tick subscriber already established it on `full`. Other
   * segments stay on `full` (5 levels).
   */
  subscribeDepth(clientId: ClientId, instrumentKeys: readonly string[]): void {
    let clientSet = this.quoteByClient.get(clientId);
    if (clientSet === undefined) {
      clientSet = new Set();
      this.quoteByClient.set(clientId, clientSet);
    }
    const toSub: Array<{ key: string; mode: UpstoxFeedMode }> = [];
    for (const key of instrumentKeys) {
      if (clientSet.has(key)) continue;
      clientSet.add(key);
      const wasFirst = this.isFirstUpstreamSub(key);
      let symSubs = this.quoteSubs.get(key);
      if (symSubs === undefined) {
        symSubs = new Set();
        this.quoteSubs.set(key, symSubs);
      }
      symSubs.add(clientId);

      const desired: UpstoxFeedMode = keyEligibleForD30(key)
        ? "full_d30"
        : "full";
      if (wasFirst) {
        // Brand-new upstream subscription — go straight to the mode we want.
        this.currentMode.set(key, desired);
        toSub.push({ key, mode: desired });
      } else if (
        desired === "full_d30" &&
        this.currentMode.get(key) !== "full_d30"
      ) {
        // Bar-ticks (or a prior non-EQ depth subscriber) opened the
        // key on `full`. Upgrade it in place; Upstox treats a re-sub
        // with a new mode as an update.
        this.currentMode.set(key, desired);
        toSub.push({ key, mode: desired });
      }

      const cached = this.lastQuote.get(key);
      if (cached !== undefined) {
        try {
          this.deps.onQuote(clientId, cached);
        } catch (err) {
          console.warn("[upstox-bars-hub] quote snapshot threw:", err);
        }
      }
    }
    if (toSub.length > 0) {
      const byMode = new Map<UpstoxFeedMode, string[]>();
      for (const { key, mode } of toSub) {
        const bucket = byMode.get(mode);
        if (bucket === undefined) byMode.set(mode, [key]);
        else bucket.push(key);
      }
      for (const [mode, keys] of byMode) {
        this.feed.subscribe(keys, mode);
      }
    }
  }

  unsubscribeDepth(
    clientId: ClientId,
    instrumentKeys: readonly string[],
  ): void {
    const clientSet = this.quoteByClient.get(clientId);
    if (clientSet === undefined) return;
    const drop: string[] = [];
    for (const key of instrumentKeys) {
      if (!clientSet.delete(key)) continue;
      const symSubs = this.quoteSubs.get(key);
      if (symSubs === undefined) continue;
      symSubs.delete(clientId);
      if (symSubs.size === 0) this.quoteSubs.delete(key);
      if (this.isLastUpstreamSub(key)) {
        drop.push(key);
        this.currentMode.delete(key);
        this.formingBars.delete(key);
        this.seededFormingKeys.delete(key);
      }
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
    if (clientSet.size === 0) this.quoteByClient.delete(clientId);
  }

  /**
   * Subscribe to today's live 1m series + today's 1d bar for one or
   * more instruments. The hub pushes:
   *   - one `onLiveSnapshot` per instrument right after subscribe
   *     (may have empty arrays if no data is in yet),
   *   - `onLiveMinute(bar)` on every minute-state change (LTPC
   *     synthesis or I1 finalisation),
   *   - `onLiveDaily(bar)` on every today's-daily change.
   *
   * Shares the upstream WS subscription with bar-tick and depth
   * subscribers. On first subscriber for an instrument, kicks off
   * `fetchTodayMinuteBars` + `fetchTodayDailyBar` once to seed the
   * state. State is cleared and the upstream unsubscribe fires when
   * the last subscriber for that instrument leaves.
   */
  subscribeLiveSeries(
    clientId: ClientId,
    instrumentKeys: readonly string[],
  ): void {
    let clientSet = this.liveByClient.get(clientId);
    if (clientSet === undefined) {
      clientSet = new Set();
      this.liveByClient.set(clientId, clientSet);
    }
    const fresh: string[] = [];
    for (const key of instrumentKeys) {
      if (clientSet.has(key)) continue;
      clientSet.add(key);
      const wasFirstUpstream = this.isFirstUpstreamSub(key);
      let symSubs = this.liveSubs.get(key);
      if (symSubs === undefined) {
        symSubs = new Set();
        this.liveSubs.set(key, symSubs);
      }
      symSubs.add(clientId);
      if (wasFirstUpstream) fresh.push(key);

      // Push the current state immediately. If we haven't seeded
      // yet, the snapshot will have empty arrays — the seed kick-
      // off below populates them and broadcasts an updated
      // snapshot once it lands.
      this.emitLiveSnapshot(clientId, key);

      // Seed once per live-state lifetime. If a seed is already
      // in flight for this key from an earlier subscriber, this
      // call returns the same promise and we don't double-fire.
      void this.ensureLiveSeed(key);
    }
    if (fresh.length > 0) {
      // Treat live subscribers like bar-tick subscribers for mode
      // — both need the OHLC stream. DOM-driven d30 upgrade still
      // happens via `subscribeDepth` if applicable.
      this.openUpstreamForKeys(fresh);
    }
  }

  unsubscribeLiveSeries(
    clientId: ClientId,
    instrumentKeys: readonly string[],
  ): void {
    const clientSet = this.liveByClient.get(clientId);
    if (clientSet === undefined) return;
    const drop: string[] = [];
    for (const key of instrumentKeys) {
      if (!clientSet.delete(key)) continue;
      const symSubs = this.liveSubs.get(key);
      if (symSubs === undefined) continue;
      symSubs.delete(clientId);
      if (symSubs.size === 0) {
        this.liveSubs.delete(key);
        // Last live subscriber gone — clear live state for this
        // instrument so a future re-subscribe starts fresh.
        this.todayMinuteBars.delete(key);
        this.todayDailyBar.delete(key);
        this.liveSeedInflight.delete(key);
      }
      if (this.isLastUpstreamSub(key)) drop.push(key);
    }
    if (drop.length > 0) {
      this.feed.unsubscribe(drop);
      for (const key of drop) {
        this.currentMode.delete(key);
        this.formingBars.delete(key);
        this.seededFormingKeys.delete(key);
      }
    }
    if (clientSet.size === 0) this.liveByClient.delete(clientId);
  }

  /**
   * Helper for `subscribeLiveSeries` — push the current state of
   * an instrument to one client. Used on subscribe and after the
   * seed lands.
   */
  private emitLiveSnapshot(clientId: ClientId, key: string): void {
    const minuteMap = this.todayMinuteBars.get(key);
    const minuteBars =
      minuteMap === undefined
        ? []
        : Array.from(minuteMap.values()).sort((a, b) => a.ts - b.ts);
    const dailyBar = this.todayDailyBar.get(key) ?? null;
    try {
      this.deps.onLiveSnapshot(clientId, {
        instrumentKey: key,
        minuteBars,
        dailyBar,
      });
    } catch (err) {
      console.warn("[upstox-bars-hub] onLiveSnapshot threw:", err);
    }
  }

  /**
   * Open the upstream WS subscription for a list of fresh keys.
   * Extracted so both `subscribe` (bar-tick) and
   * `subscribeLiveSeries` reach the same code path without
   * duplicating mode-pick logic.
   */
  private openUpstreamForKeys(fresh: readonly string[]): void {
    for (const key of fresh) {
      if (!this.currentMode.has(key)) this.currentMode.set(key, "full_d30");
    }
    this.feed.subscribe(fresh, "full_d30");
    for (const key of fresh) {
      if (!this.seededFormingKeys.has(key)) {
        this.seededFormingKeys.add(key);
        void this.seedFormingBarFromRest(key);
      }
    }
  }

  /**
   * Kick off (or attach to) the one-shot seed for a key's live
   * 1m series + today's 1d bar. Fires `onLiveSnapshot` to every
   * current subscriber once the seed lands so they see populated
   * state without polling.
   */
  private async ensureLiveSeed(key: string): Promise<void> {
    const pending = this.liveSeedInflight.get(key);
    if (pending !== undefined) return pending;
    // Already seeded — todayMinuteBars present means we don't need
    // to re-fetch.
    if (this.todayMinuteBars.has(key) && this.todayDailyBar.has(key)) {
      return;
    }
    const promise = (async () => {
      try {
        const [minuteBars, dailyBar] = await Promise.all([
          fetchTodayMinuteBars(key),
          fetchTodayDailyBar(key),
        ]);
        // Subscribers may have dropped during the fetch.
        if ((this.liveSubs.get(key)?.size ?? 0) === 0) return;
        const minuteMap = this.todayMinuteBars.get(key) ?? new Map<number, LiveBarFrame>();
        for (const b of minuteBars) {
          // Don't overwrite a bar we've already updated via LTPC
          // synthesis — the LTPC-derived bar carries finer-grained
          // intra-minute state than the cached intraday response.
          if (!minuteMap.has(b.ts)) {
            minuteMap.set(b.ts, upstoxBarToLiveFrame(b));
          }
        }
        this.todayMinuteBars.set(key, minuteMap);
        if (dailyBar !== null && !this.todayDailyBar.has(key)) {
          this.todayDailyBar.set(key, upstoxBarToLiveFrame(dailyBar));
        }
        const clients = this.liveSubs.get(key);
        if (clients !== undefined) {
          for (const clientId of clients) {
            this.emitLiveSnapshot(clientId, key);
          }
        }
      } catch (err) {
        console.warn("[upstox-bars-hub] live seed failed:", err);
      } finally {
        this.liveSeedInflight.delete(key);
      }
    })();
    this.liveSeedInflight.set(key, promise);
    return promise;
  }

  dropClient(clientId: ClientId): void {
    const drop: string[] = [];
    // Bar-tick set
    const symbols = this.byClient.get(clientId);
    if (symbols !== undefined) {
      for (const key of symbols) {
        const symSubs = this.subs.get(key);
        if (symSubs === undefined) continue;
        symSubs.delete(clientId);
        if (symSubs.size === 0) this.subs.delete(key);
      }
      this.byClient.delete(clientId);
    }
    // Quote / depth set
    const quoteSymbols = this.quoteByClient.get(clientId);
    if (quoteSymbols !== undefined) {
      for (const key of quoteSymbols) {
        const symSubs = this.quoteSubs.get(key);
        if (symSubs === undefined) continue;
        symSubs.delete(clientId);
        if (symSubs.size === 0) this.quoteSubs.delete(key);
      }
      this.quoteByClient.delete(clientId);
    }
    // Live-series set
    const liveSymbols = this.liveByClient.get(clientId);
    if (liveSymbols !== undefined) {
      for (const key of liveSymbols) {
        const symSubs = this.liveSubs.get(key);
        if (symSubs === undefined) continue;
        symSubs.delete(clientId);
        if (symSubs.size === 0) {
          this.liveSubs.delete(key);
          this.todayMinuteBars.delete(key);
          this.todayDailyBar.delete(key);
          this.liveSeedInflight.delete(key);
        }
      }
      this.liveByClient.delete(clientId);
    }
    // Now compute keys with no subscribers in either set.
    const allKeys = new Set<string>();
    if (symbols) for (const k of symbols) allKeys.add(k);
    if (quoteSymbols) for (const k of quoteSymbols) allKeys.add(k);
    if (liveSymbols) for (const k of liveSymbols) allKeys.add(k);
    for (const key of allKeys) {
      if (this.isLastUpstreamSub(key)) {
        drop.push(key);
        this.currentMode.delete(key);
        this.formingBars.delete(key);
        this.seededFormingKeys.delete(key);
      }
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
  }

  /** Stateless candle fetch — passes through to the REST module. */
  fetchBars(args: FetchBarsArgs): Promise<FetchBarsResult> {
    return fetchBars(args);
  }
}
