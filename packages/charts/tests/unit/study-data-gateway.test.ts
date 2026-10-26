import { describe, expect, it, vi } from "vitest";

import {
  StudyDataError,
  StudyDataGateway,
  alignLowerTimeframe,
  alignSecondary,
  alignmentSummary,
  planRequirement,
} from "../../src/core/study-model/index.js";
import type { Bar } from "../../src/core/types.js";

const bars: Bar[] = [
  { t: 1, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 },
  { t: 2, o: 2, h: 3, l: 1.5, c: 2.5, v: 11 },
];

function bar(time: number, close: number): Bar {
  return { t: time, o: close, h: close + 1, l: close - 1, c: close, v: 1 };
}

function makeGateway(
  loader: ConstructorParameters<typeof StudyDataGateway>[0],
  options: ConstructorParameters<typeof StudyDataGateway>[1] = {},
): StudyDataGateway {
  return new StudyDataGateway(loader, { closedThrough: () => Infinity, ...options });
}

describe("StudyDataGateway", () => {
  it("deduplicates concurrent requests, caches history, and records one trace entry per call", async () => {
    let release: (value: readonly Bar[]) => void = () => {};
    const loadSeries = vi.fn(() => new Promise<readonly Bar[]>((resolve) => {
      release = resolve;
    }));
    const gateway = makeGateway({ loadSeries });

    const first = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { limit: 20, to: 10 } });
    const second = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { limit: 20, to: 10 } });
    expect(loadSeries).toHaveBeenCalledTimes(1);
    release(bars);
    await expect(first).resolves.toEqual(bars);
    await expect(second).resolves.toEqual(bars);
    await expect(gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { limit: 20, to: 10 } })).resolves.toEqual(bars);
    expect(loadSeries).toHaveBeenCalledTimes(1);
    expect(gateway.revision).toBe(1);
    expect(gateway.trace).toHaveLength(3);
    expect(gateway.trace.every((entry) => entry.status === "ready")).toBe(true);
    expect(gateway.trace.every((entry) => entry.kind === "series")).toBe(true);
  });

  it("does not serve tail requests from cache and does not cache failures", async () => {
    let snapshot: readonly Bar[] = [bar(1, 1.5), bar(2, 2.5)];
    const loadSeries = vi.fn(async () => snapshot);
    const gateway = makeGateway({ loadSeries });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 } });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 2 } });
    snapshot = [bar(1, 1.5), bar(2, 9), bar(3, 9.5)];
    const tail = await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 2 } });
    expect(tail.map((entry) => entry.c)).toEqual([9, 9.5]);
    expect(loadSeries).toHaveBeenCalledTimes(3);

    loadSeries.mockRejectedValueOnce(new Error("offline"));
    await expect(gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: {} })).rejects.toMatchObject({ code: "provider" });
    await expect(gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { to: 10 } })).resolves.toHaveLength(3);
    expect(gateway.trace.at(-1)?.status).toBe("ready");
  });

  it("changes revisions for ambiguous concatenations and optional footprint values", async () => {
    let barSnapshot: readonly Bar[] = [{
      t: 1, o: 1, h: 230, l: 0.5, c: 1, v: 1,
    }];
    const barLoader = vi.fn(async () => barSnapshot);
    const barGateway = makeGateway({ loadSeries: barLoader });
    await barGateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 } });
    const firstBarRevision = barGateway.revision;
    barSnapshot = [{ t: 1, o: 12, h: 30, l: 0.5, c: 1, v: 1 }];
    await barGateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 } });
    expect(barGateway.revision).toBe(firstBarRevision + 1);

    let footprintSnapshot: Array<{
      time: number;
      levels: Array<{ price: number; bid?: number; ask?: number; volume?: number }>;
    }> = [{
      time: 1,
      levels: [{ price: 1, bid: undefined, ask: 2, volume: 3 }],
    }];
    const footprintLoader = vi.fn(async () => footprintSnapshot);
    const footprintGateway = makeGateway({
      loadSeries: async () => bars,
      loadFootprint: footprintLoader,
    });
    await footprintGateway.fetchFootprint({ symbol: "SPY", timeframe: "1m", range: { from: 1 } });
    const firstFootprintRevision = footprintGateway.revision;
    footprintSnapshot = [{
      time: 1,
      levels: [{ price: 1, bid: 0, ask: 2, volume: 3 }],
    }];
    await footprintGateway.fetchFootprint({ symbol: "SPY", timeframe: "1m", range: { from: 1 } });
    expect(footprintGateway.revision).toBe(firstFootprintRevision + 1);
  });

  it("keeps revisions stable for identical data and bumps them on change", async () => {
    let snapshot: readonly Bar[] = [bar(1, 1.5), bar(2, 2.5)];
    const loadSeries = vi.fn(async () => snapshot);
    const gateway = makeGateway({ loadSeries });
    const request = { symbol: "SPY", timeframe: "1D" as const, range: { from: 1 } };
    await gateway.fetchSeries(request);
    const firstRevision = gateway.revision;
    await gateway.fetchSeries(request);
    expect(gateway.revision).toBe(firstRevision);

    snapshot = [bar(1, 1.5), bar(2, 9), bar(3, 9.5)];
    await gateway.fetchSeries(request);
    const changedRevision = gateway.revision;
    expect(changedRevision).toBe(firstRevision + 1);
    await gateway.fetchSeries(request);
    expect(gateway.revision).toBe(changedRevision);
  });

  it("enforces request budgets and traces errors", async () => {
    const loadSeries = vi.fn(async () => bars);
    const gateway = makeGateway({ loadSeries }, { maxRequestsPerRun: 1 });
    gateway.beginRun();
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 } });
    await expect(gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: {} })).rejects.toMatchObject({ code: "budget" });
    expect(gateway.trace).toHaveLength(2);
    expect(gateway.trace[0]?.status).toBe("ready");
    expect(gateway.trace[1]?.status).toBe("error");
    expect(gateway.trace[1]?.error).toContain("budget");
  });

  it("charges repeated uncached tail loads and does not charge a shared in-flight load", async () => {
    const loadSeries = vi.fn(async () => bars);
    const gateway = makeGateway({ loadSeries }, { maxRequestsPerRun: 2 });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 } });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 } });
    expect(loadSeries).toHaveBeenCalledTimes(2);
    await expect(gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 } }))
      .rejects.toMatchObject({ code: "budget" });

    const sharedLoader = vi.fn(() => new Promise<readonly Bar[]>((resolve) => {
      setTimeout(() => resolve(bars), 5);
    }));
    const shared = makeGateway({ loadSeries: sharedLoader }, { maxRequestsPerRun: 1 });
    const first = shared.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { from: 1 } });
    const second = shared.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { from: 1 } });
    await expect(first).resolves.toEqual(bars);
    await expect(second).resolves.toEqual(bars);
    expect(sharedLoader).toHaveBeenCalledTimes(1);
  });

  it("charges repeated uncached LTF and footprint loads to the run bar budgets", async () => {
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1.5)],
    }));
    const loadFootprint = vi.fn(async () => [{
      time: 1,
      levels: [{ price: 1.5, bid: 1, ask: 2, volume: 3 }],
    }]);
    const gateway = makeGateway({ loadSeries: async () => bars, loadLowerTimeframe, loadFootprint }, {
      maxLtfBars: 1,
      maxFootprintBars: 1,
    });
    const ltf = { symbol: "SPY", timeframe: "1m" as const, range: { from: 1 } };
    await gateway.fetchLowerTimeframe(ltf);
    await expect(gateway.fetchLowerTimeframe(ltf)).rejects.toMatchObject({ code: "budget" });

    const footprint = { symbol: "SPY", timeframe: "1m" as const, range: { from: 1 } };
    await gateway.fetchFootprint(footprint);
    await expect(gateway.fetchFootprint(footprint)).rejects.toMatchObject({ code: "budget" });
  });

  it("reserves load slots before provider work so concurrent and failed starts count", async () => {
    const loadSeries = vi.fn(async () => bars);
    const gateway = makeGateway({ loadSeries }, { maxRequestsPerRun: 1 });
    const first = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 }, runId: "run-a" });
    const second = gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { from: 1 }, runId: "run-a" });
    await expect(first).resolves.toEqual(bars);
    await expect(second).rejects.toMatchObject({ code: "budget" });
    expect(loadSeries).toHaveBeenCalledTimes(1);

    const failing = vi.fn(async () => { throw new Error("offline"); });
    const failureGateway = makeGateway({ loadSeries: failing }, { maxRequestsPerRun: 1 });
    await expect(failureGateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 }, runId: "run-f" }))
      .rejects.toMatchObject({ code: "provider" });
    await expect(failureGateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { from: 1 }, runId: "run-f" }))
      .rejects.toMatchObject({ code: "budget" });
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it("charges a run that joins another run's in-flight load", async () => {
    let release: (value: readonly Bar[]) => void = () => {};
    const loadSeries = vi.fn((request: { symbol: string }) => {
      if (request.symbol === "SPY") {
        return new Promise<readonly Bar[]>((resolve) => { release = resolve; });
      }
      return Promise.resolve(bars);
    });
    const gateway = makeGateway({ loadSeries }, { maxRequestsPerRun: 1 });
    const first = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 }, runId: "run-a" });
    await Promise.resolve();
    const joined = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 }, runId: "run-b" });
    release(bars);
    await expect(first).resolves.toEqual(bars);
    await expect(joined).resolves.toEqual(bars);
    await expect(gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { from: 1 }, runId: "run-b" }))
      .rejects.toMatchObject({ code: "budget" });
    expect(loadSeries).toHaveBeenCalledTimes(1);
  });

  it("keeps abort cancellation active when the timeout is disabled", async () => {
    const loadSeries = vi.fn(() => new Promise<readonly Bar[]>(() => {}));
    const gateway = makeGateway({ loadSeries }, { timeoutMs: 0 });
    const pending = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 } });
    await Promise.resolve();
    gateway.cancelAll("disabled-timeout cancellation");
    await expect(pending).rejects.toMatchObject({ code: "aborted" });
  });

  it("frames footprint bars and level counts in revisions", async () => {
    let snapshot: Array<{
      time: number;
      levels: Array<{ price: number; bid?: number; ask?: number; volume?: number }>;
    }> = [
      { time: 3, levels: [{ price: 5, bid: 6, ask: 7, volume: 8 }] },
      { time: 9, levels: [] },
    ];
    const loader = vi.fn(async () => snapshot);
    const gateway = makeGateway({ loadSeries: async () => bars, loadFootprint: loader });
    const request = { symbol: "SPY", timeframe: "1m" as const, range: { from: 1 } };
    await gateway.fetchFootprint(request);
    const first = gateway.revision;
    snapshot = [
      { time: 3, levels: [] },
      { time: 9, levels: [{ price: 5, bid: 6, ask: 7, volume: 8 }] },
    ];
    await gateway.fetchFootprint(request);
    expect(gateway.revision).toBe(first + 1);
  });

  it("accounts footprint bytes by level count", async () => {
    const levels = Array.from({ length: 20 }, (_, index) => ({
      price: 100 + index,
      bid: 1,
      ask: 2,
      volume: 3,
    }));
    const loader = vi.fn(async () => [{ time: 1, levels }]);
    const gateway = makeGateway({ loadSeries: async () => bars, loadFootprint: loader }, { maxBytes: 200 });
    const request = { symbol: "SPY", timeframe: "1m" as const, range: { to: 100 } };
    await gateway.fetchFootprint(request);
    await gateway.fetchFootprint(request);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("scopes load budgets to each engine run identity", async () => {
    const loadSeries = vi.fn(async () => bars);
    const gateway = makeGateway({ loadSeries }, { maxRequestsPerRun: 1 });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: {}, runId: "run-a" });
    await expect(gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: {}, runId: "run-a" }))
      .rejects.toMatchObject({ code: "budget" });
    await expect(gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: {}, runId: "run-b" }))
      .resolves.toEqual(bars);
    gateway.resetBudget("run-a");
    await expect(gateway.fetchSeries({ symbol: "IWM", timeframe: "1D", range: {}, runId: "run-a" }))
      .resolves.toEqual(bars);
  });

  it("cancels queued and in-flight requests without hanging", async () => {
    let release: (value: readonly Bar[]) => void = () => {};
    const loadSeries = vi.fn(() => new Promise<readonly Bar[]>((resolve) => {
      release = resolve;
    }));
    const gateway = new StudyDataGateway({ loadSeries }, { maxConcurrent: 1 });
    const first = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: {} });
    const second = gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: {} });
    expect(loadSeries).toHaveBeenCalledTimes(1);
    gateway.cancelAll("test cancellation");
    await expect(first).rejects.toMatchObject({ code: "aborted" });
    await expect(second).rejects.toMatchObject({ code: "aborted" });
    release(bars);
  });

  it("aborts only the caller that cancels a shared request", async () => {
    let release: (value: readonly Bar[]) => void = () => {};
    const loadSeries = vi.fn(() => new Promise<readonly Bar[]>((resolve) => {
      release = resolve;
    }));
    const gateway = makeGateway({ loadSeries });
    const controller = new AbortController();
    const cancelled = gateway.fetchSeries({
      symbol: "SPY",
      timeframe: "1D",
      range: {},
      signal: controller.signal,
    });
    await Promise.resolve();
    const survivor = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: {} });
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ code: "aborted" });
    release(bars);
    await expect(survivor).resolves.toBe(bars);
  });

  it("prefetches declared lookbacks and falls back to a cached lazy request", async () => {
    const loadSeries = vi.fn(async () => bars);
    const gateway = makeGateway({ loadSeries });
    gateway.beginRun();
    const primary = [
      { t: 1_000, o: 1, h: 1, l: 1, c: 1, v: 1 },
      { t: 2_000, o: 1, h: 1, l: 1, c: 1, v: 1 },
    ];
    const requirement = {
      key: "daily-spy",
      symbol: "SPY",
      timeframe: "1D" as const,
      lookback: 2,
    };
    const planned = planRequirement(requirement, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
      extraBars: 1,
    });
    expect(planned).not.toBeNull();
    expect(planned?.range.limit).toBeUndefined();
    expect(planned?.range).toMatchObject({ to: 3_000 });
    expect(planned?.purpose).toBe("daily-spy");
    expect(planRequirement({ ...requirement, symbol: "NVDA", timeframe: "1m" }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
    })).toBeNull();
    expect(planRequirement({ ...requirement, symbol: "NVDA", timeframe: "chart" }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
    })).toBeNull();
    expect(planRequirement({ ...requirement, symbol: "", timeframe: "1m" }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
    })).toBeNull();
    expect(planRequirement({ ...requirement, symbol: "SPY", timeframe: "chart" }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
    })).not.toBeNull();
    const chartSelector = planRequirement({
      ...requirement,
      symbol: "NVDA",
      timeframe: "chart",
      session: "extended",
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
    });
    expect(chartSelector).not.toBeNull();
    expect(chartSelector?.timeframe).toBe("1m");
    expect(chartSelector?.range.session).toBe("extended");
    expect(planRequirement({ ...requirement, symbol: "NVDA", timeframe: "1m", session: "extended" }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
    })).not.toBeNull();

    const trace = await gateway.prefetch([requirement], {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m",
      primaryBars: primary,
      extraBars: 1,
    });
    expect(loadSeries).toHaveBeenCalledTimes(1);
    expect(trace).toHaveLength(1);
    expect(trace[0]).toMatchObject({ mode: "prefetch", status: "ready", purpose: "daily-spy" });

    await gateway.fetchSeries(planned!);
    expect(loadSeries).toHaveBeenCalledTimes(1);
  });

  it("caches only bounded data proven closed and never caches open or forming bars", async () => {
    const openLoader = vi.fn(async () => [bar(1, 1.5), bar(2, 2.5)]);
    const open = makeGateway({ loadSeries: openLoader });
    await open.fetchSeries({ symbol: "SPY", timeframe: "1m", range: {} });
    await open.fetchSeries({ symbol: "SPY", timeframe: "1m", range: {} });
    expect(openLoader).toHaveBeenCalledTimes(2);

    const limitLoader = vi.fn(async () => [bar(1, 1.5), bar(2, 2.5)]);
    const limit = makeGateway({ loadSeries: limitLoader });
    await limit.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { limit: 1 } });
    await limit.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { limit: 1 } });
    expect(limitLoader).toHaveBeenCalledTimes(2);

    const formingLoader = vi.fn(async () => [bar(1, 1.5), bar(2, 2.5)]);
    const forming = makeGateway({ loadSeries: formingLoader }, { closedThrough: () => 10 });
    await forming.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { to: 10 } });
    await forming.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { to: 10 } });
    expect(formingLoader).toHaveBeenCalledTimes(2);

    const closedLoader = vi.fn(async () => [bar(1, 1.5), bar(2, 2.5)]);
    const closed = makeGateway({ loadSeries: closedLoader }, { closedThrough: () => 120_001 });
    await closed.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { to: 120_001 } });
    await closed.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { to: 120_001 } });
    expect(closedLoader).toHaveBeenCalledTimes(1);

    const unknownLoader = vi.fn(async () => [bar(1, 1.5)]);
    const unknown = makeGateway({ loadSeries: unknownLoader }, { closedThrough: () => undefined });
    await unknown.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { to: 100 } });
    await unknown.fetchSeries({ symbol: "SPY", timeframe: "1m", range: { to: 100 } });
    expect(unknownLoader).toHaveBeenCalledTimes(2);
  });

  it("does not collide provider/symbol tuples and byte-evicts across data classes", async () => {
    const collisionLoader = vi.fn(async () => bars);
    const collision = makeGateway({ loadSeries: collisionLoader });
    await collision.fetchSeries({ symbol: "S", provider: "p|x", timeframe: "1D", range: { to: 10 } });
    await collision.fetchSeries({ symbol: "x|S", provider: "p", timeframe: "1D", range: { to: 10 } });
    expect(collisionLoader).toHaveBeenCalledTimes(2);

    const seriesLoader = vi.fn(async () => bars);
    const ltfLoader = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1.5)],
    }));
    const byteBound = makeGateway({ loadSeries: seriesLoader, loadLowerTimeframe: ltfLoader }, { maxBytes: 100 });
    await byteBound.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 } });
    await byteBound.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: { to: 10 } });
    await byteBound.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 } });
    expect(seriesLoader).toHaveBeenCalledTimes(2);
  });

  it("includes calendar slack so weekday warmup reaches the prior Friday bar", () => {
    const monday = Date.UTC(2024, 0, 8);
    const planned = planRequirement({
      key: "daily-warmup",
      symbol: "SPY",
      timeframe: "1D",
      lookback: 1,
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: [{ t: monday, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      extraBars: 1,
    });
    expect(planned?.range.from).toBeLessThanOrEqual(Date.UTC(2024, 0, 5));
  });

  it("derives a one-bar primary window from the primary timeframe for latest anchoring", () => {
    const primary = [{ t: 1_000, o: 1, h: 1, l: 1, c: 1, v: 1 }];
    const planned = planRequirement({
      key: "latest-one-bar",
      symbol: "SPY",
      timeframe: "1h",
      lookback: 0,
      alignment: { historyAnchor: "latest", completedOnly: false },
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: primary,
      extraBars: 0,
    });
    expect(planned?.range.to).toBe(1_000 + 86_400_000);
    expect(planned?.range.from).toBeLessThanOrEqual(1_000);
  });

  it("prefetches chart-symbol footprint data through the typed loader", async () => {
    const loadFootprint = vi.fn(async () => [{
      time: 1_000,
      levels: [{ price: 100, bid: 1, ask: 2, volume: 3 }],
    }]);
    const gateway = makeGateway({ loadSeries: async () => bars, loadFootprint });
    const trace = await gateway.prefetch([{
      key: "primary-footprint",
      kind: "footprint",
      symbol: "NVDA",
      timeframe: "1D",
      lookback: 0,
    }], {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: [{ t: 1_000, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      extraBars: 1,
    });
    expect(loadFootprint).toHaveBeenCalledTimes(1);
    expect(trace[0]).toMatchObject({ kind: "footprint", status: "ready" });
  });

  it("covers the primary span for latest-anchor mismatched timeframes and month-end partials", () => {
    const daily = Array.from({ length: 200 }, (_, index) => ({
      t: index * 86_400_000,
      o: 1, h: 1, l: 1, c: 1, v: 1,
    }));
    const latest = planRequirement({
      key: "latest",
      symbol: "SPY",
      timeframe: "1m",
      lookback: 0,
      alignment: { historyAnchor: "latest", completedOnly: false },
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: daily,
      extraBars: 0,
    });
    expect(latest?.range.from).toBeLessThanOrEqual(daily[0]!.t);

    const monthEnd = Date.UTC(2024, 0, 31);
    const monthly = planRequirement({
      key: "month-end",
      symbol: "SPY",
      timeframe: "1M",
      lookback: 0,
      alignment: { completedOnly: false, allowPartial: true },
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: [{ t: monthEnd, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      extraBars: 0,
    });
    expect(monthly?.range.from).toBeLessThanOrEqual(Date.UTC(2024, 0, 1));
  });

  it("plans monthly secondary lookback with calendar-aware month spacing", () => {
    const monday = Date.UTC(2024, 0, 8);
    const planned = planRequirement({
      key: "monthly",
      symbol: "SPY",
      timeframe: "1M",
      lookback: 1,
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: [{ t: monday, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      extraBars: 1,
    });
    expect(planned?.range.from).toBeLessThanOrEqual(Date.UTC(2023, 11, 1));
  });

  it("accounts LTF bucket metadata in the cache byte budget", async () => {
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1)],
      buckets: [
        { primaryTime: 1, from: 1, to: 2 },
        { primaryTime: 2, from: 2, to: 3 },
      ],
    }));
    const gateway = makeGateway({ loadSeries: async () => bars, loadLowerTimeframe }, { maxBytes: 80 });
    const request = { symbol: "SPY", timeframe: "1m" as const, range: { to: 100 } };
    await gateway.fetchLowerTimeframe(request);
    await gateway.fetchLowerTimeframe(request);
    expect(loadLowerTimeframe).toHaveBeenCalledTimes(2);
  });

  it("rejects already-aborted requests before cache access or provider work", async () => {
    const loadSeries = vi.fn(async () => bars);
    const gateway = makeGateway({ loadSeries });
    const request = { symbol: "SPY", timeframe: "1D" as const, range: { to: 10 } };
    await gateway.fetchSeries(request);
    const controller = new AbortController();
    controller.abort();
    await expect(gateway.fetchSeries({ ...request, signal: controller.signal }))
      .rejects.toMatchObject({ code: "aborted" });
    expect(loadSeries).toHaveBeenCalledTimes(1);

    const missLoader = vi.fn(async () => bars);
    const missGateway = makeGateway({ loadSeries: missLoader });
    const missController = new AbortController();
    missController.abort();
    await expect(missGateway.fetchSeries({
      symbol: "SPY",
      timeframe: "1D",
      range: { to: 10 },
      signal: missController.signal,
    })).rejects.toMatchObject({ code: "aborted" });
    expect(missLoader).not.toHaveBeenCalled();
  });

  it("returns prefetch trace entries even if the shared trace is drained mid-flight", async () => {
    let release: (value: readonly Bar[]) => void = () => {};
    const loadSeries = vi.fn(() => new Promise<readonly Bar[]>((resolve) => { release = resolve; }));
    const gateway = makeGateway({ loadSeries }, { closedThrough: () => Infinity });
    const pending = gateway.prefetch([{
      key: "spy",
      symbol: "SPY",
      timeframe: "1D",
      lookback: 0,
    }], {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: [{ t: 1_000, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      extraBars: 1,
    });
    await Promise.resolve();
    gateway.drainTrace();
    release(bars);
    const trace = await pending;
    expect(trace).toHaveLength(1);
    expect(trace[0]?.status).toBe("ready");
  });

  it("gives each implicit prefetch batch its own budget and honors an explicit shared run", async () => {
    const loadSeries = vi.fn(async () => bars);
    const gateway = makeGateway({ loadSeries }, {
      maxRequestsPerRun: 1,
      closedThrough: () => undefined,
    });
    const options = {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D" as const,
      primaryBars: [{ t: 1_000, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      extraBars: 1,
    };
    const requirement = { key: "spy", symbol: "SPY", timeframe: "1D" as const, lookback: 0 };
    const first = await gateway.prefetch([requirement], options);
    const second = await gateway.prefetch([requirement], options);
    expect(first[0]?.status).toBe("ready");
    expect(second[0]?.status).toBe("ready");
    expect(loadSeries).toHaveBeenCalledTimes(2);

    const sharedOptions = { ...options, runId: "shared-prefetch" };
    const sharedFirst = await gateway.prefetch([requirement], sharedOptions);
    const sharedSecond = await gateway.prefetch([requirement], sharedOptions);
    expect(sharedFirst[0]?.status).toBe("ready");
    expect(sharedSecond[0]?.status).toBe("error");
    expect(loadSeries).toHaveBeenCalledTimes(3);
  });

  it("defines zero limits as empty and rejects negative limits for every data kind", async () => {
    const loadSeries = vi.fn(async () => bars);
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1), bar(2, 2)],
    }));
    const loadFootprint = vi.fn(async () => [{ time: 1, levels: [] }]);
    const gateway = makeGateway({ loadSeries, loadLowerTimeframe, loadFootprint });

    await expect(gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { limit: 0, to: 10 } }))
      .resolves.toEqual([]);
    await expect(gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { limit: -1, to: 10 } }))
      .rejects.toMatchObject({ code: "invalid" });
    await expect(gateway.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: { limit: 0, to: 10 } }))
      .resolves.toMatchObject({ bars: [] });
    await expect(gateway.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: { limit: -1, to: 10 } }))
      .rejects.toMatchObject({ code: "invalid" });
    await expect(gateway.fetchFootprint({ symbol: "SPY", timeframe: "1m", range: { limit: 0, to: 10 } }))
      .resolves.toEqual([]);
    await expect(gateway.fetchFootprint({ symbol: "SPY", timeframe: "1m", range: { limit: -1, to: 10 } }))
      .rejects.toMatchObject({ code: "invalid" });
    expect(loadSeries).not.toHaveBeenCalled();
    expect(loadLowerTimeframe).not.toHaveBeenCalled();
    expect(loadFootprint).not.toHaveBeenCalled();
  });

  it("distinguishes absent and empty LTF buckets in revisions", async () => {
    let buckets: Array<{ primaryTime: number; from: number; to: number }> | undefined;
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1)],
      ...(buckets !== undefined ? { buckets } : {}),
    }));
    const gateway = makeGateway({ loadSeries: async () => bars, loadLowerTimeframe });
    const request = { symbol: "SPY", timeframe: "1m" as const, range: { from: 1 } };
    await gateway.fetchLowerTimeframe(request);
    const first = gateway.revision;
    buckets = [];
    await gateway.fetchLowerTimeframe(request);
    expect(gateway.revision).toBe(first + 1);
  });

  it("includes study warmup before the primary window in prefetch planning", () => {
    const primary = [{ t: 1_000, o: 1, h: 1, l: 1, c: 1, v: 1 }];
    const planned = planRequirement({
      key: "warm",
      symbol: "SPY",
      timeframe: "1m",
      lookback: 2,
      warmup: 10,
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: primary,
      extraBars: 1,
    });
    expect(planned?.range.from).toBe(1_000 - 13 * 60_000);
    expect(planned?.range.to).toBe(1_000 + 86_400_000);
  });

  it("charges LTF and footprint cache hits to the current run", async () => {
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1.5)],
    }));
    const loadFootprint = vi.fn(async () => [{
      time: 1,
      levels: [{ price: 1.5, bid: 1, ask: 2, volume: 3 }],
    }]);
    const gateway = makeGateway({ loadSeries: async () => bars, loadLowerTimeframe, loadFootprint }, {
      maxLtfBars: 1,
      maxFootprintBars: 1,
    });
    const ltfRequest = { symbol: "SPY", timeframe: "1m" as const, range: { to: 10 } };
    await gateway.fetchLowerTimeframe(ltfRequest);
    await gateway.fetchLowerTimeframe(ltfRequest);
    await expect(gateway.fetchLowerTimeframe({ ...ltfRequest, range: { to: 20 } }))
      .rejects.toMatchObject({ code: "budget" });

    gateway.resetBudget();
    const footprintRequest = { symbol: "SPY", timeframe: "1m" as const, range: { to: 10 } };
    await gateway.fetchFootprint(footprintRequest);
    await gateway.fetchFootprint(footprintRequest);
    await expect(gateway.fetchFootprint({ ...footprintRequest, range: { to: 20 } }))
      .rejects.toMatchObject({ code: "budget" });
  });

  it("filters LTF buckets with a limited bar window and plans wide LTF history without a count cap", async () => {
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1), bar(2, 2), bar(3, 3)],
      buckets: [
        { primaryTime: 1, from: 1, to: 2 },
        { primaryTime: 2, from: 2, to: 3 },
        { primaryTime: 3, from: 3, to: 4 },
      ],
    }));
    const gateway = makeGateway({ loadSeries: async () => bars, loadLowerTimeframe });
    const value = await gateway.fetchLowerTimeframe({
      symbol: "SPY",
      timeframe: "1m",
      range: { limit: 2, to: 100 },
    });
    expect(value.bars.map((entry) => entry.t)).toEqual([2, 3]);
    expect(value.buckets?.map((bucket) => bucket.primaryTime)).toEqual([2, 3]);

    const primary = Array.from({ length: 200 }, (_, index) => ({
      t: index * 86_400_000,
      o: 1,
      h: 1,
      l: 1,
      c: 1,
      v: 1,
    }));
    const planned = planRequirement({
      key: "ltf",
      symbol: "SPY",
      timeframe: "1m",
      lookback: 10,
    }, {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: primary,
      extraBars: 1,
    });
    expect(planned?.range.limit).toBeUndefined();
    expect(planned?.range.from).toBe(-660_000);
    expect(planned?.range.to).toBe(200 * 86_400_000);
  });

  it("keeps lazy trace attribution while a prefetch is in flight", async () => {
    let release: (value: readonly Bar[]) => void = () => {};
    const loadSeries = vi.fn((request: { symbol: string }) => request.symbol === "SPY"
      ? new Promise<readonly Bar[]>((resolve) => { release = resolve; })
      : Promise.resolve(bars));
    const gateway = makeGateway({ loadSeries });
    const prefetch = gateway.prefetch([{
      key: "spy",
      symbol: "SPY",
      timeframe: "1D",
      lookback: 2,
    }], {
      primarySymbol: "NVDA",
      primaryTimeframe: "1D",
      primaryBars: [{ t: 0, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      extraBars: 1,
    });
    const lazy = gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { to: 10 } });
    await expect(lazy).resolves.toEqual(bars);
    release(bars);
    const prefetchTrace = await prefetch;
    expect(prefetchTrace.map((entry) => entry.symbol)).toEqual(["SPY"]);
    expect(gateway.trace.find((entry) => entry.symbol === "QQQ")?.mode).toBe("lazy");
    expect(gateway.trace.find((entry) => entry.symbol === "SPY")?.mode).toBe("prefetch");
  });

  it("falls back from a failed prefetch to a lazy request with identical data", async () => {
    let fail = true;
    const loadSeries = vi.fn(async () => {
      if (fail) throw new Error("prefetch offline");
      return bars;
    });
    const gateway = makeGateway({ loadSeries });
    gateway.beginRun();
    const primary = [{ t: 1_000, o: 1, h: 1, l: 1, c: 1, v: 1 }];
    const requirement = {
      key: "daily-spy",
      symbol: "SPY",
      timeframe: "1D" as const,
      lookback: 2,
    };
    const options = {
      primarySymbol: "NVDA",
      primaryTimeframe: "1m" as const,
      primaryBars: primary,
      extraBars: 1,
    };
    const prefetchTrace = await gateway.prefetch([requirement], options);
    expect(prefetchTrace[0]).toMatchObject({ mode: "prefetch", status: "error" });
    const request = planRequirement(requirement, options);
    fail = false;
    await expect(gateway.fetchSeries({ ...request!, mode: "lazy" })).resolves.toEqual(bars);
    expect(loadSeries).toHaveBeenCalledTimes(2);
    expect(gateway.trace.at(-1)).toMatchObject({ mode: "lazy", status: "ready" });
  });

  it("times out while still waiting for a concurrency slot", async () => {
    const loadSeries = vi.fn(() => new Promise<readonly Bar[]>(() => {}));
    const gateway = makeGateway({ loadSeries }, { maxConcurrent: 1, timeoutMs: 20 });
    const first = gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { from: 1 } });
    const firstCaught = first.then(() => null, (error: unknown) => error);
    const second = gateway.fetchSeries({ symbol: "QQQ", timeframe: "1D", range: { from: 1 } });
    const started = Date.now();
    await expect(second).rejects.toMatchObject({ code: "timeout" });
    expect(Date.now() - started).toBeLessThan(500);
    expect(loadSeries).toHaveBeenCalledTimes(1);
    await expect(firstCaught).resolves.toMatchObject({ code: "timeout" });
  });

  it("returns a typed timeout and leaves no unhandled request", async () => {
    const loadSeries = vi.fn(() => new Promise<readonly Bar[]>(() => {}));
    const gateway = makeGateway({ loadSeries }, { timeoutMs: 5 });
    await expect(gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: {} }))
      .rejects.toMatchObject({ code: "timeout" });
    expect(gateway.trace.at(-1)?.status).toBe("error");
  });

  it("canonicalizes keys and evicts across data classes and byte limits", async () => {
    const loadSeries = vi.fn(async () => bars);
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1.5)],
    }));
    const gateway = makeGateway({ loadSeries, loadLowerTimeframe }, { maxEntries: 1 });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 }, fields: ["close", "open"] });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 }, fields: ["open", "close"] });
    expect(loadSeries).toHaveBeenCalledTimes(1);
    await gateway.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: { to: 10 } });
    await gateway.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 }, fields: ["close", "open"] });
    expect(loadSeries).toHaveBeenCalledTimes(2);

    const byteLoader = vi.fn(async () => bars);
    const tight = makeGateway({ loadSeries: byteLoader }, { maxBytes: 1 });
    await tight.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 } });
    await tight.fetchSeries({ symbol: "SPY", timeframe: "1D", range: { to: 10 } });
    expect(byteLoader).toHaveBeenCalledTimes(2);
  });

  it("deduplicates LTF and footprint requests and enforces their budgets", async () => {
    const loadLowerTimeframe = vi.fn(async () => ({
      symbol: "SPY",
      timeframe: "1m",
      bars: [bar(1, 1.5)],
    }));
    const loadFootprint = vi.fn(async () => [{
      time: 1,
      levels: [{ price: 1.5, bid: 1, ask: 2, volume: 3 }],
    }]);
    const gateway = makeGateway({ loadSeries: async () => bars, loadLowerTimeframe, loadFootprint });
    const first = gateway.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: {} });
    const second = gateway.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: {} });
    expect(loadLowerTimeframe).toHaveBeenCalledTimes(1);
    await expect(first).resolves.toMatchObject({ symbol: "SPY" });
    await expect(second).resolves.toMatchObject({ symbol: "SPY" });

    await gateway.fetchFootprint({ symbol: "SPY", timeframe: "1m", range: { to: 10 } });
    expect(loadFootprint).toHaveBeenCalledTimes(1);
    expect(gateway.trace.some((entry) => entry.kind === "lowerTimeframe")).toBe(true);
    expect(gateway.trace.some((entry) => entry.kind === "footprint")).toBe(true);

    const ltfBudget = new StudyDataGateway({
      loadSeries: async () => bars,
      loadLowerTimeframe: async () => ({ symbol: "SPY", timeframe: "1m", bars: [bar(1, 1), bar(2, 2)] }),
    }, { maxLtfBars: 1 });
    await expect(ltfBudget.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: {} }))
      .rejects.toMatchObject({ code: "budget" });

    const footprintBudget = new StudyDataGateway({
      loadSeries: async () => bars,
      loadFootprint: async () => [
        { time: 1, levels: [] },
        { time: 2, levels: [] },
      ],
    }, { maxFootprintBars: 1 });
    await expect(footprintBudget.fetchFootprint({ symbol: "SPY", timeframe: "1m", range: {} }))
      .rejects.toMatchObject({ code: "budget" });
  });

  it("rejects missing gateways and clears revisions", async () => {
    const gateway = makeGateway({ loadSeries: async () => bars });
    await expect(gateway.fetchLowerTimeframe({ symbol: "SPY", timeframe: "1m", range: {} })).rejects.toBeInstanceOf(StudyDataError);
    const before = gateway.revision;
    gateway.clear();
    expect(gateway.revision).toBe(before + 1);
    expect(gateway.trace).toHaveLength(0);
  });
});

