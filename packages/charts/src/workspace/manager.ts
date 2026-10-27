/**
 * Workspace index and document manager.
 *
 * The index is separate from workspace documents. Documents are versioned and
 * treated as untrusted input. Writes are best-effort; read/write failures are
 * reported through hooks and never reject interactive calls.
 */

import { cloneChartSettings } from "../core/chart-settings.js";
import { createMemoryStorage, workspaceStorageKey, WORKSPACE_INDEX_STORAGE_KEY } from "./storage.js";
import type { AtlasStorage } from "./storage.js";
import {
  cloneWorkspaceState,
  createDefaultCellState,
  createDefaultWorkspaceState,
  parseWorkspaceState,
  serializeWorkspaceState,
  clampGridSize,
} from "./state.js";
import type { WorkspaceLayout, WorkspaceState, WorkspaceStateDefaults } from "./state.js";
import { DEFAULT_WORKSPACE_DEFAULTS } from "./state.js";
import { toError } from "./errors.js";
import type { CreateWorkspaceInput, WorkspaceCellSeed, WorkspaceMeta } from "./types.js";

const INDEX_VERSION = 1 as const;

interface WorkspaceIndexDocument {
  version: typeof INDEX_VERSION;
  activeId: string | null;
  workspaces: WorkspaceMeta[];
}

export interface WorkspaceManagerHooks {
  onError?(error: Error): void;
  onCreated?(meta: WorkspaceMeta): void;
  onRenamed?(meta: WorkspaceMeta): void;
  onDeleted?(meta: WorkspaceMeta): void;
  onActiveChanged?(meta: WorkspaceMeta): void | Promise<void>;
  onOpenPicker?(): void;
}

type WorkspaceManagerOptions = {
  storage?: AtlasStorage;
  persist?: boolean;
  persistKey?: string | null;
  defaults?: WorkspaceStateDefaults;
  seeds?: readonly WorkspaceCellSeed[];
  hooks?: WorkspaceManagerHooks;
};

export class WorkspaceManager {
  private storage: AtlasStorage;
  private readonly persist: boolean;
  private readonly indexKey: string;
  private readonly defaults: WorkspaceStateDefaults;
  private readonly seeds: readonly WorkspaceCellSeed[];
  private readonly hooks: WorkspaceManagerHooks;
  private readonly states = new Map<string, WorkspaceState>();
  private index: WorkspaceIndexDocument = {
    version: INDEX_VERSION,
    activeId: null,
    workspaces: [],
  };
  private initPromise: Promise<void> | null = null;
  private initialized = false;

  constructor(options: WorkspaceManagerOptions = {}) {
    this.storage = options.storage ?? createMemoryStorage();
    this.persist = options.persist !== false;
    this.indexKey = options.persistKey ?? WORKSPACE_INDEX_STORAGE_KEY;
    this.defaults = options.defaults ?? DEFAULT_WORKSPACE_DEFAULTS;
    this.seeds = options.seeds ?? [];
    this.hooks = options.hooks ?? {};
  }

  /** Load the index, restore the active workspace, and create a default when empty. */
  async initialize(preferredId?: string): Promise<void> {
    if (this.initialized) {
      if (preferredId && preferredId !== this.index.activeId) {
        await this.switch(preferredId);
      }
      return;
    }
    if (!this.initPromise) this.initPromise = this.doInitialize(preferredId);
    await this.initPromise;
  }

  list(): WorkspaceMeta[] {
    return this.index.workspaces.map(cloneMeta);
  }

  active(): WorkspaceMeta {
    const meta = this.index.workspaces.find((entry) => entry.id === this.index.activeId);
    if (!meta) throw new Error("No active workspace is available.");
    return cloneMeta(meta);
  }

  async create(input: CreateWorkspaceInput = {}): Promise<WorkspaceMeta> {
    await this.initialize();
    const meta = await this.createRecord(input, false);
    return cloneMeta(meta);
  }

