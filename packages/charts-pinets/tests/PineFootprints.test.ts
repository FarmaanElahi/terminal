import { describe, expect, it, vi } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { Bar } from "@terminal/charts/core";
import type { PineOutputCapture } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 8 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index), o: 100 + index, h: 102 + index, l: 99 + index, c: 101 + index, v: 1_000,
}));
describe("PineEngine footprint source", () => {
  it("prefers ExecutionRequest.fetchFootprint over a constructor fallback", async () => {
    const fallback = vi.fn(async () => []);
    const fetchFootprint = vi.fn(async () => bars.map((bar) => ({
      time: bar.t,
      levels: [{ price: bar.c, bid: 40, ask: 60, volume: 100 }],
    })));
    const engine = new PineEngine({
      sourceResolver: async () => ({
        source: `//@version=6\nindicator("Footprint")\nfp = request.footprint(1)\nplot(fp.total_volume, "Footprint volume")\n`,
      }),
      footprints: fallback,
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "footprint-gateway" }, "footprint-gateway");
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
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    if (failure) throw failure;
    expect(fetchFootprint).toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
    expect(model).not.toBeNull();
  });
  it("exposes a host footprint source to request.footprint", async () => {
    const footprints = vi.fn(async () => bars.map((bar) => ({
      openTime: bar.t,
      levels: [{ price: bar.c, buyVolume: 60, sellVolume: 40 }],
    })));
    const engine = new PineEngine({
      sourceResolver: async () => ({
        source: `//@version=6\nindicator("Footprint")\nfp = request.footprint(1)\nplot(fp.total_volume, "Footprint volume")\n`,
      }),
      footprints,
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "footprint" }, "footprint");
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
});
