/**
 * DOM-free pane/scale layout contract.
 *
 * Panes are ordered top-to-bottom and never named in the UI. A pane exists only
 * while it contains at least one study; the main price pane is the sole
 * non-removable pane. Heights are pixel hints normalized against the current
 * chart cell, with a scroll extent when the minimum stack exceeds the cell.
 */

import { effectiveStudyConfig } from "./study-types.js";
import type { StudyDefinition, StudyInstance, StudyScale } from "./study-types.js";
import type { PaneScaleMode, PaneScaleSide } from "./types.js";

export interface PaneScaleState {
  id: string;
  side: PaneScaleSide;
  mode: PaneScaleMode;
  /** Use logarithmic projection for price/percent scales. */
  log: boolean;
  /**
   * Manual range in **raw price units** (Step 2). Null means autoscale.
   * Legacy documents stored projected units here; T10 owns the migration.
   */
  min: number | null;
  max: number | null;
  /** Exclude studies/overlays from this scale's autoscale. Default false. */
  scaleSeriesOnly?: boolean;
}

export interface PaneState {
  id: string;
  /** Height hint in CSS pixels. Normalized against the current chart cell. */
  height: number;
  collapsed: boolean;
  main: boolean;
  studyIds: string[];
  /** Non-study sources owned by this pane, currently compare overlays. */
  compareIds?: string[];
  scales: PaneScaleState[];
}

export interface PaneLayoutState {
  version: 1;
  panes: PaneState[];
}

export interface PaneLayoutMetrics {
  layout: PaneLayoutState;
  contentHeight: number;
  scrollExtent: number;
}

export const MAIN_PANE_ID = "main";
export const PANE_MIN_HEIGHT = 72;
export const PANE_HEADER_HEIGHT = 26;
export const PANE_GAP = 0;
export const PANE_SCALE_AXIS_WIDTH = 64;
export const PANE_SCALE_AXIS_WIDTH_COMPACT = 56;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function paneScaleMode(mode: StudyScale): PaneScaleMode {
  return mode;
}

export function scaleModeCompatible(scaleMode: PaneScaleMode, studyMode: StudyScale): boolean {
  return scaleMode === studyMode;
}

function uniqueScaleId(layout: PaneLayoutState, prefix: string): string {
  const used = new Set<string>();
  for (const pane of layout.panes) for (const scale of pane.scales) used.add(scale.id);
  let index = 1;
  let id = `${prefix}-${index}`;
  while (used.has(id)) {
    index += 1;
    id = `${prefix}-${index}`;
  }
  return id;
}

function createScale(layout: PaneLayoutState, prefix: string, side: PaneScaleSide, mode: PaneScaleMode): PaneScaleState {
  return { id: uniqueScaleId(layout, prefix), side, mode, log: false, min: null, max: null, scaleSeriesOnly: false };
}

export function createMainPane(): PaneState {
  return {
    id: MAIN_PANE_ID,
    height: 360,
    collapsed: false,
    main: true,
    studyIds: [],
    scales: [{ id: "scale-main-price", side: "right", mode: "price", log: false, min: null, max: null, scaleSeriesOnly: false }],
  };
}

export function createEmptyPaneLayout(): PaneLayoutState {
  return { version: 1, panes: [createMainPane()] };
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
  return paneById(layout, paneId)?.scales.find((scale) => scale.id === scaleId) ?? null;
}

export function addPaneScale(
  layout: PaneLayoutState,
  paneId: string,
  side: PaneScaleSide,
  mode: PaneScaleMode,
): { layout: PaneLayoutState; scaleId: string } {
  const pane = paneById(layout, paneId);
  if (!pane) return { layout, scaleId: "" };
  const scale = createScale(layout, `scale-${paneId}-${side}`, side, mode);
  return {
    layout: {
      ...layout,
      panes: layout.panes.map((item) =>
        item.id === paneId ? { ...item, scales: [...item.scales, scale] } : item,
      ),
    },
    scaleId: scale.id,
  };
}

