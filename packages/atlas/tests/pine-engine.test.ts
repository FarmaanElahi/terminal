import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/engines/pine/PineEngine.js";
import { PineSourceLibrary } from "../src/engines/pine/PineSourceLibrary.js";
import { Atlas } from "../src/Atlas.js";
import { FakeRenderer } from "./helpers/fake-renderer.js";
import { FakeFeed } from "./helpers/fake-feed.js";
import { asElement, clearFakeDom, installFakeDom } from "./helpers/fake-dom.js";
import type { Bar } from "../src/core/types.js";
import type {
  ExecutionHandlers,
  PreparedScript,
} from "../src/core/ports/ScriptingEngine.js";
import type { NativeIndicatorOutput } from "../src/core/indicator/NativeIndicator.js";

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

function execute(
  engine: PineEngine,
  prepared: PreparedScript,
): Promise<{ output: NativeIndicatorOutput; meta: { title: string; overlay: boolean } }> {
  return new Promise((resolve, reject) => {
    const handlers: ExecutionHandlers = {
      onOutput(output, meta) {
        resolve({ output, meta });
      },
      onError(error) {
        reject(error);
      },
    };
    engine.execute(
      {
        prepared,
        market: { symbol: "NVDA", timeframe: "1D" },
        bars,
        getBars: () => bars,
        inputs: { len: 5 },
        mode: "static",
        historyState: "complete",
      },
      handlers,
    );
  });
}

describe("Atlas PineTS engine", () => {
  it("runs through the Atlas script-indicator lifecycle", async () => {
    const dom = installFakeDom();
    try {
      const library = new PineSourceLibrary().set("sma-live", source);
      const engine = new PineEngine({ sourceResolver: library.resolve, streamIntervalMs: 16 });
      const atlas = new Atlas(
        asElement(dom.document.createElement("div")),
        { symbol: "NVDA", timeframe: "1D" },
        { renderer: new FakeRenderer(), dataFeed: new FakeFeed(bars), engines: [engine] },
      );
      const output = new Promise<NativeIndicatorOutput>((resolve) => {
        atlas.on("indicator:output", ({ output: next }) => resolve(next));
      });
      await atlas.ready();
      const handle = await atlas.indicators.addScript(
        "pine",
        { engine: "pine", scriptId: "sma-live" },
        { len: 5 },
      );
      const scene = await Promise.race([
        output,
        new Promise<NativeIndicatorOutput>((_, reject) =>
          setTimeout(() => reject(new Error("Pine indicator did not emit")), 3000),
        ),
      ]);
      expect(handle.nativeType).toBe("pine");
      expect(scene.series?.length).toBe(1);
      atlas.destroy();
    } finally {
      clearFakeDom();
    }
  });

  it("prepares Pine inputs and emits an Atlas indicator scene", async () => {
    const library = new PineSourceLibrary().set("sma", source);
    const engine = new PineEngine({ sourceResolver: library.resolve });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "sma" }, "pine-1");

    expect(prepared.meta.overlay).toBe(true);
    expect(prepared.inputs.some((input) => input.key === "len")).toBe(true);

    const result = await execute(engine, prepared);
    expect(result.meta.title).toBe("Pine SMA");
    expect(result.meta.overlay).toBe(true);
    expect(result.output.series?.length).toBe(1);
    const series = result.output.series?.[0];
    expect(series?.kind).toBe("line");
    const points = series && "points" in series ? series.points : [];
    expect(points).toHaveLength(bars.length);
    expect(points.at(-1)?.value).toBeCloseTo(137, 6);
  });

  it("emits fills, price lines, and drawings from Pine output", async () => {
    const outputSource = `//@version=6
indicator("Scene", overlay=true)
a = plot(close, "Close")
b = plot(open, "Open")
fill(a, b, color.new(color.blue, 80))
hline(100, "Level")
label.new(bar_index, high, "Label")
l1 = line.new(bar_index - 1, low, bar_index, high)
l2 = line.new(bar_index - 1, high, bar_index, low)
linefill.new(l1, l2, color.new(color.blue, 70))
var table t = table.new(position.top_right, 1, 1)
table.cell(t, 0, 0, "Cell")
`;
    const library = new PineSourceLibrary().set("scene", outputSource);
    const engine = new PineEngine({ sourceResolver: library.resolve });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "scene" }, "scene");
    const result = await execute(engine, prepared);

    expect(result.output.fills?.length).toBe(1);
    expect(result.output.priceLines?.[0]?.price).toBe(100);
    expect(result.output.labels?.length).toBeGreaterThan(0);
    expect(result.output.linefills?.length).toBeGreaterThan(0);
    expect(result.output.tables?.length).toBeGreaterThan(0);
  });
});
