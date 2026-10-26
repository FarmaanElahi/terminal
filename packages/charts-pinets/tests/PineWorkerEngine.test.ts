import { describe, expect, it, vi } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import { PineWorkerEngine } from "../src/PineWorkerEngine.js";
import { installPineWorker } from "../src/worker/index.js";
import type { PineWorkerIn, PineWorkerOut, PineWorkerLike } from "../src/worker/protocol.js";
import { installFakeDom } from "../../charts/tests/helpers/fake-dom.js";
import type { Bar } from "@terminal/charts/core";
import type { EngineContextSnapshot } from "@terminal/charts/core";
import type { PineOutputCapture } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 30 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100 + index,
  v: 1_000 + index,
}));
const source = `//@version=6
indicator("Pine SMA", overlay=true)
len = input.int(5, "Length")
plot(ta.sma(close, len), "SMA")
`;
class LocalWorker implements PineWorkerLike {
  private mainListener: ((event: { data: PineWorkerOut }) => void) | null = null;
  private workerListener: ((event: { data: PineWorkerIn }) => void) | null = null;
  constructor() {
    installPineWorker({
      postMessage: (message) => queueMicrotask(() => this.mainListener?.({ data: message })),
      addEventListener: (_type, listener) => {
        this.workerListener = listener;
      },
    });
  }
  postMessage(message: unknown): void {
    queueMicrotask(() => this.workerListener?.({ data: message as PineWorkerIn }));
  }
  addEventListener(_type: "message", listener: (event: { data: PineWorkerOut }) => void): void {
    this.mainListener = listener;
  }
}
installFakeDom();
describe("PineWorkerEngine", () => {
  it("produces the same model as the in-process engine", async () => {
    const inProcess = new PineEngine({
      sourceResolver: async () => ({ source, revision: "1" }),
    });
    const inProcessPrepared = await inProcess.prepare({ engine: "pine", scriptId: "parity" }, "parity-in-process");
    const worker = new PineWorkerEngine({
      sourceResolver: async () => ({ source, revision: "1" }),
      createWorker: () => new LocalWorker(),
    });
    const workerPrepared = await worker.prepare({ engine: "pine", scriptId: "parity" }, "parity-worker");
    const run = (engine: PineEngine | PineWorkerEngine, prepared: Awaited<ReturnType<PineEngine["prepare"]>>) =>
      new Promise<PineOutputCapture>((resolve, reject) => {
        const session = executeWithOutput(engine, {
          prepared,
          market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
          bars,
          inputs: { len: 5 },
          mode: "static",
          historyState: "complete",
        }, {
          onCapture: resolve,
          onError: reject,
        });
        void session;
      });
    const [inProcessModel, workerModel] = await Promise.all([
      run(inProcess, inProcessPrepared),
      run(worker, workerPrepared),
    ]);
    expect(workerModel.study.plots.map((plot) => [plot.id, plot.title])).toEqual(
      inProcessModel.study.plots.map((plot) => [plot.id, plot.title]),
    );
    expect(workerModel.series).toEqual(inProcessModel.series);
  });
  it("prepares and executes through the worker protocol", async () => {
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source, revision: "1" }),
      createWorker: () => new LocalWorker(),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "pine-sma" }, "worker");
    let model: PineOutputCapture | null = null;
    let error: Error | null = null;
    const session = executeWithOutput(engine, {
      prepared,
      market: {
        symbol: "NVDA",
        timeframe: "1D",
        symbolInfo: {
          symbol: "NVDA",
          name: "NVIDIA",
          exchange: "NASDAQ",
          currency: "USD",
          type: "equity",
        },
      },
      bars,
      inputs: { len: 5 },
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: (next) => {
        model = next;
      },
      onError: (next) => {
        error = next;
      },
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    if (error) throw error;
    expect(model).not.toBeNull();
    const plotId = model!.study.plots.find((plot) => plot.title === "SMA")?.id ?? model!.study.plots[0]!.id;
    expect(model!.series[plotId]?.values).toHaveLength(bars.length);
    expect(model!.series[plotId]?.values.at(-1)).toBeCloseTo(127, 6);
    const snapshot = await session.getContext!();
    expect(snapshot?.barIndex).toBe(bars.length - 1);
    const nextBars = [...bars, { t: Date.UTC(2024, 1, 1), o: 130, h: 131, l: 129, c: 130, v: 1_000 }];
    const nextSession = executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars: nextBars,
      inputs: { len: 5 },
      mode: "static",
      historyState: "complete",
    }, { onCapture: () => undefined });
    nextSession.stop();
  });
  it("streams a live session inside the worker", async () => {
    const liveBars = [...bars];
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source, revision: "1" }),
      createWorker: () => new LocalWorker(),
      streamIntervalMs: 20,
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "worker-live" }, "worker-live");
    let model: PineOutputCapture | null = null;
    const session = executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars: liveBars,
      getBars: () => liveBars,
      inputs: { len: 5 },
      mode: "live",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
    });
    await vi.waitFor(() => {
      expect(model).not.toBeNull();
    }, { timeout: 5_000, interval: 25 });
    const plotId = model!.study.plots.find((plot) => plot.title === "SMA")?.id ?? model!.study.plots[0]!.id;
    expect(model!.series[plotId]?.values.at(-1)).toBeCloseTo(127, 6);
    const last = liveBars.at(-1)!;
    liveBars[liveBars.length - 1] = { ...last, c: last.c + 9 };
    session.notifyBars();
    await vi.waitFor(() => {
      const values = model?.series[plotId]?.values;
      expect(values?.at(-1)).toBeCloseTo(128.8, 6);
    }, { timeout: 5_000, interval: 25 });
    session.stop();
  });
  it("refreshes request.security inside a live worker session", async () => {
    const securitySource = `//@version=6
indicator("Security live", overlay=true)
other = request.security("SPY", "1D", close)
plot(other, "SPY")
`;
    const liveBars = [...bars];
    let spyBars = bars.map((bar) => ({ ...bar, c: bar.c + 100 }));
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source: securitySource }),
      createWorker: () => new LocalWorker(),
      streamIntervalMs: 20,
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "worker-security-live" }, "worker-security-live");
    let model: PineOutputCapture | null = null;
    const session = executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars: liveBars,
      getBars: () => liveBars,
      fetchSeries: async () => spyBars,
      inputs: {},
      mode: "live",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
    });
    const plotValue = () => {
      const plotId = model?.study.plots.find((plot) => plot.title === "SPY")?.id;
      return plotId ? model?.series[plotId]?.values.at(-1) : null;
    };
    await vi.waitFor(() => {
      expect(plotValue()).toBeCloseTo(spyBars.at(-1)!.c);
    }, { timeout: 5_000, interval: 25 });
    const firstNextTime = liveBars.at(-1)!.t + 86_400_000;
    const secondNextTime = firstNextTime + 86_400_000;
    spyBars = [...spyBars, { t: firstNextTime, o: 900, h: 1_001, l: 899, c: 900, v: 1_000 }];
    liveBars.push({ t: firstNextTime, o: 130, h: 131, l: 129, c: 130, v: 1_000 });
    session.notifyBars();
    await new Promise((resolve) => setTimeout(resolve, 150));
    spyBars = [...spyBars, { t: secondNextTime, o: 1_000, h: 1_001, l: 999, c: 1_000, v: 1_000 }];
    liveBars.push({ t: secondNextTime, o: 131, h: 132, l: 130, c: 131, v: 1_000 });
    session.notifyBars();
    await vi.waitFor(() => {
      // lookahead_off reads the last completed secondary bar.
      expect(plotValue()).toBeCloseTo(900);
    }, { timeout: 5_000, interval: 25 });
    session.stop();
  }, 20_000);
  it("round-trips request.security_lower_tf through the typed LTF gateway", async () => {
    const ltfSource = `//@version=6
indicator("LTF worker", overlay=true)
vals = request.security_lower_tf(syminfo.tickerid, "60", close)
plot(array.avg(vals), "avg")
`;
    const hourly = bars.flatMap((bar) => Array.from({ length: 4 }, (_, index) => ({
      ...bar,
      t: bar.t + index * 3_600_000,
      c: bar.c + index,
    })));
    const fetchLowerTimeframe = vi.fn(async () => ({
      symbol: "NVDA",
      timeframe: "60",
      bars: hourly,
    }));
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source: ltfSource }),
      createWorker: () => new LocalWorker(),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "ltf-worker" }, "ltf-worker");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars,
      fetchLowerTimeframe,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    });
    await vi.waitFor(() => {
      expect(model).not.toBeNull();
    }, { timeout: 5_000, interval: 25 });
    if (failure) throw failure;
    expect(fetchLowerTimeframe).toHaveBeenCalled();
  });
  it("routes worker request.footprint through ExecutionRequest.fetchFootprint", async () => {
    const footprintSource = `//@version=6
indicator("Footprint host worker")
fp = request.footprint(1)
plot(fp.total_volume, "Footprint volume")
`;
    const fetchFootprint = vi.fn(async () => bars.map((bar) => ({
      time: bar.t,
      levels: [{ price: bar.c, bid: 40, ask: 60, volume: 100 }],
    })));
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source: footprintSource }),
      createWorker: () => new LocalWorker(),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "footprint-host-worker" }, "footprint-host-worker");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars,
      fetchFootprint,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    });
    await vi.waitFor(() => {
      expect(model).not.toBeNull();
    }, { timeout: 5_000, interval: 25 });
    if (failure) throw failure;
    expect(fetchFootprint).toHaveBeenCalled();
  });
  it("round-trips request.footprint through the host footprint gateway", async () => {
    const footprintSource = `//@version=6
indicator("Footprint worker")
fp = request.footprint(1)
plot(fp.total_volume, "Footprint volume")
`;
    const footprints = vi.fn(async () => bars.map((bar) => ({
      openTime: bar.t,
      levels: [{ price: bar.c, buyVolume: 60, sellVolume: 40 }],
    })));
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source: footprintSource }),
      createWorker: () => new LocalWorker(),
      footprints,
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "footprint-worker" }, "footprint-worker");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    if (failure) throw failure;
    expect(footprints).toHaveBeenCalled();
    expect(model).not.toBeNull();
  });
  it("round-trips request.security through the host fetchSeries gateway", async () => {
    const securitySource = `//@version=6
indicator("Security", overlay=true)
other = request.security("SPY", "1D", close)
plot(other, "Other")
`;
    const spyBars = bars.map((bar) => ({ ...bar, o: bar.o + 100, h: bar.h + 100, l: bar.l + 100, c: bar.c + 100 }));
    const fetchSeries = vi.fn(async () => spyBars);
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source: securitySource }),
      createWorker: () => new LocalWorker(),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "security" }, "security");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars,
      fetchSeries,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    if (failure) throw failure;
    expect(fetchSeries).toHaveBeenCalled();
    expect(model).not.toBeNull();
  });
});
