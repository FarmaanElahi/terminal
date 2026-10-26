import { describe, expect, it } from "vitest";

import {
  MAIN_PANE_ID,
  addPaneRelative,
  addStudyToPane,
  createEmptyPaneLayout,
  reconcilePaneLayout,
  setPaneCollapsed,
  setPaneScaleLog,
  setPaneScaleRange,
} from "../../src/core/pane-layout.js";
import type { PaneLayoutState } from "../../src/core/pane-layout.js";
import {
  createChartDocument,
  parseChartDocument,
  serializeChartDocument,
} from "../../src/core/document.js";
import {
  createWorkspaceState,
  parseWorkspaceState,
  serializeWorkspaceState,
  updateWorkspaceCell,
} from "../../src/core/workspace.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import type { StudyInstance } from "../../src/core/study-types.js";

const getDefinition = (type: string) => studyRegistry.get(type);

function persistedLayout(): { layout: PaneLayoutState; studies: StudyInstance[] } {
  const created = addPaneRelative(createEmptyPaneLayout(), MAIN_PANE_ID, "below");
  let layout = addStudyToPane(created.layout, "ema-1", created.paneId);
  const result = reconcilePaneLayout(
    layout,
    [
      {
        id: "volume-1",
        type: "volume",
        inputs: {},
        pane: "main",
        scale: "volume",
      },
      {
        id: "ema-1",
        type: "ema",
        inputs: { length: 21 },
        pane: "separate",
        scale: "price",
        paneId: created.paneId,
      },
    ],
    getDefinition,
  );
  layout = setPaneCollapsed(result.layout, created.paneId, true);
  const pane = layout.panes.find((item) => item.id === created.paneId)!;
  const scale = pane.scales[0]!;
  layout = setPaneScaleLog(layout, created.paneId, scale.id, true);
  layout = setPaneScaleRange(layout, created.paneId, scale.id, 12.5, 34.5);
  return { layout, studies: result.studies };
}

describe("pane persistence and migration", () => {
  it("round-trips pane order/heights/collapse/scales in chart documents", () => {
    const { layout, studies } = persistedLayout();
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      studies,
      paneLayout: layout,
    });
    const parsed = parseChartDocument(serializeChartDocument(document));
    expect(parsed).not.toBeNull();
    expect(parsed?.paneLayout?.panes.map((pane) => pane.id)).toEqual(layout.panes.map((pane) => pane.id));
    const emaPane = parsed?.paneLayout?.panes.find((pane) => pane.studyIds.includes("ema-1"));
    expect(emaPane?.collapsed).toBe(true);
    expect(emaPane?.scales[0]).toMatchObject({ manualRange: { min: 12.5, max: 34.5 }, side: "right", mode: "log" });
    const ema = parsed?.studies.find((study) => study.id === "ema-1");
    expect(ema?.paneId).toBe(emaPane?.id);
    expect(ema?.scaleId).toBe(emaPane?.scales[0]?.id);
  });

  it("migrates documents without pane layouts instead of inventing pane names", () => {
    const { studies } = persistedLayout();
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      studies,
      paneLayout: null,
    });
    const raw = JSON.parse(serializeChartDocument(document));
    delete raw.paneLayout;
    const parsed = parseChartDocument(JSON.stringify(raw));
    expect(parsed?.paneLayout).toBeNull();
    expect(parsed?.studies.find((study) => study.id === "ema-1")?.paneId).toBeTruthy();
  });

  it("persists an explicit No-scale choice without turning it back into a band scale", () => {
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      studies: [{
        id: "volume-pane",
        type: "volume",
        inputs: {},
        pane: "separate",
        scale: "volume",
        paneId: "pane-1",
        scaleId: null,
        noScale: true,
      }],
      paneLayout: null,
    });
    const parsed = parseChartDocument(serializeChartDocument(document));
    const study = parsed?.studies.find((item) => item.id === "volume-pane");
    expect(study?.scaleId).toBeNull();
  });

  it("persists pane layout per workspace cell without cross-cell sync", () => {
    const { layout, studies } = persistedLayout();
    let workspace = createWorkspaceState({ count: 2 });
    workspace = updateWorkspaceCell(workspace, "cell-1", { paneLayout: layout, studyInstances: studies });
    const restored = parseWorkspaceState(serializeWorkspaceState(workspace));
    expect(restored).not.toBeNull();
    const one = restored?.cells.find((cell) => cell.id === "cell-1")?.paneLayout;
    const two = restored?.cells.find((cell) => cell.id === "cell-2")?.paneLayout;
    expect(one?.panes.map((pane) => pane.id)).toEqual(layout.panes.map((pane) => pane.id));
    expect(one?.panes.find((pane) => pane.id !== MAIN_PANE_ID)?.collapsed).toBe(true);
    expect(one?.panes.find((pane) => pane.id !== MAIN_PANE_ID)?.scales[0]?.mode).toBe("log");
    expect(two).toBeNull();
  });
});
