import { describe, expect, it } from "vitest";

import type { PreparedSeries } from "../../src/core/chart-types.js";
import { paintPriceSeries, THEMES } from "../../src/render/renderer.js";
import type { Bar } from "../../src/core/types.js";

interface RectCall {
  x: number;
  y: number;
  width: number;
  height: number;
}

function recordingContext(rects: RectCall[], hpr = 1): CanvasRenderingContext2D {
  const target: Record<string, unknown> = {};
  return new Proxy(target, {
    get(object, property) {
      if (property === "getTransform") {
        return () => ({ a: hpr, b: 0, c: 0, d: hpr, e: 0, f: 0 });
      }
      if (property === "fillRect") {
        return (x: number, y: number, width: number, height: number) => {
          rects.push({ x, y, width, height });
        };
      }
      if (typeof Reflect.get(object, property) !== "undefined") return Reflect.get(object, property);
      return () => {};
    },
    set(object, property, value) {
      object[String(property)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const bar: Bar = { t: 1, o: 100, h: 110, l: 90, c: 105, v: 10 };

function paint(
  chartType: Parameters<typeof paintPriceSeries>[0]["chartType"],
  spacing: number,
  hpr = 1,
  bars: Bar[] = [bar],
  x = 100,
): RectCall[] {
  const rects: RectCall[] = [];
  paintPriceSeries({
    ctx: recordingContext(rects, hpr),
    chartType,
    bars,
    series: { bars, studyIndexAt: () => 0 } as unknown as PreparedSeries,
    options: {},
    visible: { from: 0, to: bars.length - 1 },
    xFor: () => x,
    yFor: (price: number) => 200 - price,
    theme: THEMES.dark,
    barSpacing: spacing,
    plotRight: 500,
    paneTop: 0,
    paneBottom: 200,
  });
  return rects;
}

describe("candle pixel geometry", () => {
  it("keeps the wick centered on an odd body across subpixel phases", () => {
    for (const x of [55.3, 55.7, 55.5, 100.49, 100.51]) {
      for (const spacing of [8, 9, 10, 15, 23]) {
        const rects: RectCall[] = [];
        paintPriceSeries({
          ctx: recordingContext(rects),
          chartType: "candle",
          bars: [bar],
          series: { bars: [bar], studyIndexAt: () => 0 } as unknown as PreparedSeries,
          options: {},
          visible: { from: 0, to: 0 },
          xFor: () => x,
          yFor: (price: number) => 200 - price,
          theme: THEMES.dark,
          barSpacing: spacing,
          plotRight: 500,
          paneTop: 0,
          paneBottom: 200,
        });
        const body = rects.find((rect) => rect.width > 1);
        const wick = rects.find((rect) => rect.width === 1);
        expect(body, `body at ${x}/${spacing}`).toBeTruthy();
        expect(wick, `wick at ${x}/${spacing}`).toBeTruthy();
        expect(body!.width % 2, `odd body at ${x}/${spacing}`).toBe(1);
        expect(wick!.x + wick!.width / 2, `center at ${x}/${spacing}`).toBe(
          body!.x + body!.width / 2,
        );
      }
    }
  });

  it("uses reference platform full-slot width at spacing 6", () => {
    const body = paint("candle", 6).find((rect) => rect.width > 1);
    expect(body?.width).toBe(5);
  });

  it("paints Renko and line-break at full-slot proportions", () => {
    expect(paint("renko", 8).find((rect) => rect.width > 1)?.width).toBe(8);
    expect(paint("line-break", 8).find((rect) => rect.width > 1)?.width).toBe(7);
    expect(paint("columns", 8).find((rect) => rect.width > 1)?.width).toBe(7);
    expect(paint("high-low", 8).find((rect) => rect.height > 1)?.width).toBe(5);
  });

  it("paints OHLC/HLC bars with 30% slot width and 1.5x ticks", () => {
    const ohlc = paint("ohlc", 8);
    expect(ohlc.find((rect) => rect.width === 1 && rect.height > 5)).toBeTruthy();
    expect(ohlc.filter((rect) => rect.height === 1).length).toBe(2);
    const hlc = paint("hlc", 8);
    expect(hlc.filter((rect) => rect.height === 1).length).toBe(1);
  });

  it("keeps the bar glyph width correct at DPR 2", () => {
    const ohlc = paint("ohlc", 8, 2);
    expect(ohlc.find((rect) => rect.width === 2 && rect.height > 5)).toBeTruthy();
    expect(ohlc.filter((rect) => rect.height === 2).length).toBe(2);
  });
});
