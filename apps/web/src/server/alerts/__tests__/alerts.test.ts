import { describe, expect, it } from "vitest";
import { isCooldownExpired, istSessionDate } from "../alert-cooldown.js";
import { AlertEvaluator, combinedFormula } from "../alert-evaluator.js";
import { renderMessage } from "../alert-message.js";
import { AlertRegistry } from "../alert-registry.js";
import { AlertTriggerStore, type StorageLike } from "../alert-trigger-store.js";
import { applyPatch, buildAlert } from "../alert-validation.js";
import { ChartCandleProvider, type ChartBarsFetcher } from "../chart-candle-provider.js";
import type { OHLCV } from "../../chart/providers/types.js";
import type { Alert, AlertInput, AlertLog, AlertStore } from "../types.js";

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
    { target: "symbol", symbol: "NSE:INFY", formula: "C > 100", frequency: "once_per_minute", ...input },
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
      return [{ time: t, open: close, high: close + 5, low: close - 5, close, volume: 1000 }];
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
      async evaluateSymbol(symbol: string, tickLtp?: number) {
        syncBarsFromTruth();
        return ev.evaluateSymbol(symbol, tickLtp);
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
    const a = mk({ symbol: "nse:infy", formula: "CROSSOVER(EMA(C, 20), EMA(C, 50))" });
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
    });
    expect(a.alertType).toBe("price");
    expect(a.formula).toBe("CROSSOVER(C, 2500)");
    expect(a.name).toBe("INFY Crossing Above 2500.00");
  });
  it("patch revalidates and re-arms triggered alert on rule change", () => {
    const a: Alert = { ...mk(), status: "triggered", triggerCount: 1 };
    const r = applyPatch(a, { formula: "C > 200" }, ctx.nowIso);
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
    h.add(mk());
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
    let truth: Record<string, boolean> = { "NSE:INFY": true };
    const h = harness({ truth: () => truth });
    h.add(mk({ frequency: "once" }));
    expect((await h.ev.evaluate()).fired).toHaveLength(1);
    expect(h.registry.get("alt_1")?.status).toBe("triggered");
    truth = { "NSE:INFY": false };
    await h.ev.evaluate();
    truth = { "NSE:INFY": true };
    expect((await h.ev.evaluate()).fired).toHaveLength(0);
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

  it("session roll clears edge state so next-day open re-fires (end_of_day re-armed)", async () => {
    const h = harness({ truth: () => ({ "NSE:INFY": true }) });
    h.add(mk({ frequency: "end_of_day" }));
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
    let priceState = false;
    const h = harness({ truth: () => ({ "NSE:INFY": priceState }) });
    h.add(
      mk(
        {
          symbol: "NSE:INFY",
          timeframe: "1D",
          alertType: "price",
          priceConfig: { operator: "crossover", targetPrice: 100 },
          formula: 'alertcondition(CROSSOVER(C, 100), "Price Crossed Above 100", "INFY crossed above 100", freq="once_per_bar")',
          frequency: "once_per_bar",
        },
        "alt_crossover",
      ),
    );

    // Initial state below 100 (close = 50)
    await h.ev.evaluateSymbol("NSE:INFY", 50);

    // Advance time by 1 day so a new bar forms
    h.advance(86_400_000);
    priceState = true; // next bar close is 123.45

    // Simulated tick crossing above 100 to 125
    const res = await h.ev.evaluateSymbol("NSE:INFY", 125);
    expect(res.fired).toHaveLength(1);
    expect(res.fired[0]?.symbol).toBe("NSE:INFY");
    expect(res.fired[0]?.price).toBe(125);
    expect(res.fired[0]?.name).toBe("INFY Crossing Above 100.00");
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
