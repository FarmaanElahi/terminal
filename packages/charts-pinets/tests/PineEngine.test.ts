import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { ExecutionHandlers } from "@terminal/charts/core";
import { StudyEngine } from "@terminal/charts/core";
import type { Bar } from "@terminal/charts/core";
import type { PineOutputCapture, TestHandlers } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 40 }, (_, index) => ({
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
describe("PineEngine", () => {
  it("prepares input metadata and executes a Pine line study", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({ source }),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "sma" }, "pine-1");
    expect(prepared.meta.overlay).toBe(true);
    expect(prepared.inputs.some((input) => input.key === "len")).toBe(true);
    let model: PineOutputCapture | null = null;
    let error: Error | null = null;
    const handlers: TestHandlers = {
      onCapture: (next) => {
        model = next;
      },
      onError: (next) => {
        error = next;
      },
    };
    executeWithOutput(engine, {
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
      getBars: () => bars,
      inputs: { len: 5 },
      mode: "static",
      historyState: "complete",
    }, handlers);
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    if (error) throw error;
    expect(model).not.toBeNull();
    expect(model!.study.plots.length).toBeGreaterThan(0);
    const plotId = model!.study.plots[0]!.id;
    expect(model!.series[plotId]?.values.length).toBe(bars.length);
    expect(model!.series[plotId]?.values.at(-1)).toBeCloseTo(137, 6);
    const native = new StudyEngine().evaluateOne(
      { id: "native", type: "sma", inputs: { length: 5 } },
      {
        bars,
        symbol: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
        timeframe: "1D",
        session: { timezone: "UTC", open: "00:00", close: "23:59", weekdays: [1, 2, 3, 4, 5, 6, 7] },
        visible: { from: 0, to: bars.length - 1 },
      },
    );
    const nativeSeries = native.outputDraft?.series.find((item) => item.family === "value" && item.key === "sma");
    const nativeValues = nativeSeries?.family === "value" ? nativeSeries.points.map((point) => point.value) : [];
    const pineValues = model!.series[plotId]?.values ?? [];
    expect(pineValues).toHaveLength(nativeValues.length);
    for (let index = 0; index < nativeValues.length; index += 1) {
      expect(pineValues[index]).toBeCloseTo(nativeValues[index] ?? 0, 6);
    }
  });
});
