/**
 * DOM-free pane layout contract.
 *
 * A pane owns its visible scales, hidden overlay scales, and source ids. The
 * main pane always exists. Heights are pixel hints normalized against the
 * current chart cell, with a scroll extent when the minimum stack exceeds the
 * cell.
 */

import { effectiveStudyConfig } from "./study-types.js";
import type { StudyInstance, StudyScale, StudySchema } from "./study-types.js";
import type { ScaleMode, ScaleRange, ScaleSide } from "./scale-model.js";
import type {
  PriceScaleFormat,
  PriceScaleSnapshot,
  ScaleDomain,
} from "./scale-source.js";
import type { PaneScaleMode } from "./types.js";

export type PaneScaleState = PriceScaleSnapshot;

export interface PaneState {
  id: string;
  /** Height hint in CSS pixels. Normalized against the current chart cell. */
  height: number;
  collapsed: boolean;
  main: boolean;
  studyIds: string[];
  /** Visible scales only. Overlay scales live in overlayScales. */
  scales: PaneScaleState[];
  /** Hidden overlay scales keyed by source id. */
  overlayScales?: Record<string, PaneScaleState>;
  mainSourceId?: string | null;
}

export interface PaneLayoutState {
  version: 2;
  panes: PaneState[];
}

export interface PaneLayoutMetrics {
  layout: PaneLayoutState;
  contentHeight: number;
  scrollExtent: number;
}

export const MAIN_PANE_ID = "main";
export const MAIN_SERIES_SOURCE_ID = "_seriesId";
export const MAIN_SCALE_ID = "scale-main-price";
export const PANE_MIN_HEIGHT = 72;
export const PANE_HEADER_HEIGHT = 26;
export const PANE_GAP = 0;
export const PANE_SCALE_AXIS_WIDTH = 64;
export const PANE_SCALE_AXIS_WIDTH_COMPACT = 56;
export const PANE_VISIBLE_SCALE_LIMIT = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function copyScale(scale: PriceScaleSnapshot): PriceScaleSnapshot {
  return {
    ...scale,
    margins: { ...scale.margins },
    manualRange: scale.manualRange ? { ...scale.manualRange } : null,
    ...(scale.overlay
      ? {
          overlay: {
            ...scale.overlay,
            ...(scale.overlay.fixedRange ? { fixedRange: { ...scale.overlay.fixedRange } } : {}),
          },
        }
      : {}),
  };
}

export function createScaleSnapshot(
  id: string,
  side: ScaleSide,
  domain: ScaleDomain,
  mode: ScaleMode = "normal",
  format: PriceScaleFormat = "price",
  axisVisible = true,
): PriceScaleSnapshot {
  return {
    id,
    side,
    mode,
    format,
    domain,
    axisVisible,
    mainSourceId: null,
    alignLabels: true,
    autoScale: true,
    lockScale: false,
    scaleSeriesOnly: false,
    invert: false,
    margins: { top: 0.1, bottom: 0.08 },
    manualRange: null,
  };
}

export function studyScaleSpec(mode: StudyScale): {
  domain: ScaleDomain;
  mode: ScaleMode;
  format: PriceScaleFormat;
} {
  switch (mode) {
    case "percent":
      return { domain: "price", mode: "percent", format: "percent" };
    case "bounded":
      return { domain: "bounded", mode: "normal", format: "number" };
    case "volume":
      return { domain: "volume", mode: "normal", format: "volume" };
    case "price":
    default:
      return { domain: "price", mode: "normal", format: "price" };
  }
}

export function scaleModeCompatible(scale: PriceScaleSnapshot, studyMode: StudyScale): boolean {
  switch (studyMode) {
    case "percent":
      return scale.domain === "price" && scale.mode === "percent";
    case "bounded":
      return scale.domain === "bounded";
    case "volume":
      return scale.domain === "volume";
    case "price":
    default:
      return scale.domain === "price" && (scale.mode === "normal" || scale.mode === "log");
  }
}

export function paneScaleMode(mode: StudyScale): StudyScale {
  return mode;
}

