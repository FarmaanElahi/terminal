import { describe, expect, it } from "vitest";

import { alertLineChip, alertLineChipVisible } from "../../src/core/alert-line.js";
import { PriceScale } from "../../src/core/scale.js";
import type { ChartLayout } from "../../src/core/types.js";

function layout(): ChartLayout {
  return {
    width: 900,
    height: 600,
    top: 8,
    plotLeft: 0,
    plotRight: 836,
    plotWidth: 836,
    plotBottom: 572,
    priceAxisW: 64,
    timeAxisH: 28,
    main: { top: 8, bottom: 572, height: 564 },
    studyPanes: [],
    volumeHeight: 64,
    panes: [],
    scrollExtent: 0,
    paneScrollTop: 0,
  } as ChartLayout;
}

describe("alert line chip", () => {
  it("centers a price-only chip with a trash target on the line", () => {
    const scale = new PriceScale();
    scale.setBounds(8, 564);
    scale.setPriceRange(100, 200, 0);
    const chip = alertLineChip(150, scale, layout());
    expect(chip).not.toBeNull();
    if (!chip) return;
    expect(chip.text).toBe("150.00");
    expect(chip.lineY).toBeGreaterThan(8);
    expect(chip.lineY).toBeLessThan(572);
    expect(chip.x + chip.width / 2).toBeCloseTo(418, 0);
    expect(chip.trash.x).toBeGreaterThan(chip.x);
    expect(chip.trash.x + chip.trash.width).toBeLessThanOrEqual(chip.x + chip.width);
    expect(chip.trash.y).toBeGreaterThanOrEqual(chip.y);
    expect(chip.trash.y + chip.trash.height).toBeLessThanOrEqual(chip.y + chip.height);
  });

  it("shows the chip only for a hover on the line or chip", () => {
    const scale = new PriceScale();
    scale.setBounds(8, 564);
    scale.setPriceRange(100, 200, 0);
    const chip = alertLineChip(150, scale, layout());
    if (!chip) throw new Error("expected a chip");
    expect(alertLineChipVisible(chip, null)).toBe(false);
    expect(alertLineChipVisible(chip, { x: 20, y: chip.lineY + 3 })).toBe(true);
    expect(alertLineChipVisible(chip, { x: chip.x + 4, y: chip.y + 4 })).toBe(true);
    expect(alertLineChipVisible(chip, { x: 20, y: chip.lineY + 40 })).toBe(false);
  });

  it("does not create a chip for a level outside the pane", () => {
    const scale = new PriceScale();
    scale.setBounds(8, 564);
    scale.setPriceRange(100, 200, 0);
    expect(alertLineChip(50, scale, layout())).toBeNull();
    expect(alertLineChip(Number.NaN, scale, layout())).toBeNull();
  });
});
