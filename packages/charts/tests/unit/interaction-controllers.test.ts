import { describe, expect, it } from "vitest";

import { HistoryPort } from "../../src/core/history.js";
import { AxisController } from "../../src/core/interaction/axis-controller.js";
import { resolveCursor } from "../../src/core/interaction/cursor-controller.js";
import { PointerSession } from "../../src/core/interaction/pointer-session.js";
import { SplitterController } from "../../src/core/interaction/splitter-controller.js";
import { ViewportTransactions } from "../../src/core/interaction/viewport-transaction.js";
import type {
  PriceScaleSnapshot,
  TimeViewportSnapshot,
} from "../../src/core/interaction/types.js";
import { WheelController } from "../../src/core/interaction/wheel-controller.js";

describe("pointer session", () => {
  it("requires more than 5 px and anchors at the crossing", () => {
    const session = new PointerSession();
    session.press({ x: 0, y: 0 });

    expect(session.move({ x: 4, y: 0 })).toMatchObject({ panning: false, started: false });
    expect(session.move({ x: 5, y: 0 })).toMatchObject({ panning: false, started: false });
    expect(session.move({ x: 6, y: 0 })).toMatchObject({
      panning: true,
      started: true,
      deltaX: 0,
      anchor: { x: 6, y: 0 },
    });
    expect(session.move({ x: 7, y: 0 })).toMatchObject({
      panning: true,
      started: false,
      deltaX: 1,
    });
    expect(session.release()).toEqual({ click: false, pan: true, point: null });
  });

  it("keeps a 5 px press as a click at the down point", () => {
    const session = new PointerSession();
    session.press({ x: 10, y: 10 });
    session.move({ x: 15, y: 10 });
    expect(session.release()).toEqual({
      click: true,
      pan: false,
      point: { x: 10, y: 10 },
    });
  });

  it("cancels without emitting a click", () => {
    const session = new PointerSession();
    session.press({ x: 0, y: 0 });
    session.move({ x: 20, y: 0 });
    session.cancel();
    expect(session.phase).toBe("idle");
    expect(session.release()).toEqual({ click: false, pan: false, point: null });
  });
});

describe("wheel controller", () => {
  const base = {
    point: { x: 120, y: 80 },
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    platform: "other" as const,
  };

  it("zooms plain wheel with the right offset and Mod wheel at the cursor", () => {
    const wheel = new WheelController();
    expect(wheel.process({ ...base, surface: "plot", deltaY: -100 })).toMatchObject({
      kind: "plot",
      panPx: 0,
      zoomFactor: 1.1,
      anchor: { kind: "right-offset" },
    });
    expect(
      wheel.process({ ...base, surface: "plot", deltaY: -100, ctrlKey: true }),
    ).toMatchObject({ kind: "plot", zoomFactor: 1.1, anchor: { kind: "cursor", x: 120 } });
  });

  it("uses Meta as Mod on macOS and ignores Ctrl", () => {
    const wheel = new WheelController();
    expect(
      wheel.process({ ...base, surface: "plot", deltaY: -100, metaKey: true, platform: "mac" }),
    ).toMatchObject({ anchor: { kind: "cursor", x: 120 } });
    expect(
      wheel.process({ ...base, surface: "plot", deltaY: -100, ctrlKey: true, platform: "mac" }),
    ).toMatchObject({ anchor: { kind: "right-offset" } });
  });

  it("pans 80 px per notch and locks the dominant axis", () => {
    expect(new WheelController().process({ ...base, surface: "plot", deltaX: 100 })).toMatchObject({
      kind: "plot",
      panPx: 80,
      zoomFactor: 1,
    });
    expect(
      new WheelController().process({ ...base, surface: "plot", deltaX: 100, deltaY: 20 }),
    ).toMatchObject({ panPx: 80, zoomFactor: 1 });
    expect(
      new WheelController().process({ ...base, surface: "plot", deltaX: 20, deltaY: 100 }),
    ).toMatchObject({ panPx: 0, zoomFactor: 0.9 });
  });

  it("caps zoom at 10% per event", () => {
    const wheel = new WheelController();
    expect(wheel.process({ ...base, surface: "plot", deltaY: 1000 })).toMatchObject({
      zoomFactor: 0.9,
    });
  });

  it("applies the 15 px/notch price-axis anchor and ignores percent scales", () => {
    const wheel = new WheelController();
    const axis = {
      paneId: "main",
      scaleId: "right",
      min: 100,
      max: 200,
      height: 791,
      percent: false,
    };
    const plan = wheel.process({ ...base, surface: "priceAxis", deltaY: -100, axis });
    expect(plan.kind).toBe("price");
    if (plan.kind !== "price") throw new Error("expected price plan");
    // (H-y+damping)/(H-(y-15)+damping) around the centre.
    const ratio = (791 - 80 + 158) / (791 - 65 + 158);
    expect(plan.min).toBeCloseTo(150 - 50 * ratio, 6);
    expect(plan.max).toBeCloseTo(150 + 50 * ratio, 6);
    expect(
      wheel.process({ ...base, surface: "priceAxis", deltaY: -100, axis: { ...axis, percent: true } }),
    ).toEqual({ kind: "none" });
  });

});

