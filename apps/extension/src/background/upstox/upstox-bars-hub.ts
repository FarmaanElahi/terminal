/**
 * Ref-counted dispatcher between bus clients and `UpstoxFeed`.
 *
 * Mirrors `quote-hub.ts`:
 *   - `instrumentKey → Set<clientId>` for live ticks. 0→1 transitions
 *     forward `subscribe` to the feed; 1→0 transitions forward `unsubscribe`.
 *   - `instrumentKey → lastBar` / `lastQuote` for snapshot-on-subscribe.
 *   - `dropClient(id)` cleans up everything the client was watching.
 *
 * Phase B: the same `mode: "full"` subscription that drives bar ticks
 * also delivers depth (`MarketLevel.bidAskQuote[]`) and LTPC. The hub
 * keeps two independent subscriber sets — bar ticks and depth/quote —
 * but they share one upstream subscription per instrument. Subscribing
 * to either drives the upstream `subscribe`; the upstream
 * `unsubscribe` fires only when both sets drop to zero for the key.
 *
 * REST candle fetches are stateless and routed through `fetchBars`
 * directly — the hub doesn't need to ref-count those, the REST module's
 * cache + in-flight dedup handle pile-on already.
 */

import {
  fetchBars,
  type FetchBarsArgs,
  type FetchBarsResult,
} from "./upstox-rest.js";
import { UpstoxFeed } from "./upstox-feed.js";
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
  /** Connection-state changes for the UI badge. */
  onStatus?: (status: "connecting" | "connected" | "disconnected") => void;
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
   * The upstream Upstox feed has one subscription per instrument
   * regardless of whether the consumer wants bars or depth — we share
   * it here. Returns true iff this is the first subscriber overall
   * (across both bar + quote sets) so the caller can `feed.subscribe`.
   */
  private isFirstUpstreamSub(key: string): boolean {
    return (
      (this.subs.get(key)?.size ?? 0) === 0 &&
      (this.quoteSubs.get(key)?.size ?? 0) === 0
    );
  }
  private isLastUpstreamSub(key: string): boolean {
    return (
      (this.subs.get(key)?.size ?? 0) === 0 &&
      (this.quoteSubs.get(key)?.size ?? 0) === 0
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
    if (fresh.length > 0) this.feed.subscribe(fresh);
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
      if (this.isLastUpstreamSub(key)) drop.push(key);
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
    if (clientSet.size === 0) this.byClient.delete(clientId);
  }

  /** Phase B: depth / quote subscription. Shares the upstream feed
   *  with bar-tick subscribers via `mode: "full"`. */
  subscribeDepth(clientId: ClientId, instrumentKeys: readonly string[]): void {
    let clientSet = this.quoteByClient.get(clientId);
    if (clientSet === undefined) {
      clientSet = new Set();
      this.quoteByClient.set(clientId, clientSet);
    }
    const fresh: string[] = [];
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
      if (wasFirst) fresh.push(key);

      const cached = this.lastQuote.get(key);
      if (cached !== undefined) {
        try {
          this.deps.onQuote(clientId, cached);
        } catch (err) {
          console.warn("[upstox-bars-hub] quote snapshot threw:", err);
        }
      }
    }
    if (fresh.length > 0) this.feed.subscribe(fresh);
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
      if (this.isLastUpstreamSub(key)) drop.push(key);
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
    if (clientSet.size === 0) this.quoteByClient.delete(clientId);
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
    // Now compute keys with no subscribers in either set.
    const allKeys = new Set<string>();
    if (symbols) for (const k of symbols) allKeys.add(k);
    if (quoteSymbols) for (const k of quoteSymbols) allKeys.add(k);
    for (const key of allKeys) {
      if (this.isLastUpstreamSub(key)) drop.push(key);
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
  }

  /** Stateless candle fetch — passes through to the REST module. */
  fetchBars(args: FetchBarsArgs): Promise<FetchBarsResult> {
    return fetchBars(args);
  }
}