function uniqueScaleId(layout: PaneLayoutState, prefix: string): string {
  const used = new Set<string>();
  for (const pane of layout.panes) {
    for (const scale of pane.scales) used.add(scale.id);
    for (const scale of Object.values(pane.overlayScales ?? {})) used.add(scale.id);
  }
  let index = 1;
  let id = `${prefix}-${index}`;
  while (used.has(id)) {
    index += 1;
    id = `${prefix}-${index}`;
  }
  return id;
}

export function paneVisibleScales(pane: PaneState): PriceScaleSnapshot[] {
  return pane.scales.filter((scale) => scale.axisVisible !== false);
}

export function paneOverlayScales(pane: PaneState): PriceScaleSnapshot[] {
  return Object.values(pane.overlayScales ?? {});
}

export function paneAllScales(pane: PaneState): PriceScaleSnapshot[] {
  return [...pane.scales, ...paneOverlayScales(pane)];
}

export function visibleScaleCount(pane: PaneState): number {
  return pane.scales.filter((scale) => scale.axisVisible !== false).length;
}

export function chooseScaleSide(pane: PaneState): ScaleSide {
  const left = pane.scales.filter((scale) => scale.axisVisible !== false && scale.side === "left").length;
  const right = pane.scales.filter((scale) => scale.axisVisible !== false && scale.side === "right").length;
  return left < right ? "left" : "right";
}

export function canCreateVisibleScale(pane: PaneState): boolean {
  return visibleScaleCount(pane) < PANE_VISIBLE_SCALE_LIMIT;
}

export function createMainPane(): PaneState {
  return {
    id: MAIN_PANE_ID,
    height: 360,
    collapsed: false,
    main: true,
    studyIds: [],
    scales: [createScaleSnapshot(MAIN_SCALE_ID, "right", "price", "normal", "price")],
    overlayScales: {},
    mainSourceId: MAIN_SERIES_SOURCE_ID,
  };
}

export function createEmptyPaneLayout(): PaneLayoutState {
  return { version: 2, panes: [createMainPane()] };
}

export function nextPaneId(layout: PaneLayoutState): string {
  const used = new Set(layout.panes.map((pane) => pane.id));
  let index = 1;
  let id = `pane-${index}`;
  while (used.has(id)) {
    index += 1;
    id = `pane-${index}`;
  }
  return id;
}

export function paneById(layout: PaneLayoutState, paneId: string): PaneState | null {
  return layout.panes.find((pane) => pane.id === paneId) ?? null;
}

export function scaleById(
  layout: PaneLayoutState,
  paneId: string,
  scaleId: string,
): PaneScaleState | null {
  const pane = paneById(layout, paneId);
  if (!pane) return null;
  return pane.scales.find((scale) => scale.id === scaleId)
    ?? pane.overlayScales?.[scaleId]
    ?? Object.values(pane.overlayScales ?? {}).find((scale) => scale.id === scaleId)
    ?? null;
}

function addScaleSnapshot(
  layout: PaneLayoutState,
  paneId: string,
  scale: PriceScaleSnapshot,
  overlayKey?: string,
): { layout: PaneLayoutState; scaleId: string } {
  const pane = paneById(layout, paneId);
  if (!pane) return { layout, scaleId: "" };
  return {
    layout: {
      ...layout,
      panes: layout.panes.map((item) => {
        if (item.id !== paneId) return item;
        if (overlayKey) {
          return {
            ...item,
            overlayScales: { ...(item.overlayScales ?? {}), [overlayKey]: scale },
          };
        }
        return { ...item, scales: [...item.scales, scale] };
      }),
    },
    scaleId: scale.id,
  };
}

export function addPaneScale(
  layout: PaneLayoutState,
  paneId: string,
  side: ScaleSide,
  mode: StudyScale,
): { layout: PaneLayoutState; scaleId: string } {
  const pane = paneById(layout, paneId);
  if (!pane || !canCreateVisibleScale(pane)) return { layout, scaleId: "" };
  const spec = studyScaleSpec(mode);
  const scale = createScaleSnapshot(
    uniqueScaleId(layout, `scale-${paneId}-${side}`),
    side,
    spec.domain,
    spec.mode,
    spec.format,
  );
  return addScaleSnapshot(layout, paneId, scale);
}

