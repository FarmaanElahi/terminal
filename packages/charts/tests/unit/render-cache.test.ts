import { describe, expect, it } from "vitest";

import { ChartSource } from "../../src/render/chart-sources.js";
import { KeyedCache, itemCacheKey, projectionCacheKey } from "../../src/render/render-cache.js";
import type { RenderItem, RenderScope } from "../../src/render/render-source.js";
import type { RenderState } from "../../src/render/renderer.js";

function scope(patch: Partial<RenderScope> = {}): RenderScope {
  return {
    target: {
      id: "pane:main:base",
      kind: "base",
      paneId: "main",
      scaleId: null,
      side: null,
      layer: "data",
      clearLevel: 2,
    },
    mediaSize: { width: 800, height: 600 },
    bitmapSize: { width: 800, height: 600 },
    hpr: 1,
    vpr: 1,
    degraded: false,
    pane: { top: 0, bottom: 600, height: 600 },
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
    layoutRevision: 1,
    timezone: "UTC",
    chartState: {} as RenderState,
    ...patch,
  };
}

function source(viewportFree: boolean): { source: ChartSource; builds: () => number } {
  let builds = 0;
  const item: RenderItem = { id: "i", index: 1, time: 1, value: 10, kind: "bar" };
  const instance = new ChartSource({
    id: "cache-test",
    kind: "series",
    targetId: "pane:main:base",
    zOrder: 0,
    viewportFree,
    items: () => {
      builds += 1;
      return [item];
    },
    project: (entry) => ({ item: entry, x: 1, y: 2 }),
    paint: () => {},
  });
  return { source: instance, builds: () => builds };
}

describe("render item and projection caches", () => {
  it("keeps viewport-free series items across pan/zoom but rebuilds projections", () => {
    const { source: instance, builds } = source(true);
    const first = instance.itemsFor(scope());
    expect(builds()).toBe(1);
    expect(instance.itemsFor(scope({
      viewport: { ...scope().viewport, firstBar: 50, from: 40, to: 90 },
    }))).toBe(first);
    expect(builds()).toBe(1);

    const projection = instance.projection(scope());
    expect(instance.projection(scope({
      viewport: { ...scope().viewport, firstBar: 50, from: 40, to: 90 },
    }))).not.toBe(projection);
  });

  it("rebuilds windowed study items when the viewport changes", () => {
    const { source: instance, builds } = source(false);
    instance.itemsFor(scope());
    instance.itemsFor(scope({
      viewport: { ...scope().viewport, firstBar: 50, from: 40, to: 90 },
    }));
    expect(builds()).toBe(2);
  });

  it("rebuilds items on data/style revisions but not on DPR alone", () => {
    const { source: instance, builds } = source(true);
    const base = instance.itemsFor(scope());
    expect(builds()).toBe(1);
    instance.itemsFor(scope({ revisions: { ...scope().revisions, data: 2 } }));
    expect(builds()).toBe(2);
    instance.itemsFor(scope({ revisions: { ...scope().revisions, style: 1 } }));
    expect(builds()).toBe(3);

    const styled = scope({ revisions: { ...scope().revisions, style: 1 } });
    const projection = instance.projection(styled);
    expect(builds()).toBe(3);
    const dpr = scope({
      revisions: { ...scope().revisions, style: 1 },
      bitmapSize: { width: 1000, height: 750 },
      hpr: 1.25,
      vpr: 1.25,
    });
    instance.itemsFor(dpr);
    expect(builds()).toBe(3);
    expect(instance.projection(dpr)).not.toBe(projection);
  });

  it("source invalidation clears only the appropriate cache", () => {
    const { source: instance, builds } = source(true);
    instance.itemsFor(scope());
    instance.projection(scope());
    instance.invalidate({ kind: "viewport" });
    instance.itemsFor(scope());
    expect(builds()).toBe(1);
    instance.invalidate({ kind: "data", data: { revision: 2 } });
    instance.itemsFor(scope());
    expect(builds()).toBe(2);
  });

  it("builds deterministic keys for item/projection caches", () => {
    expect(itemCacheKey({
      sourceId: "s",
      revisions: { data: 1, style: 2, theme: 3, chartType: 4 },
      viewportFree: true,
    })).toBe("s|d1|s2|t3|c4");
    expect(itemCacheKey({
      sourceId: "s",
      revisions: { data: 1, style: 2, theme: 3, chartType: 4 },
      viewportFree: false,
      viewport: scope().viewport,
    })).toContain("|v0:100:0:99");
    expect(projectionCacheKey({
      itemKey: "i",
      viewport: scope().viewport,
      scales: scope().scales,
      layoutRevision: 1,
      hpr: 1.25,
      vpr: 1.5,
    })).toContain("b1.25x1.5");
  });

  it("returns the same keyed cache value until the key changes", () => {
    const cache = new KeyedCache<number>();
    expect(cache.get("a", () => 1)).toBe(1);
    expect(cache.get("a", () => 2)).toBe(1);
    expect(cache.get("b", () => 2)).toBe(2);
  });
});
