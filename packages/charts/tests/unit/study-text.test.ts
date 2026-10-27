import { describe, expect, it } from "vitest";

import {
  fitStudyBoxFontSize,
  studyLabelTextMetrics,
  studyTableCellMetrics,
  studyTableLayout,
} from "../../src/render/study-text.js";

const measure = (text: string): number => text.length * 7;

describe("reference platform study text metrics", () => {
  it("lays out label text with reference platform's line and bubble metrics", () => {
    const metrics = studyLabelTextMetrics("AB\nC", 12, "sans-serif", measure);
    expect(metrics.lines).toEqual(["AB", "C"]);
    expect(metrics.fontSize).toBe(12);
    expect(metrics.lineSpacing).toBe(2);
    expect(metrics.lineStep).toBe(14);
    expect(metrics.textWidth).toBe(15); // max(14, 7) + 1
    expect(metrics.textHeight).toBe(28); // 2*12 + 2 + 2
    expect(metrics.stepX).toBe(8);
    expect(metrics.stepY).toBe(5);
  });

  it("uses reference platform table padding and line height", () => {
    const metrics = studyTableCellMetrics("Cell", 14, "sans-serif", 1, measure);
    expect(metrics.lines).toEqual(["Cell"]);
    expect(metrics.lineHeight).toBe(14);
    expect(metrics.padding).toBeCloseTo(14 / 3);
    expect(metrics.width).toBeCloseTo(28 + 14 / 3 * 2 + 2);
    expect(metrics.height).toBeCloseTo(14 + 14 / 3 * 2 + 2);
  });

  it("reserves row height for multiline table cells", () => {
    const layout = studyTableLayout({
      rows: 2,
      columns: 2,
      borderWidth: 1,
      cells: [
        [{ text: "A\nB", textSize: "normal", hAlign: "left", vAlign: "center" }, null],
        [{ text: "C", textSize: "small", hAlign: "left", vAlign: "center" }, null],
      ],
    });
    expect(layout.height).toBeGreaterThan(40);
    expect(layout.rowHeights[0]).toBeGreaterThan(layout.rowHeights[1]!);
    expect(layout.rowTops[1]).toBeCloseTo(layout.rowHeights[0]!);
  });

  it("auto-fits box text inside the box bounds", () => {
    const size = fitStudyBoxFontSize("long\ntext", 100, 60, "sans-serif", measure);
    expect(size).toBeGreaterThan(2);
    expect(size).toBeLessThan(40);
  });
});
