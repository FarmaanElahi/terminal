/**
 * Chart session manager — translates sidepanel `bars` / `more-bars` /
 * `close-chart` requests into the proxy's `create_chart` /
 * `load_more_bars` / `close_chart` flow.
 *
 * The proxy's responses carry an opaque `chart_id`; clients need it to page
 * more history or close the session, so the hub round-trips it back on the
 * first response. For `more-bars` / `close-chart` the client already has the
 * chart id so the hub just forwards those.
 *
 * A pending-request map ties `req_id` to the client that sent it. When the
 * proxy replies with `chart_created` / `more_bars` / `error`, the hub routes
 * the result to exactly that client.
 */

import type { Bar } from "../lib/protocol.js";
import type { ProxyClientMsg } from "./ws-client.js";

type ClientId = string;
type ProxySender = (msg: ProxyClientMsg) => void;

export interface ChartResult {
  chartId?: string;
  bars?: Bar[];
  error?: string;
}

export interface ChartResultHandler {
  (clientId: ClientId, reqId: string, result: ChartResult): void;
}

interface Pending {
  clientId: ClientId;
  kind: "create" | "more";
}

export class ChartHub {
  private readonly pending = new Map<string, Pending>();
  /** clientId → chartIds that client owns (for cleanup on disconnect). */
  private readonly byClient = new Map<ClientId, Set<string>>();
  /** chartId → owning clientId. */
  private readonly chartOwner = new Map<string, ClientId>();

  /**
   * Pending bars requests originated inside the SW itself (e.g. the EOD
   * background refresh) rather than by a connected client. These resolve
   * a Promise directly instead of routing through `bus.sendTo` — there
   * is no port to write back to.
   */
  private readonly pendingInternal = new Map<
    string,
    {
      resolve: (r: { chartId: string; bars: Bar[] }) => void;
      reject: (err: Error) => void;
    }
  >();

  private internalReqSeq = 1;

  constructor(
    private readonly send: ProxySender,
    private readonly onResult: ChartResultHandler,
  ) {}

  /**
   * SW-internal `create_chart` round-trip. Same upstream protocol as
   * `createChart`, but the result lands on a Promise instead of being
   * fanned out to a client port. Use this for background jobs (EOD
   * refresh) that need bars but aren't acting on behalf of a sidepanel.
   *
   * The returned `chartId` is the upstream session id — the caller is
   * expected to invoke `closeChartInternal` when done so the proxy
   * releases the upstream TV chart. Timeouts are the caller's
   * responsibility (the Promise sits unresolved if TV drops the reply);
   * wrap in `Promise.race` with a `setTimeout` when you need bounded
   * waits.
   */
  createChartInternal(
    symbol: string,
    resolution: string,
    count: number,
  ): Promise<{ chartId: string; bars: Bar[] }> {
    const reqId = `eod-${this.internalReqSeq++}`;
    return new Promise((resolve, reject) => {
      this.pendingInternal.set(reqId, { resolve, reject });
      this.send({
        type: "create_chart",
        req_id: reqId,
        symbol,
        resolution,
        initial_count: count,
      });
    });
  }

  /** Close an upstream chart opened by `createChartInternal`. */
  closeChartInternal(chartId: string): void {
    this.send({ type: "close_chart", chart_id: chartId });
  }

  createChart(
    clientId: ClientId,
    reqId: string,
    symbol: string,
    resolution: string,
    count: number,
  ): void {
    this.pending.set(reqId, { clientId, kind: "create" });
    this.send({
      type: "create_chart",
      req_id: reqId,
      symbol,
      resolution,
      initial_count: count,
    });
  }

  loadMore(
    clientId: ClientId,
    reqId: string,
    chartId: string,
    count: number,
  ): void {
    this.pending.set(reqId, { clientId, kind: "more" });
    this.send({
      type: "load_more_bars",
      req_id: reqId,
      chart_id: chartId,
      count,
    });
  }

  closeChart(clientId: ClientId, chartId: string): void {
    if (this.chartOwner.get(chartId) !== clientId) return; // not owned
    this.chartOwner.delete(chartId);
    this.byClient.get(clientId)?.delete(chartId);
    this.send({ type: "close_chart", chart_id: chartId });
  }

  dropClient(clientId: ClientId): void {
    const charts = this.byClient.get(clientId);
    if (charts !== undefined) {
      for (const chartId of charts) {
        this.chartOwner.delete(chartId);
        this.send({ type: "close_chart", chart_id: chartId });
      }
      this.byClient.delete(clientId);
    }
    // Drop stale pending entries too.
    for (const [reqId, p] of this.pending) {
      if (p.clientId === clientId) this.pending.delete(reqId);
    }
  }

  /**
   * Returns true if the reqId matched one of our pending requests
   * (internal or client-routed) and we consumed the message. Lets the
   * SW dispatcher try chartHub first by req_id — unambiguous — before
   * falling back to `BarStreamHub`'s `(symbol, resolution)` match,
   * which would otherwise hijack chart-create replies for symbols the
   * watchlist happens to be streaming.
   */
  handleChartCreated(reqId: string, chartId: string, bars: Bar[]): boolean {
    const internal = this.pendingInternal.get(reqId);
    if (internal !== undefined) {
      this.pendingInternal.delete(reqId);
      internal.resolve({ chartId, bars });
      return true;
    }
    const p = this.pending.get(reqId);
    if (p === undefined) return false;
    this.pending.delete(reqId);
    this.chartOwner.set(chartId, p.clientId);
    let set = this.byClient.get(p.clientId);
    if (set === undefined) {
      set = new Set();
      this.byClient.set(p.clientId, set);
    }
    set.add(chartId);
    this.onResult(p.clientId, reqId, { chartId, bars });
    return true;
  }

  handleMoreBars(reqId: string, _chartId: string, bars: Bar[]): void {
    const p = this.pending.get(reqId);
    if (p === undefined) return;
    this.pending.delete(reqId);
    this.onResult(p.clientId, reqId, { bars });
  }

  /** Returns true if we routed the error to one of our pending requests. */
  handleError(reqId: string | undefined, message: string): boolean {
    if (reqId === undefined) return false;
    const internal = this.pendingInternal.get(reqId);
    if (internal !== undefined) {
      this.pendingInternal.delete(reqId);
      internal.reject(new Error(message));
      return true;
    }
    const p = this.pending.get(reqId);
    if (p === undefined) return false;
    this.pending.delete(reqId);
    this.onResult(p.clientId, reqId, { error: message });
    return true;
  }
}