function addOverlayScale(
  layout: PaneLayoutState,
  paneId: string,
  sourceId: string,
  mode: StudyScale,
): { layout: PaneLayoutState; scaleId: string } {
  const pane = paneById(layout, paneId);
  if (!pane) return { layout, scaleId: "" };
  const existing = pane.overlayScales?.[sourceId];
  if (existing) return { layout, scaleId: existing.id };
  const spec = studyScaleSpec(mode);
  const scale = createScaleSnapshot(
    uniqueScaleId(layout, `scale-overlay-${paneId}`),
    "right",
    spec.domain,
    spec.mode,
    spec.format,
    false,
  );
  scale.overlay = { heightFraction: 0.25, normalization: "visible-max" };
  scale.mainSourceId = sourceId;
  return addScaleSnapshot(layout, paneId, scale, sourceId);
}

function compatibleScale(
  pane: PaneState,
  studyMode: StudyScale,
  requestedId?: string | null,
): PriceScaleSnapshot | null {
  if (requestedId) {
    const requested = paneAllScales(pane).find((scale) => scale.id === requestedId);
    if (requested && scaleModeCompatible(requested, studyMode)) return requested;
  }
  return paneAllScales(pane).find((scale) => scaleModeCompatible(scale, studyMode)) ?? null;
}

function ensureStudyScale(
  layout: PaneLayoutState,
  pane: PaneState,
  study: StudyInstance,
  mode: StudyScale,
  band: boolean,
  forceScale = false,
): { layout: PaneLayoutState; scaleId: string | null } {
  // A main-pane band study always needs its private normalization scale.
  // "No scale" is meaningful for ordinary overlays/panes, but not for a band;
  // honoring it here makes volume bars disappear behind the price scale.
  if (band) {
    return addOverlayScale(layout, pane.id, study.id, mode);
  }
  if (study.noScale === true) return { layout, scaleId: null };
  if (study.scaleId === null && !forceScale) return { layout, scaleId: null };

  const existing = compatibleScale(pane, mode, study.scaleId);
  if (existing) return { layout, scaleId: existing.id };

  if (canCreateVisibleScale(pane)) {
    const side = chooseScaleSide(pane);
    const spec = studyScaleSpec(mode);
    const scale = createScaleSnapshot(
      uniqueScaleId(layout, `scale-${pane.id}-${side}`),
      side,
      spec.domain,
      spec.mode,
      spec.format,
    );
    scale.mainSourceId = study.id;
    return addScaleSnapshot(layout, pane.id, scale);
  }
  return addOverlayScale(layout, pane.id, study.id, mode);
}

function studyPlacement(
  layout: PaneLayoutState,
  study: StudyInstance,
  definition: StudySchema | null,
): { layout: PaneLayoutState; paneId: string; scaleId: string | null } {
  const initialConfig = definition ? effectiveStudyConfig(study, definition) : null;
  let paneId = study.paneId && paneById(layout, study.paneId) ? study.paneId : "";
  const currentPane = paneId ? paneById(layout, paneId) : null;
  if (paneId && study.pane === "main" && currentPane && !currentPane.main) {
    paneId = MAIN_PANE_ID;
  } else if (paneId && study.pane === "separate" && currentPane?.main) {
    paneId = nextPaneId(layout);
  }
  if (!paneId) {
    if (initialConfig?.pane === "main") paneId = MAIN_PANE_ID;
    else if (initialConfig?.pane === "separate") {
      paneId = `pane-${study.id}`;
      if (paneById(layout, paneId)) paneId = nextPaneId(layout);
    } else {
      paneId = MAIN_PANE_ID;
    }
  }
  let nextLayout = layout;
  let pane = paneById(nextLayout, paneId);
  if (!pane) {
    const newId = nextPaneId(nextLayout);
    pane = {
      id: newId,
      height: 180,
      collapsed: false,
      main: false,
      studyIds: [],
      scales: [],
      overlayScales: {},
      mainSourceId: null,
    };
    nextLayout = { ...nextLayout, panes: [...nextLayout.panes, pane] };
    paneId = newId;
  }
  const probe: StudyInstance = {
    ...study,
    paneId,
    pane: pane.main ? "main" : "separate",
  };
  const config = definition ? effectiveStudyConfig(probe, definition) : null;
  const mode: StudyScale = config?.scale ?? study.scale ?? "price";
  const band = pane.main && (config?.band ?? false);
  // A legacy main-band volume source may carry scaleId: null. Moving it into a
  // real pane must create a volume scale, not become an explicit No Scale.
  const forceScale = !pane.main && definition?.band === true && study.scaleId === null && study.noScale !== true;
  const scaleResult = ensureStudyScale(nextLayout, pane, probe, mode, band, forceScale);
  nextLayout = scaleResult.layout;
  return { layout: nextLayout, paneId, scaleId: scaleResult.scaleId };
}

