import { describe, expect, it } from "vitest";

import { PriceScale } from "../../src/core/scale.js";
import type { ScaleSource } from "../../src/core/scale-source.js";
import type { VisibleRange } from "../../src/core/types.js";

const visible: VisibleRange = { from: 0, to: 9 };

function source(
  id: string,
  values: readonly number[],
  domain: ScaleSource["domain"] = "price",
  isVisible = true,
): ScaleSource {
  return {
    id,
    domain,
    visible: isVisible,
    rawRange: () => {
      const finite = values.filter((value) => Number.isFinite(value));
      return finite.length ? { min: Math.min(...finite), max: Math.max(...finite) } : null;
    },
    firstVisibleValue: () => values.find((value) => Number.isFinite(value)) ?? null,
  };
}

describe("PriceScale", () => {
  it("uses normal mode by default and accepts the legacy linear alias", () => {
    const scale = new PriceScale();
    expect(scale.mode).toBe("normal");
    expect(scale.format).toBe("price");
    expect(scale.domain).toBe("price");
    expect(scale.axisVisible).toBe(true);

    scale.setMode("linear");
    expect(scale.mode).toBe("normal");
  });

  it("projects normal, log, percent, and indexed100 modes", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);

    scale.setMode("normal");
    expect(scale.project(100)).toBe(100);

    scale.setMode("log");
    expect(scale.project(100)).toBeCloseTo(6.0000004342942646, 8);

    scale.setMode("percent", 100);
    expect(scale.project(100)).toBe(0);
    expect(scale.project(120)).toBe(20);

    scale.setMode("indexed100", 100);
    expect(scale.project(100)).toBe(100);
    expect(scale.project(110)).toBe(110);
  });

  it("attaches and detaches sources with domain validation", () => {
    const scale = new PriceScale();
    const main = source("main", [100, 110]);
    const other = source("other", [200, 210]);

    scale.attach(main);
    scale.attach(other);
    expect(scale.sources.map((item) => item.id)).toEqual(["main", "other"]);
    expect(scale.mainSourceId).toBe("main");

    expect(() => scale.attach(source("main", [1]))).toThrow(/already attached/);
    expect(() => scale.attach(source("volume", [1], "volume"))).toThrow(/incompatible/);

    expect(scale.detach("main")).toBe(true);
    expect(scale.mainSourceId).toBe("other");
    expect(scale.detach("missing")).toBe(false);
  });

  it("recalculates a shared source range and percent base", () => {
    const scale = new PriceScale();
    scale.attach(source("main", [100, 120]));
    scale.attach(source("compare", [200, 240]));
    scale.setMode("percent", 100);
    scale.setBounds(0, 100);

    scale.recalculate(visible);
    expect(scale.base).toBe(100);
    expect(scale.min).toBeLessThan(0);
    expect(scale.max).toBeGreaterThan(140);
  });

  it("excludes invisible sources and honors scaleSeriesOnly", () => {
    const scale = new PriceScale();
    scale.attach(source("main", [100, 110]));
    scale.attach(source("hidden", [1_000, 2_000], "price", false));
    scale.attach(source("study", [500, 600]));
    scale.setBounds(0, 100);

    scale.recalculate(visible);
    expect(scale.max).toBeGreaterThan(500);

    scale.setScaleSeriesOnly(true);
    scale.recalculate(visible);
    expect(scale.max).toBeLessThan(200);
    expect(scale.sources).toHaveLength(3);

    scale.setScaleSeriesOnly(false);
    scale.recalculate(visible);
    expect(scale.max).toBeGreaterThan(500);
  });

  it("stores manual ranges in raw units and resets to auto", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setManualRange(120, 180);

    expect(scale.manual).toBe(true);
    expect(scale.manualRange).toEqual({ min: 120, max: 180 });
    expect(scale.fromY(100)).toBeCloseTo(120, 8);
    expect(scale.fromY(0)).toBeCloseTo(180, 8);

    scale.clearManualRange();
    expect(scale.manual).toBe(false);
    expect(scale.manualRange).toBeNull();
    expect(scale.autoScale).toBe(true);

    scale.setAutoScale(false);
    expect(scale.autoScale).toBe(false);
    expect(scale.manualRange).not.toBeNull();
    scale.setAutoScale(true);
    expect(scale.autoScale).toBe(true);
    expect(scale.manualRange).toBeNull();
  });

  it("locks a projected range against recalculation", () => {
    const scale = new PriceScale();
    scale.attach(source("main", [100, 200]));
    scale.setBounds(0, 100);
    scale.recalculate(visible);
    const before = { min: scale.min, max: scale.max };

    scale.setLockScale(true);
    scale.attach(source("new", [1_000, 2_000]));
    scale.recalculate(visible);
    expect(scale.min).toBe(before.min);
    expect(scale.max).toBe(before.max);

    scale.setLockScale(false);
    scale.recalculate(visible);
    expect(scale.max).toBeGreaterThan(before.max);
  });

  it("uses hidden overlay geometry and normalization", () => {
    const scale = new PriceScale({
      overlay: { heightFraction: 0.25, normalization: "visible-max" },
      domain: "volume",
      format: "volume",
    });
    scale.setBounds(10, 400);
    scale.attach(source("volume", [0, 1_000], "volume"));

    expect(scale.axisVisible).toBe(false);
    expect(scale.top).toBe(310);
    expect(scale.height).toBe(100);

    scale.recalculate({ from: 0, to: 1 });
    expect(scale.min).toBe(0);
    expect(scale.max).toBe(1_000);
    expect(scale.toY(0)).toBeCloseTo(410, 8);
    expect(scale.toY(1_000)).toBeCloseTo(310, 8);
  });

  it("leases mode and format to multiple owners and restores once", () => {
    const scale = new PriceScale();
    scale.leaseMode("compare-1", "percent", "percent");
    expect(scale.mode).toBe("percent");
    expect(scale.format).toBe("percent");

    scale.leaseMode("compare-2", "percent", "percent");
    expect(scale.releaseMode("compare-1")).toBe(true);
    expect(scale.mode).toBe("percent");

    expect(scale.releaseMode("compare-2")).toBe(true);
    expect(scale.mode).toBe("normal");
    expect(scale.format).toBe("price");
    expect(scale.releaseMode("compare-2")).toBe(false);
  });

  it("clears a lease when the user sets a mode directly", () => {
    const scale = new PriceScale();
    scale.leaseMode("compare", "percent", "percent");
    scale.setMode("normal");
    expect(scale.mode).toBe("normal");
    expect(scale.releaseMode("compare")).toBe(false);
  });

  it("round-trips persisted scale state", () => {
    const scale = new PriceScale({
      id: "scale-1",
      side: "left",
      mode: "indexed100",
      format: "number",
      domain: "price",
      autoScale: false,
      alignLabels: false,
      manualRange: { min: 100, max: 200 },
      margins: { top: 0.05, bottom: 0.07 },
      invert: true,
    });
    const state = scale.toState();
    const restored = PriceScale.fromState(state);

    expect(restored.id).toBe("scale-1");
    expect(restored.side).toBe("left");
    expect(restored.mode).toBe("indexed100");
    expect(restored.format).toBe("number");
    expect(restored.autoScale).toBe(false);
    expect(restored.alignLabels).toBe(false);
    expect(restored.manualRange).toEqual({ min: 100, max: 200 });
    expect(restored.margins).toEqual({ top: 0.05, bottom: 0.07 });
    expect(restored.invert).toBe(true);
  });

  it("inverts the pixel mapping without changing the range", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setPriceRange(100, 200, 0);
    const normalTop = scale.toY(200);
    const normalBottom = scale.toY(100);

    scale.setInvert(true);
    expect(scale.toY(200)).toBeCloseTo(normalBottom, 8);
    expect(scale.toY(100)).toBeCloseTo(normalTop, 8);
    expect(scale.min).toBe(100);
    expect(scale.max).toBe(200);
  });

  it("formats labels independently from projection", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setPriceRange(0, 100, 0);
    scale.setFormat("percent");
    expect(scale.label(12.345)).toBe("+12.35%");

    scale.setFormat("volume");
    expect(scale.label(50)).toBe("50");
    scale.setFormat("price");
    expect(scale.label(50)).toContain("50");
  });
});
