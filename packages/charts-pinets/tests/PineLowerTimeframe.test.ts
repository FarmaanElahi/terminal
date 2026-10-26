import { describe, expect, it, vi } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { Bar } from "@terminal/charts/core";
import type { PineOutputCapture } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const daily: Bar[] = Array.from({ length: 3 }, (_, i) => ({ t: Date.UTC(2024,0,1+i), o: 100+i, h: 102+i, l: 98+i, c: 101+i, v: 1000 }));
const hourly: Bar[] = daily.flatMap((d, di) => Array.from({ length: 4 }, (_, i) => ({
  t: d.t + i*3_600_000, o: 100+di, h: 101+di, l: 99+di, c: 100+di + i, v: 1000+di,
})));
const source = `//@version=6
indicator("LTF", overlay=true)
vals = request.security_lower_tf(syminfo.tickerid, "60", close)
plot(array.avg(vals), "avg")
`;
describe("request.security_lower_tf", () => {
  it("computes lower-timeframe aggregates on the chart timeline", async () => {
    const engine = new PineEngine({ sourceResolver: async () => ({ source }) });
    const prepared = await engine.prepare({ engine:"pine", scriptId:"ltf" }, "ltf");
    let model: PineOutputCapture | null = null; let error: Error | null = null;
    const fetchLowerTimeframe = vi.fn(async (_symbol, timeframe) => {
      expect(timeframe).toBe("60");
      return { symbol: "NVDA", timeframe: "60", bars: hourly };
    });
    const fetchSeries = vi.fn(async () => hourly);
    executeWithOutput(engine, { prepared, market:{symbol:"NVDA",timeframe:"1D",symbolInfo:{symbol:"NVDA",name:"NVIDIA",exchange:"NASDAQ",currency:"USD",type:"equity"}}, bars:daily, fetchLowerTimeframe, fetchSeries, inputs:{}, mode:"static", historyState:"complete" }, { onCapture:(m)=>{model=m;}, onError:(e)=>{error=e;} });
    await new Promise(r=>setTimeout(r,300));
    if (error) throw error;
    expect(model).not.toBeNull();
    expect(fetchLowerTimeframe).toHaveBeenCalledTimes(1);
    expect(fetchSeries).not.toHaveBeenCalled();
    const plotId = model!.study.plots[0]!.id;
    expect(model!.series[plotId]?.values).toEqual([101.5, 102.5, 103.5]);
  });
});
