/**
 * Ref-counted dispatcher between bus clients and `UpstoxFeed`, used
 * solely for the DOM/depth widget.
 *
 *   - `instrumentKey → Set<clientId>` for depth + LTPC (`quoteSubs`).
 *   - `instrumentKey → lastQuote` for snapshot-on-subscribe.
 *   - `dropClient(id)` cleans up everything the client was watching.
 *
 * (Chart bar data no longer flows through here — it comes from
 * TradingView via the tv-realtime worker. This hub used to also serve
 * chart bar ticks and a live 1m/1d series; those paths were removed
 * when the chart moved to TradingView. Only the Upstox depth ladder
 * remains.)
 *
 * For NSE_EQ / BSE_EQ keys we ask Upstox for 30-level depth
 * (`full_d30`); other segments stay on `full` (5 levels). Both modes
 * carry LTPC; the DOM widget uses depth + LTP. Once a key is upgraded
 * to `full_d30` it stays there until the upstream unsubscribe fires.
 */

import { UpstoxFeed, type UpstoxFeedMode } from "./upstox-feed.js";
import type {
  UpstoxDepthLevel,
  UpstoxLtpc,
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
   * Fired whenever the depth book or LTPC for an instrument changes.
   * Wire to `bus.sendTo(clientId, …)` for the matching depth /
   * quote subscriber.
   */
  onQuote: (
    clientId: ClientId,
    snapshot: UpstoxQuoteSnapshot,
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

  constructor(private readonly deps: UpstoxBarsHubDeps) {
    this.feed = new UpstoxFeed({
      onUpdate: (update) => {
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
      }
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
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
    if (drop.length > 0) this.feed.unsubscribe(drop);
  }
}
