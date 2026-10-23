import { describe, expect, it } from "vitest";
import {
  LocalAlertProvider,
  createMemoryStorage,
  MemoryAlertBus,
} from "../src/local/index.js";
import type { StudyPlotResolver } from "../src/local/index.js";
import { bar, MutableFeed, plotAlert, priceAlert } from "./helpers.js";

function provider(options: {
  feed: MutableFeed;
  storage?: ReturnType<typeof createMemoryStorage>;
  channel?: ReturnType<MemoryAlertBus["createChannel"]>;
  now?: () => number;
  resolver?: StudyPlotResolver;
  tabId?: string;
  namespace?: string;
}) {
  return new LocalAlertProvider({
    dataSource: options.feed,
    ...(options.resolver ? { resolveStudyPlot: options.resolver } : {}),
    storage: options.storage ?? createMemoryStorage(),
    channel: options.channel ?? null,
    now: options.now ?? (() => 1_000_000),
    namespace: options.namespace ?? "test.alerts",
    tabId: options.tabId ?? "tab-a",
    autoStart: false,
  });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("local provider CRUD and persistence", () => {
  it("creates, updates, subscribes, and deletes definitions", async () => {
    const feed = new MutableFeed();
    const storage = createMemoryStorage();
    const local = provider({ feed, storage });
    const changes: string[] = [];
    const unsubscribe = local.subscribe((change) => changes.push(change.reason));
    expect(changes[0]).toBe("initial");

    const created = await local.create(priceAlert());
    expect(created.id).toMatch(/^alert-/);
    expect(local.list()).toHaveLength(1);
    expect(changes).toContain("create");

    const updated = await local.update(created.id, { name: "Renamed", operator: "crossesBelow" });
    expect(updated?.name).toBe("Renamed");
    expect(updated?.operator).toBe("crossesBelow");
    expect(changes).toContain("update");

    expect(await local.delete(created.id)).toBe(true);
    expect(local.list()).toHaveLength(0);
    expect(changes).toContain("delete");
    unsubscribe();
    local.destroy();
  });

  it("reloads definitions and history from localStorage", async () => {
    const feed = new MutableFeed();
    const storage = createMemoryStorage();
    const now = () => 5_000;
    const first = provider({ feed, storage, now });
    const alert = await first.create(priceAlert());
    feed.set("NVDA", "1m", [bar(1, 100)]);
    await first.evaluateNow();
    feed.append("NVDA", "1m", bar(2, 101));
    const events = await first.evaluateNow();
    expect(events).toHaveLength(1);
    expect(first.history()).toHaveLength(1);
    first.destroy();

    const second = provider({ feed, storage, now });
    expect(second.list()[0]?.id).toBe(alert.id);
    expect(second.history()).toHaveLength(1);
    expect(second.history()[0]?.alertId).toBe(alert.id);
    second.destroy();
  });

  it("restores evaluator state so a reload does not lose an armed crossing", async () => {
    const feed = new MutableFeed();
    const storage = createMemoryStorage();
    feed.set("NVDA", "1m", [bar(1, 99)]);
    const first = provider({ feed, storage });
    await first.create(priceAlert({ rhs: { kind: "constant", value: 100 } }));
    await first.evaluateNow();
    first.destroy();

    const second = provider({ feed, storage });
    feed.append("NVDA", "1m", bar(2, 101));
    const events = await second.evaluateNow();
    expect(events).toHaveLength(1);
    expect(events[0]?.direction).toBe("above");
    second.destroy();
  });

  it("validates plot timeframe and explicit display", async () => {
    const feed = new MutableFeed();
    const local = provider({ feed });
    await expect(local.create(plotAlert({ timeframe: undefined }))).rejects.toThrow(/timeframe/i);
    await expect(
      local.create(priceAlert({ display: "marker" })),
    ).rejects.toThrow(/priceLine/);
    local.destroy();
  });

  it("re-arms a stale/triggered alert through the provider", async () => {
    const feed = new MutableFeed();
    const local = provider({ feed });
    const alert = await local.create(priceAlert());
    expect(await local.rearm(alert.id)).not.toBeNull();
    expect(local.get(alert.id)?.enabled).toBe(true);
    local.destroy();
  });
});

describe("local runtime background evaluation", () => {
  it("evaluates symbols and timeframes independently of any chart", async () => {
    const feed = new MutableFeed();
    feed.set("NVDA", "1m", [bar(1, 99), bar(2, 99.5)]);
    feed.set("AMD", "1m", [bar(1, 50), bar(2, 50.5)]);
    const local = provider({ feed });
    const nvda = await local.create(priceAlert({ name: "NVDA cross", symbol: "NVDA", rhs: { kind: "constant", value: 100 } }));
    const amd = await local.create(priceAlert({ name: "AMD cross", symbol: "AMD", rhs: { kind: "constant", value: 51 } }));

    expect(await local.evaluateNow()).toHaveLength(0);
    feed.append("NVDA", "1m", bar(3, 100.5));
    feed.append("AMD", "1m", bar(3, 51.5));
    const events = await local.evaluateNow();
    expect(events.map((event) => event.symbol).sort()).toEqual(["AMD", "NVDA"]);
    expect(new Set(events.map((event) => event.alertId))).toEqual(new Set([nvda.id, amd.id]));
    local.destroy();
  });

  it("evaluates native plot values through the host resolver", async () => {
    const feed = new MutableFeed();
    feed.set("NVDA", "1D", [bar(1, 99), bar(2, 99.2)]);
    const resolver: StudyPlotResolver = {
      resolve(request) {
        expect(request.studyType).toBe("ema");
        expect(request.inputsHash).toBe("hash-20");
        return { values: request.bars.map((item) => item.c), inputsHash: request.inputsHash };
      },
    };
    const local = provider({ feed, resolver });
    await local.create(plotAlert());
    expect(await local.evaluateNow()).toHaveLength(0);
    feed.append("NVDA", "1D", bar(3, 101));
    const events = await local.evaluateNow();
    expect(events).toHaveLength(1);
    expect(events[0]?.display).toBe("marker");
    expect(events[0]?.value).toBe(101);
    local.destroy();
  });

  it("marks an alert stale when the resolver reports changed inputs", async () => {
    const feed = new MutableFeed();
    feed.set("NVDA", "1D", [bar(1, 99), bar(2, 100)]);
    const resolver: StudyPlotResolver = {
      resolve(request) {
        return { values: request.bars.map((item) => item.c), inputsHash: "different-hash" };
      },
    };
    const local = provider({ feed, resolver });
    const alert = await local.create(plotAlert());
    await local.evaluateNow();
    const stale = local.get(alert.id);
    expect(stale?.stale).toBe(true);
    expect(stale?.enabled).toBe(false);
    expect(stale?.error).toMatch(/inputs changed/i);
    local.destroy();
  });

  it("marks an alert stale when live study bindings no longer match the hash", async () => {
    const feed = new MutableFeed();
    const local = provider({ feed });
    const alert = await local.create(plotAlert());
    const changed = await local.reconcileStudies([
      {
        symbol: "NVDA",
        timeframe: "1D",
        studyType: "ema",
        studyName: "EMA",
        inputsHash: "new-hash",
      },
    ]);
    expect(changed).toHaveLength(1);
    expect(local.get(alert.id)?.stale).toBe(true);
    expect(local.get(alert.id)?.enabled).toBe(false);
    local.destroy();
  });

  it("does not let replay/chart bars feed the runtime", async () => {
    const feed = new MutableFeed();
    feed.set("NVDA", "1m", [bar(1, 99)]);
    const local = provider({ feed });
    await local.create(priceAlert({ rhs: { kind: "constant", value: 100 } }));
    await local.evaluateNow();
    // Only the runtime's own data source changes can produce an event.
    expect(await local.evaluateNow()).toHaveLength(0);
    expect(local.history()).toHaveLength(0);
    local.destroy();
  });
});

describe("duplicate tabs and leader behavior", () => {
  it("elects one evaluator and deduplicates events across providers", async () => {
    const storage = createMemoryStorage();
    const bus = new MemoryAlertBus();
    const feed = new MutableFeed();
    feed.set("NVDA", "1m", [bar(1, 99)]);
    let clock = 10_000;
    const now = () => clock;
    const first = provider({
      feed,
      storage,
      channel: bus.createChannel(),
      now,
      tabId: "tab-a",
    });
    const second = provider({
      feed,
      storage,
      channel: bus.createChannel(),
      now,
      tabId: "tab-b",
    });
    first.start();
    second.start();
    expect(first.isLeader()).toBe(true);
    expect(second.isLeader()).toBe(false);

    const alert = await second.create(priceAlert());
    await flush();
    expect(first.list().map((item) => item.id)).toContain(alert.id);

    await first.evaluateNow();
    await second.evaluateNow();
    feed.append("NVDA", "1m", bar(2, 101));
    clock += 1_000;
    const firstEvents = await first.evaluateNow();
    await second.evaluateNow();
    await flush();
    expect(firstEvents).toHaveLength(1);
    expect(first.history()).toHaveLength(1);
    expect(second.history()).toHaveLength(1);
    expect(new Set(second.history().map((event) => event.id)).size).toBe(1);

    first.destroy();
    second.destroy();
  });
});