function paneMainSource(pane: PaneState, studies: readonly StudyInstance[]): string | null {
  if (pane.main) return MAIN_SERIES_SOURCE_ID;
  return studies.find((study) => study.paneId === pane.id)?.id ?? null;
}

function cleanupLayout(
  layout: PaneLayoutState,
  studies: readonly StudyInstance[],
): PaneLayoutState {
  const byId = new Map(studies.map((study) => [study.id, study]));
  const panes = layout.panes
    .map((pane) => {
      const ids = pane.studyIds.filter((id) => byId.has(id));
      const referenced = new Set(ids.map((id) => byId.get(id)?.scaleId).filter((id): id is string => !!id));
      const scales = pane.scales.filter(
        (scale) => scale.id === MAIN_SCALE_ID || referenced.has(scale.id),
      );
      const overlay = Object.fromEntries(
        Object.entries(pane.overlayScales ?? {}).filter(
          ([sourceId, scale]) => ids.includes(sourceId) && referenced.has(scale.id),
        ),
      );
      return {
        ...pane,
        studyIds: ids,
        scales,
        overlayScales: overlay,
        mainSourceId: paneMainSource({ ...pane, studyIds: ids }, studies),
      };
    })
    .filter((pane) => pane.main || pane.studyIds.length > 0);
  return { ...layout, panes };
}

/**
 * Reconcile study membership after add/remove/config changes. Empty non-main
 * panes and unreferenced scales are removed, and every study receives a
 * paneId/scaleId.
 */
export function reconcilePaneLayout(
  input: PaneLayoutState | null | undefined,
  studies: readonly StudyInstance[],
  getDefinition: (type: string) => StudySchema | null | undefined,
): { layout: PaneLayoutState; studies: StudyInstance[] } {
  let layout: PaneLayoutState = input?.version === 2
    ? {
        version: 2,
        panes: input.panes.map((pane) => ({
          ...pane,
          studyIds: [],
          scales: pane.scales.map(copyScale),
          overlayScales: Object.fromEntries(
            Object.entries(pane.overlayScales ?? {}).map(([key, scale]) => [key, copyScale(scale)]),
          ),
        })),
      }
    : createEmptyPaneLayout();
  if (!layout.panes.some((pane) => pane.id === MAIN_PANE_ID)) {
    layout = { ...layout, panes: [createMainPane(), ...layout.panes] };
  }
  layout = {
    ...layout,
    panes: layout.panes.map((pane) => {
      const scales = pane.main
        ? pane.scales.length
          ? pane.scales
          : [createScaleSnapshot(MAIN_SCALE_ID, "right", "price", "normal", "price")]
        : pane.scales;
      return {
        ...pane,
        main: pane.id === MAIN_PANE_ID,
        studyIds: [],
        scales,
        overlayScales: pane.overlayScales ?? {},
      };
    }),
  };
  const updated: StudyInstance[] = [];
  for (const study of studies) {
    const definition = getDefinition(study.type) ?? null;
    const placed = studyPlacement(layout, study, definition);
    layout = placed.layout;
    const pane = paneById(layout, placed.paneId);
    if (!pane) {
      updated.push(study);
      continue;
    }
    const nextStudy: StudyInstance = {
      ...study,
      paneId: placed.paneId,
      scaleId: placed.scaleId,
      pane: pane.main ? "main" : "separate",
    };
    updated.push(nextStudy);
    pane.studyIds.push(study.id);
  }
  layout = cleanupLayout(layout, updated);
  return { layout, studies: updated };
}

