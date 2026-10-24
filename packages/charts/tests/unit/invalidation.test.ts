import { describe, expect, it } from "vitest";

import {
  InvalidationLevel,
  InvalidationMask,
} from "../../src/render/invalidation.js";

describe("typed invalidation", () => {
  it("uses the four ordered levels", () => {
    expect(InvalidationLevel.None).toBe(0);
    expect(InvalidationLevel.Cursor).toBe(1);
    expect(InvalidationLevel.Light).toBe(2);
    expect(InvalidationLevel.Full).toBe(3);
  });

  it("keeps a cursor frame top-only", () => {
    const mask = InvalidationMask.cursor();
    expect(mask.forPane("main").level).toBe(InvalidationLevel.Cursor);
    expect(mask.forPane("other").level).toBe(InvalidationLevel.None);
    expect(mask.channels()).toEqual(new Set(["overlay"]));
    expect(mask.hasChannel("data")).toBe(false);
    expect(mask.hasChannel("grid")).toBe(false);
  });

  it("separates pane-local drawing invalidation from base data", () => {
    const mask = new InvalidationMask().invalidate({
      type: "drawing",
      paneId: "pane-1",
      drawingId: "d1",
      change: "geometry",
    });
    expect(mask.forPane("pane-1").level).toBe(InvalidationLevel.Light);
    expect(mask.forPane("summary").level).toBe(InvalidationLevel.None);
    expect(mask.hasChannel("drawings")).toBe(true);
    expect(mask.hasChannel("overlay")).toBe(true);
    expect(mask.hasChannel("data")).toBe(false);
    expect(mask.hasChannel("grid")).toBe(false);
  });

  it("merges masks with max levels and unions channels/options", () => {
    const left = new InvalidationMask()
      .invalidate({ type: "cursor" })
      .invalidateTimeScale({ type: "apply-bar-spacing", value: 8 }, true);
    const right = new InvalidationMask()
      .invalidate({ type: "series", seriesId: "s1", data: { revision: 4, firstIndex: 10 } })
      .invalidatePanesOrder();
    left.merge(right);

    expect(left.forPane("main").level).toBe(InvalidationLevel.Full);
    expect(left.forScale("main:right")).toBe(InvalidationLevel.Full);
    expect(left.hasChannel("grid")).toBe(true);
    expect(left.hasChannel("data")).toBe(true);
    expect(left.hasChannel("drawings")).toBe(true);
    expect(left.hasChannel("overlay")).toBe(true);
    expect(left.timeScaleInvalidations()).toHaveLength(1);
    expect(left.invalidateStubs).toBe(true);
    expect(left.panesOrderChanged).toBe(true);
  });

  it("tracks per-scale overrides independently", () => {
    const mask = new InvalidationMask().invalidate({
      type: "axis",
      paneId: "pane-1",
      scaleId: "pane-1:right",
      autoScale: true,
    });
    expect(mask.forScale("pane-1:right")).toBe(InvalidationLevel.Full);
    expect(mask.forScale("main:right")).toBe(InvalidationLevel.None);
    expect(mask.forPane("pane-1").autoScale).toBe(true);
    expect(mask.forPane("pane-2").autoScale).toBeUndefined();
  });

  it("merges validation actions and legend-layout flags", () => {
    let calls = 0;
    const left = new InvalidationMask().addValidationAction(() => {
      calls += 1;
    });
    const right = new InvalidationMask()
      .addValidationAction(() => {
        calls += 1;
      })
      .invalidateLegendLayout("pane-1");
    left.merge(right);
    left.validateActions();
    expect(calls).toBe(2);
  });

  it("maps hover to cursor by default and to light only when it affects the base", () => {
    const cursor = new InvalidationMask().invalidate({
      type: "hover",
      paneId: "main",
      sourceId: "series",
    });
    expect(cursor.forPane("main").level).toBe(InvalidationLevel.Cursor);
    expect(cursor.hasChannel("data")).toBe(false);
    expect(cursor.hasChannel("overlay")).toBe(true);

    const light = new InvalidationMask().invalidate({
      type: "hover",
      paneId: "main",
      sourceId: "series",
      affectsBase: true,
    });
    expect(light.forPane("main").level).toBe(InvalidationLevel.Light);
    expect(light.hasChannel("data")).toBe(true);
    expect(light.hasChannel("drawings")).toBe(true);
  });

  it("does not claim an empty mask has work", () => {
    expect(new InvalidationMask().isEmpty()).toBe(true);
    expect(InvalidationMask.cursor().isEmpty()).toBe(false);
  });
});