  async rename(id: string, name: string): Promise<void> {
    await this.initialize();
    const meta = this.requireMeta(id);
    const normalized = name.trim();
    if (!normalized) throw new Error("Workspace names cannot be empty.");
    meta.name = normalized;
    meta.updatedAt = Date.now();
    await this.persistIndex();
    this.hooks.onRenamed?.(cloneMeta(meta));
  }

  async delete(id: string): Promise<void> {
    await this.initialize();
    const meta = this.requireMeta(id);
    this.index.workspaces = this.index.workspaces.filter((entry) => entry.id !== id);
    this.states.delete(id);
    await this.removeDocument(id);

    if (this.index.activeId === id) {
      const next = this.mostRecentlyOpened();
      if (next) {
        this.index.activeId = next.id;
        next.lastOpenedAt = Date.now();
      } else {
        this.index.activeId = null;
      }
      await this.persistIndex();
      this.hooks.onDeleted?.(cloneMeta(meta));
      if (next) {
        await this.hooks.onActiveChanged?.(cloneMeta(next));
      } else {
        const created = await this.createRecord({ name: "Workspace 1" }, true);
        await this.hooks.onActiveChanged?.(cloneMeta(created));
      }
      return;
    }

    await this.persistIndex();
    this.hooks.onDeleted?.(cloneMeta(meta));
  }

  async switch(id: string): Promise<void> {
    await this.initialize();
    const meta = this.requireMeta(id);
    this.index.activeId = id;
    meta.lastOpenedAt = Date.now();
    await this.persistIndex();
    await this.hooks.onActiveChanged?.(cloneMeta(meta));
  }

  /** Load and validate one workspace document compared with safe defaults. */
  async loadState(id: string): Promise<WorkspaceState> {
    const cached = this.states.get(id);
    if (cached) return cloneWorkspaceState(cached);

    if (!this.persist) {
      const fallback = this.defaultState();
      this.states.set(id, fallback);
      return cloneWorkspaceState(fallback);
    }

    let raw: string | null = null;
    try {
      raw = await this.storage.get(workspaceStorageKey(id));
    } catch (error) {
      this.report(toError(error));
      const fallback = this.defaultState();
      this.states.set(id, fallback);
      return cloneWorkspaceState(fallback);
    }

    if (raw == null) {
      this.report(new Error(`Workspace ${id} has no stored document; defaults were used.`));
      const fallback = this.defaultState();
      this.states.set(id, fallback);
      return cloneWorkspaceState(fallback);
    }

    const parsed = parseWorkspaceState(raw);
    if (!parsed) {
      this.report(new Error(`Workspace ${id} has a malformed document; defaults were used.`));
      const fallback = this.defaultState();
      this.states.set(id, fallback);
      return cloneWorkspaceState(fallback);
    }
    for (const warning of parsed.warnings) this.report(new Error(warning));
    this.states.set(id, parsed.state);
    return cloneWorkspaceState(parsed.state);
  }

  /** Replace the cached state and persist it best-effort. */
  async saveState(id: string, state: WorkspaceState): Promise<void> {
    const snapshot = cloneWorkspaceState(state);
    this.states.set(id, snapshot);
    const meta = this.index.workspaces.find((entry) => entry.id === id);
    if (meta) meta.updatedAt = Date.now();
    if (!this.persist) return;
    try {
      await this.storage.set(workspaceStorageKey(id), serializeWorkspaceState(snapshot));
    } catch (error) {
      this.report(toError(error));
    }
    await this.persistIndex();
  }

  openPicker(): void {
    if (!this.hooks.onOpenPicker) {
      throw new Error("No workspace picker is attached to this manager.");
    }
    this.hooks.onOpenPicker();
  }