export function addPaneRelative(
  layout: PaneLayoutState,
  referencePaneId: string,
  position: "above" | "below",
): { layout: PaneLayoutState; paneId: string } {
  const pane = paneById(layout, referencePaneId);
  if (!pane) return { layout, paneId: MAIN_PANE_ID };
  const id = nextPaneId(layout);
  const created: PaneState = {
    id,
    height: Math.max(PANE_MIN_HEIGHT, Math.round(pane.height * 0.5)),
    collapsed: false,
    main: false,
    studyIds: [],
    scales: [],
    overlayScales: {},
    mainSourceId: null,
  };
  const index = layout.panes.indexOf(pane);
  const panes = [...layout.panes];
  panes.splice(position === "above" ? index : index + 1, 0, created);
  return { layout: { ...layout, panes }, paneId: id };
}

export function removeStudyFromPanes(layout: PaneLayoutState, studyId: string): PaneLayoutState {
  return {
    ...layout,
    panes: layout.panes
      .map((pane) => ({
        ...pane,
        studyIds: pane.studyIds.filter((id) => id !== studyId),
        overlayScales: Object.fromEntries(
          Object.entries(pane.overlayScales ?? {}).filter(([sourceId]) => sourceId !== studyId),
        ),
      }))
      .filter((pane) => pane.main || pane.studyIds.length > 0),
  };
}

export function addStudyToPane(layout: PaneLayoutState, studyId: string, paneId: string): PaneLayoutState {
  if (!paneById(layout, paneId)) return layout;
  const detached: PaneLayoutState = {
    ...layout,
    panes: layout.panes.map((pane) => ({
      ...pane,
      studyIds: pane.studyIds.filter((id) => id !== studyId),
    })),
  };
  return {
    ...detached,
    panes: detached.panes
      .map((pane) =>
        pane.id === paneId
          ? { ...pane, studyIds: pane.studyIds.includes(studyId) ? pane.studyIds : [...pane.studyIds, studyId] }
          : pane,
      )
      .filter((pane) => pane.main || pane.studyIds.length > 0),
  };
}

/** Move one study, auto-removing the old pane when its last study leaves. */
export function moveStudyToPane(
  layout: PaneLayoutState,
  studyId: string,
  paneId: string,
): PaneLayoutState {
  return addStudyToPane(layout, studyId, paneId);
}

export function moveStudyRelative(
  layout: PaneLayoutState,
  studyId: string,
  referencePaneId: string,
  position: "above" | "below",
): { layout: PaneLayoutState; paneId: string } {
  const created = addPaneRelative(layout, referencePaneId, position);
  return { layout: addStudyToPane(created.layout, studyId, created.paneId), paneId: created.paneId };
}

export function reorderPane(
  layout: PaneLayoutState,
  paneId: string,
  direction: "up" | "down",
): PaneLayoutState {
  const index = layout.panes.findIndex((pane) => pane.id === paneId);
  if (index < 0) return layout;
  const nextIndex = direction === "up" ? index - 1 : index + 1;
  if (nextIndex < 0 || nextIndex >= layout.panes.length) return layout;
  const panes = [...layout.panes];
  const [pane] = panes.splice(index, 1);
  if (!pane) return layout;
  panes.splice(nextIndex, 0, pane);
  return { ...layout, panes };
}

export function deletePane(
  layout: PaneLayoutState,
  paneId: string,
): { layout: PaneLayoutState; removedStudyIds: string[] } {
  const pane = paneById(layout, paneId);
  if (!pane || pane.main) return { layout, removedStudyIds: [] };
  return {
    layout: { ...layout, panes: layout.panes.filter((item) => item.id !== paneId) },
    removedStudyIds: [...pane.studyIds],
  };
}

/** Panes visible for the transient maximize state. */
export function visiblePaneIds(layout: PaneLayoutState, maximizedPaneId: string | null): string[] {
  if (maximizedPaneId && paneById(layout, maximizedPaneId)) return [maximizedPaneId];
  return layout.panes.map((pane) => pane.id);
}

