import { describe, expect, it } from "vitest";

import { AlertEngine } from "../../src/core/alerts.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { DEFAULT_CHART_SETTINGS, mergeChartSettings } from "../../src/core/chart-settings.js";
import { ReplayController } from "../../src/core/replay.js";
import { groupBarsBySession, isSessionOpen, parseClock, previousSessionBars, zonedParts } from "../../src/core/session.js";
import { SESSION_INFO } from "../../src/core/data.js";
import type { Bar } from "../../src/core/types.js";

const bar = (t: number, c: number): Bar => ({ t, o: c, h: c + 1, l: c - 1, c, v: 10 });

describe("replay", () => {
  const bars = [bar(1, 10), bar(2, 11), bar(3, 12), bar(4, 13), bar(5, 14)];

  it("exposes only bars up to the cursor", () => {
    const replay = new ReplayController(bars, 2);
    expect(replay.bars.map((item) => item.t)).toEqual([1, 2, 3]);
    expect(replay.current?.t).toBe(3);
    expect(replay.atEnd).toBe(false);
    replay.step(10);
    expect(replay.atEnd).toBe(true);
    expect(replay.bars).toHaveLength(5);
  });

  it("seeks by timestamp and clamps at the edges", () => {
    const replay = new ReplayController(bars);
    expect(replay.seekToTime(3).cursor).toBe(2);
    expect(replay.seekToTime(-1).cursor).toBe(0);
    expect(replay.seekToTime(999).cursor).toBe(4);
    expect(replay.seek(-10).cursor).toBe(0);
  });

  it("does not report playing at the end", () => {
    const replay = new ReplayController(bars, 2);
    expect(replay.setPlaying(true).playing).toBe(true);
    replay.seek(4);
    expect(replay.snapshot().playing).toBe(false);
    expect(replay.setSpeed(0).speed).toBe(0.1);
    expect(replay.setSpeed(100).speed).toBe(16);
  });
});

describe("alerts", () => {
  it("fires above/below and crossing conditions once", () => {
    const engine = new AlertEngine();
    engine.add({ id: "above", label: "Above", price: 12, comparison: "above", enabled: true });
    engine.add({ id: "cross", label: "Cross", price: 12, comparison: "crosses-above", enabled: true });
    expect(engine.evaluate(bar(1, 11))).toEqual([]);
    const fired = engine.evaluate(bar(2, 12));
    expect(fired.map((event) => event.alertId)).toEqual(["above", "cross"]);
    expect(engine.evaluate(bar(3, 13))).toEqual([]);
    expect(engine.history()).toHaveLength(2);
  });

  it("supports update/remove/reset and disabled alerts", () => {
    const engine = new AlertEngine();
    engine.add({ id: "a", label: "A", price: 10, comparison: "below", enabled: true });
    engine.update("a", { enabled: false });
    expect(engine.evaluate(bar(1, 9))).toEqual([]);
    engine.update("a", { enabled: true });
    expect(engine.evaluate(bar(2, 9))).toHaveLength(1);
    expect(engine.remove("a")).toBe(true);
    expect(engine.list()).toHaveLength(0);
    engine.reset();
    expect(engine.history()).toHaveLength(0);
  });
});

describe("sessions", () => {
  it("parses clocks and handles timezone/DST-safe parts", () => {
    expect(parseClock("09:30")).toBe(570);
    expect(parseClock("16:00")).toBe(960);
    const monday = Date.UTC(2024, 0, 8, 14, 30);
    expect(zonedParts(monday, "America/New_York").minuteOfDay).toBe(570);
    expect(isSessionOpen(monday, SESSION_INFO)).toBe(true);
    expect(isSessionOpen(Date.UTC(2024, 0, 8, 21, 0), SESSION_INFO)).toBe(false);
    expect(isSessionOpen(Date.UTC(2024, 0, 6, 15, 0), SESSION_INFO)).toBe(false);
  });

  it("groups bars by session and returns the previous session", () => {
    const bars = [
      bar(Date.UTC(2024, 0, 8, 15, 0), 10),
      bar(Date.UTC(2024, 0, 8, 16, 0), 11),
      bar(Date.UTC(2024, 0, 9, 15, 0), 12),
    ];
    const groups = groupBarsBySession(bars, SESSION_INFO);
    expect([...groups.keys()]).toEqual(["2024-01-08", "2024-01-09"]);
    expect(previousSessionBars(bars, 2, SESSION_INFO).map((item) => item.c)).toEqual([10, 11]);
  });
});

describe("chart documents", () => {
  it("round trips settings, studies, drawings, and compare metadata", () => {
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      studies: [{
        id: "ema-1",
        type: "ema",
        inputs: { length: 20 },
        visible: false,
        pane: "separate",
        scale: "percent",
        plots: { ema: { color: "#ff0000", width: 2, dash: "dashed" } },
      }],
      settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, {
        appearance: { candleUp: "#00ff00", gridVisible: false },
        interaction: { wheelMode: "pan" },
      }),
      drawings: {
        "NVDA|1D": [
          {
            id: "drawing-1",
            type: "trendline",
            points: [{ t: 1, price: 10 }, { t: 2, price: 12 }],
            color: null,
            width: 1.5,
          },
        ],
      },
      compare: [{ id: "spy", symbol: "SPY", normalization: "percent", color: "#fff" }],
      createdAt: 123,
    });
    const parsed = parseChartDocument(serializeChartDocument(document));
    expect(parsed).toEqual(document);
  });

  it("migrates drawing-only v0 documents and rejects invalid input", () => {
    const migrated = parseChartDocument(JSON.stringify({ version: 0, byKey: { "NVDA|1D": [] } }));
    expect(migrated?.version).toBe(1);
    expect(migrated?.symbol).toBe("NVDA");
    expect(parseChartDocument("nope")).toBeNull();
    expect(parseChartDocument(JSON.stringify({ version: 99 }))).toBeNull();
  });
});
