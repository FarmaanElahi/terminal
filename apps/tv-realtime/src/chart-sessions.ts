import type {
  Bar,
  Config,
  DuFrame,
  SeriesCompletedFrame,
  SeriesErrorFrame,
  SymbolErrorFrame,
  SymbolResolvedFrame,
  TimescaleUpdateFrame,
  TvFrame,
} from "./protocol";

interface PendingRequest {
  resolve: (bars: Bar[]) => void;
  reject: (err: Error) => void;
  /** Bars collected during this request, in the order TV sent them. */
  buffer: Bar[];
  /** Waiting for the next symbol_resolved (initial) or series_completed (more). */
  waiting: "symbol_resolved" | "series_completed";
  /** For load_more, the target delta count so we know when TV stops. */
  targetCount?: number;
}

interface ChartState {
  chartId: string;
  csId: string;
  symbol: string;
  resolution: string;
  ownerWsId: string | null; // null ⇒ HTTP-owned
  seenTimes: Set<number>;
  pending: PendingRequest | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  closed: boolean;
}

export interface CreateChartOpts {
  symbol: string;
  resolution: string;
  initialCount: number;
  ownerWsId: string | null;
}

export interface CreatedChart {
  chartId: string;
  bars: Bar[];
}

/**
 * Owns the upstream `cs_*` chart sessions: one per client-visible chart_id.
 * Clients call `createChart` / `loadMore` / `close` against this manager;
 * the manager issues TV wire messages via the injected `send` callback and
 * resolves the returned promises when TV sends back `series_completed`.
 */
export class ChartSessionManager {
  private readonly charts = new Map<string, ChartState>();
  private readonly csToChart = new Map<string, string>();
  private nextCsId = 1;
  private nextChartId = 1;
  private upstreamReady = false;

  constructor(
    private readonly cfg: Config,
    private readonly send: (msg: unknown | unknown[]) => boolean,
    private readonly onBarUpdate: (chartId: string, ownerWsId: string, bar: Bar) => void = () => {},
  ) {}

  onUpstreamReady(): void {
    this.upstreamReady = true;
  }

  /** All in-flight charts die — their promises reject and state is cleared. */
  onUpstreamDisconnect(): void {
    this.upstreamReady = false;
    const err = new Error("upstream_reconnect");
    for (const chart of this.charts.values()) {
      chart.pending?.reject(err);
      chart.pending = null;
      if (chart.idleTimer) clearTimeout(chart.idleTimer);
    }
    this.charts.clear();
    this.csToChart.clear();
  }

  createChart(opts: CreateChartOpts): Promise<CreatedChart> {
    if (!this.upstreamReady) {
      return Promise.reject(new Error("upstream_not_ready"));
    }
    const chartId = `ch_${this.nextChartId++}`;
    const csId = `cs_${this.nextCsId++}`;
    const chart: ChartState = {
      chartId,
      csId,
      symbol: opts.symbol,
      resolution: opts.resolution,
      ownerWsId: opts.ownerWsId,
      seenTimes: new Set(),
      pending: null,
      idleTimer: null,
      closed: false,
    };
    this.charts.set(chartId, chart);
    this.csToChart.set(csId, chartId);

    const promise = new Promise<CreatedChart>((resolve, reject) => {
      chart.pending = {
        resolve: (bars) => resolve({ chartId, bars }),
        reject,
        buffer: [],
        waiting: "symbol_resolved",
      };
    });

    const resolveArg = JSON.stringify({
      adjustment: "splits",
      symbol: opts.symbol,
    });

    this.send([
      { m: "chart_create_session", p: [csId, ""] },
      { m: "switch_timezone", p: [csId, this.cfg.upstreamTimezone] },
      { m: "resolve_symbol", p: [csId, "sds_sym_1", `=${resolveArg}`] },
    ]);
    // create_series is sent once we receive symbol_resolved (see handleFrame).
    // Stash initialCount on the pending so we know what to ask for.
    (chart.pending as PendingRequest & { initialCount: number }).initialCount =
      opts.initialCount;

    this.armIdleTimer(chart);
    return promise;
  }

  loadMore(chartId: string, count: number): Promise<Bar[]> {
    const chart = this.charts.get(chartId);
    if (!chart) return Promise.reject(new Error("chart_not_found"));
    if (!this.upstreamReady) return Promise.reject(new Error("upstream_not_ready"));
    if (chart.pending)
      return Promise.reject(new Error("chart_busy"));

    return new Promise<Bar[]>((resolve, reject) => {
      chart.pending = {
        resolve: (bars) => resolve(bars),
        reject,
        buffer: [],
        waiting: "series_completed",
        targetCount: count,
      };
      this.send({
        m: "request_more_data",
        p: [chart.csId, "sds_1", count],
      });
      this.armIdleTimer(chart);
    });
  }

  close(chartId: string, reason = "explicit"): void {
    const chart = this.charts.get(chartId);
    if (!chart) return;
    chart.closed = true;
    if (chart.idleTimer) clearTimeout(chart.idleTimer);
    chart.pending?.reject(new Error(`chart_closed:${reason}`));
    chart.pending = null;
    this.charts.delete(chartId);
    this.csToChart.delete(chart.csId);
    if (this.upstreamReady) {
      this.send({ m: "chart_delete_session", p: [chart.csId] });
    }
  }