export function setPaneCollapsed(
  layout: PaneLayoutState,
  paneId: string,
  collapsed: boolean,
): PaneLayoutState {
  return {
    ...layout,
    panes: layout.panes.map((pane) => (pane.id === paneId ? { ...pane, collapsed } : pane)),
  };
}

export function setPaneHeight(
  layout: PaneLayoutState,
  paneId: string,
  height: number,
): PaneLayoutState {
  return {
    ...layout,
    panes: layout.panes.map((pane) =>
      pane.id === paneId ? { ...pane, height: Math.max(PANE_MIN_HEIGHT, finite(height, pane.height)) } : pane,
    ),
  };
}

/** Resize the boundary between two adjacent panes, preserving their sum. */
export function resizePaneBoundary(
  layout: PaneLayoutState,
  boundaryIndex: number,
  delta: number,
  minimum = PANE_MIN_HEIGHT,
): PaneLayoutState {
  if (!Number.isInteger(boundaryIndex) || boundaryIndex < 0 || boundaryIndex >= layout.panes.length - 1) {
    return layout;
  }
  const panes = layout.panes.map((pane) => ({ ...pane }));
  const left = panes[boundaryIndex];
  const right = panes[boundaryIndex + 1];
  if (!left || !right || left.collapsed || right.collapsed) return layout;
  const total = left.height + right.height;
  if (total < minimum * 2) return layout;
  const nextLeft = clamp(left.height + (Number.isFinite(delta) ? delta : 0), minimum, total - minimum);
  left.height = nextLeft;
  right.height = total - nextLeft;
  return { ...layout, panes };
}

export function setPaneScaleRange(
  layout: PaneLayoutState,
  paneId: string,
  scaleId: string,
  min: number | null,
  max: number | null,
): PaneLayoutState {
  // Manual range in **raw price units**; projected values are derived.
  const manualRange: ScaleRange | null =
    min == null || max == null || !Number.isFinite(min) || !Number.isFinite(max)
      ? null
      : { min, max };
  return {
    ...layout,
    panes: layout.panes.map((pane) => {
      if (pane.id !== paneId) return pane;
      const update = (scale: PriceScaleSnapshot): PriceScaleSnapshot =>
        scale.id === scaleId
          ? { ...scale, manualRange, autoScale: manualRange === null }
          : scale;
      return {
        ...pane,
        scales: pane.scales.map(update),
        overlayScales: Object.fromEntries(
          Object.entries(pane.overlayScales ?? {}).map(([key, scale]) => [key, update(scale)]),
        ),
      };
    }),
  };
}

export function resetPaneScaleRange(
  layout: PaneLayoutState,
  paneId: string,
  scaleId: string,
): PaneLayoutState {
  return setPaneScaleRange(layout, paneId, scaleId, null, null);
}

/** Change whether studies/overlays contribute to this scale's autoscale. */
export function setPaneScaleSeriesOnly(
  layout: PaneLayoutState,
  paneId: string,
  scaleId: string,
  enabled: boolean,
): PaneLayoutState {
  return {
    ...layout,
    panes: layout.panes.map((pane) =>
      pane.id === paneId
        ? {
            ...pane,
            scales: pane.scales.map((scale) =>
              scale.id === scaleId ? { ...scale, scaleSeriesOnly: enabled === true } : scale,
            ),
          }
        : pane,
    ),
  };
}

/** Change a pane scale projection. A projection change invalidates manual ranges. */
export function setPaneScaleLog(
  layout: PaneLayoutState,
  paneId: string,
  scaleId: string,
  log: boolean,
): PaneLayoutState {
  return {
    ...layout,
    panes: layout.panes.map((pane) =>
      pane.id === paneId
        ? {
            ...pane,
            scales: pane.scales.map((scale) =>
              scale.id === scaleId
                ? {
                    ...scale,
                    mode: log && (scale.domain === "price" || scale.domain === "volume") ? "log" : "normal",
                    manualRange: null,
                    autoScale: true,
                  }
                : scale,
            ),
          }
        : pane,
    ),
  };
}

