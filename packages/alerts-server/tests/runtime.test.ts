import { describe, expect, it } from "vitest";
import type { AlertBar, AlertCreateInput, AlertDataSource, StudyPlotResolver } from "@terminal/alerts-core";
import {
  DurableAlertProvider,
  DurableAlertRuntime,
  type AlertSchedulerPolicy,
} from "../src/index.js";
import { createReferenceDurableStore } from "../src/reference.js";

function priceAlert(overrides: Partial<AlertCreateInput> = {}): AlertCreateInput {
  return {
    name: "Server cross",
    symbol: "NVDA",
    alertType: "price",
    display: "priceLine",
    lhs: { kind: "price" },
    rhs: { kind: "constant", value: 100 },
    operator: "crossesAbove",
    trigger: "once",
    ...overrides,
  };
}

function plotAlert(overrides: Partial<AlertCreateInput> = {}): AlertCreateInput {
  return {
    name: "Server EMA",
    symbol: "NVDA",
    timeframe: "1D",
    alertType: "plot",
    display: "marker",
    lhs: {
      kind: "studyPlot",
      studyType: "ema",
      studyName: "EMA",
      plotId: "ema",
      inputs: { length: 20 },
      inputsHash: "hash-20",
    },
    rhs: { kind: "constant", value: 100 },
    operator: "crossesAbove",
    trigger: "once",
    ...overrides,
  };
}

class Feed implements AlertDataSource {
  readonly bars = new Map<string, AlertBar[]>();

  set(symbol: string, timeframe: string, bars: AlertBar[]): void {
    this.bars.set(`${symbol}|${timeframe}`, bars.map((bar) => ({ ...bar })));
  }

  append(symbol: string, timeframe: string, bar: AlertBar): void {
    const key = `${symbol}|${timeframe}`;
    this.bars.set(key, [...(this.bars.get(key) ?? []), { ...bar }]);
  }

  async load(symbol: string, timeframe: string): Promise<readonly AlertBar[]> {
    return (this.bars.get(`${symbol}|${timeframe}`) ?? []).map((bar) => ({ ...bar }));
  }
}

function bar(t: number, c: number, closed = false): AlertBar {
  return { t, o: c, h: c + 0.2, l: c - 0.2, c, v: 100, closed };
}

const immediatePolicy: AlertSchedulerPolicy = {
  nextDueAt: (_definition, now) => now,
  leaseMs: 100,
  retryAt: (now) => now,
};

describe("durable runtime scaffold", () => {
  it("claims due work, evaluates, and commits one event", async () => {
    const store = createReferenceDurableStore();
    const provider = new DurableAlertProvider({ store, now: () => 1_000 });
    const feed = new Feed();
    feed.set("NVDA", "1m", [bar(1, 99)]);
    const alert = await provider.create(priceAlert());
    let clock = 1_000;
    const runtime = new DurableAlertRuntime({
      store,
      dataSource: feed,
      workerId: "worker-a",
      now: () => clock,
      policy: immediatePolicy,
    });

    expect(await runtime.runDue()).toHaveLength(0);
    feed.append("NVDA", "1m", bar(2, 101));
    clock += 1_000;
    const events = await runtime.runDue();
    expect(events).toHaveLength(1);
    expect(events[0]?.alertId).toBe(alert.id);
    expect(await provider.history()).toHaveLength(1);

    const again = await runtime.runDue();
    expect(again).toHaveLength(0);
    expect(await provider.history()).toHaveLength(1);
  });

  it("marks plot alerts stale when the resolver hash does not match", async () => {
    const store = createReferenceDurableStore();
    const provider = new DurableAlertProvider({ store });
    const feed = new Feed();
    feed.set("NVDA", "1D", [bar(1, 99), bar(2, 100)]);
    const resolver: StudyPlotResolver = {
      resolve(request) {
        return { values: request.bars.map((item) => item.c), inputsHash: "changed" };
      },
    };
    const alert = await provider.create(plotAlert());
    const runtime = new DurableAlertRuntime({
      store,
      dataSource: feed,
      resolveStudyPlot: resolver,
      workerId: "worker-a",
      policy: immediatePolicy,
    });
    await runtime.runDue();
    const stale = await provider.get(alert.id);
    expect(stale?.stale).toBe(true);
    expect(stale?.enabled).toBe(false);
  });

  it("reclaims an expired lease without duplicating committed events", async () => {
    let clock = 1_000;
    const store = createReferenceDurableStore();
    const provider = new DurableAlertProvider({ store, now: () => clock });
    const alert = await provider.create(priceAlert());
    const first = await store.claimDue("worker-a", clock, 1, 100);
    expect(first).toHaveLength(1);
    const second = await store.claimDue("worker-b", clock + 50, 1, 100);
    expect(second).toHaveLength(0);
    const recovered = await store.claimDue("worker-b", clock + 200, 1, 100);
    expect(recovered).toHaveLength(1);
    expect(recovered[0]?.alertId).toBe(alert.id);
  });

  it("deduplicates event ids in the durable store", async () => {
    const store = createReferenceDurableStore();
    const event = {
      id: "ae_fixed",
      alertId: "alert-1",
      alertName: "r",
      symbol: "NVDA",
      alertType: "price" as const,
      display: "priceLine" as const,
      operator: "crossesAbove" as const,
      direction: "above" as const,
      time: 10,
      triggeredAt: 20,
      value: 101,
      rhs: 100,
      markerPrice: 101,
      message: "r",
      dedupeKey: "k",
    };
    expect(await store.appendEvent(event)).toBe(true);
    expect(await store.appendEvent(event)).toBe(false);
    expect(await store.history()).toHaveLength(1);
  });

  it("provider supports CRUD, re-arm, and validation", async () => {
    const store = createReferenceDurableStore();
    const provider = new DurableAlertProvider({ store });
    const alert = await provider.create(priceAlert());
    const renamed = await provider.update(alert.id, { name: "Renamed" });
    expect(renamed?.name).toBe("Renamed");
    const rearmed = await provider.rearm(alert.id);
    expect(rearmed?.enabled).toBe(true);
    await expect(provider.create(plotAlert({ timeframe: undefined }))).rejects.toThrow(/timeframe/i);
    expect(await provider.delete(alert.id)).toBe(true);
    expect(await provider.get(alert.id)).toBeNull();
  });
});
