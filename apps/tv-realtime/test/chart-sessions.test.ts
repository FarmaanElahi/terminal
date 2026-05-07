import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ChartSessionManager } from "../src/chart-sessions";
import { loadConfig, type Bar, type Config, type TvFrame } from "../src/protocol";

function mkCfg(overrides: Partial<Config> = {}): Config {
  return { ...loadConfig({} as never), ...overrides };
}

function bar(t: number, close = 100): Bar {
  return [t, close, close + 1, close - 1, close, 1000];
}

function mkFrame(m: string, p: unknown[]): TvFrame {
  return { m, p };
}

describe("ChartSessionManager", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("resolves initial bars on series_completed", async () => {
    const cfg = mkCfg();
    const sent: any[] = [];
    const mgr = new ChartSessionManager(cfg, (m) => {
      if (Array.isArray(m)) sent.push(...m);
      else sent.push(m);
      return true;
    });
    mgr.onUpstreamReady();

    const p = mgr.createChart({
      symbol: "NSE:RELIANCE",
      resolution: "1D",
      initialCount: 3,
      ownerWsId: "ws-1",
    });

    // Handshake sent: create, tz, resolve
    expect(sent.map((m) => m.m)).toEqual([
      "chart_create_session",
      "switch_timezone",
      "resolve_symbol",
    ]);
    const csId = sent[0].p[0];
    expect(csId).toMatch(/^cs_\d+$/);

    sent.length = 0;
    mgr.handleFrame(mkFrame("symbol_resolved", [csId, "sds_sym_1", {}]));
    expect(sent).toHaveLength(1);
    expect(sent[0].m).toBe("create_series");
    expect(sent[0].p).toEqual([csId, "sds_1", "s1", "sds_sym_1", "1D", 3]);

    mgr.handleFrame(
      mkFrame("timescale_update", [
        csId,
        { sds_1: { s: [{ v: bar(100) }, { v: bar(200) }, { v: bar(300) }] } },
      ]),
    );
    mgr.handleFrame(mkFrame("series_completed", [csId, "sds_1", "streaming", {}]));

    const { chartId, bars } = await p;
    expect(chartId).toMatch(/^ch_\d+$/);
    expect(bars.map((b) => b[0])).toEqual([100, 200, 300]);
  });

  it("dedups overlapping bars on load_more", async () => {
    const cfg = mkCfg();
    const sent: any[] = [];
    const mgr = new ChartSessionManager(cfg, (m) => {
      if (Array.isArray(m)) sent.push(...m);
      else sent.push(m);
      return true;
    });
    mgr.onUpstreamReady();

    const pInit = mgr.createChart({
      symbol: "NSE:RELIANCE",
      resolution: "1D",
      initialCount: 3,
      ownerWsId: "ws-1",
    });
    const csId = sent[0].p[0];
    mgr.handleFrame(mkFrame("symbol_resolved", [csId, "sds_sym_1", {}]));
    mgr.handleFrame(
      mkFrame("timescale_update", [
        csId,
        { sds_1: { s: [{ v: bar(100) }, { v: bar(200) }, { v: bar(300) }] } },
      ]),
    );
    mgr.handleFrame(mkFrame("series_completed", [csId, "sds_1", "streaming", {}]));
    const { chartId } = await pInit;

    sent.length = 0;
    const pMore = mgr.loadMore(chartId, 3);
    expect(sent).toEqual([
      { m: "request_more_data", p: [csId, "sds_1", 3] },
    ]);

    // TV returns older bars, possibly overlapping with 100
    mgr.handleFrame(
      mkFrame("timescale_update", [
        csId,
        { sds_1: { s: [{ v: bar(50) }, { v: bar(75) }, { v: bar(100) }] } },
      ]),
    );
    mgr.handleFrame(mkFrame("series_completed", [csId, "sds_1", "streaming", {}]));

    const more = await pMore;
    expect(more.map((b) => b[0])).toEqual([50, 75]);
  });

  it("rejects pending and clears state on upstream disconnect", async () => {
    const cfg = mkCfg();
    const mgr = new ChartSessionManager(cfg, () => true);
    mgr.onUpstreamReady();
    const p = mgr.createChart({
      symbol: "X",
      resolution: "1D",
      initialCount: 1,
      ownerWsId: null,
    });
    mgr.onUpstreamDisconnect();
    await expect(p).rejects.toThrow(/upstream_reconnect/);
    expect(mgr.stats().count).toBe(0);
  });

  it("HTTP-owned chart times out after idle TTL", () => {
    const cfg = mkCfg({ httpChartIdleTtlMs: 5_000 });
    const sent: any[] = [];
    const mgr = new ChartSessionManager(cfg, (m) => {
      if (Array.isArray(m)) sent.push(...m);
      else sent.push(m);
      return true;
    });
    mgr.onUpstreamReady();

    mgr.createChart({
      symbol: "X",
      resolution: "1D",
      initialCount: 1,
      ownerWsId: null,
    }).catch(() => {}); // swallow rejection from TTL close

    expect(mgr.stats().count).toBe(1);
    vi.advanceTimersByTime(5_001);
    expect(mgr.stats().count).toBe(0);
    expect(sent.map((m) => m.m)).toContain("chart_delete_session");
  });

  it("closeForOwner removes WS-owned charts", async () => {
    const cfg = mkCfg();
    const mgr = new ChartSessionManager(cfg, () => true);
    mgr.onUpstreamReady();
    mgr.createChart({
      symbol: "A",
      resolution: "1D",
      initialCount: 1,
      ownerWsId: "w1",
    }).catch(() => {});
    mgr.createChart({
      symbol: "B",
      resolution: "1D",
      initialCount: 1,
      ownerWsId: "w2",
    }).catch(() => {});
    expect(mgr.stats().count).toBe(2);
    const closed = mgr.closeForOwner("w1");
    expect(closed).toHaveLength(1);
    expect(mgr.stats().count).toBe(1);
  });
});
