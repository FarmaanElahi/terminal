import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { Bar, ExecutionHandlers } from "@terminal/charts/core";
import type { PineOutputCapture, TestHandlers } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 12 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 103 + index,
  l: 98 + index,
  c: 101 + index,
  v: 1_000 + index,
}));
const source = `//@version=6
indicator("Text properties", overlay = true)
if barstate.islast
    label.new(bar_index, high, "Label", yloc = yloc.abovebar, style = label.style_label_up, size = size.large, textalign = text.align_left, text_formatting = text.format_bold, text_font_family = font.family_monospace)
    box.new(bar_index - 4, high, bar_index - 2, low, text = "Box", text_size = size.huge, text_halign = text.align_right, text_valign = text.align_top, text_formatting = text.format_italic)
    var table t = table.new(position.middle_center, 2, 2, border_width = 1)
    table.merge_cells(t, 0, 0, 1, 0)
    table.cell(t, 0, 0, "Cell")
    table.cell(t, 0, 1, "A")
    table.cell(t, 1, 1, "B")
`;
describe("Pine text property mapping", () => {
  it("preserves label, box, and table text semantics", async () => {
    const engine = new PineEngine({ sourceResolver: async () => ({ source }) });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "text-properties" }, "text-properties");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    const handlers: TestHandlers = {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    };
    executeWithOutput(engine, {
      prepared,
      market: {
        symbol: "NVDA",
        timeframe: "1D",
        symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
      },
      bars,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, handlers);
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
    if (failure) throw failure;
    expect(model).not.toBeNull();
    const drawings = model!.drawings ?? [];
    const label = drawings.find((drawing) => drawing.family === "label");
    expect(label).toMatchObject({
      family: "label",
      size: "large",
      yloc: "abovebar",
      textAlign: "left",
      bold: true,
      fontFamily: "monospace",
    });
    const box = drawings.find((drawing) => drawing.family === "box");
    expect(box).toMatchObject({
      family: "box",
      text: "Box",
      textSize: "huge",
      hAlign: "right",
      vAlign: "top",
    });
    const table = drawings.find((drawing) => drawing.family === "table");
    expect(table).toMatchObject({
      family: "table",
      position: "middle_center",
    });
    if (table?.family === "table") {
      expect(table.cells.flat()[0]).toMatchObject({
        text: "Cell",
        hAlign: "center",
        vAlign: "center",
      });
      expect(table.merges).toContainEqual({ startCol: 0, startRow: 0, endCol: 1, endRow: 0 });
    }
  });
});
