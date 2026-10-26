import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { Bar, EngineAlert } from "@terminal/charts/core";
import type { PineOutputCapture } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 8 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index), o: 100 + index, h: 102 + index, l: 99 + index, c: 101 + index, v: 1_000,
}));
describe("PineEngine alerts", () => {
  it("forwards Pine alert events", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({
        source: `//@version=6
indicator("Alerts")
plot(close, "Close")
alert("hello", alert.freq_all)
`,
      }),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "alerts" }, "alerts");
    const alerts: EngineAlert[] = [];
    let model: PineOutputCapture | null = null;
    await new Promise<void>((resolve) => {
      executeWithOutput(engine, {
        prepared,
        market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
        bars,
        inputs: {},
        mode: "static",
        historyState: "complete",
      }, {
        onCapture: (next) => { model = next; resolve(); },
        onAlert: (alert) => alerts.push(alert),
      });
    });
    expect(model).not.toBeNull();
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts[0]!.message).toBe("hello");
  });
});
