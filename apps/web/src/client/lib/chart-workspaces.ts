/**
 * Named chart workspaces.
 *
 * Vela's `VelaWorkspace` owns ONE persisted state document. The terminal needs
 * several named documents per user (a "routine" per workspace, like Vela's own
 * product), so this module keeps the collection and the store actions operate on
 * it. The document itself is opaque here: Vela's `getState()`/`applyState()` own
 * its shape.
 */

import type {
  ChartWorkspaceCollection,
  ChartWorkspaceEntry,
} from "../types/layout.js";

/** The key Vela's old `persist: true` used. Read once to migrate existing users. */
export const LEGACY_VELA_STATE_KEY = "vela-workspace";

/** Local-only note: favorites were seeded at least once (so clearing them sticks). */
export const TIMEFRAME_FAVORITES_SEEDED_KEY = "terminal:chart:timeframe-favorites-seeded";

function id(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A fresh durable workspace identity. */
export function newChartWorkspaceId(): string {
  return id();
}

function readLegacyState(): Record<string, unknown> | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(LEGACY_VELA_STATE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function createChartWorkspaceEntry(
  name: string,
  state: Record<string, unknown> | null = null,
  now = Date.now(),
): ChartWorkspaceEntry {
  return {
    id: id(),
    name: name.trim() || "Workspace",
    createdAt: now,
    updatedAt: now,
    state,
  };
}

/** The default collection: one workspace, seeded from the old Vela key when present. */
export function createDefaultChartWorkspaces(now = Date.now()): ChartWorkspaceCollection {
  const first = createChartWorkspaceEntry("Workspace 1", readLegacyState(), now);
  return { workspaces: [first], activeId: first.id };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Accept only a structurally valid collection. Bad entries are dropped, duplicate
 * ids collapse, and the active id is repaired to a live entry.
 */
export function sanitizeChartWorkspaces(
  value: unknown,
  now = Date.now(),
): ChartWorkspaceCollection | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const rawList = Array.isArray(raw.workspaces) ? raw.workspaces : null;
  if (!rawList || rawList.length === 0) return null;

  const seen = new Set<string>();
  const workspaces: ChartWorkspaceEntry[] = [];
  rawList.forEach((item, index) => {
    const entry = asRecord(item);
    if (!entry) return;
    const entryId = typeof entry.id === "string" && entry.id.trim().length > 0
      ? entry.id.trim()
      : id();
    if (seen.has(entryId)) return;
    seen.add(entryId);
    const name = typeof entry.name === "string" && entry.name.trim().length > 0
      ? entry.name.trim()
      : `Workspace ${index + 1}`;
    const state = asRecord(entry.state);
    workspaces.push({
      id: entryId,
      name,
      createdAt: finiteNumber(entry.createdAt, now),
      updatedAt: finiteNumber(entry.updatedAt, now),
      state,
    });
  });

  if (workspaces.length === 0) return null;
  const first = workspaces[0];
  if (!first) return null;
  const activeId = typeof raw.activeId === "string" && seen.has(raw.activeId)
    ? raw.activeId
    : first.id;
  return { workspaces, activeId };
}

/** `Workspace N` with the smallest unused N. */
export function nextChartWorkspaceName(collection: ChartWorkspaceCollection): string {
  const used = new Set(collection.workspaces.map((workspace) => workspace.name));
  let n = collection.workspaces.length + 1;
  while (used.has(`Workspace ${n}`)) n += 1;
  return `Workspace ${n}`;
}

/** True for the boot collection before any chart has written a document. */
export function isPristineChartWorkspaces(
  collection: ChartWorkspaceCollection | null | undefined,
): boolean {
  return (
    collection !== null &&
    collection !== undefined &&
    collection.workspaces.length === 1 &&
    collection.workspaces[0]?.state === null
  );
}

/**
 * Local-first merge of two collections. The newer document per id wins, so an
 * edit made just before a tab closed is not replaced by an older server copy on
 * the next boot. Server order leads; local-only workspaces follow.
 */
export function mergeChartWorkspaces(
  local: ChartWorkspaceCollection | null | undefined,
  remote: ChartWorkspaceCollection | null | undefined,
): ChartWorkspaceCollection | null {
  if (!local) return remote ?? null;
  if (!remote) return local;

  const localById = new Map(local.workspaces.map((workspace) => [workspace.id, workspace]));
  const merged: ChartWorkspaceEntry[] = [];
  const seen = new Set<string>();

  for (const entry of remote.workspaces) {
    const localEntry = localById.get(entry.id);
    const winner = localEntry && localEntry.updatedAt > entry.updatedAt ? localEntry : entry;
    merged.push(winner);
    seen.add(entry.id);
  }
  for (const entry of local.workspaces) {
    if (!seen.has(entry.id)) merged.push(entry);
  }

  if (merged.length === 0) return null;
  const ids = new Set(merged.map((workspace) => workspace.id));
  const localActive = local.workspaces.find((workspace) => workspace.id === local.activeId);
  const remoteActive = remote.workspaces.find((workspace) => workspace.id === remote.activeId);
  const preferLocalActive =
    localActive !== undefined &&
    (remoteActive === undefined || localActive.updatedAt > remoteActive.updatedAt);
  const activeId = preferLocalActive
    ? local.activeId
    : ids.has(remote.activeId)
      ? remote.activeId
      : ids.has(local.activeId)
        ? local.activeId
        : (merged[0]?.id ?? "");
  return { workspaces: merged, activeId };
}

/** Deep clone an opaque JSON document (state documents are JSON by contract). */
export function cloneWorkspaceState(
  state: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!state) return null;
  try {
    return JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** How many charts a saved Vela document restores (fallback 1). */
export function chartCountOf(entry: ChartWorkspaceEntry): number {
  const charts = entry.state?.charts;
  return Array.isArray(charts) && charts.length > 0 ? charts.length : 1;
}