function compatibleScale(pane: PaneState, mode: PaneScaleMode, requestedId?: string | null): PaneScaleState | null {
  if (requestedId) {
    const requested = pane.scales.find((scale) => scale.id === requestedId);
    if (requested && scaleModeCompatible(requested.mode, mode)) return requested;
  }
  return pane.scales.find((scale) => scaleModeCompatible(scale.mode, mode)) ?? null;
}

function ensureStudyScale(
  layout: PaneLayoutState,
  pane: PaneState,
  study: StudyInstance,
  mode: PaneScaleMode,
  band: boolean,
  forceScale = false,
): { layout: PaneLayoutState; scaleId: string | null } {
  if (band) return { layout, scaleId: null };
  if (study.noScale === true) return { layout, scaleId: null };
  if (study.scaleId === null && !forceScale) return { layout, scaleId: null };
  const existing = compatibleScale(pane, mode, study.scaleId);
  if (existing) return { layout, scaleId: existing.id };
  const created = addPaneScale(layout, pane.id, "right", mode);
  return { layout: created.layout, scaleId: created.scaleId };
}

function studyPlacement(
  layout: PaneLayoutState,
  study: StudyInstance,
  definition: StudyDefinition | null,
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
      compareIds: [],
      scales: [],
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
  const mode: PaneScaleMode = config?.scale ?? study.scale ?? "price";
  const band = pane.main && (config?.band ?? false);
  // A volume study in the main band carries `scaleId: null` because the band
  // uses private normalization. Moving it into a pane must create a real pane
  // scale rather than interpreting that null as an explicit No-scale choice.
  const forceScale = !pane.main && definition?.band === true && study.scaleId === null && study.noScale !== true;
  const scaleResult = ensureStudyScale(nextLayout, pane, probe, mode, band, forceScale);
  nextLayout = scaleResult.layout;
  return { layout: nextLayout, paneId, scaleId: scaleResult.scaleId };
}

/**
 * Reconcile study membership after add/remove/config changes. Empty non-main
 * panes are removed, scale assignments are repaired, and every study receives
 * a paneId/scaleId. Maximize state is intentionally not part of this state.
 */
export function reconcilePaneLayout(
  input: PaneLayoutState | null | undefined,
  studies: readonly StudyInstance[],
  getDefinition: (type: string) => StudyDefinition | null | undefined,
): { layout: PaneLayoutState; studies: StudyInstance[] } {
  let layout: PaneLayoutState = input?.version === 1
    ? { version: 1, panes: input.panes.map((pane) => ({ ...pane, studyIds: [], compareIds: [...(pane.compareIds ?? [])], scales: pane.scales.map((scale) => ({ ...scale })) })) }
    : createEmptyPaneLayout();
  if (!layout.panes.some((pane) => pane.id === MAIN_PANE_ID)) {
    layout = { ...layout, panes: [createMainPane(), ...layout.panes] };
  }
  layout = {
    ...layout,
    panes: layout.panes.map((pane) => ({
      ...pane,
      main: pane.id === MAIN_PANE_ID,
      studyIds: [],
      scales: pane.main
        ? pane.scales.length
          ? pane.scales
          : [{ id: "scale-main-price", side: "right", mode: "price", log: false, min: null, max: null, scaleSeriesOnly: false }]
        : pane.scales,
    })),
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
  layout = {
    ...layout,
    panes: layout.panes.filter((pane) => pane.main || pane.studyIds.length > 0 || (pane.compareIds?.length ?? 0) > 0),
  };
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
    compareIds: [],
    scales: [],
  };
  const index = layout.panes.indexOf(pane);
  const panes = [...layout.panes];
  panes.splice(position === "above" ? index : index + 1, 0, created);
  return { layout: { ...layout, panes }, paneId: id };
}

export function addCompareToPane(
  layout: PaneLayoutState,
  paneId: string,
  compareId: string,
): PaneLayoutState {
  if (!paneById(layout, paneId)) return layout;
  return {
    ...layout,
    panes: layout.panes.map((pane) =>
      pane.id === paneId
        ? { ...pane, compareIds: pane.compareIds?.includes(compareId) ? pane.compareIds : [...(pane.compareIds ?? []), compareId] }
        : pane,
    ),
  };
}