describe("axis controller", () => {
  it("uses the damped price ratio and refuses percent scales", () => {
    const axis = new AxisController();
    expect(
      axis.begin({
        kind: "price",
        paneId: "main",
        scaleId: "right",
        startY: 396,
        min: 100,
        max: 200,
        height: 791,
        percent: true,
      }),
    ).toBe(false);
    expect(axis.active).toBe(false);

    expect(
      axis.begin({
        kind: "price",
        paneId: "main",
        scaleId: "right",
        startY: 396,
        min: 100,
        max: 200,
        height: 791,
      }),
    ).toBe(true);
    const move = axis.move({ x: 0, y: 456 });
    expect(move?.kind).toBe("price");
    if (move?.kind !== "price") throw new Error("expected price move");
    expect(move.min).toBeCloseTo(93.9148075, 5);
    expect(move.max).toBeCloseTo(206.0851925, 5);
  });

  it("scales time and keeps the right edge fixed", () => {
    const axis = new AxisController();
    axis.begin({
      kind: "time",
      startX: 100,
      width: 1000,
      startSpacing: 8,
      startFirstBar: 10,
      minSpacing: 0.5,
      maxSpacing: 500,
    });
    const move = axis.move({ x: 200, y: 0 });
    expect(move?.kind).toBe("time");
    if (move?.kind !== "time") throw new Error("expected time move");
    expect(move.barSpacing).toBeCloseTo((8 * 800) / 900);
    expect(move.firstBar + 1000 / move.barSpacing).toBeCloseTo(10 + 1000 / 8);
  });
});

describe("cursor resolver", () => {
  const base = {
    phase: "idle" as const,
    surface: "plot" as const,
    axis: null,
    overSelectableSource: false,
    overHandle: false,
    alertTrash: false,
    toolIsCursor: true,
    tracking: false,
  };

  it("maps drag, axis, tool and hover states", () => {
    expect(resolveCursor({ ...base, phase: "panning" })).toBe("grabbing");
    expect(resolveCursor({ ...base, axis: "price" })).toBe("ns-resize");
    expect(resolveCursor({ ...base, axis: "time" })).toBe("ew-resize");
    expect(resolveCursor({ ...base, phase: "axis", axis: "time" })).toBe("ew-resize");
    expect(resolveCursor({ ...base, toolIsCursor: false })).toBe("crosshair");
    expect(resolveCursor({ ...base, overHandle: true })).toBe("default");
    expect(resolveCursor({ ...base, overSelectableSource: true })).toBe("move");
    expect(resolveCursor({ ...base, alertTrash: true })).toBe("pointer");
    expect(resolveCursor({ ...base, tracking: true })).toBe("none");
    expect(resolveCursor({ ...base, phase: "pinch" })).toBe("none");
    expect(resolveCursor({ ...base, phase: "kinetic" })).toBe("grabbing");
    expect(resolveCursor({ ...base, phase: "splitter" })).toBe("ns-resize");
    expect(resolveCursor({ ...base, overSplitter: true })).toBe("ns-resize");
    expect(resolveCursor(base)).toBe("crosshair");
  });
});

