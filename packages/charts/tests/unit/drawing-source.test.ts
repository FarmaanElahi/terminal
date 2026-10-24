import { describe, expect, it } from "vitest";

import {
  DRAWING_Z_ORDER_BLOCK,
  DRAWING_Z_ORDER_STEP,
  DrawingSource,
  compareDrawingZOrder,
  createDrawingSources,
  createDrawingSource,
  groupParentId,
  nextDrawingZOrder,
  normalizeDrawingZOrder,
  roundDrawingZOrder,
  sortDrawingSources,
  zOrderBetween,
  type DrawingGroup,
} from "../../src/core/drawing-source.js";
import { createDrawing, parseDrawingDocument, serializeDrawingDocument } from "../../src/core/drawings.js";
import type { DrawingProjection } from "../../src/core/drawing-geometry.js";

const projection: DrawingProjection = {
  paneId: "main",
  pane: { left: 0, top: 0, right: 1000, bottom: 600 },
  timeScale: { xForIndex: (index) => index * 10 },
  priceScale: { toY: (price) => 500 - price },
  indexForTime: (t) => t / 1000,
};

const sourceDrawing = (): ReturnType<typeof createDrawing> =>
  createDrawing(
    "trendline",
    [
      { t: 1000, price: 100 },
      { t: 3000, price: 50 },
    ],
    {
      paneId: "pane-2",
      zOrder: 12345.6789,
      groupId: "group-1",
      parentGroupId: "group-0",
      owner: "study",
      filled: true,
    },
  );

describe("drawing source ownership", () => {
  it("exposes pane, numeric z-order, group ancestry, owner, and revision", () => {
    const source = new DrawingSource(sourceDrawing(), { revision: 7 });
    expect(source.paneId).toBe("pane-2");
    expect(source.zOrder).toBe(12345.679);
    expect(source.groupId).toBe("group-1");
    expect(source.parentGroupId).toBe("group-0");
    expect(source.owner).toBe("study");
    expect(source.revision).toBe(7);
    expect(source.toRecord()).toMatchObject({
      paneId: "pane-2",
      zOrder: 12345.679,
      groupId: "group-1",
      parentGroupId: "group-0",
      owner: "study",
      revision: 7,
    });
    expect(source.geometry({ ...projection, paneId: "pane-2" }).revision).toBe(7);
  });

  it("projects pane-local geometry and hides drawings from another pane", () => {
    const source = new DrawingSource(sourceDrawing());
    expect(source.geometry(projection).visible).toBe(false);
    expect(source.items(projection)).toHaveLength(0);
    const inPane = source.geometry({ ...projection, paneId: "pane-2" });
    expect(inPane.visible).toBe(true);
    expect(inPane.paneId).toBe("pane-2");
    expect(inPane.primitives.length).toBeGreaterThan(0);
    expect(source.items({ ...projection, paneId: "pane-2" })).toEqual(inPane.primitives);
    expect(inPane.clip).toEqual(projection.pane);
  });

  it("uses the shared geometry for source hit testing", () => {
    const source = createDrawingSource(
      createDrawing("trendline", [
        { t: 1000, price: 100 },
        { t: 3000, price: 100 },
      ]),
    );
    expect(source.hitTest(projection, { x: 20, y: 400 })).toMatchObject({ target: "stroke" });
    expect(source.hitTest(projection, { x: 10, y: 400 }, { handlesVisible: true })).toMatchObject({
      target: "handle",
    });
  });

  it("round-trips ownership fields through the v2 drawing document", () => {
    const drawing = sourceDrawing();
    const parsed = parseDrawingDocument(serializeDrawingDocument(new Map([["AAPL|1D", [drawing]]])));
    const restored = parsed?.byKey["AAPL|1D"]?.[0];
    expect(restored).toMatchObject({
      paneId: "pane-2",
      zOrder: 12345.6789,
      groupId: "group-1",
      parentGroupId: "group-0",
      owner: "study",
      filled: true,
    });
  });

  it("reads parent-group authority from a group table", () => {
    const groups = new Map<string, DrawingGroup>([
      ["group-1", { id: "group-1", parentGroupId: "group-0" }],
    ]);
    expect(groupParentId({ groupId: "group-1" }, groups)).toBe("group-0");
    expect(groupParentId({ groupId: "missing" }, groups)).toBeNull();
    expect(groupParentId({ groupId: null }, groups)).toBeNull();
  });
});

describe("numeric z-order", () => {
  it("allocates in 10,000 blocks and rounds to 0.001", () => {
    expect(DRAWING_Z_ORDER_BLOCK).toBe(10_000);
    expect(DRAWING_Z_ORDER_STEP).toBe(0.001);
    expect(roundDrawingZOrder(10000.12345)).toBe(10000.123);
    expect(nextDrawingZOrder([], "main")).toBe(10_000);
    expect(nextDrawingZOrder([{ id: "a", paneId: "main", zOrder: 25_000 }], "main")).toBe(35_000);
    expect(nextDrawingZOrder([{ id: "a", paneId: "other", zOrder: 99_000 }], "main")).toBe(10_000);
  });

  it("normalizes missing/duplicate/out-of-order values per pane", () => {
    const normalized = normalizeDrawingZOrder([
      { id: "b", paneId: "main", zOrder: 5 },
      { id: "a", paneId: "main" },
      { id: "c", paneId: "main", zOrder: 5 },
      { id: "z", paneId: "pane-2", zOrder: 1 },
      { id: "y", paneId: "pane-2", zOrder: 1 },
    ]);
    expect(normalized.map((item) => [item.id, item.zOrder])).toEqual([
      ["a", 10_000],
      ["b", 20_000],
      ["c", 30_000],
      ["y", 10_000],
      ["z", 20_000],
    ]);
  });

  it("produces fractional steps only when there is room", () => {
    expect(zOrderBetween(10_000, 20_000)).toBe(15_000);
    expect(zOrderBetween(10_000, 10_000.0005)).toBeNull();
    expect(zOrderBetween(10_000, 10_000.002)).toBe(10_000.001);
  });

  it("compares by pane, z-order, then id", () => {
    expect(compareDrawingZOrder({ id: "b", paneId: "main", zOrder: 1 }, { id: "a", paneId: "main", zOrder: 1 })).toBeGreaterThan(0);
    expect(compareDrawingZOrder({ id: "a", paneId: "main", zOrder: 1 }, { id: "b", paneId: "z", zOrder: 0 })).toBeLessThan(0);
    expect(
      sortDrawingSources([
        { id: "b", paneId: "main", zOrder: 2 },
        { id: "a", paneId: "main", zOrder: 1 },
      ]).map((source) => source.id),
    ).toEqual(["a", "b"]);
  });
  it("builds paint/hit sources with array fallback for missing z-order", () => {
    const first = { ...sourceDrawing(), id: "first", zOrder: undefined };
    const second = { ...sourceDrawing(), id: "second", zOrder: undefined };
    expect(createDrawingSources([first, second]).map((entry) => entry.id)).toEqual(["first", "second"]);
    expect(
      createDrawingSources([
        { ...first, zOrder: 20 },
        { ...second, zOrder: 10 },
      ]).map((entry) => entry.id),
    ).toEqual(["second", "first"]);
  });

});
