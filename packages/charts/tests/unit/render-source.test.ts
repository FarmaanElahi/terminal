import { describe, expect, it, vi } from "vitest";

import { InvalidationMask } from "../../src/render/invalidation.js";
import {
  PaneViewRegistry,
  compareHitOrder,
  createStageATargets,
} from "../../src/render/render-source.js";
import { createPaneTargets } from "../../src/render/pane-canvas.js";
import type {
  FrameScope,
  LayerId,
  LayerSnapshot,
  PaneView,
  RenderHit,
  RenderSource,
} from "../../src/render/render-source.js";

function recordingContext(): { ctx: CanvasRenderingContext2D; clears: () => number } {
  let clearCount = 0;
  const ctx = {
    save() {},
    restore() {},
    setTransform() {},
    clearRect() {
      clearCount += 1;
    },
  } as unknown as CanvasRenderingContext2D;
  Object.defineProperty(ctx, "__clears", { get: () => clearCount });
  return { ctx, clears: () => clearCount };
}

function contextClears(scope: FrameScope, layer: LayerId): number {
  return (scope.layers.get(layer)?.context as unknown as { __clears?: number }).__clears ?? 0;
}

function makeScope(): FrameScope {
  const contexts = new Map<LayerId, { ctx: CanvasRenderingContext2D; clears: () => number }>();
  const layers = new Map<LayerId, LayerSnapshot>();
  for (const name of ["grid", "data", "drawings", "overlay"] as const) {
    const entry = recordingContext();
    contexts.set(name, entry);
    layers.set(name, {
      mediaSize: { width: 800, height: 600 },
      bitmapSize: { width: 800, height: 600 },
      hpr: 1,
      vpr: 1,
      degraded: false,
      context: entry.ctx,
    });
  }
  const targets = createStageATargets();
  return {
    viewport: {
      firstBar: 0,
      barSpacing: 8,
      visibleCount: 100,
      plotWidth: 800,
      plotHeight: 600,
      from: 0,
      to: 99,
    },
    revisions: { data: 1, style: 0, theme: 0, chartType: 0 },
    scales: { price: 1, time: 1 },
    timezone: "UTC",
    layoutRevision: 1,
    panes: new Map([["main", { top: 0, bottom: 600, height: 600 }]]),
    targets: new Map(targets.map((target) => [target.id, target] as const)),
    layers,
  };
}

function source(id: string, zOrder = 0): RenderSource {
  return {
    id,
    kind: "custom",
    paneId: "main",
    scaleId: null,
    zOrder,
    revisions: { data: 1, style: 0, theme: 0, chartType: 0 },
    revision: 1,
    invalidate: vi.fn(),
    views: () => [],
  };
}

function hit(priority = 0, distance = 0): RenderHit {
  return {
    targetId: "",
    sourceId: "",
    zOrder: 0,
    priority,
    distance,
  };
}

function view(id: string, targetId: string, renderer: unknown): PaneView {
  return {
    id,
    targetId,
    update: vi.fn(),
    renderer: vi.fn(() => renderer as never),
  };
}

function registryWithTargets(): PaneViewRegistry {
  const registry = new PaneViewRegistry();
  for (const target of createStageATargets()) registry.registerTarget(target);
  return registry;
}