/**
 * Normalize persisted height hints against the current cell. Collapsed panes
 * keep a header-only height. If the minimum stack does not fit, heights remain
 * at their minimum and the returned scrollExtent tells the shell how much of
 * the stack is off-screen.
 */
export function normalizePaneHeights(
  layout: PaneLayoutState,
  availableHeight: number,
  minimum = PANE_MIN_HEIGHT,
): PaneLayoutMetrics {
  const available = Math.max(0, Math.floor(availableHeight));
  const panes = layout.panes.map((pane) => ({
    ...pane,
    height: pane.collapsed
      ? PANE_HEADER_HEIGHT
      : Math.max(minimum, finite(pane.height, minimum)),
  }));
  let contentHeight = panes.reduce((sum, pane) => sum + pane.height, 0);
  if (contentHeight < available && contentHeight > 0) {
    const expanded = panes.filter((pane) => !pane.collapsed);
    const extra = available - contentHeight;
    const base = expanded.reduce((sum, pane) => sum + pane.height, 0);
    for (const pane of expanded) {
      pane.height += base > 0 ? (pane.height / base) * extra : extra / expanded.length;
    }
    contentHeight = available;
  } else if (contentHeight > available && contentHeight > 0) {
    const excess = contentHeight - available;
    const reducible = panes.reduce(
      (sum, pane) => sum + (pane.collapsed ? 0 : Math.max(0, pane.height - minimum)),
      0,
    );
    if (reducible > 0) {
      const ratio = Math.min(1, excess / reducible);
      for (const pane of panes) {
        if (pane.collapsed) continue;
        pane.height -= Math.max(0, pane.height - minimum) * ratio;
      }
      contentHeight = panes.reduce((sum, pane) => sum + pane.height, 0);
    }
    if (contentHeight > available + 1e-6) {
      return {
        layout: { ...layout, panes },
        contentHeight,
        scrollExtent: contentHeight - available,
      };
    }
    contentHeight = available;
  }
  return {
    layout: { ...layout, panes },
    contentHeight: Math.max(contentHeight, available),
    scrollExtent: 0,
  };
}

function parseScale(value: unknown): PriceScaleSnapshot | null {
  if (!isRecord(value) || typeof value.id !== "string") return null;
  const side: ScaleSide = value.side === "left" ? "left" : "right";
  const mode: ScaleMode =
    value.mode === "log" || value.mode === "percent" || value.mode === "indexed100"
      ? value.mode
      : "normal";
  const format: PriceScaleFormat =
    value.format === "percent" || value.format === "volume" || value.format === "number"
      ? value.format
      : "price";
  const domain: ScaleDomain =
    value.domain === "ratio" || value.domain === "volume" || value.domain === "bounded" || value.domain === "flag"
      ? value.domain
      : "price";
  const manualRange = isRecord(value.manualRange)
    && typeof value.manualRange.min === "number"
    && Number.isFinite(value.manualRange.min)
    && typeof value.manualRange.max === "number"
    && Number.isFinite(value.manualRange.max)
    && value.manualRange.max > value.manualRange.min
    ? { min: value.manualRange.min, max: value.manualRange.max }
    : null;
  const overlay = isRecord(value.overlay)
    ? {
        heightFraction: clamp(finite(value.overlay.heightFraction, 0.25), 0.05, 0.5),
        normalization: value.overlay.normalization === "fixed" ? "fixed" as const : "visible-max" as const,
        ...(isRecord(value.overlay.fixedRange)
          && typeof value.overlay.fixedRange.min === "number"
          && typeof value.overlay.fixedRange.max === "number"
          ? { fixedRange: { min: value.overlay.fixedRange.min, max: value.overlay.fixedRange.max } }
          : {}),
      }
    : undefined;
  return {
    id: value.id,
    side,
    mode,
    format,
    domain,
    axisVisible: value.axisVisible !== false,
    ...(overlay ? { overlay } : {}),
    mainSourceId: typeof value.mainSourceId === "string" ? value.mainSourceId : null,
    alignLabels: value.alignLabels !== false,
    autoScale: value.autoScale !== false && manualRange === null,
    lockScale: value.lockScale === true,
    scaleSeriesOnly: value.scaleSeriesOnly === true,
    invert: value.invert === true,
    margins: isRecord(value.margins)
      ? {
          top: clamp(finite(value.margins.top, 0.1), 0, 0.3),
          bottom: clamp(finite(value.margins.bottom, 0.08), 0, 0.3),
        }
      : { top: 0.1, bottom: 0.08 },
    manualRange,
  };
}

