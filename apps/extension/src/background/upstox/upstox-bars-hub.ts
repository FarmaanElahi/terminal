/**
 * Ref-counted dispatcher between bus clients and `UpstoxFeed`.
 *
 * Mirrors `quote-hub.ts`:
 *   - `instrumentKey → Set<clientId>` for live ticks. 0→1 transitions
 *     forward `subscribe` to the feed; 1→0 transitions forward `unsubscribe`.
 *   - `instrumentKey → lastBar` for snapshot-on-subscribe.
 *   - `dropClient(id)` cleans up everything the client was watching.
 *
 * REST candle fetches are stateless and routed through `fetchBars`
 * directly — the hub doesn't need to ref-count those, the REST module's
 * 60s cache + in-flight dedup handle pile-on already.
 */

import {
  fetchBars,
  type FetchBarsArgs,
  type FetchBarsResult,
} from "./upstox-rest.js";
import { UpstoxFeed } from "./upstox-feed.js";
import type { UpstoxOhlc } from "./feed-decoder.js";

type ClientId = string;

export interface UpstoxBarsHubDeps {
  /**
   * Fired for every bar tick the feed delivers. The hub fans out to all
   * subscribers of `instrumentKey`. Wire `bus.sendTo(clientId, …)` here.
   */
  onTick: (
    clientId: ClientId,
    instrumentKey: string,
    ohlc: UpstoxOhlc,
  ) => void;
  /** Connection-state changes for the UI badge. */
  onStatus?: (status: "connecting" | "connected" | "disconnected") => void;
}

export class UpstoxBarsHub {
  private readonly subs = new Map<string, Set<ClientId>>();
  private readonly byClient = new Map<ClientId, Set<string>>();
  private readonly lastBar = new Map<string, UpstoxOhlc>();
  private readonly feed: UpstoxFeed;

  constructor(private readonly deps: UpstoxBarsHubDeps) {
    this.feed = new UpstoxFeed({
      onUpdate: (instrumentKey, ohlc) => {
        this.lastBar.set(instrumentKey, ohlc);
        const clients = this.subs.get(instrumentKey);
        if (clients === undefined) return;
        for (const clientId of clients) {
          try {
            this.deps.onTick(clientId, instrumentKey, ohlc);
          } catch (err) {
            console.warn("[upstox-bars-hub] tick handler threw:", err);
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
      let symSubs = this.subs.get(key);
      if (symSubs === undefined) {
        symSubs = new Set();
        this.subs.set(key, symSubs);
        fresh.push(key);
      }
      symSubs.add(clientId);

      const cached = this.lastBar.get(key);
      if (cached !== undefined) {
        try {
          this.deps.onTick(clientId, key, cached);
        } catch (err) {
          console.warn(
            "[upstox-bars-hub] snapshot handler threw:",
            err,
          );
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
      if (symSubs.size === 0) {
        this.subs.delete(key);
        drop.push(key);
      }
    }
    if (drop.length > 0) this.feed.unsubscribe(drop);
    if (clientSet.size === 0) this.byClient.delete(clientId);
  }

  dropClient(clientId: ClientId): void {
    const symbols = this.byClient.get(clientId);
    if (symbols === undefined) return;
    const drop: string[] = [];
    for (const key of symbols) {
      const symSubs = this.subs.get(key);
      if (symSubs === undefined) continue;
      symSubs.delete(clientId);
      if (symSubs.size === 0) {
        this.subs.delete(key);
        drop.push(key);
      }
    }
    this.byClient.delete(clientId);
    if (drop.length > 0) this.feed.unsubscribe(drop);
  }

  /** Stateless candle fetch — passes through to the REST module. */
  fetchBars(args: FetchBarsArgs): Promise<FetchBarsResult> {
    return fetchBars(args);
  }
}