/** Remove compare ownership and drop any now-empty compare-only panes. */
export function removeCompareFromPanes(layout: PaneLayoutState, compareId: string): PaneLayoutState {
  return {
    ...layout,
    panes: layout.panes
      .map((pane) => ({ ...pane, compareIds: (pane.compareIds ?? []).filter((id) => id !== compareId) }))
      .filter((pane) => pane.main || pane.studyIds.length > 0 || (pane.compareIds?.length ?? 0) > 0),
  };
}

export function removeStudyFromPanes(layout: PaneLayoutState, studyId: string): PaneLayoutState {
  return {
    ...layout,
    panes: layout.panes
      .map((pane) => ({ ...pane, studyIds: pane.studyIds.filter((id) => id !== studyId) }))
      .filter((pane) => pane.main || pane.studyIds.length > 0 || (pane.compareIds?.length ?? 0) > 0),
  };
}

export function addStudyToPane(layout: PaneLayoutState, studyId: string, paneId: string): PaneLayoutState {
  if (!paneById(layout, paneId)) return layout;
  // Detach first without pruning so an empty destination pane survives until
  // the study has been inserted.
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
      .filter((pane) => pane.main || pane.studyIds.length > 0 || (pane.compareIds?.length ?? 0) > 0),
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
                    min: min == null || !Number.isFinite(min) ? null : min,
                    max: max == null || !Number.isFinite(max) ? null : max,
                  }
                : scale,
            ),
          }
        : pane,
    ),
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
                ? { ...scale, log: log === true, min: null, max: null }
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

export function parsePaneLayout(
  value: unknown,
  studies: readonly StudyInstance[],
  getDefinition: (type: string) => StudyDefinition | null | undefined,
): PaneLayoutState {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.panes)) {
    return reconcilePaneLayout(createEmptyPaneLayout(), studies, getDefinition).layout;
  }
  const panes: PaneState[] = [];
  const usedPaneIds = new Set<string>();
  for (const raw of value.panes.slice(0, 100)) {
    if (!isRecord(raw) || typeof raw.id !== "string" || usedPaneIds.has(raw.id)) continue;
    usedPaneIds.add(raw.id);
    const scales: PaneScaleState[] = [];
    const usedScaleIds = new Set<string>();
    if (Array.isArray(raw.scales)) {
      for (const rawScale of raw.scales.slice(0, 32)) {
        if (!isRecord(rawScale) || typeof rawScale.id !== "string" || usedScaleIds.has(rawScale.id)) continue;
        const side = rawScale.side === "left" ? "left" : "right";
        const mode =
          rawScale.mode === "percent" || rawScale.mode === "bounded" || rawScale.mode === "volume"
            ? rawScale.mode
            : "price";
        usedScaleIds.add(rawScale.id);
        scales.push({
          id: rawScale.id,
          side,
          mode,
          log: rawScale.log === true,
          min: typeof rawScale.min === "number" && Number.isFinite(rawScale.min) ? rawScale.min : null,
          max: typeof rawScale.max === "number" && Number.isFinite(rawScale.max) ? rawScale.max : null,
          scaleSeriesOnly: rawScale.scaleSeriesOnly === true,
        });
      }
    }
    panes.push({
      id: raw.id,
      height: Math.max(PANE_MIN_HEIGHT, finite(raw.height, 180)),
      collapsed: raw.collapsed === true,
      main: raw.id === MAIN_PANE_ID,
      studyIds: [],
      compareIds: Array.isArray(raw.compareIds)
        ? raw.compareIds.filter((id): id is string => typeof id === "string").slice(0, 32)
        : [],
      scales,
    });
  }
  const layout: PaneLayoutState = {
    version: 1,
    panes: panes.length ? panes : [createMainPane()],
  };
  return reconcilePaneLayout(layout, studies, getDefinition).layout;
}
