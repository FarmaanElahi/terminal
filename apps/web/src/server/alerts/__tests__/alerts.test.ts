import { describe, expect, it } from "vitest";
import { isCooldownExpired, istSessionDate } from "../alert-cooldown.js";
import { AlertEvaluator, combinedFormula } from "../alert-evaluator.js";
import { renderMessage } from "../alert-message.js";
import { AlertRegistry } from "../alert-registry.js";
import { AlertTriggerStore, type StorageLike } from "../alert-trigger-store.js";
import { applyPatch, buildAlert } from "../alert-validation.js";
import { ChartCandleProvider, type ChartBarsFetcher } from "../chart-candle-provider.js";
import { getBarOpenTime } from "../../chart/candle-builder.js";
import type { OHLCV } from "../../chart/providers/types.js";
import type { Alert, AlertInput, AlertLog, AlertStore, AlertType } from "../types.js";

class MemStore implements AlertStore {
  alerts = new Map<string, Alert>();
  logs: AlertLog[] = [];
  loadAlerts(_userId?: string) { return [...this.alerts.values()]; }
  saveAlert(a: Alert) { this.alerts.set(a.id, a); }
  deleteAlert(id: string, _userId?: string) { this.alerts.delete(id); }
  appendLog(l: AlertLog, _userId?: string) { this.logs.unshift(l); }
  getRecentLogs(_userId?: string, n = 100) { return this.logs.slice(0, n); }
  clearLogs(_userId?: string) { this.logs = []; }
}

class MemStorage implements StorageLike {
  private readonly data = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> { return this.data.get(key) as T | undefined; }
  async put<T>(key: string, value: T): Promise<void> { this.data.set(key, value); }
  async delete(keys: string | string[]): Promise<void> {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.data.delete(k);
  }
  async list<T>(options?: { prefix?: string }): Promise<Map<string, T>> {
    const out = new Map<string, T>();
    const prefix = options?.prefix ?? "";
    for (const [k, v] of this.data) {
      if (k.startsWith(prefix)) out.set(k, v as T);
    }
    return out;
  }
}

const NOW = Date.parse("2026-03-10T05:00:00Z");
const ctx = { id: "alt_1", userId: "u1", nowIso: new Date(NOW).toISOString() };

