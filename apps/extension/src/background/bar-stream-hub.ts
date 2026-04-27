/**
 * Streaming bar subscriptions, ref-counted per `(symbol, resolution)`.
 *
 * Sits alongside the existing one-shot `ChartHub`. Where `ChartHub` is for
 * "fetch N bars and forget" + paginate-more, this hub is for "open a chart
 * and stay subscribed" — one upstream chart serves all clients interested
 * in the same `(symbol, resolution)` pair, and `bar_update` pushes for the
 * forming bar (any timeframe) are fanned out to every subscriber.
 *
 * Lifecycle:
 *   - First `subscribe(client, sym, tf, count)` with no existing key: send
 *     `create_chart` upstream, hold pending. On the first `chart_created`,
 *     resolve the requesting client's promise with bars + `(sym, tf)` and
 *     register the chart_id ↔ key mapping for future updates.
 *   - Subsequent subscriptions for the same key: deliver the cached initial
 *     bars synchronously.
 *   - Each subscriber holds a strong ref; `unsubscribe` decrements; ref ↓ 0
 *     ⇒ send `close_chart` upstream and forget the cache.
 *
 * The cached "last bars" are kept so a late-joining client doesn't have to
 * wait a tick for context. Updates are NOT cached — they're forwarded only.
 */

import type { Bar } from "../lib/protocol.js";
import type { ProxyClientMsg } from "./ws-client.js";

type ClientId = string;
type ProxySender = (msg: ProxyClientMsg) => void;

export interface BarStreamInitial {
  chartId: string;
  bars: Bar[];
}

export interface BarStreamUpdate {
  symbol: string;
  resolution: string;
  bars: Bar[];
}

export interface BarStreamHandlers {
  /** Fan-out to clients holding a sub on this `(symbol, resolution)`. */
  onUpdate: (clientId: ClientId, update: BarStreamUpdate) => void;
}

interface StreamState {
  symbol: string;
  resolution: string;
  /** Map clientId → reqId of their initial fetch (if still pending). */
  pendingClients: Map<ClientId, { reqId: string; count: number }>;
  /** Set of all subscribers (ref-count is `subscribers.size`). */
  subscribers: Set<ClientId>;
  /** Once initial bars arrive, this is set; future joins resolve immediately. */
  cachedInitial: BarStreamInitial | null;
  /** Once chart_created arrives, the upstream chart_id is here. */
  chartId: string | null;
  /** Pending error (if create_chart failed). */
  error: string | null;
}

export class BarStreamHub {
  private readonly streams = new Map<string, StreamState>();
  /** chart_id → key (set when chart_created arrives). */
  private readonly chartIdToKey = new Map<string, string>();
  /** clientId → set of keys (for cleanup on disconnect). */
  private readonly byClient = new Map<ClientId, Set<string>>();

  private nextReqId = 1;

  constructor(
    private readonly send: ProxySender,
    private readonly handlers: BarStreamHandlers,
    /** Resolve a `(client, reqId)` pending initial fetch with bars OR error. */
    private readonly resolveInitial: (
      clientId: ClientId,
      reqId: string,
      result: { chartId?: string; bars?: Bar[]; error?: string },
    ) => void,
  ) {}

  // ─── Public API ────────────────────────────────────────────────────