describe("alignSecondary", () => {
  const primary: Bar[] = [
    bar(0, 100),
    bar(60_000, 101),
    bar(120_000, 102),
    bar(180_000, 103),
  ];
  const daily: Bar[] = [
    bar(-86_400_000, 200),
    bar(0, 201),
  ];

  it("selects the last completed daily close and carries it forward", () => {
    const aligned = alignSecondary(primary, daily, {
      primaryIntervalMs: 60_000,
      secondaryIntervalMs: 86_400_000,
      policy: { merge: "asof", time: "close", completedOnly: true, gap: "forward" },
    });
    expect(aligned.map((entry) => entry.value)).toEqual([200, 200, 200, 200]);
    expect(aligned.every((entry) => entry.completed)).toBe(true);
  });

  it("returns null before a completed secondary and supports exact merge", () => {
    const aligned = alignSecondary(primary, daily, {
      primaryIntervalMs: 60_000,
      secondaryIntervalMs: 86_400_000,
      policy: { merge: "asof", time: "close", completedOnly: true, gap: "none" },
    });
    expect(aligned[0]?.value).toBe(200);
    expect(aligned[1]?.value).toBe(200);

    const exact = alignSecondary(primary, [bar(60_000, 50)], {
      primaryIntervalMs: 60_000,
      secondaryIntervalMs: 60_000,
      policy: { merge: "exact", time: "open" },
    });
    expect(exact.map((entry) => entry.value)).toEqual([null, 50, null, null]);
  });

  it("uses the forming secondary only when partial access is explicit", () => {
    const forming = [bar(0, 201)];
    const completedOnly = alignSecondary(primary, forming, {
      primaryIntervalMs: 60_000,
      secondaryIntervalMs: 86_400_000,
      policy: { merge: "asof", time: "close", completedOnly: true },
    });
    expect(completedOnly.every((entry) => entry.value === null)).toBe(true);

    const partial = alignSecondary(primary, forming, {
      primaryIntervalMs: 60_000,
      secondaryIntervalMs: 86_400_000,
      policy: { merge: "asof", time: "close", completedOnly: true, allowPartial: true },
    });
    expect(partial[0]).toMatchObject({ value: 201, completed: false });
    expect(alignmentSummary({ allowPartial: true })).toContain("partial");
  });

  it("excludes secondary bars that open before the primary bucket even when they overlap it", () => {
    const buckets = alignLowerTimeframe([bar(10, 100)], [bar(5, 50), bar(15, 150)], {
      primaryIntervalMs: 10,
      secondaryIntervalMs: 10,
      policy: { allowPartial: true, lookahead: "on" },
    });
    expect(buckets[0]?.values).toEqual([150]);
  });

  it("buckets lower-timeframe values without future sub-bars", () => {
    const hourly = [bar(0, 10), bar(3_600_000, 11), bar(7_200_000, 12), bar(10_800_000, 13)];
    const buckets = alignLowerTimeframe(primary, hourly, {
      primaryIntervalMs: 60_000,
      secondaryIntervalMs: 3_600_000,
      policy: { allowPartial: false, lookahead: "off" },
    });
    expect(buckets.map((entry) => entry.values)).toEqual([[], [], [], []]);

    const dailyBuckets = alignLowerTimeframe(
      [bar(0, 100), bar(86_400_000, 101)],
      hourly,
      { primaryIntervalMs: 86_400_000, secondaryIntervalMs: 3_600_000 },
    );
    expect(dailyBuckets[0]?.values).toEqual([10, 11, 12, 13]);
    expect(dailyBuckets[1]?.values).toEqual([]);
  });
});