  private async doInitialize(preferredId?: string): Promise<void> {
    let loaded: WorkspaceIndexDocument | null = null;
    if (this.persist) {
      try {
        const raw = await this.storage.get(this.indexKey);
        if (raw != null) {
          loaded = parseIndex(raw);
          if (!loaded) {
            this.report(new Error("The workspace index is malformed; defaults were used."));
            this.storage = createMemoryStorage();
          }
        }
      } catch (error) {
        this.report(toError(error));
        this.storage = createMemoryStorage();
      }
    }

    this.index = loaded ?? { version: INDEX_VERSION, activeId: null, workspaces: [] };
    if (this.index.workspaces.length === 0) {
      await this.createRecord({ name: "Workspace 1" }, true);
    } else {
      const preferred = preferredId
        ? this.index.workspaces.find((entry) => entry.id === preferredId)
        : undefined;
      const active = preferred ?? this.index.workspaces.find((entry) => entry.id === this.index.activeId);
      const chosen = active ?? this.mostRecentlyOpened();
      if (chosen) {
        this.index.activeId = chosen.id;
        chosen.lastOpenedAt = Date.now();
      }
      await this.persistIndex();
    }
    this.initialized = true;
  }

  private async createRecord(
    input: CreateWorkspaceInput = {},
    activate = false,
  ): Promise<WorkspaceMeta> {
    const now = Date.now();
    const name = input.name?.trim() || `Workspace ${this.index.workspaces.length + 1}`;
    const meta: WorkspaceMeta = {
      id: mintWorkspaceId(),
      name,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    };
    const layout = normalizeLayout(input.layout ?? this.defaults.layout);
    const state = createDefaultWorkspaceState({
      layout,
      header: this.defaults.header,
      symbol: input.symbol ?? this.defaults.symbol,
      timeframe: input.timeframe ?? this.defaults.timeframe,
      chartType: input.chartType ?? this.defaults.chartType,
    });
    applyCellSeeds(state, this.seeds, this.defaults);
    this.index.workspaces.push(meta);
    if (activate || !this.index.activeId) this.index.activeId = meta.id;
    this.states.set(meta.id, state);
    if (this.persist) {
      try {
        await this.storage.set(workspaceStorageKey(meta.id), serializeWorkspaceState(state));
      } catch (error) {
        this.report(toError(error));
      }
    }
    await this.persistIndex();
    this.hooks.onCreated?.(cloneMeta(meta));
    return meta;
  }

  private async persistIndex(): Promise<void> {
    if (!this.persist) return;
    const document: WorkspaceIndexDocument = {
      version: INDEX_VERSION,
      activeId: this.index.activeId,
      workspaces: this.index.workspaces.map(cloneMeta),
    };
    try {
      await this.storage.set(this.indexKey, JSON.stringify(document));
    } catch (error) {
      this.report(toError(error));
    }
  }

  private async removeDocument(id: string): Promise<void> {
    if (!this.persist || !this.storage.remove) return;
    try {
      await this.storage.remove(workspaceStorageKey(id));
    } catch (error) {
      this.report(toError(error));
    }
  }

  private requireMeta(id: string): WorkspaceMeta {
    const meta = this.index.workspaces.find((entry) => entry.id === id);
    if (!meta) throw new Error(`Unknown workspace "${id}".`);
    return meta;
  }

  private mostRecentlyOpened(): WorkspaceMeta | undefined {
    let best: WorkspaceMeta | undefined;
    for (const meta of this.index.workspaces) {
      if (!best || meta.lastOpenedAt > best.lastOpenedAt) best = meta;
    }
    return best;
  }

  private defaultState(): WorkspaceState {
    return createDefaultWorkspaceState(this.defaults);
  }

  private report(error: Error): void {
    this.hooks.onError?.(error);
  }
}

function parseIndex(raw: string): WorkspaceIndexDocument | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.version !== INDEX_VERSION || !Array.isArray(value.workspaces)) {
    return null;
  }
  const workspaces: WorkspaceMeta[] = [];
  const seen = new Set<string>();
  for (const candidate of value.workspaces) {
    const meta = parseMeta(candidate);
    if (!meta || seen.has(meta.id)) continue;
    seen.add(meta.id);
    workspaces.push(meta);
  }
  if (workspaces.length === 0) {
    return { version: INDEX_VERSION, activeId: null, workspaces };
  }
  const activeId =
    typeof value.activeId === "string" && workspaces.some((entry) => entry.id === value.activeId)
      ? value.activeId
      : mostRecentlyOpened(workspaces).id;
  return { version: INDEX_VERSION, activeId, workspaces };
}

