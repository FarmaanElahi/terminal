import { describe, expect, it, vi } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import { PineWorkerEngine } from "../src/PineWorkerEngine.js";
import { installPineWorker } from "../src/worker/index.js";
import type { PineWorkerIn, PineWorkerOut, PineWorkerLike } from "../src/worker/protocol.js";
import { installFakeDom } from "../../charts/tests/helpers/fake-dom.js";
import type { Bar } from "@terminal/charts/core";
import type { PineOutputCapture, TestHandlers } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const HELPERS = `//@version=6
library("Helpers")
export enum Mode
    fast = "Fast"
    slow = "Slow"
export double(float x) => x * 2
`;
const SCRIPT = `//@version=6
indicator("Uses helpers", overlay = true)
import acme/Helpers/1 as h
h.Mode mode = input.enum(h.Mode.fast, "Mode")
plot(h.double(close), "doubled")
`;
const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 102 + index,
  l: 98 + index,
  c: 100 + index,
  v: 1_000,
}));
const resolver = (path: string) => path === "acme/Helpers/1" ? HELPERS : null;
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
const run = (engine: PineEngine | PineWorkerEngine, prepared: Awaited<ReturnType<PineEngine["prepare"]>>) =>
  new Promise<PineOutputCapture>((resolve, reject) => {
    executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars,
      inputs: { mode: "Fast" },
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: resolve,
      onError: reject,
    });
  });
describe("Pine library imports", () => {
  it("resolves transitive library source before preparing inputs", async () => {
    const engine = new PineEngine({ sourceResolver: async () => ({ source: SCRIPT }), importResolver: resolver });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "library-script" }, "library-script");
    const mode = prepared.inputs.find((input) => input.title === "Mode");
    expect(mode?.options).toEqual(["Fast", "Slow"]);
    const model = await run(engine, prepared);
    const plotId = model.study.plots.find((plot) => plot.title === "doubled")?.id;
    expect(plotId).toBeDefined();
    expect(model.series[plotId!]?.values.at(-1)).toBe(238);
  });
  it("fails preparation with the missing import path", async () => {
    const engine = new PineEngine({ sourceResolver: async () => ({ source: SCRIPT }), importResolver: () => null });
    await expect(engine.prepare({ engine: "pine", scriptId: "missing-library" }, "missing-library"))
      .rejects.toThrow("acme/Helpers/1");
  });
  it("keeps imported enum overrides working in a live session", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({ source: SCRIPT }),
      importResolver: resolver,
      streamIntervalMs: 20,
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "live-library" }, "live-library");
    let model: PineOutputCapture | null = null;
    const session = executeWithOutput(engine, {
      prepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
      bars,
      getBars: () => bars,
      inputs: { mode: "Fast" },
      mode: "live",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
    });
    await vi.waitFor(() => {
      const plotId = model?.study.plots.find((plot) => plot.title === "doubled")?.id;
      expect(plotId ? model?.series[plotId]?.values.at(-1) : null).toBe(238);
    }, { timeout: 5_000, interval: 25 });
    session.stop();
  });
  it("round-trips library requests through the worker boundary", async () => {
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source: SCRIPT }),
      importResolver: resolver,
      createWorker: () => new LocalWorker(),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "worker-library" }, "worker-library");
    const model = await run(engine, prepared);
    const plotId = model.study.plots.find((plot) => plot.title === "doubled")?.id;
    expect(plotId).toBeDefined();
    expect(model.series[plotId!]?.values.at(-1)).toBe(238);
  });
});
