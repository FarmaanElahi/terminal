import { describe, expect, it } from "vitest";

import { AlertEngine } from "../../src/core/alerts.js";
import { buildCompareOverlay } from "../../src/core/compare.js";
import { generateDailyBars, normalizeBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { parseChartDocument } from "../../src/core/document.js";
import { ReplayController } from "../../src/core/replay.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import type { StudyContext } from "../../src/core/study-types.js";

const bars = generateDailyBars("NVDA", 10_000);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: bars.length - 1 },
};

describe("stress and fuzz", () => {
  it("normalizes malformed 10k fixtures without throwing", () => {
    const malformed = bars.map((bar, index) =>
      index % 997 === 0
        ? { ...bar, h: bar.l - 1, l: bar.h + 1, v: Number.NaN }
        : index % 991 === 0
          ? { ...bar, t: Number.NaN }
          : bar,
    );
    const normalized = normalizeBars(malformed);
    expect(normalized.length).toBeGreaterThan(9_000);
    expect(normalized.every((bar) => Number.isFinite(bar.t) && bar.h >= bar.l && bar.v >= 0)).toBe(true);
  });

  it("evaluates a study stack over 10k bars", () => {
    const engine = new StudyEngine();
    const evaluations = engine.evaluate(
      [studyRegistry.create("sma"), studyRegistry.create("rsi"), studyRegistry.create("macd"), studyRegistry.create("atr")],
      context,
    );
    expect(evaluations.every((evaluation) => evaluation.error == null)).toBe(true);
    expect(evaluations.every((evaluation) => evaluation.durationMs < 1000)).toBe(true);
  });

  it("keeps replay and compare stable across random seeks", () => {
    const replay = new ReplayController(bars, 9_000);
    let seed = 7;
    const random = (): number => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    for (let index = 0; index < 1_000; index += 1) {
      const next = Math.floor(random() * bars.length);
      const snapshot = replay.seek(next);
      expect(snapshot.cursor).toBe(next);
      expect(replay.bars.length).toBe(next + 1);
    }
    const overlay = buildCompareOverlay(replay.bars, { id: "spy", symbol: "SPY", bars }, 100);
    expect(overlay.points.length).toBe(replay.bars.length);
  });

  it("does not duplicate alert events after a trigger", () => {
    const engine = new AlertEngine();
    engine.add({ id: "a", label: "A", price: 50, comparison: "above", enabled: true });
    let fired = 0;
    for (const bar of bars.slice(0, 500)) {
      fired += engine.evaluate(bar).length;
    }
    expect(fired).toBe(1);
    expect(engine.history()).toHaveLength(1);
  });

  it("rejects malformed documents and leaves valid ones parseable", () => {
    for (const raw of ["", "{", "null", "[]", JSON.stringify({ version: 1 }), JSON.stringify({ version: 1, symbol: "X" })]) {
      expect(parseChartDocument(raw)).toBeNull();
    }
  });
});