function parseMeta(value: unknown): WorkspaceMeta | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id) return null;
  const name = typeof value.name === "string" && value.name.trim() ? value.name.trim() : "Workspace";
  const createdAt = finiteTimestamp(value.createdAt);
  const updatedAt = finiteTimestamp(value.updatedAt);
  const lastOpenedAt = finiteTimestamp(value.lastOpenedAt);
  if (createdAt === null || updatedAt === null || lastOpenedAt === null) return null;
  return { id: value.id, name, createdAt, updatedAt, lastOpenedAt };
}

function finiteTimestamp(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function mostRecentlyOpened(workspaces: readonly WorkspaceMeta[]): WorkspaceMeta {
  let best = workspaces[0];
  if (!best) throw new Error("Cannot choose an active workspace from an empty list.");
  for (const meta of workspaces) {
    if (meta.lastOpenedAt > best.lastOpenedAt) best = meta;
  }
  return best;
}

function normalizeLayout(layout: WorkspaceLayout): WorkspaceLayout {
  return {
    rows: clampGridSize(layout.rows),
    cols: clampGridSize(layout.cols),
  };
}

function applyCellSeeds(
  state: WorkspaceState,
  seeds: readonly WorkspaceCellSeed[],
  defaults: WorkspaceStateDefaults,
): void {
  if (seeds.length === 0) return;
  const used = new Set(state.cells.map((cell) => cell.id));
  seeds.forEach((seed, index) => {
    let cell = state.cells[index];
    if (!cell) {
      const id = nextCellId(used);
      cell = createDefaultCellState(id, defaults);
      state.cells.push(cell);
      used.add(id);
    }
    if (typeof seed.symbol === "string" && seed.symbol.trim()) cell.symbol = seed.symbol.trim();
    if (seed.timeframe !== undefined) cell.timeframe = seed.timeframe;
    if (seed.chartType !== undefined) cell.chartType = seed.chartType;
    if (seed.settings) cell.settings = cloneChartSettings(seed.settings);
    if (seed.chartTypeOptions) cell.chartTypeOptions = { ...seed.chartTypeOptions };
    if (seed.studies) cell.studies = JSON.parse(JSON.stringify(seed.studies)) as WorkspaceState["cells"][number]["studies"];
    if (seed.drawings) cell.drawings = JSON.parse(JSON.stringify(seed.drawings)) as WorkspaceState["cells"][number]["drawings"];
    if (seed.paneLayout !== undefined) {
      cell.paneLayout = seed.paneLayout
        ? JSON.parse(JSON.stringify(seed.paneLayout)) as WorkspaceState["cells"][number]["paneLayout"]
        : null;
    }
    if (seed.viewport !== undefined) cell.viewport = seed.viewport ? { ...seed.viewport } : null;
    if (typeof seed.legendCollapsed === "boolean") cell.legendCollapsed = seed.legendCollapsed;
    if (seed.ext) cell.ext = JSON.parse(JSON.stringify(seed.ext)) as Record<string, unknown>;
  });
  if (!state.cells.some((cell) => cell.id === state.activeCellId)) {
    const active = state.cells[0];
    if (active) state.activeCellId = active.id;
  }
}

function nextCellId(used: Set<string>): string {
  for (let index = 1; index <= 16; index += 1) {
    const id = `cell-${index}`;
    if (!used.has(id)) return id;
  }
  throw new Error("A workspace cannot contain more than 16 cells.");
}

function cloneMeta(meta: WorkspaceMeta): WorkspaceMeta {
  return { ...meta };
}

function mintWorkspaceId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
    return `ws-${cryptoApi.randomUUID()}`;
  }
  return `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
