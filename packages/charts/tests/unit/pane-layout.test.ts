import { describe, expect, it } from "vitest";

import {
  MAIN_PANE_ID,
  PANE_HEADER_HEIGHT,
  PANE_MIN_HEIGHT,
  addPaneRelative,
  addPaneScale,
  chooseScaleSide,
  addStudyToPane,
  createEmptyPaneLayout,
  deletePane,
  moveStudyRelative,
  moveStudyToPane,
  normalizePaneHeights,
  parsePaneLayout,
  reconcilePaneLayout,
  reorderPane,
  resizePaneBoundary,
  scaleModeCompatible,
  setPaneCollapsed,
  setPaneScaleRange,
  visiblePaneIds,
} from "../../src/core/pane-layout.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import type { StudyInstance } from "../../src/core/study-types.js";

function study(id: string, type: string, patch: Partial<StudyInstance> = {}): StudyInstance {
  return { id, type, inputs: {}, ...patch };
}

const getDefinition = (type: string) => studyRegistry.get(type);

describe("pane layout contract", () => {
  it("migrates legacy main/separate study placement into panes and scales", () => {
    const studies = [
      study("vol", "volume", { pane: "main", scale: "volume" }),
      study("ema", "ema", { pane: "separate", scale: "price" }),
      study("rsi", "rsi", { pane: "separate", scale: "bounded" }),
    ];
    const result = reconcilePaneLayout(createEmptyPaneLayout(), studies, getDefinition);
    expect(result.layout.panes[0]?.id).toBe(MAIN_PANE_ID);
    expect(result.layout.panes).toHaveLength(3);
    const volume = result.studies.find((item) => item.id === "vol");
    const ema = result.studies.find((item) => item.id === "ema");
    const rsi = result.studies.find((item) => item.id === "rsi");
    expect(volume?.paneId).toBe(MAIN_PANE_ID);
    expect(volume?.scaleId).toBeTruthy();
    expect(result.layout.panes[0]?.overlayScales?.vol?.id).toBe(volume?.scaleId);
    expect(ema?.paneId).not.toBe(MAIN_PANE_ID);
    expect(ema?.scaleId).toBeTruthy();
    expect(rsi?.paneId).not.toBe(ema?.paneId);
    const emaPane = result.layout.panes.find((pane) => pane.id === ema?.paneId);
    expect(emaPane?.scales.find((scale) => scale.id === ema?.scaleId)?.domain).toBe("price");
    const rsiPane = result.layout.panes.find((pane) => pane.id === rsi?.paneId);
    expect(rsiPane?.scales.find((scale) => scale.id === rsi?.scaleId)?.domain).toBe("bounded");
  });

  it("moves studies relatively, removes empty panes, and keeps the main pane", () => {
    let result = reconcilePaneLayout(
      createEmptyPaneLayout(),
      [study("ema", "ema", { pane: "separate", scale: "price" })],
      getDefinition,
    );
    const paneId = result.studies[0]?.paneId;
    expect(paneId).toBeTruthy();
    const moved = moveStudyRelative(result.layout, "ema", paneId!, "above");
    expect(moved.layout.panes).toHaveLength(2);
    expect(moved.layout.panes.map((pane) => pane.id)).toEqual([MAIN_PANE_ID, moved.paneId]);
    expect(moved.layout.panes.find((pane) => pane.id === paneId)).toBeUndefined();
    const back = moveStudyToPane(moved.layout, "ema", MAIN_PANE_ID);
    expect(back.panes).toHaveLength(1);
    expect(back.panes[0]?.studyIds).toEqual(["ema"]);
    expect(deletePane(back, MAIN_PANE_ID).layout.panes).toHaveLength(1);
  });

  it("keeps hidden studies attached so their pane rows can be re-enabled", () => {
    const hidden = reconcilePaneLayout(
      createEmptyPaneLayout(),
      [study("ema", "ema", { pane: "separate", scale: "price", visible: false })],
      getDefinition,
    );
    expect(hidden.layout.panes).toHaveLength(2);
    const pane = hidden.layout.panes.find((item) => !item.main);
    expect(pane?.studyIds).toEqual(["ema"]);
    expect(hidden.studies[0]?.paneId).toBe(pane?.id);
    expect(deletePane(hidden.layout, pane!.id).layout.panes).toHaveLength(1);
  });

  it("reorders panes, deletes a pane with its studies, and exposes maximize visibility", () => {
    let layout = createEmptyPaneLayout();
    const above = addPaneRelative(layout, MAIN_PANE_ID, "above");
    layout = above.layout;
    layout = addStudyToPane(layout, "ema", above.paneId);
    expect(layout.panes.map((pane) => pane.id)).toEqual([above.paneId, MAIN_PANE_ID]);
    layout = reorderPane(layout, above.paneId, "down");
    expect(layout.panes.map((pane) => pane.id)).toEqual([MAIN_PANE_ID, above.paneId]);
    const deleted = deletePane(layout, above.paneId);
    expect(deleted.removedStudyIds).toEqual(["ema"]);
    expect(deleted.layout.panes).toHaveLength(1);
    expect(visiblePaneIds(layout, above.paneId)).toEqual([above.paneId]);
    expect(visiblePaneIds(layout, null)).toEqual(layout.panes.map((pane) => pane.id));
  });

  it("normalizes pane heights, supports splitters, and reports scroll extent", () => {
    let layout = createEmptyPaneLayout();
    layout = { ...layout, panes: [{ ...layout.panes[0]!, height: 300 }, { ...createEmptyPaneLayout().panes[0]!, id: "pane-a", main: false, height: 200, studyIds: ["a"], scales: [] }] };
    const metrics = normalizePaneHeights(layout, 600);
    expect(metrics.scrollExtent).toBe(0);
    expect(metrics.layout.panes.reduce((sum, pane) => sum + pane.height, 0)).toBeCloseTo(600, 6);
    const resized = resizePaneBoundary(layout, 0, 80, 100);
    expect(resized.panes[0]!.height).toBe(380);
    expect(resized.panes[1]!.height).toBe(120);
    const collapsed = setPaneCollapsed(resized, "pane-a", true);
    expect(normalizePaneHeights(collapsed, 300).layout.panes[1]!.height).toBe(PANE_HEADER_HEIGHT);
    const tooSmall = normalizePaneHeights(
      { ...layout, panes: layout.panes.map((pane) => ({ ...pane, height: PANE_MIN_HEIGHT })) },
      100,
    );
    expect(tooSmall.scrollExtent).toBe(PANE_MIN_HEIGHT * 2 - 100);
  });

  it("resolves scale compatibility, pinning and No scale", () => {
    let result = reconcilePaneLayout(
      createEmptyPaneLayout(),
      [study("ema", "ema", { pane: "separate", scale: "price" })],
      getDefinition,
    );
    const pane = result.layout.panes.find((item) => item.id === result.studies[0]?.paneId)!;
    const right = pane.scales[0]!;
    expect(scaleModeCompatible(right, "price")).toBe(true);
    expect(scaleModeCompatible(right, "percent")).toBe(false);

    const added = addPaneScale(result.layout, pane.id, "left", "percent");
    expect(added.layout.panes.find((item) => item.id === pane.id)?.scales).toHaveLength(2);
    result = reconcilePaneLayout(
      added.layout,
      [{ ...result.studies[0]!, scaleId: added.scaleId, scale: "percent" }],
      getDefinition,
    );
    expect(result.studies[0]?.scaleId).toBe(added.scaleId);

    const noScale = reconcilePaneLayout(
      result.layout,
      [{ ...result.studies[0]!, scaleId: null }],
      getDefinition,
    );
    expect(noScale.studies[0]?.scaleId).toBeNull();

    const reattached = reconcilePaneLayout(
      result.layout,
      [{ ...result.studies[0]!, scale: "percent", scaleId: added.scaleId }],
      getDefinition,
    );
    const percentScale = reattached.studies[0]?.scaleId;
    if (!percentScale) throw new Error("expected percent scale");
    const pinned = setPaneScaleRange(reattached.layout, pane.id, percentScale, 10, 90);
    expect(pinned.panes.find((item) => item.id === pane.id)?.scales.find((item) => item.id === percentScale)?.manualRange?.min).toBe(10);

    const incompatible = reconcilePaneLayout(
      reattached.layout,
      [{ ...reattached.studies[0]!, scale: "percent", scaleId: right.id }],
      getDefinition,
    );
    expect(incompatible.studies[0]?.scaleId).not.toBe(right.id);
    const incompatibleScale = incompatible.layout.panes
      .find((item) => item.id === incompatible.studies[0]?.paneId)
      ?.scales.find((scale) => scale.id === incompatible.studies[0]?.scaleId);
    expect(incompatibleScale?.mode).toBe("percent");
  });

  it("chooses the less-populated side and enforces eight visible scales", () => {
    let layout = createEmptyPaneLayout();
    const main = layout.panes[0]!;
    expect(chooseScaleSide(main)).toBe("left");
    for (let index = 0; index < 7; index += 1) {
      const created = addPaneScale(layout, MAIN_PANE_ID, index % 2 === 0 ? "right" : "left", "price");
      expect(created.scaleId).toBeTruthy();
      layout = created.layout;
    }
    expect(layout.panes[0]?.scales).toHaveLength(8);
    const ninth = addPaneScale(layout, MAIN_PANE_ID, "right", "price");
    expect(ninth.scaleId).toBe("");
    expect(ninth.layout.panes[0]?.scales).toHaveLength(8);
  });

  it("stores a main-pane volume source on a hidden overlay scale", () => {
    const result = reconcilePaneLayout(
      createEmptyPaneLayout(),
      [study("vol", "volume", { pane: "main", scale: "volume" })],
      getDefinition,
    );
    const main = result.layout.panes.find((pane) => pane.main);
    const volume = result.studies[0];
    expect(volume?.scaleId).toBeTruthy();
    expect(main?.scales.some((scale) => scale.id === volume?.scaleId)).toBe(false);
    expect(main?.overlayScales?.vol?.id).toBe(volume?.scaleId);
    expect(main?.overlayScales?.vol?.axisVisible).toBe(false);
    expect(main?.overlayScales?.vol?.domain).toBe("volume");
  });

  it("migrates a version-1 pane scale to the version-2 snapshot model", () => {
    const v1 = {
      version: 1,
      panes: [{
        id: "pane-1",
        height: 200,
        collapsed: false,
        main: false,
        studyIds: [],
        scales: [{
          id: "legacy-percent",
          side: "right",
          mode: "percent",
          log: true,
          min: 10,
          max: 20,
          scaleSeriesOnly: true,
        }],
      }],
    };
    const migrated = parsePaneLayout(
      v1,
      [study("ema-1", "ema", { paneId: "pane-1", pane: "separate", scale: "percent", scaleId: "legacy-percent" })],
      getDefinition,
    );
    const scale = migrated.panes.find((pane) => pane.id === "pane-1")?.scales[0];
    expect(migrated.version).toBe(2);
    expect(scale).toMatchObject({
      id: "legacy-percent",
      domain: "price",
      mode: "percent",
      format: "percent",
      manualRange: { min: 10, max: 20 },
      scaleSeriesOnly: true,
    });
  });

  it("honors an explicit No-scale choice for a volume pane", () => {
    const result = reconcilePaneLayout(
      createEmptyPaneLayout(),
      [study("volume-pane", "volume", {
        pane: "separate",
        scale: "volume",
        scaleId: null,
        noScale: true,
      })],
      getDefinition,
    );
    expect(result.studies[0]?.scaleId).toBeNull();
    const pane = result.layout.panes.find((item) => item.id === result.studies[0]?.paneId);
    expect(pane?.scales).toEqual([]);
  });

  it("round-trips pane order/heights/collapse/scales and ignores transient maximize", () => {
    let layout = createEmptyPaneLayout();
    const created = addPaneRelative(layout, MAIN_PANE_ID, "below");
    layout = created.layout;
    layout = addStudyToPane(layout, "ema", created.paneId);
    const reconciled = reconcilePaneLayout(
      layout,
      [study("ema", "ema", { paneId: created.paneId, pane: "separate", scale: "price" })],
      getDefinition,
    );
    layout = reconciled.layout;
    const studies = reconciled.studies;
    layout = setPaneCollapsed(layout, created.paneId, true);
    layout = resizePaneBoundary(layout, 0, 30, 50);
    layout = setPaneScaleRange(layout, created.paneId, layout.panes[1]!.scales[0]!.id, 1, 2);
    const raw = JSON.parse(JSON.stringify(layout));
    const restored = parsePaneLayout(raw, studies, getDefinition);
    expect(restored.panes.map((pane) => pane.id)).toEqual(layout.panes.map((pane) => pane.id));
    expect(restored.panes[1]?.collapsed).toBe(true);
    expect(restored.panes[1]?.height).toBe(layout.panes[1]?.height);
    expect(visiblePaneIds(restored, created.paneId)).toEqual([created.paneId]);
    expect(restored.panes[0]?.id).toBe(MAIN_PANE_ID);
  });
});