  /**
   * Add a subscription. The caller's `reqId` is correlated with the initial
   * bars response (delivered via `resolveInitial`). Updates flow through
   * `handlers.onUpdate`.
   */
  subscribe(
    clientId: ClientId,
    reqId: string,
    symbol: string,
    resolution: string,
    count: number,
  ): void {
    const key = makeKey(symbol, resolution);
    let stream = this.streams.get(key);

    if (stream === undefined) {
      stream = {
        symbol,
        resolution,
        pendingClients: new Map(),
        subscribers: new Set(),
        cachedInitial: null,
        chartId: null,
        error: null,
      };
      this.streams.set(key, stream);
      // Fire the upstream create_chart. We ignore the proxy's req_id field
      // because the SW's chart-hub uses it for a different purpose; we route
      // by chart_id once it arrives. Use a dedicated synthetic req_id namespace
      // so the chart-hub won't accidentally route to its pending map.
      const upstreamReqId = `bs_${this.nextReqId++}`;
      this.send({
        type: "create_chart",
        req_id: upstreamReqId,
        symbol,
        resolution,
        initial_count: count,
      });
    }

    stream.subscribers.add(clientId);
    let owned = this.byClient.get(clientId);
    if (owned === undefined) {
      owned = new Set();
      this.byClient.set(clientId, owned);
    }
    owned.add(key);

    // Fast path: already loaded — resolve immediately.
    if (stream.cachedInitial !== null) {
      this.resolveInitial(clientId, reqId, {
        chartId: stream.cachedInitial.chartId,
        bars: stream.cachedInitial.bars,
      });
      return;
    }
    if (stream.error !== null) {
      this.resolveInitial(clientId, reqId, { error: stream.error });
      return;
    }

    stream.pendingClients.set(clientId, { reqId, count });
  }

  unsubscribe(clientId: ClientId, symbol: string, resolution: string): void {
    const key = makeKey(symbol, resolution);
    const stream = this.streams.get(key);
    if (stream === undefined) return;

    stream.subscribers.delete(clientId);
    stream.pendingClients.delete(clientId);
    this.byClient.get(clientId)?.delete(key);

    if (stream.subscribers.size === 0) {
      this.streams.delete(key);
      if (stream.chartId !== null) {
        this.chartIdToKey.delete(stream.chartId);
        this.send({ type: "close_chart", chart_id: stream.chartId });
      }
    }
  }

  /** Drop every subscription for `clientId` — called when a port disconnects. */
  dropClient(clientId: ClientId): void {
    const owned = this.byClient.get(clientId);
    if (owned === undefined) return;
    for (const key of [...owned]) {
      const [symbol, resolution] = key.split("|");
      if (symbol === undefined || resolution === undefined) continue;
      this.unsubscribe(clientId, symbol, resolution);
    }
    this.byClient.delete(clientId);
  }

  // ─── Upstream events ───────────────────────────────────────────────

  /**
   * Match a `chart_created` upstream message to a pending stream. We can't
   * use the upstream req_id directly (we don't expose ours via the bus),
   * so we identify by `(symbol, resolution)`. Returns true if consumed.
   */
  handleChartCreated(
    chartId: string,
    symbol: string,
    resolution: string,
    bars: Bar[],
  ): boolean {
    const key = makeKey(symbol, resolution);
    const stream = this.streams.get(key);
    if (stream === undefined) return false;
    if (stream.chartId !== null) return true; // already mapped (idempotent)

    stream.chartId = chartId;
    stream.cachedInitial = { chartId, bars };
    this.chartIdToKey.set(chartId, key);

    for (const [clientId, pending] of stream.pendingClients) {
      this.resolveInitial(clientId, pending.reqId, { chartId, bars });
    }
    stream.pendingClients.clear();
    return true;
  }

  /** Forward a `bar_update` to all subscribers of the matching stream. */
  handleBarUpdate(chartId: string, bars: Bar[]): boolean {
    const key = this.chartIdToKey.get(chartId);
    if (key === undefined) return false;
    const stream = this.streams.get(key);
    if (stream === undefined) return false;
    const update: BarStreamUpdate = {
      symbol: stream.symbol,
      resolution: stream.resolution,
      bars,
    };
    for (const clientId of stream.subscribers) {
      this.handlers.onUpdate(clientId, update);
    }
    return true;
  }

  /** Forward an upstream error for our pending subscribers. Returns true if claimed. */
  handleError(chartId: string | undefined, message: string): boolean {
    if (chartId === undefined) return false;
    const key = this.chartIdToKey.get(chartId);
    if (key === undefined) return false;
    const stream = this.streams.get(key);
    if (stream === undefined) return false;
    stream.error = message;
    for (const [clientId, pending] of stream.pendingClients) {
      this.resolveInitial(clientId, pending.reqId, { error: message });
    }
    stream.pendingClients.clear();
    return true;
  }
}

function makeKey(symbol: string, resolution: string): string {
  return `${symbol}|${resolution}`;
}
