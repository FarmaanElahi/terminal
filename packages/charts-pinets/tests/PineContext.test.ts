import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { Bar, ExecutionSession } from "@terminal/charts/core";
import type { PineOutputCapture } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 10 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 102 + index,
  l: 99 + index,
  c: 101 + index,
  v: 1_000,
}));
describe("PineEngine context", () => {
  it("returns a serializable snapshot after a run", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({
        source: `//@version=6
indicator("Ctx", overlay=true)
level = close + 1
plot(close, "Close")
`,
      }),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "ctx" }, "ctx");
    let session: ExecutionSession | null = null;
    await new Promise<void>((resolve) => {
      session = executeWithOutput(engine, {
        prepared,
        market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
        bars,
        inputs: {},
        mode: "static",
        historyState: "complete",
      }, {
        onCapture: (_model: PineOutputCapture) => resolve(),
      });
    });
    const snapshot = await session!.getContext!();
    expect(snapshot).not.toBeNull();
    expect(snapshot!.language).toBe("pine");
    expect(snapshot!.barIndex).toBe(bars.length - 1);
    expect(snapshot!.plots.Close).toHaveLength(bars.length);
    expect(() => structuredClone(snapshot)).not.toThrow();
    session!.stop();
  });
});