  /** Close every chart owned by this client (WS disconnect). */
  closeForOwner(ownerWsId: string): string[] {
    const closed: string[] = [];
    for (const [id, chart] of [...this.charts]) {
      if (chart.ownerWsId === ownerWsId) {
        this.close(id, "owner_disconnect");
        closed.push(id);
      }
    }
    return closed;
  }

  getOwner(chartId: string): string | null | undefined {
    return this.charts.get(chartId)?.ownerWsId;
  }

  stats(): { count: number } {
    return { count: this.charts.size };
  }

  /** Dispatch a TV upstream frame. Returns true if it was consumed. */
  handleFrame(frame: TvFrame): boolean {
    const csId =
      typeof frame.p?.[0] === "string" ? (frame.p[0] as string) : undefined;
    if (!csId) return false;
    const chartId = this.csToChart.get(csId);
    if (!chartId) return false;
    const chart = this.charts.get(chartId);
    if (!chart) return false;

    switch (frame.m) {
      case "symbol_resolved":
        this.onSymbolResolved(chart, frame as SymbolResolvedFrame);
        return true;
      case "symbol_error":
        this.onSymbolError(chart, frame as SymbolErrorFrame);
        return true;
      case "timescale_update":
        this.onTimescaleUpdate(chart, frame as TimescaleUpdateFrame);
        return true;
      case "series_completed":
        this.onSeriesCompleted(chart, frame as SeriesCompletedFrame);
        return true;
      case "series_error":
        this.onSeriesError(chart, frame as SeriesErrorFrame);
        return true;
      case "du":
        this.onDataUpdate(chart, frame as DuFrame);
        return true;
      default:
        return false;
    }
  }

  // --- handlers ---

  private onSymbolResolved(chart: ChartState, _frame: SymbolResolvedFrame): void {
    if (!chart.pending || chart.pending.waiting !== "symbol_resolved") return;
    chart.pending.waiting = "series_completed";
    const initialCount =
      (chart.pending as PendingRequest & { initialCount?: number }).initialCount ??
      500;
    this.send({
      m: "create_series",
      p: [chart.csId, "sds_1", "s1", "sds_sym_1", chart.resolution, initialCount],
    });
    this.armIdleTimer(chart);
  }

  private onSymbolError(chart: ChartState, frame: SymbolErrorFrame): void {
    const reason = (frame.p?.[2] as string) || "symbol_error";
    chart.pending?.reject(new Error(`symbol_error:${reason}`));
    chart.pending = null;
    this.close(chart.chartId, "symbol_error");
  }

  private onTimescaleUpdate(chart: ChartState, frame: TimescaleUpdateFrame): void {
    if (!chart.pending) return;
    const series = frame.p?.[1]?.sds_1;
    if (!series?.s) return;
    for (const row of series.s) {
      const v = row.v;
      if (!Array.isArray(v) || v.length < 6) continue;
      const bar: Bar = [v[0], v[1], v[2], v[3], v[4], v[5]];
      if (chart.seenTimes.has(bar[0])) continue;
      chart.seenTimes.add(bar[0]);
      chart.pending.buffer.push(bar);
    }
    this.armIdleTimer(chart);
  }

  private onSeriesCompleted(
    chart: ChartState,
    _frame: SeriesCompletedFrame,
  ): void {
    const pending = chart.pending;
    if (!pending || pending.waiting !== "series_completed") return;
    chart.pending = null;
    // Ensure bars are ascending in time for clients.
    pending.buffer.sort((a, b) => a[0] - b[0]);
    pending.resolve(pending.buffer);
    this.armIdleTimer(chart);
  }

  private onSeriesError(chart: ChartState, frame: SeriesErrorFrame): void {
    const reason = (frame.p?.[2] as string) || "series_error";
    chart.pending?.reject(new Error(`series_error:${reason}`));
    chart.pending = null;
    this.close(chart.chartId, "series_error");
  }

  private onDataUpdate(chart: ChartState, frame: DuFrame): void {
    // Only push to WS-owned charts that have finished their initial load.
    if (chart.ownerWsId === null || chart.pending) return;
    const series = frame.p?.[1]?.sds_1;
    if (!series?.s?.length) return;
    for (const row of series.s) {
      const v = row.v;
      if (!Array.isArray(v) || v.length < 6) continue;
      const bar: Bar = [v[0], v[1], v[2], v[3], v[4], v[5]];
      this.onBarUpdate(chart.chartId, chart.ownerWsId, bar);
    }
  }

  // --- idle timer for HTTP-owned charts ---

  private armIdleTimer(chart: ChartState): void {
    if (chart.ownerWsId !== null) return; // WS-owned; cleanup on disconnect
    if (chart.idleTimer) clearTimeout(chart.idleTimer);
    chart.idleTimer = setTimeout(() => {
      console.warn(`chart ${chart.chartId} idle TTL reached — closing`);
      this.close(chart.chartId, "idle_ttl");
    }, this.cfg.httpChartIdleTtlMs);
  }
}