describe("render-source registry", () => {
  it("clears only the top target for a cursor frame", () => {
    const registry = registryWithTargets();
    const scope = makeScope();
    const plan = registry.beginFrame(InvalidationMask.cursor(), scope);
    expect(plan.targets.map((target) => target.kind)).toEqual(["top", "axis-top"]);
    expect(plan.clears.map((target) => target.layer)).toEqual(["overlay"]);
    expect(contextClears(scope, "data")).toBe(0);
    expect(contextClears(scope, "grid")).toBe(0);
    expect(contextClears(scope, "drawings")).toBe(0);
    expect(contextClears(scope, "overlay")).toBe(1);
  });

  it("clears base, drawings, axes and overlay for a light frame", () => {
    const registry = registryWithTargets();
    const scope = makeScope();
    const plan = registry.beginFrame(InvalidationMask.light(), scope);
    expect(plan.clears.map((target) => target.layer).sort()).toEqual([
      "data",
      "drawings",
      "grid",
      "overlay",
    ]);
    expect(contextClears(scope, "data")).toBe(1);
    expect(contextClears(scope, "drawings")).toBe(1);
    expect(contextClears(scope, "grid")).toBe(1);
    expect(contextClears(scope, "overlay")).toBe(1);
  });

  it("does not paint the base for a drawing-only invalidation", () => {
    const registry = registryWithTargets();
    const scope = makeScope();
    const mask = new InvalidationMask().invalidate({
      type: "drawing",
      paneId: "main",
      change: "geometry",
    });
    const plan = registry.beginFrame(mask, scope);
    expect(plan.targets.some((target) => target.id === "pane:main:base")).toBe(false);
    expect(plan.targets.some((target) => target.id === "pane:main:drawings")).toBe(true);
    expect(plan.targets.some((target) => target.id === "axis:main:right:base")).toBe(false);
    expect(contextClears(scope, "data")).toBe(0);
    expect(contextClears(scope, "grid")).toBe(0);
    expect(contextClears(scope, "drawings")).toBe(1);
    expect(contextClears(scope, "overlay")).toBe(1);
  });

  it("orders paint ascending and hit descending, with a priority override", () => {
    const registry = registryWithTargets();
    const scope = makeScope();
    const low = source("low", 10);
    const high = source("high", 20);
    registry.registerSource(low);
    registry.registerSource(high);
    const lowHit = vi.fn(() => hit(30));
    const highHit = vi.fn(() => hit(0));
    registry.registerView("low", "pane:main:base", view("low", "pane:main:base", {
      items: () => [],
      paint: () => {},
      hitTest: lowHit,
    }));
    registry.registerView("high", "pane:main:base", view("high", "pane:main:base", {
      items: () => [],
      paint: () => {},
      hitTest: highHit,
    }));

    const plan = registry.beginFrame(InvalidationMask.light(), scope);
    expect(plan.views.map((entry) => entry.sourceId)).toEqual(["low", "high"]);

    const result = registry.hitTest("pane:main:base", { x: 10, y: 10 }, {
      target: createStageATargets()[0]!,
      mediaSize: { width: 800, height: 600 },
      bitmapSize: { width: 800, height: 600 },
      hpr: 1,
      vpr: 1,
      degraded: false,
      pane: { top: 0, bottom: 600, height: 600 },
      viewport: scope.viewport,
      revisions: scope.revisions,
      scales: scope.scales,
      layoutRevision: 1,
      timezone: "UTC",
    });
    expect(lowHit).toHaveBeenCalledTimes(1);
    expect(highHit).toHaveBeenCalledTimes(1);
    expect(result?.sourceId).toBe("low");
  });

  it("compares hits by priority before z-order within a layer", () => {
    const candidate = (priority: number, zOrder: number, seq: number) => ({
      targetId: "pane:main:base",
      sourceId: String(seq),
      zOrder,
      priority,
      distance: 0,
      layer: "data" as LayerId,
      seq,
    });
    expect(compareHitOrder(candidate(30, 10, 1), candidate(0, 20, 2))).toBeGreaterThan(0);
    expect(compareHitOrder(candidate(0, 20, 2), candidate(0, 10, 1))).toBeGreaterThan(0);
  });

  it("updates each touched view once per frame", () => {
    const registry = registryWithTargets();
    const scope = makeScope();
    const owner = source("owner");
    registry.registerSource(owner);
    const paneView = view("owner", "pane:main:base", {
      items: () => [],
      paint: () => {},
    });
    registry.registerView("owner", "pane:main:base", paneView);
    registry.invalidateSource("owner", { kind: "data", data: { revision: 2, firstIndex: 5 } });
    registry.beginFrame(InvalidationMask.light(), scope);
    expect(paneView.update).toHaveBeenCalledTimes(1);
    expect(paneView.update).toHaveBeenCalledWith({ kind: "data", data: { revision: 2, firstIndex: 5 } });
  });

  it("supports one source registering views on multiple targets", () => {
    const registry = registryWithTargets();
    const scope = makeScope();
    const multi = source("multi");
    registry.registerSource(multi);
    registry.registerView("multi", "pane:main:base", view("base", "pane:main:base", {
      items: () => [],
      paint: () => {},
    }));
    registry.registerView("multi", "pane:main:top", view("top", "pane:main:top", {
      items: () => [],
      paint: () => {},
    }));
    const plan = registry.beginFrame(InvalidationMask.light(), scope);
    expect(plan.views.filter((entry) => entry.sourceId === "multi")).toHaveLength(2);
  });

  it("isolates a throwing renderer and keeps painting siblings", () => {
    const registry = registryWithTargets();
    const scope = makeScope();
    const bad = source("bad", 10);
    const good = source("good", 20);
    registry.registerSource(bad);
    registry.registerSource(good);
    const goodPaint = vi.fn();
    registry.registerView("bad", "pane:main:base", view("bad", "pane:main:base", {
      items: () => [],
      paint: () => {
        throw new Error("boom");
      },
    }));
    registry.registerView("good", "pane:main:base", view("good", "pane:main:base", {
      items: () => [],
      paint: goodPaint,
    }));
    const plan = registry.beginFrame(InvalidationMask.light(), scope);
    registry.paint(plan);
    expect(goodPaint).toHaveBeenCalledTimes(1);
    expect(registry.errors).toHaveLength(1);
    expect(registry.errors[0]).toContain("boom");
  });
  it("repaints both channels sharing a stage-B pane base layer", () => {
    const registry = new PaneViewRegistry();
    for (const target of createPaneTargets("main", ["right"])) registry.registerTarget(target);
    const dataSource = source("data-view");
    const drawingSource = source("drawing-view");
    registry.registerSource(dataSource);
    registry.registerSource(drawingSource);
    const dataPaint = vi.fn();
    const drawingPaint = vi.fn();
    registry.registerView("data-view", "pane:main:base", view("data", "pane:main:base", {
      items: () => [],
      paint: dataPaint,
    }));
    registry.registerView("drawing-view", "pane:main:drawings", view("drawings", "pane:main:drawings", {
      items: () => [],
      paint: drawingPaint,
    }));

    const contexts = new Map<LayerId, { ctx: CanvasRenderingContext2D; clears: () => number }>();
    const layers = new Map<LayerId, LayerSnapshot>();
    for (const name of ["pane:main:base", "pane:main:top", "axis:main:right:base", "axis:main:right:top"] as const) {
      const entry = recordingContext();
      contexts.set(name, entry);
      layers.set(name, {
        mediaSize: { width: 800, height: 600 },
        bitmapSize: { width: 800, height: 600 },
        hpr: 1,
        vpr: 1,
        degraded: false,
        context: entry.ctx,
      });
    }
    const targets = createPaneTargets("main", ["right"]);
    const scope: FrameScope = {
      viewport: { firstBar: 0, barSpacing: 8, visibleCount: 100, plotWidth: 800, plotHeight: 600, from: 0, to: 99 },
      revisions: { data: 1, style: 0, theme: 0, chartType: 0 },
      scales: { price: 1, time: 1 },
      timezone: "UTC",
      layoutRevision: 1,
      panes: new Map([["main", { top: 0, bottom: 600, height: 600 }]]),
      targets: new Map(targets.map((target) => [target.id, target] as const)),
      layers,
    };
    const mask = new InvalidationMask().invalidate({ type: "drawing", paneId: "main", change: "geometry" });
    const plan = registry.beginFrame(mask, scope);
    expect(plan.targets.map((target) => target.id)).toContain("pane:main:base");
    expect(plan.targets.map((target) => target.id)).toContain("pane:main:drawings");
    expect(plan.views.map((entry) => entry.sourceId)).toEqual(["data-view", "drawing-view"]);
    expect(contexts.get("pane:main:base")?.clears()).toBe(1);
    registry.paint(plan);
    expect(dataPaint).toHaveBeenCalledTimes(1);
    expect(drawingPaint).toHaveBeenCalledTimes(1);
  });

});