function migrateV1Scale(value: unknown): PriceScaleSnapshot | null {
  if (!isRecord(value) || typeof value.id !== "string") return null;
  const oldMode = value.mode === "percent" || value.mode === "bounded" || value.mode === "volume"
    ? value.mode
    : "price";
  const spec = studyScaleSpec(oldMode);
  const log = value.log === true && oldMode === "price";
  const manualRange = typeof value.min === "number"
    && Number.isFinite(value.min)
    && typeof value.max === "number"
    && Number.isFinite(value.max)
    && value.max > value.min
    ? { min: value.min, max: value.max }
    : null;
  return {
    id: value.id,
    side: value.side === "left" ? "left" : "right",
    mode: log ? "log" : spec.mode,
    format: spec.format,
    domain: spec.domain,
    axisVisible: true,
    mainSourceId: typeof value.mainSourceId === "string" ? value.mainSourceId : null,
    alignLabels: true,
    autoScale: manualRange === null,
    lockScale: false,
    scaleSeriesOnly: value.scaleSeriesOnly === true,
    invert: false,
    margins: { top: 0.1, bottom: 0.08 },
    manualRange,
  };
}

function copyPane(pane: PaneState): PaneState {
  return {
    ...pane,
    studyIds: [],
    scales: pane.scales.map(copyScale),
    overlayScales: Object.fromEntries(
      Object.entries(pane.overlayScales ?? {}).map(([key, scale]) => [key, copyScale(scale)]),
    ),
  };
}

export function parsePaneLayout(
  value: unknown,
  studies: readonly StudyInstance[],
  getDefinition: (type: string) => StudySchema | null | undefined,
): PaneLayoutState {
  if (!isRecord(value) || !Array.isArray(value.panes)) {
    return reconcilePaneLayout(createEmptyPaneLayout(), studies, getDefinition).layout;
  }
  const version = value.version === 1 ? 1 : 2;
  const panes: PaneState[] = [];
  const usedPaneIds = new Set<string>();
  for (const raw of value.panes.slice(0, 100)) {
    if (!isRecord(raw) || typeof raw.id !== "string" || usedPaneIds.has(raw.id)) continue;
    usedPaneIds.add(raw.id);
    const scales: PriceScaleSnapshot[] = [];
    const usedScaleIds = new Set<string>();
    if (Array.isArray(raw.scales)) {
      for (const rawScale of raw.scales.slice(0, 32)) {
        const scale = version === 1 ? migrateV1Scale(rawScale) : parseScale(rawScale);
        if (!scale || usedScaleIds.has(scale.id)) continue;
        usedScaleIds.add(scale.id);
        scales.push(scale);
      }
    }
    const overlayScales: Record<string, PriceScaleSnapshot> = {};
    if (isRecord(raw.overlayScales)) {
      for (const [sourceId, rawScale] of Object.entries(raw.overlayScales).slice(0, 32)) {
        const scale = version === 1
          ? (isRecord(rawScale) ? migrateV1Scale(rawScale) : null)
          : parseScale(rawScale);
        if (scale && !usedScaleIds.has(scale.id)) {
          usedScaleIds.add(scale.id);
          overlayScales[sourceId] = scale;
        }
      }
    }
    panes.push({
      id: raw.id,
      height: Math.max(PANE_MIN_HEIGHT, finite(raw.height, 180)),
      collapsed: raw.collapsed === true,
      main: raw.id === MAIN_PANE_ID,
      studyIds: [],
      scales,
      overlayScales,
      mainSourceId: typeof raw.mainSourceId === "string" ? raw.mainSourceId : null,
    });
  }
  const layout: PaneLayoutState = {
    version: 2,
    panes: panes.length ? panes : [createMainPane()],
  };
  return reconcilePaneLayout(layout, studies, getDefinition).layout;
}

export { copyPane as copyPaneState };