function mk(input: Partial<AlertInput> = {}, id = "alt_1"): Alert {
  const r = buildAlert(
    {
      target: "symbol",
      symbol: "NSE:INFY",
      alertType: "script",
      formula: 'alert(C > 100, "Price Above 100")',
      frequency: "every_time",
      ...input,
    },
    { ...ctx, id },
  );
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function harness(opts: { truth: () => Record<string, boolean | "missing">; list?: string[] }) {
  const registry = new AlertRegistry();
  const store = new MemStore();
  const triggerStorage = new MemStorage();
  const triggerStore = new AlertTriggerStore(triggerStorage);
  let t = NOW;

  const mockChartDO: ChartBarsFetcher = {
    async getBars(ticker: string, _timeframe: string): Promise<OHLCV[]> {
      const truth = opts.truth();
      const v = truth[ticker];
      if (v === "missing") return [];
      const close = v ? 123.45 : 50;
      return [
        { time: t - 86_400_000, open: 50, high: 55, low: 45, close: 50, volume: 1000 },
        { time: t, open: close, high: close + 5, low: close - 5, close, volume: 1000 },
      ];
    },
  };

  const candleProvider = new ChartCandleProvider(mockChartDO);

  const syncBarsFromTruth = () => {
    const truth = opts.truth();
    for (const [ticker, v] of Object.entries(truth)) {
      if (v === "missing") {
        candleProvider.delete(ticker, "1D");
      } else {
        const close = v ? 123.45 : 50;
        candleProvider.applyBar(ticker, "1D", {
          time: t,
          open: close,
          high: close + 5,
          low: close - 5,
          close,
          volume: 1000,
        });
      }
    }
  };

  let n = 0;
  const ev = new AlertEvaluator({
    registry,
    store,
    candleProvider,
    triggerStore,
    resolveList: async () => opts.list ?? [],
    now: () => t,
    newId: (p) => `${p}_${++n}`,
  });

  const add = (a: Alert) => {
    registry.addOrUpdate(a);
    store.saveAlert(a);
  };

  return {
    registry,
    store,
    triggerStore,
    candleProvider,
    ev: {
      async evaluate() {
        syncBarsFromTruth();
        return ev.evaluate();
      },
      async evaluateSymbol(
        symbol: string,
        tickLtp?: number,
        isBarClosed = false,
        options?: { alertType?: AlertType; timeframe?: string },
      ) {
        return ev.evaluateSymbol(symbol, tickLtp, isBarClosed, options);
      },
      clearAlert(id: string) {
        ev.clearAlert(id);
      },
      get lastPlotValueByAlert() {
        return ev.lastPlotValueByAlert;
      },
    },
    add,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("validation", () => {
  it("rejects bad symbol / formula / enums", () => {
    expect(buildAlert({ target: "symbol", symbol: "INFY", formula: "C > 1" }, ctx).ok).toBe(false);
    expect(buildAlert({ target: "symbol", symbol: "NSE:INFY", formula: "C >> ((" }, ctx).ok).toBe(false);
    expect(buildAlert({ target: "symbol", symbol: "NSE:INFY", formula: "C > 1", sound: "beep" as never }, ctx).ok).toBe(false);
    expect(buildAlert({ target: "list", formula: "C > 1" }, ctx).ok).toBe(false);
  });
  it("accepts DSL incl. new primitives and normalises symbol", () => {
    const a = mk({ symbol: "nse:infy", formula: 'alert(CROSSOVER(EMA(C, 20), EMA(C, 50)), "Cross")' });
    expect(a.symbol).toBe("NSE:INFY");
    expect(a.status).toBe("active");
  });
  it("enforces immutable alertType on patch", () => {
    const a = mk({ alertType: "script" });
    const r = applyPatch(a, { alertType: "price" }, ctx.nowIso);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toBe("alertType is immutable");
  });
  it("auto-generates formula from priceConfig and computes default name", () => {
    const a = mk({
      alertType: "price",
      priceConfig: { operator: "crossover", targetPrice: 2500 },
      formula: "",
      frequency: "every_time",
    });
    expect(a.alertType).toBe("price");
    expect(a.formula).toBe("CROSSOVER(C, 2500)");
    expect(a.name).toBe("INFY Crossing Above 2500.00");
  });
  it("patch revalidates and re-arms triggered alert on rule change", () => {
    const a: Alert = { ...mk(), status: "triggered", triggerCount: 1 };
    const r = applyPatch(a, { formula: 'alert(C > 200, "Above 200")' }, ctx.nowIso);
    expect(r.ok && r.value.status).toBe("active");
    expect(applyPatch(a, { formula: "((" }, ctx.nowIso).ok).toBe(false);
  });
  it("guards are combined according to guardOperator (all vs any)", () => {
    expect(combinedFormula({ formula: "CROSSOVER(C, 100)", guardConditions: ["V > 5"], guardOperator: "all" })).toBe(
      "(CROSSOVER(C, 100)) AND (V > 5)",
    );
    expect(
      combinedFormula({
        formula: "CROSSOVER(C, 100)",
        guardConditions: ["V > 5", "RSI(14) < 70"],
        guardOperator: "all",
      }),
    ).toBe("(CROSSOVER(C, 100)) AND ((V > 5) AND (RSI(14) < 70))");
    expect(
      combinedFormula({
        formula: "CROSSOVER(C, 100)",
        guardConditions: ["V > 5", "RSI(14) < 70"],
        guardOperator: "any",
      }),
    ).toBe("(CROSSOVER(C, 100)) AND ((V > 5) OR (RSI(14) < 70))");
  });
});

describe("cooldown", () => {
  const base = { triggerCount: 1, lastTriggeredAt: new Date(NOW - 30_000).toISOString(), lastSessionDate: "2026-03-10" };
  it("once", () => {
    expect(isCooldownExpired({ ...base, frequency: "once" }, NOW, "x")).toBe(false);
    expect(isCooldownExpired({ ...base, frequency: "once", triggerCount: 0 }, NOW, "x")).toBe(true);
  });
  it("once_per_minute", () => {
    expect(isCooldownExpired({ ...base, frequency: "once_per_minute" }, NOW, "x")).toBe(false);
    expect(isCooldownExpired({ ...base, frequency: "once_per_minute" }, NOW + 31_000, "x")).toBe(true);
  });
  it("daily frequencies re-arm on session roll", () => {
    expect(isCooldownExpired({ ...base, frequency: "end_of_day" }, NOW, "2026-03-10")).toBe(false);
    expect(isCooldownExpired({ ...base, frequency: "once_per_bar" }, NOW, "2026-03-11")).toBe(true);
  });
  it("IST session date", () => {
    expect(istSessionDate(Date.parse("2026-03-10T19:00:00Z"))).toBe("2026-03-11");
  });
});

describe("message", () => {
  it("renders vars and default", () => {
    const v = { symbol: "NSE:INFY", name: "n", close: 1500.5, value: null, timeIso: "t" };
    expect(renderMessage("{{ticker}} @ {{close}}", v)).toBe("INFY @ 1,500.5");
    expect(renderMessage(undefined, v)).toBe("INFY — n");
  });
});

describe("AlertEvaluator", () => {
  it("fires on rising edge only, with cooldown", async () => {
    let truth: Record<string, boolean> = { "NSE:INFY": false };
    const h = harness({ truth: () => truth });
    h.add(mk({ formula: 'alert(CROSSOVER(C, 100), "Above 100", freq="once_per_minute")' }));
    expect((await h.ev.evaluate()).fired).toHaveLength(0);
    truth = { "NSE:INFY": true };
    const r1 = await h.ev.evaluate();
    expect(r1.fired).toHaveLength(1);
    expect(r1.fired[0]).toMatchObject({ symbol: "NSE:INFY", price: 123.45, sound: "glass" });
    expect(h.store.logs).toHaveLength(1);
    // sustained truthy → no refire
    h.advance(120_000);
    expect((await h.ev.evaluate()).fired).toHaveLength(0);
    // drop and re-cross inside cooldown → suppressed; after cooldown → fires
    truth = { "NSE:INFY": false };
    await h.ev.evaluate();
    truth = { "NSE:INFY": true };
    h.advance(10_000);
    expect((await h.ev.evaluate()).fired).toHaveLength(1);
    expect(h.registry.get("alt_1")?.triggerCount).toBe(2);
  });

  it("fires immediately when condition already true on first evaluation", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": true }) });
    h.add(mk());
    expect((await h.ev.evaluate()).fired).toHaveLength(1);
  });

  it("'once' alerts become triggered and stop", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": false }) });
    h.add(
      mk({
        alertType: "price",
        priceConfig: { operator: "crossover", targetPrice: 100 },
        frequency: "once",
        formula: "CROSSOVER(C, 100)",
      }),
    );
    // Cold start hydration tick seeds at 50
    const rSeed = await h.ev.evaluateSymbol("NSE:INFY", 50);
    expect(rSeed.fired).toHaveLength(0);

    // Next tick crosses to 123.45 and fires
    const r = await h.ev.evaluateSymbol("NSE:INFY", 123.45);
    expect(r.fired).toHaveLength(1);
    expect(h.registry.get("alt_1")?.status).toBe("triggered");

    // Pruning check: candidate index no longer returns alt_1
    expect(h.registry.getCandidatesForSymbol("NSE:INFY")).toHaveLength(0);

    // Further tick does not fire
    const r2 = await h.ev.evaluateSymbol("NSE:INFY", 150);
    expect(r2.fired).toHaveLength(0);
  });

  it("paused alerts never fire", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": true }) });
    h.add({ ...mk(), status: "paused" });
    expect((await h.ev.evaluate()).fired).toHaveLength(0);
  });

  it("expires overdue alerts", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": true }) });
    h.add(mk({ expiresAt: new Date(NOW - 1000).toISOString() }));
    const r = await h.ev.evaluate();
    expect(r.fired).toHaveLength(0);
    expect(h.registry.get("alt_1")?.status).toBe("expired");
  });

  it("list alerts fire per symbol", async () => {
    const h = harness({
      truth: () => ({ "NSE:A": true, "NSE:B": false, "NSE:C": true }),
      list: ["NSE:A", "NSE:B", "NSE:C"],
    });
    h.add(mk({ target: "list", listId: "L1", symbol: undefined }));
    const r = await h.ev.evaluate();
    expect(r.fired.map((f) => f.symbol).sort()).toEqual(["NSE:A", "NSE:C"]);
  });

  it("session roll clears edge state so next-day open re-fires", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": true }) });
    h.add(mk({ formula: 'alert(C > 100, "Above 100", freq="once_per_day")' }));
    expect((await h.ev.evaluate()).fired).toHaveLength(1);
    h.advance(60_000);
    expect((await h.ev.evaluate()).fired).toHaveLength(0);
    h.advance(24 * 3600_000);
    expect((await h.ev.evaluate()).fired).toHaveLength(1);
  });

  it("does not auto-pause missing symbols (user retains control, zero delisting heuristics)", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": "missing" }) });
    h.add(mk());
    for (let i = 0; i < 20; i++) await h.ev.evaluate();
    expect(h.registry.get("alt_1")?.status).toBe("active");
  });

  it("evaluateSymbol fires only for candidate symbol with low latency", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": true, "NSE:TCS": true }) });
    h.add(mk({ symbol: "NSE:INFY" }, "alt_1"));
    h.add(mk({ symbol: "NSE:TCS" }, "alt_2"));
    const res = await h.ev.evaluateSymbol("NSE:INFY", 150.5);
    expect(res.fired).toHaveLength(1);
    expect(res.fired[0]?.symbol).toBe("NSE:INFY");
    expect(res.fired[0]?.price).toBe(150.5);
  });

  it("evaluateSymbol fires on simulated tick crossover", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": false }) });
    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "1D",
          alertType: "price",
          priceConfig: { operator: "crossover", targetPrice: 100 },
          formula: "CROSSOVER(C, 100)",
          frequency: "every_time",
        },
        "alt_crossover",
      ),
    );

    // Initial state below 100 (close = 50) seeds hydration guard
    const res1 = await h.ev.evaluateSymbol("NSE:INFY", 50);
    expect(res1.fired).toHaveLength(0);

    // Simulated tick crossing above 100 to 125
    const res2 = await h.ev.evaluateSymbol("NSE:INFY", 125);
    expect(res2.fired).toHaveLength(1);
    expect(res2.fired[0]?.symbol).toBe("NSE:INFY");
    expect(res2.fired[0]?.price).toBe(125);
    expect(res2.fired[0]?.name).toBe("INFY Crossing Above 100.00");
  });

  it("Plot alert numeric series crossing and once_per_bar_close lifecycle", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:INFY": false }) });
    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "1D",
          alertType: "plot",
          plotConfig: { formula: "SMA(C, 2)", operator: "crossover", targetValue: 100 },
          frequency: "once_per_bar_close",
        },
        "alt_plot",
      ),
    );

    // Seed historical bars
    h.candleProvider.setBars("NSE:INFY", "1D", [
      {
        time: barTime - 86_400_000,
        open: 80,
        high: 85,
        low: 75,
        close: 80,
        volume: 1000,
      },
      {
        time: barTime,
        open: 80,
        high: 85,
        low: 75,
        close: 80,
        volume: 1000,
      },
    ]);

    // Evaluation 1 (bar close of bar 1): cold-start seeds lastPlotValueByAlert without firing
    const r1 = await h.ev.evaluateSymbol("NSE:INFY", 80, true);
    expect(r1.fired).toHaveLength(0);

    // Evaluation 2 (intra-bar tick crosses above 100 to 130, but isBarClosed = false):
    // once_per_bar_close must NOT fire during intra-bar formation!
    const r2 = await h.ev.evaluateSymbol("NSE:INFY", 130, false);
    expect(r2.fired).toHaveLength(0);

    // Evaluation 3 (bar closed rollover: isBarClosed = true):
    // Now it evaluates at bar close and fires!
    const r3 = await h.ev.evaluateSymbol("NSE:INFY", 130, true);
    expect(r3.fired).toHaveLength(1);
    expect(r3.fired[0]?.symbol).toBe("NSE:INFY");
    expect(r3.fired[0]?.name).toBe("INFY SMA(C, 2) Crossing Above 100.00");
  });

  it("Script alert evaluates multiple alert() calls with independent cooldowns", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:INFY": false }) });
    h.candleProvider.setBars("NSE:INFY", "1D", [
      { time: barTime - 86_400_000, open: 100, high: 110, low: 90, close: 100, volume: 500 },
      { time: barTime, open: 100, high: 160, low: 90, close: 150, volume: 2000 },
    ]);

    const script = `
      alert(C > 120, "Price Spike", freq="once_per_minute")
      alert(V > 1000, "High Volume", freq="once_per_day")
    `;
    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "1D",
          alertType: "script",
          formula: script,
          frequency: "every_time",
        },
        "alt_multi",
      ),
    );

    // Initial evaluation fires both alerts
    const r1 = await h.ev.evaluateSymbol("NSE:INFY", 150);
    expect(r1.fired).toHaveLength(2);
    expect(r1.fired.map((f) => f.message).sort()).toEqual(["High Volume", "Price Spike"]);

    // Immediate second evaluation: both are within cooldown, 0 fired
    const r2 = await h.ev.evaluateSymbol("NSE:INFY", 150);
    expect(r2.fired).toHaveLength(0);

    // Advance 70s (> 60s once_per_minute cooldown, but same day):
    h.advance(70_000);
    const r3 = await h.ev.evaluateSymbol("NSE:INFY", 150);
    expect(r3.fired).toHaveLength(1);
    expect(r3.fired[0]?.message).toBe("Price Spike");
  });

  it("Script alert evaluates legacy alertcondition() calls seamlessly", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:INFY": false }) });
    h.candleProvider.setBars("NSE:INFY", "1D", [
      { time: barTime - 86_400_000, open: 100, high: 110, low: 90, close: 100, volume: 500 },
      { time: barTime, open: 100, high: 160, low: 90, close: 150, volume: 2000 },
    ]);

    const script = 'alertcondition(C > 100, "Legacy Title", "Legacy Message", freq="once_per_bar")';
    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "1D",
          alertType: "script",
          formula: script,
          frequency: "every_time",
        },
        "alt_legacy",
      ),
    );

    const r1 = await h.ev.evaluateSymbol("NSE:INFY", 150);
    expect(r1.fired).toHaveLength(1);
    expect(r1.fired[0]?.message).toBe("Legacy Message");
  });

  it("Multiple price alerts on same symbol crossing on the same tick both fire", async () => {
    const h = harness({ truth: () => ({ "NSE:RELIANCE": false }) });
    h.add(
      mk(
        {
          symbol: "NSE:RELIANCE",
          timeframe: "1D",
          alertType: "price",
          priceConfig: { operator: "crossover", targetPrice: 2500 },
          formula: "CROSSOVER(C, 2500)",
          frequency: "every_time",
        },
        "alt_price_1",
      ),
    );
    h.add(
      mk(
        {
          symbol: "NSE:RELIANCE",
          timeframe: "1D",
          alertType: "price",
          priceConfig: { operator: "crossover", targetPrice: 2520 },
          formula: "CROSSOVER(C, 2520)",
          frequency: "every_time",
        },
        "alt_price_2",
      ),
    );

    // Initial tick at 2490 seeds hydration guard for both
    const rSeed = await h.ev.evaluateSymbol("NSE:RELIANCE", 2490);
    expect(rSeed.fired).toHaveLength(0);

    // Incoming tick crosses both 2500 and 2520 to 2550
    const rCross = await h.ev.evaluateSymbol("NSE:RELIANCE", 2550);
    expect(rCross.fired).toHaveLength(2);
    expect(rCross.fired.map((f) => f.alertId).sort()).toEqual(["alt_price_1", "alt_price_2"]);

    // Subsequent tick with the SAME price (2550) must NOT fire duplicate alerts
    const rDuplicate = await h.ev.evaluateSymbol("NSE:RELIANCE", 2550);
    expect(rDuplicate.fired).toHaveLength(0);

    // Multi-channel concurrent evaluations for the same tick price must NOT duplicate
    const concurrentResults = await Promise.all([
      h.ev.evaluateSymbol("NSE:RELIANCE", 2550),
      h.ev.evaluateSymbol("NSE:RELIANCE", 2550),
      h.ev.evaluateSymbol("NSE:RELIANCE", 2550),
    ]);
    expect(concurrentResults.every((res) => res.fired.length === 0)).toBe(true);
  });

  it("Price alert with frequency='every_time' fires on crossing and re-arms when price recrosses", async () => {
    const h = harness({ truth: () => ({ "NSE:PCJEWELLER": false }) });
    h.add(
      mk(
        {
          symbol: "NSE:PCJEWELLER",
          timeframe: "1m",
          alertType: "price",
          priceConfig: { operator: "cross", targetPrice: 18.65 },
          formula: "CROSS(C, 18.65)",
          frequency: "every_time",
        },
        "alt_pcj",
      ),
    );

    // Initial tick at 19 sets initial side as above 18.65
    const rInit = await h.ev.evaluateSymbol("NSE:PCJEWELLER", 19);
    expect(rInit.fired).toHaveLength(0);

    // Crosses down to 16 -> fires 1 alert
    const r1 = await h.ev.evaluateSymbol("NSE:PCJEWELLER", 16);
    expect(r1.fired).toHaveLength(1);
    expect(r1.fired[0]?.price).toBe(16);

    // Subsequent tick with same or continuing price does NOT fire duplicate (single addition!)
    const rSame = await h.ev.evaluateSymbol("NSE:PCJEWELLER", 16);
    expect(rSame.fired).toHaveLength(0);

    // Price moves back above 18.65 to 19 (crosses above) -> fires again!
    const rCrossUp = await h.ev.evaluateSymbol("NSE:PCJEWELLER", 19);
    expect(rCrossUp.fired).toHaveLength(1);
    expect(rCrossUp.fired[0]?.price).toBe(19);

    // Recrosses back down to 16 -> fires again
    const rCrossBack = await h.ev.evaluateSymbol("NSE:PCJEWELLER", 16);
    expect(rCrossBack.fired).toHaveLength(1);
  });

  it("Coexisting Price Alert and Script Alert on same symbol: price tick fires ONLY the price alert", async () => {
    const h = harness({ truth: () => ({ "NSE:PCJEWELLER": false }) });
    h.add(
      mk(
        {
          symbol: "NSE:PCJEWELLER",
          timeframe: "1m",
          alertType: "price",
          priceConfig: { operator: "crossover", targetPrice: 19.07 },
          formula: "CROSSOVER(C, 19.07)",
          frequency: "once",
        },
        "alt_price_pcj",
      ),
    );
    h.add(
      mk(
        {
          symbol: "NSE:PCJEWELLER",
          timeframe: "1D",
          alertType: "script",
          formula: 'buy = C > 10\nalert(buy, "Script Condition Met", freq="once_per_bar")',
          frequency: "every_time",
        },
        "alt_script_pcj",
      ),
    );

    // Price tick at 28 should evaluate ONLY price alerts when alertType: "price" is passed
    const rPrice = await h.ev.evaluateSymbol("NSE:PCJEWELLER", 28, false, { alertType: "price" });
    expect(rPrice.fired).toHaveLength(1);
    expect(rPrice.fired[0]?.alertId).toBe("alt_price_pcj");
    expect(rPrice.fired[0]?.alertType).toBe("price");

    // Subsequent tick does not re-fire triggered price alert
    const rDup = await h.ev.evaluateSymbol("NSE:PCJEWELLER", 28, false, { alertType: "price" });
    expect(rDup.fired).toHaveLength(0);

    // Channels registered: Price alert on :T, Script alert on :1D
    const channels = h.registry.getMonitoredChannels();
    expect(channels.has("NSE:PCJEWELLER:T")).toBe(false); // price alert is already triggered (inactive)
  });

  it("getMonitoredChannels registers :T for price alerts and :timeframe for script alerts", () => {
    const h = harness({ truth: () => ({}) });
    h.add(
      mk(
        {
          symbol: "NSE:RELIANCE",
          alertType: "price",
          priceConfig: { operator: "crossover", targetPrice: 2800 },
          formula: "CROSSOVER(C, 2800)",
        },
        "alt_p1",
      ),
    );
    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "5m",
          alertType: "script",
          formula: 'alert(C > 1500, "INFY breakout")',
        },
        "alt_s1",
      ),
    );

    const channels = h.registry.getMonitoredChannels();
    expect(channels.has("NSE:RELIANCE:T")).toBe(true);
    expect(channels.has("NSE:INFY:5m")).toBe(true);
    expect(channels.has("NSE:RELIANCE:1m")).toBe(false);
  });

  it("Script alert evaluates and fires on alive forming candle (isBarClosed = false)", async () => {
    const barTime = getBarOpenTime(NOW, "5m");
    const h = harness({ truth: () => ({ "NSE:INFY": false }) });
    h.candleProvider.setBars("NSE:INFY", "5m", [
      { time: barTime - 300_000, open: 1480, high: 1490, low: 1475, close: 1485, volume: 1000 },
      { time: barTime, open: 1485, high: 1510, low: 1480, close: 1495, volume: 2000 },
    ]);

    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "5m",
          alertType: "script",
          formula: 'alert(C > 1500, "Alive Candle Cross", freq="once_per_bar")',
          frequency: "every_time",
        },
        "alt_alive_test",
      ),
    );

    // Intrabar tick pushing alive candle close to 1505 (isBarClosed = false)
    const rAlive = await h.ev.evaluateSymbol("NSE:INFY", 1505, false, { timeframe: "5m" });
    expect(rAlive.fired).toHaveLength(1);
    expect(rAlive.fired[0]?.message).toBe("Alive Candle Cross");

    // Second tick on same bar does NOT re-fire (cooldown on same bar)
    const rAlive2 = await h.ev.evaluateSymbol("NSE:INFY", 1510, false, { timeframe: "5m" });
    expect(rAlive2.fired).toHaveLength(0);
  });

  it("Script alert with freq='once' sub-condition stops only that sub-condition while keeping script alert active", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:TCS": false }) });
    h.candleProvider.setBars("NSE:TCS", "1D", [
      { time: barTime - 86_400_000, open: 3000, high: 3100, low: 2900, close: 3000, volume: 500 },
      { time: barTime, open: 3000, high: 3600, low: 2900, close: 3500, volume: 2000 },
    ]);

    const script = `
      alert(C > 3200, "One-Time Spike", freq="once")
      alert(V > 1000, "Volume Alert", freq="once_per_minute")
    `;
    h.add(
      mk(
        {
          symbol: "NSE:TCS",
          timeframe: "1D",
          alertType: "script",
          formula: script,
          frequency: "every_time",
        },
        "alt_script_mixed",
      ),
    );

    // First evaluation: both fire
    const r1 = await h.ev.evaluateSymbol("NSE:TCS", 3500);
    expect(r1.fired).toHaveLength(2);
    expect(r1.fired.map((f) => f.message).sort()).toEqual(["One-Time Spike", "Volume Alert"]);
    // Script alert overall status MUST remain active
    expect(h.registry.get("alt_script_mixed")?.status).toBe("active");

    // Advance 70s (> 60s for Volume Alert): One-Time Spike must NOT fire again, Volume Alert MUST fire
    h.advance(70_000);
    const r2 = await h.ev.evaluateSymbol("NSE:TCS", 3500);
    expect(r2.fired).toHaveLength(1);
    expect(r2.fired[0]?.message).toBe("Volume Alert");
    expect(h.registry.get("alt_script_mixed")?.status).toBe("active");
  });

  it("Script alert accumulates triggerCount monotonically for multiple events in same bar", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:INFY": false }) });
    h.candleProvider.setBars("NSE:INFY", "1D", [
      { time: barTime - 86_400_000, open: 100, high: 110, low: 90, close: 100, volume: 500 },
      { time: barTime, open: 100, high: 160, low: 90, close: 150, volume: 2000 },
    ]);

    const script = `
      alert(C > 120, "Condition 1")
      alert(V > 1000, "Condition 2")
      alert(H > 150, "Condition 3")
    `;
    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "1D",
          alertType: "script",
          formula: script,
          frequency: "every_time",
        },
        "alt_mono_count",
      ),
    );

    const r = await h.ev.evaluateSymbol("NSE:INFY", 150);
    expect(r.fired).toHaveLength(3);
    expect(h.registry.get("alt_mono_count")?.triggerCount).toBe(3);
  });

  it("Plot alert once_per_bar_close short-circuits intra-bar ticks without evaluating AST", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:WIPRO": false }) });
    h.add(
      mk(
        {
          symbol: "NSE:WIPRO",
          timeframe: "1D",
          alertType: "plot",
          plotConfig: { formula: "RSI(14)", operator: "crossover", targetValue: 70 },
          frequency: "once_per_bar_close",
        },
        "alt_plot_bc",
      ),
    );

    // Intra-bar tick evaluation with isBarClosed = false must return immediately
    const rIntra = await h.ev.evaluateSymbol("NSE:WIPRO", 450, false);
    expect(rIntra.fired).toHaveLength(0);
    // lastPlotValueByAlert should not even have an entry because it short-circuits at entry
    expect(h.ev.lastPlotValueByAlert.has("alt_plot_bc|NSE:WIPRO")).toBe(false);

    // Seed bars
    const bars = Array.from({ length: 20 }, (_, i) => ({
      time: barTime - (20 - i) * 86_400_000,
      open: 400 + i * 2,
      high: 405 + i * 2,
      low: 395 + i * 2,
      close: 402 + i * 2,
      volume: 1000,
    }));
    h.candleProvider.setBars("NSE:WIPRO", "1D", bars);

    // Cold-start seed on bar close rollover
    const rSeed = await h.ev.evaluateSymbol("NSE:WIPRO", 442, true);
    expect(rSeed.fired).toHaveLength(0);
    expect(h.ev.lastPlotValueByAlert.has("alt_plot_bc|NSE:WIPRO")).toBe(true);

    // Clear alert cache
    h.ev.clearAlert("alt_plot_bc");
    expect(h.ev.lastPlotValueByAlert.has("alt_plot_bc|NSE:WIPRO")).toBe(false);
  });

  it("Script alert handles multiple alertcondition() calls correctly", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:SBIN": false }) });
    h.candleProvider.setBars("NSE:SBIN", "1D", [
      { time: barTime - 86_400_000, open: 500, high: 520, low: 490, close: 500, volume: 1000 },
      { time: barTime, open: 500, high: 580, low: 490, close: 570, volume: 5000 },
    ]);

    const script = `
      alertcondition(C > 550, "Bull Breakout", "Price broke 550", freq="once_per_bar")
      alertcondition(V > 4000, "Volume Surge", "Heavy volume detected", freq="once_per_bar")
    `;
    h.add(
      mk(
        {
          symbol: "NSE:SBIN",
          timeframe: "1D",
          alertType: "script",
          formula: script,
          frequency: "every_time",
        },
        "alt_multi_cond",
      ),
    );

    const r = await h.ev.evaluateSymbol("NSE:SBIN", 570);
    expect(r.fired).toHaveLength(2);
    expect(r.fired.map((f) => f.message).sort()).toEqual(["Heavy volume detected", "Price broke 550"]);
  });

  it("Script alert handles script without alertcondition() via return expression", async () => {
    const barTime = getBarOpenTime(NOW, "1D");
    const h = harness({ truth: () => ({ "NSE:HDFC": false }) });
    h.candleProvider.setBars("NSE:HDFC", "1D", [
      { time: barTime - 86_400_000, open: 1500, high: 1550, low: 1480, close: 1500, volume: 1000 },
      { time: barTime, open: 1500, high: 1650, low: 1480, close: 1600, volume: 3000 },
    ]);

    // Script alert containing alert() call
    const script = 'alert(C > 1550, "HDFC Breakout")';
    h.add(
      mk(
        {
          symbol: "NSE:HDFC",
          timeframe: "1D",
          alertType: "script",
          formula: script,
          frequency: "every_time",
        },
        "alt_alert_call",
      ),
    );

    const r = await h.ev.evaluateSymbol("NSE:HDFC", 1600);
    expect(r.fired).toHaveLength(1);
    expect(r.fired[0]?.symbol).toBe("NSE:HDFC");
    expect(r.fired[0]?.price).toBe(1600);
    expect(r.fired[0]?.message).toBe("HDFC Breakout");
  });

  describe("combinedFormula", () => {
    it("safely injects guards into alertcondition with nested commas in condition", () => {
      const formula = 'alertcondition(CROSSOVER(C, 100), "Price Crossed Above 100", "Crossed at {{close}}", freq="once_per_bar")';
      const combined = combinedFormula({
        formula,
        guardConditions: ["RSI(14) > 50", "V > 1000"],
        guardOperator: "all",
      });

      expect(combined).toBe(
        'alertcondition((CROSSOVER(C, 100)) AND ((RSI(14) > 50) AND (V > 1000)), "Price Crossed Above 100", "Crossed at {{close}}", freq="once_per_bar")',
      );
    });

    it("injects guards into alertcondition in a multi-line script", () => {
      const formula = `fast = EMA(C, 9)\nslow = EMA(C, 21)\nalertcondition(CROSSOVER(fast, slow), "EMA Cross", "Bullish")`;
      const combined = combinedFormula({
        formula,
        guardConditions: ["V > 5000"],
        guardOperator: "all",
      });

      expect(combined).toBe(
        `fast = EMA(C, 9)\nslow = EMA(C, 21)\nalertcondition((CROSSOVER(fast, slow)) AND (V > 5000), "EMA Cross", "Bullish")`,
      );
    });

    it("wraps final return expression on multi-line scripts without alertcondition", () => {
      const formula = `fast = EMA(C, 9)\nslow = EMA(C, 21)\nCROSSOVER(fast, slow)`;
      const combined = combinedFormula({
        formula,
        guardConditions: ["V > 5000"],
        guardOperator: "all",
      });

      expect(combined).toBe(
        `fast = EMA(C, 9)\nslow = EMA(C, 21)\n(CROSSOVER(fast, slow)) AND (V > 5000)`,
      );
    });

    it("supports guardOperator 'any' (OR)", () => {
      const formula = "C > 100";
      const combined = combinedFormula({
        formula,
        guardConditions: ["RSI(14) < 30", "MOM(10) > 0"],
        guardOperator: "any",
      });

      expect(combined).toBe("(C > 100) AND ((RSI(14) < 30) OR (MOM(10) > 0))");
    });
  });
});
