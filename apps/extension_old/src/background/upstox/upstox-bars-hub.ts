/**
 * Manages WebSocket-based depth / quote subscriptions for the Upstox DOM
 * and chart widgets. Mirrors `ChartHub` and `QuoteHub` patterns.
 *
 * Responsibilities:
 *   - Ref-counts client subscriptions per instrument key.
 *   - Upgrades keys to `full_d30` when watching depth on NSE_EQ / BSE_EQ;
 *     keeps indices / others on `full`.
 *   - Fans out incoming ticks and depth books to all subscribed clients.
 *   - Provides snapshot delivery on subscribe.
 *   - Cleans up subscriptions when a client disconnects.
 *
 * Sits directly above `UpstoxFeed` and delegates all network I/O to it.
 */

import type { FeedUpdate, UpstoxDepthLevel, UpstoxLtpc } from "./feed-decoder.js";
import { UpstoxFeed, type UpstoxFeedMode } from "./upstox-feed.js";

type ClientId = string;

export interface UpstoxQuoteSnapshot {
  instrumentKey: string;
  depth: UpstoxDepthLevel[];
  ltpc?: UpstoxLtpc;
}

export interface UpstoxBarsHubDeps {
  /**
   * Quote / depth updates: dispatched per client per instrument key on each
   * frame carrying LTPC or depth. Fan-out is 1-to-many when multiple ports
   * watch the same instrument; callers serialize as `{ t: "upstox_depth" }`
   * or `{ t: "upstox_quote" }` per their protocol.
   *
   * Note that `snapshot.depth` is 5 or 30 levels depending on the subscribed
   * mode; the handler passes it straight through to the port. The caller
   * should NOT mutate the arrays — they may be shared across more than one
   * quote subscriber.
   */
  onQuote: (
    clientId: ClientId,
    snapshot: UpstoxQuoteSnapshot,
  ) => void;
  /** Connection-state changes for the UI badge. */
  onStatus?: (status: "connecting" | "connected" | "disconnected") => void;
  /** Optional shared feed instance. */
  feed?: UpstoxFeed;
}

/** Upstox only delivers 30-level depth for cash-segment equities. */
function keyEligibleForD30(instrumentKey: string): boolean {
  return (
    instrumentKey.startsWith("NSE_EQ|") || instrumentKey.startsWith("BSE_EQ|")
  );
}

export class UpstoxBarsHub {
  // Depth / quote subscribers — one set per instrument key.
  private readonly quoteSubs = new Map<string, Set<ClientId>>();
  private readonly quoteByClient = new Map<ClientId, Set<string>>();
  private readonly lastQuote = new Map<string, UpstoxQuoteSnapshot>();

  /**
   * The mode currently in effect upstream per instrument key. Absent
   * means "no upstream subscription yet"; `"full"` is the default for
   * non-EQ keys; `"full_d30"` for EQ keys. Once set it stays until the
   * upstream unsubscribe fires.
   */
  private readonly currentMode = new Map<string, UpstoxFeedMode>();

  private readonly feed: UpstoxFeed;
  private removeUpdateListener: (() => void) | null = null;
  private removeStatusListener: (() => void) | null = null;

  constructor(private readonly deps: UpstoxBarsHubDeps) {
    if (deps.feed !== undefined) {
      this.feed = deps.feed;
    } else {
      this.feed = new UpstoxFeed();
    }

    this.removeUpdateListener = this.feed.addUpdateListener((update) => {
      this.handleUpdate(update);
    });

    if (this.deps.onStatus !== undefined) {
      this.removeStatusListener = this.feed.addStatusListener((status) => {
        this.deps.onStatus?.(status);
      });
    }
  }

  dispose(): void {
    if (this.removeUpdateListener !== null) {
      this.removeUpdateListener();
      this.removeUpdateListener = null;
    }
    if (this.removeStatusListener !== null) {
      this.removeStatusListener();
      this.removeStatusListener = null;
    }
  }

  private handleUpdate(update: FeedUpdate): void {
    const key = update.instrumentKey;

    // ── Depth / quote fan-out ──
    if (update.depth.length > 0 || update.ltpc !== undefined) {
      // Merge: keep the latest non-empty depth and the latest
      // LTPC. Some frames arrive with only one slot populated.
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
      if (this.quoteSubs.size > 0) this.feed.ensureStarted();
    }
  }

  private isFirstUpstreamSub(key: string): boolean {
    return (this.quoteSubs.get(key)?.size ?? 0) === 0;
  }
  private isLastUpstreamSub(key: string): boolean {
    return (this.quoteSubs.get(key)?.size ?? 0) === 0;
  }

  /**
   * Depth / quote subscription. For NSE_EQ / BSE_EQ keys we ask Upstox
   * for 30-level depth (`full_d30`); other segments stay on `full`
   * (5 levels).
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
        // A prior non-EQ depth subscriber opened the key on `full`.
        // Upgrade it in place; Upstox treats a re-sub with a new mode
        // as an update.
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
        this.feed.subscribe(keys, mode, "dom");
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
      }
    }
    if (drop.length > 0) this.feed.unsubscribe(drop, "dom");
    if (clientSet.size === 0) this.quoteByClient.delete(clientId);
  }

  dropClient(clientId: ClientId): void {
    const drop: string[] = [];
    const quoteSymbols = this.quoteByClient.get(clientId);
    if (quoteSymbols !== undefined) {
      for (const key of quoteSymbols) {
        const symSubs = this.quoteSubs.get(key);
        if (symSubs === undefined) continue;
        symSubs.delete(clientId);
        if (symSubs.size === 0) this.quoteSubs.delete(key);
      }
      this.quoteByClient.delete(clientId);
      for (const key of quoteSymbols) {
        if (this.isLastUpstreamSub(key)) {
          drop.push(key);
          this.currentMode.delete(key);
        }
      }
    }
    if (drop.length > 0) this.feed.unsubscribe(drop, "dom");
  }
}