describe("viewport transactions", () => {
  function setup() {
    const time = { firstBar: 10, barSpacing: 8 };
    const scale = { min: 100, max: 200 };
    const host = {
      captureTime: (): TimeViewportSnapshot => ({ ...time }),
      restoreTime: (snapshot: TimeViewportSnapshot) => {
        time.firstBar = snapshot.firstBar;
        time.barSpacing = snapshot.barSpacing;
      },
      captureScale: (paneId: string, scaleId: string): PriceScaleSnapshot | null => ({
        paneId,
        scaleId,
        side: "right" as const,
        mode: "regular" as const,
        autoScale: false,
        min: scale.min,
        max: scale.max,
      }),
      restoreScale: (snapshot: PriceScaleSnapshot) => {
        scale.min = snapshot.min;
        scale.max = snapshot.max;
      },
    };
    const history = new HistoryPort();
    return { time, scale, history, transactions: new ViewportTransactions(history, host) };
  }

  it("pushes one command per gesture and restores through undo/redo", () => {
    const { time, scale, history, transactions } = setup();
    expect(transactions.begin("pan", { time: true, paneId: "main", scaleId: "right" })).toBe(true);
    time.firstBar = 20;
    scale.min = 90;
    scale.max = 210;
    expect(transactions.commit()).toBe(true);
    expect(history.undoDepth).toBe(1);

    history.undo();
    expect(time.firstBar).toBe(10);
    expect(scale.min).toBe(100);
    expect(scale.max).toBe(200);

    history.redo();
    expect(time.firstBar).toBe(20);
    expect(scale.min).toBe(90);
  });

  it("does not push when nothing changed and aborts cleanly", () => {
    const { time, history, transactions } = setup();
    transactions.begin("pan", { time: true });
    expect(transactions.commit()).toBe(false);
    expect(history.undoDepth).toBe(0);

    transactions.begin("pan", { time: true });
    time.firstBar = 50;
    expect(transactions.abort()).toBe(true);
    expect(time.firstBar).toBe(10);
    expect(history.undoDepth).toBe(0);
  });

  it("rejects a second viewport transaction while one is active", () => {
    const { transactions } = setup();
    expect(transactions.begin("pan", { time: true })).toBe(true);
    expect(transactions.begin("wheel", { time: true })).toBe(false);
    transactions.abort();
  });

  it("merges price-wheel commits inside the window", () => {
    let now = 0;
    const time = { firstBar: 10, barSpacing: 8 };
    const scale = { min: 100, max: 200 };
    const history = new HistoryPort({ now: () => now });
    const transactions = new ViewportTransactions(history, {
      captureTime: () => ({ ...time }),
      restoreTime: () => {},
      captureScale: (paneId, scaleId) => ({
        paneId,
        scaleId,
        side: "right",
        mode: "regular",
        autoScale: false,
        min: scale.min,
        max: scale.max,
      }),
      restoreScale: (snapshot) => {
        scale.min = snapshot.min;
        scale.max = snapshot.max;
      },
    });

    transactions.begin(
      "price-wheel",
      { time: false, paneId: "main", scaleId: "right" },
      { mergeKey: "price-scale:main:right", mergeWindow: 1000 },
    );
    scale.min = 95;
    transactions.commit();
    now = 500;
    transactions.begin(
      "price-wheel",
      { time: false, paneId: "main", scaleId: "right" },
      { mergeKey: "price-scale:main:right", mergeWindow: 1000 },
    );
    scale.min = 90;
    transactions.commit();

    expect(history.undoDepth).toBe(1);
    history.undo();
    expect(scale.min).toBe(100);
  });
  it("tracks one splitter boundary and emits incremental deltas", () => {
    const splitter = new SplitterController();
    expect(splitter.begin(1, 100)).toBe(true);
    expect(splitter.begin(2, 120)).toBe(false);
    expect(splitter.move(104)).toBe(4);
    expect(splitter.move(101)).toBe(-3);
    expect(splitter.end()).toEqual({ boundaryIndex: 1, moved: true });
    expect(splitter.active).toBe(false);
    expect(splitter.end()).toBeNull();
  });

  it("cancels a splitter without reporting a release", () => {
    const splitter = new SplitterController();
    splitter.begin(0, 10);
    splitter.move(20);
    splitter.cancel();
    expect(splitter.active).toBe(false);
    expect(splitter.end()).toBeNull();
  });

});
