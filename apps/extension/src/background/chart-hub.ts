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

  constructor(
    private readonly send: ProxySender,
    private readonly onResult: ChartResultHandler,
  ) {}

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

  handleChartCreated(reqId: string, chartId: string, bars: Bar[]): void {
    const p = this.pending.get(reqId);
    if (p === undefined) return;
    this.pending.delete(reqId);
    this.chartOwner.set(chartId, p.clientId);
    let set = this.byClient.get(p.clientId);
    if (set === undefined) {
      set = new Set();
      this.byClient.set(p.clientId, set);
    }
    set.add(chartId);
    this.onResult(p.clientId, reqId, { chartId, bars });
  }

  handleMoreBars(reqId: string, _chartId: string, bars: Bar[]): void {
    const p = this.pending.get(reqId);
    if (p === undefined) return;
    this.pending.delete(reqId);
    this.onResult(p.clientId, reqId, { bars });
  }

  handleError(reqId: string | undefined, message: string): void {
    if (reqId === undefined) return;
    const p = this.pending.get(reqId);
    if (p === undefined) return;
    this.pending.delete(reqId);
    this.onResult(p.clientId, reqId, { error: message });
  }
}
