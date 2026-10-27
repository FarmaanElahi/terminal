/**
 * Atlas workspace surface.
 *
 * The workspace owns state, persistence, shared chrome, cells, docks, keymap,
 * replay, and extension points. Chart instances remain the per-cell rendering
 * and data surface.
 */

import { DRAWING_DOCUMENT_VERSION } from "../core/drawings.js";
import { cloneChartSettings } from "../core/chart-settings.js";
import type { ChartFeed } from "../core/feed.js";
import { MarketDataFeed } from "../core/market-data-feed.js";
import type { MarketDataProvider } from "../core/provider.js";
import { isChartType } from "../core/chart-types.js";
import { formatTimeframe, isTimeframe, parseTimeframe } from "../core/timeframe.js";
import type { ChartType, Timeframe } from "../core/types.js";
import { WorkspaceCellImpl } from "./cell.js";
import type { CellSyncChange, WorkspaceCellHooks } from "./cell.js";
import type { DockPlacement, DockPlacementState, DockState, WorkspaceDocks } from "./dock.js";
import { WorkspaceDockController } from "./dock-controller.js";
import { notImplemented, toError, WorkspaceDestroyedError } from "./errors.js";
import type { WorkspaceEvents } from "./events.js";
import { WorkspaceGrid } from "./grid.js";
import { WorkspaceHeader } from "./header.js";
import { WorkspaceKeymapController } from "./keymap-controller.js";
import type { WorkspaceKeymap } from "./keymap.js";
import { WorkspaceEmitter } from "./lifecycle.js";
import { WorkspaceManager } from "./manager.js";
import { resolveWorkspaceOptions } from "./options.js";
import type { AtlasWorkspaceOptions, ResolvedWorkspaceOptions } from "./options.js";
import { WorkspacePicker } from "./picker.js";
import type { WorkspaceReplayController } from "./replay.js";
import { WorkspaceReplay } from "./replay-controller.js";
import {
  cloneWorkspaceState,
  createDefaultCellState,
  createDefaultWorkspaceState,
  isGridSize,
  normalizeWorkspaceState,
} from "./state.js";
import type {
  WorkspaceCellState,
  WorkspaceLayout,
  WorkspaceState,
  WorkspaceStateDefaults,
  WorkspaceSync,
} from "./state.js";
import { isThemeName } from "./theme.js";
import type { ThemeName } from "./theme.js";
import type { Unsubscribe, WorkspaceCell } from "./types.js";
import { createDocksStub } from "./stubs.js";

const ROOT_CLASS = "atlas-workspace";
const LOADING_CLASS = "atlas-workspace__loading";
const BODY_CLASS = "atlas-workspace__body";
const SAVE_DEBOUNCE_MS = 500;

interface FeedSetup {
  feed: ChartFeed | null;
  owned: MarketDataFeed | null;
  error: Error | null;
}

export class AtlasWorkspace {
  /** Host supplied by the caller; retained for chrome and action contexts. */
  private readonly host: HTMLElement;
  private readonly document: Document;
  private readonly options: ResolvedWorkspaceOptions;
  private readonly root: HTMLElement;
  private readonly emitter = new WorkspaceEmitter<WorkspaceEvents>();
  /** Shared feed used by every cell. */
  private readonly feed: ChartFeed | null;
  private readonly ownedFeed: MarketDataFeed | null;
  private readonly setupError: Error | null;
  private readonly readyPromise: Promise<void>;
  private readonly runtimeCells = new Map<string, WorkspaceCellImpl>();
  private readonly pendingSync = new Map<string, Map<string, () => void>>();
  private state: WorkspaceState;
  private theme: ThemeName;
  private grid: WorkspaceGrid | null = null;
  private picker: WorkspacePicker | null = null;
  private header: WorkspaceHeader | null = null;
  private main: HTMLElement | null = null;
  private center: HTMLElement | null = null;
  private leftDock: HTMLElement | null = null;
  private rightDock: HTMLElement | null = null;
  private bottomDock: HTMLElement | null = null;
  private dockController: WorkspaceDockController | null = null;
  private activeWorkspaceId: string | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private keymapController: WorkspaceKeymapController | null = null;
  private replayController: WorkspaceReplay | null = null;
  private loading: HTMLElement | null = null;
  private body: HTMLElement | null = null;
  private suppressSync = 0;
  private destroyed = false;
  private isReady = false;

  readonly workspaces: WorkspaceManager;
  keymap: WorkspaceKeymap;
  docks: WorkspaceDocks;
  readonly replay: WorkspaceReplayController;

  constructor(host: HTMLElement, options: AtlasWorkspaceOptions = {}) {
    if (!isHostElement(host)) {
      throw new TypeError("AtlasWorkspace requires a host HTMLElement.");
    }

    const resolved = resolveWorkspaceOptions(options);
    this.host = host;
    this.document = resolveDocument(host);
    this.options = resolved;
    this.theme = resolved.theme;
    this.state = createDefaultWorkspaceState(this.stateDefaults());
    this.root = this.createShell();
    applyThemeTokens(this.root, this.theme);
    this.renderLoadingShell();
    host.appendChild(this.root);

    const setup = createFeedSetup(resolved);
    this.feed = setup.feed;
    this.ownedFeed = setup.owned;
    this.setupError = setup.error;

    this.workspaces = new WorkspaceManager({
      storage: resolved.storage,
      persist: resolved.persist,
      persistKey: resolved.persistKey,
      defaults: this.stateDefaults(),
      seeds: resolved.cells,
      hooks: {
        onError: (error) => this.reportError(error),
        onCreated: (meta) => this.emitter.emit("workspace:created", { meta }),
        onRenamed: (meta) => this.emitter.emit("workspace:renamed", { meta }),
        onDeleted: (meta) => this.emitter.emit("workspace:deleted", { id: meta.id }),
        onActiveChanged: (meta) => this.activateWorkspace(meta.id),
        onOpenPicker: () => {
          if (!this.destroyed) this.picker?.open();
        },
      },
    });
    this.picker = new WorkspacePicker({
      host: this.root,
      manager: this.workspaces,
      theme: resolved.theme,
    });
    this.keymapController = new WorkspaceKeymapController({
      workspace: this,
      host: this.root,
      document: this.document,
      onError: (error) => this.reportError(error),
      openSymbolSearch: (query) => this.header?.openSymbolSearch(query),
      openIntervalPalette: (seed) => this.header?.openIntervalPalette(seed),
    });
    this.keymap = this.keymapController;
    this.docks = createDocksStub(this);
    this.replayController = new WorkspaceReplay({
      workspace: this,
      onEvent: (event, state) => {
        this.emitter.emit(event, { state });
      },
    });
    this.replay = this.replayController;

    this.readyPromise = Promise.resolve().then(() => this.initializeWorkspace());
    // A caller may never observe readiness when setup fails; mark the rejection
    // handled while still returning the original promise from whenReady().
    void this.readyPromise.catch(() => {});
  }

  /** Resolves after state restoration and the initial workspace shell are ready. */
  whenReady(): Promise<void> {
    return this.readyPromise;
  }

  get ready(): boolean {
    return this.isReady;
  }

  on<K extends keyof WorkspaceEvents>(
    event: K,
    listener: (payload: WorkspaceEvents[K]) => void,
  ): Unsubscribe {
    if (this.destroyed) throw new WorkspaceDestroyedError("ws.on");
    return this.emitter.on(event, listener);
  }

  getTheme(): ThemeName {
    return this.theme;
  }

  getHost(): HTMLElement {
    return this.host;
  }

  notifyError(error: Error): void {
    this.reportError(error);
  }

  toast(message: string): void {
    this.assertAlive("ws.toast");
    const existing = this.root.children[0];
    if (existing && existing.hasAttribute("data-atlas-workspace-toast")) existing.remove();
    const toast = this.document.createElement("div");
    toast.setAttribute("data-atlas-workspace-toast", "");
    toast.setAttribute("role", "status");
    toast.textContent = message;
    toast.style.position = "absolute";
    toast.style.bottom = "14px";
    toast.style.left = "50%";
    toast.style.transform = "translateX(-50%)";
    toast.style.zIndex = "140";
    toast.style.padding = "6px 10px";
    toast.style.borderRadius = "6px";
    toast.style.background = "var(--atlas-toast, #202735)";
    toast.style.color = "var(--atlas-text, #e7eaf0)";
    toast.style.border = "1px solid var(--atlas-border, #2d3440)";
    this.root.appendChild(toast);
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      toast.remove();
      this.toastTimer = null;
    }, 2600);
  }

  setTheme(theme: ThemeName): void {
    this.assertAlive("ws.setTheme");
    if (!isThemeName(theme)) throw new TypeError(`Unsupported workspace theme "${String(theme)}".`);
    if (this.theme === theme) return;
    this.theme = theme;
    applyThemeTokens(this.root, theme);
    for (const cell of this.runtimeCells.values()) cell.applyTheme(theme);
    this.header?.setTheme(theme);
    this.picker?.setTheme(theme);
    this.dockController?.setTheme(theme);
    this.emitter.emit("theme:changed", { theme });
  }

  getState(): WorkspaceState {
    this.assertAlive("ws.getState");
    this.captureMountedCells();
    return cloneWorkspaceState(this.state);
  }

  applyState(state: WorkspaceState): void {
    this.assertAlive("ws.applyState");
    const parsed = normalizeWorkspaceState(state);
    if (!parsed) {
      this.reportError(new Error("applyState rejected a malformed workspace document."));
      return;
    }
    for (const warning of parsed.warnings) this.reportError(new Error(warning));
    const previousLayout = this.state.layout;
    const previousActive = this.state.activeCellId;
    this.suppressSync += 1;
    this.state = parsed.state;
    this.ensureCellSlots();
    this.ensureActiveVisible();
    if (this.isReady) this.mountWorkspace();
    else this.syncRuntimeCells();
    this.suppressSync -= 1;
    this.scheduleStateChange();
    if (previousActive !== this.state.activeCellId) {
      const active = this.runtimeCells.get(this.state.activeCellId);
      if (active) this.emitter.emit("cell:active", { cell: active });
    }
    if (previousLayout.rows !== this.state.layout.rows || previousLayout.cols !== this.state.layout.cols) {
      this.emitter.emit("layout:changed", { layout: { ...this.state.layout } });
    }
  }

  getLayout(): WorkspaceLayout {
    this.assertAlive("ws.getLayout");
    return { ...this.state.layout };
  }

  setLayout(layout: { rows: number; cols: number }): void {
    this.assertAlive("ws.setLayout");
    if (this.options.layout === false) {
      throw new Error("Layout controls are disabled in single-chart mode.");
    }
    if (!isGridSize(layout.rows) || !isGridSize(layout.cols)) {
      throw new TypeError("Workspace layout rows and cols must be integers from 1 to 4.");
    }
    if (layout.rows === this.state.layout.rows && layout.cols === this.state.layout.cols) {
      return;
    }
    const previousActive = this.state.activeCellId;
    this.state.layout = { rows: layout.rows, cols: layout.cols };
    this.ensureCellSlots();
    this.ensureActiveVisible();
    this.scheduleStateChange();
    if (this.isReady) {
      this.syncRuntimeCells();
      this.refreshGrid();
    }
    this.emitter.emit("layout:changed", { layout: { ...this.state.layout } });
    if (previousActive !== this.state.activeCellId) {
      const active = this.runtimeCells.get(this.state.activeCellId);
      if (active) this.emitter.emit("cell:active", { cell: active });
    }
  }

  cells(): WorkspaceCell[] {
    this.assertAlive("ws.cells");
    const cells: WorkspaceCell[] = [];
    for (const cell of this.state.cells) {
      const runtime = this.runtimeCells.get(cell.id);
      if (runtime) cells.push(runtime);
    }
    return cells;
  }

  getCell(id: string): WorkspaceCell | null {
    this.assertAlive("ws.getCell");
    return this.runtimeCells.get(id) ?? null;
  }

  get activeCell(): WorkspaceCell {
    this.assertAlive("ws.activeCell");
    const cell = this.runtimeCells.get(this.state.activeCellId);
    if (!cell) throw new Error("The active workspace cell is not available.");
    return cell;
  }

  setActiveCell(id: string): void {
    this.assertAlive("ws.setActiveCell");
    if (id === this.state.activeCellId) return;
    const index = this.state.cells.findIndex((cell) => cell.id === id);
    if (index < 0 || index >= this.visibleCount()) {
      throw new Error(`Cell "${id}" is not a visible workspace cell.`);
    }
    this.state.activeCellId = id;
    this.refreshActiveVisuals();
    this.header?.refresh();
    const cell = this.runtimeCells.get(id);
    if (cell) this.emitter.emit("cell:active", { cell });
    this.replayController?.syncActiveCell();
    this.scheduleStateChange();
  }

  setSymbol(symbol: string): void {
    this.assertAlive("ws.setSymbol");
    const normalized = symbol.trim();
    if (!normalized) throw new Error("Symbol cannot be empty.");
    this.activeCellImpl().setSymbol(normalized);
  }

  setTimeframe(timeframe: Timeframe): void {
    this.assertAlive("ws.setTimeframe");
    if (!isTimeframe(timeframe)) throw new Error(`Invalid timeframe "${String(timeframe)}".`);
    this.activeCellImpl().setTimeframe(timeframe);
  }

  setChartType(type: ChartType): void {
    this.assertAlive("ws.setChartType");
    if (!isChartType(type)) throw new Error(`Invalid chart type "${String(type)}".`);
    this.activeCellImpl().setChartType(type);
  }

  addIndicator(type: string): void {
    this.assertAlive("ws.addIndicator");
    this.activeCellImpl().addIndicator(type);
  }

  removeIndicator(id: string): void {
    this.assertAlive("ws.removeIndicator");
    this.activeCellImpl().removeIndicator(id);
  }

  setSyncFlag(key: keyof WorkspaceSync, value: boolean): void {
    this.assertAlive("ws.setSyncFlag");
    if (!(key in this.state.sync)) throw new Error(`Unknown sync flag "${String(key)}".`);
    if (this.state.sync[key] === value) return;
    this.state.sync[key] = value;
    this.scheduleStateChange();
  }

  getSync(): WorkspaceSync {
    this.assertAlive("ws.getSync");
    return { ...this.state.sync };
  }

  getDockState(): DockState {
    this.assertAlive("ws.getDockState");
    return {
      left: cloneDockPlacement(this.state.docks.left),
      right: cloneDockPlacement(this.state.docks.right),
      bottom: cloneDockPlacement(this.state.docks.bottom),
    };
  }

  updateDockPlacement(placement: DockPlacement, state: DockPlacementState): void {
    this.assertAlive("ws.updateDockPlacement");
    this.state.docks[placement] = { ...state };
    this.scheduleStateChange();
  }

  requestSave(): void {
    this.assertAlive("ws.requestSave");
    this.scheduleStateChange();
  }

  getKeymapOverrides(): Record<string, readonly string[]> {
    this.assertAlive("ws.getKeymapOverrides");
    return Object.fromEntries(
      Object.entries(this.state.keymap.overrides).map(([id, keys]) => [id, [...keys]]),
    );
  }

  setKeymapOverrides(overrides: Record<string, readonly string[]>): void {
    this.assertAlive("ws.setKeymapOverrides");
    this.state.keymap.overrides = Object.fromEntries(
      Object.entries(overrides)
        .filter(([id, keys]) => id.length > 0 && keys.length > 0)
        .map(([id, keys]) => [id, [...keys]]),
    );
    this.scheduleStateChange();
  }

  isSingleChartMode(): boolean {
    return this.options.layout === false;
  }

  getTimeframeFavorites(symbol: string): readonly Timeframe[] {
    this.assertAlive("ws.getTimeframeFavorites");
    return parseFavorites(this.state.favorites.timeframes[symbol]);
  }

  setTimeframeFavorites(symbol: string, timeframes: readonly Timeframe[]): void {
    this.assertAlive("ws.setTimeframeFavorites");
    const normalized: string[] = [];
    for (const timeframe of timeframes) {
      const parsed = parseTimeframe(timeframe);
      if (!parsed) continue;
      const formatted = formatTimeframe(parsed);
      if (!normalized.includes(formatted)) normalized.push(formatted);
    }
    if (normalized.length) this.state.favorites.timeframes[symbol] = normalized;
    else delete this.state.favorites.timeframes[symbol];
    this.scheduleStateChange();
  }

  toggleTimeframeFavorite(symbol: string, timeframe: Timeframe): void {
    this.assertAlive("ws.toggleTimeframeFavorite");
    const parsed = parseTimeframe(timeframe);
    if (!parsed) return;
    const formatted = formatTimeframe(parsed);
    const current = this.getTimeframeFavorites(symbol).map((item) => formatTimeframe(item));
    const next = current.includes(formatted)
      ? current.filter((item) => item !== formatted)
      : [...current, formatted];
    const parsedNext: Timeframe[] = [];
    for (const item of next) {
      const candidate = parseTimeframe(item);
      if (candidate) parsedNext.push(candidate);
    }
    this.setTimeframeFavorites(symbol, parsedNext);
  }

  refreshContributions(): void {
    this.assertAlive("ws.refreshContributions");
    this.dockController?.refresh();
    this.header?.refresh();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.replayController?.destroy();
    this.replayController = null;
    this.destroyRuntimeCells();
    this.flushState();
    this.destroyed = true;
    this.isReady = false;
    this.header?.destroy();
    this.header = null;
    this.keymapController?.destroy();
    this.keymapController = null;
    this.dockController?.destroy();
    this.dockController = null;
    this.picker?.destroy();
    this.picker = null;
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    this.grid?.destroy();
    this.grid = null;
    try {
      this.root.remove();
    } finally {
      try {
        // A host-supplied feed is used as-is and is never destroyed here.
        this.ownedFeed?.destroy();
      } finally {
        this.emitter.clear();
        this.loading = null;
        this.body = null;
      }
    }
  }

  private async initializeWorkspace(): Promise<void> {
    if (this.destroyed) return;
    if (this.setupError) {
      this.setShellState("error");
      this.emitter.emit("error", { error: this.setupError });
      throw this.setupError;
    }

    try {
      await this.workspaces.initialize(this.options.workspaceId ?? undefined);
      const meta = this.workspaces.active();
      this.activeWorkspaceId = meta.id;
      this.state = await this.workspaces.loadState(meta.id);
    } catch (error) {
      const failure = toError(error);
      if (!this.destroyed) {
        this.setShellState("error");
        this.emitter.emit("error", { error: failure });
      }
      throw failure;
    }

    if (this.destroyed) return;
    this.setShellState("ready");
    this.mountWorkspace();
    this.isReady = true;
    this.emitter.emit("ready", { workspace: this });
  }

  private async activateWorkspace(id: string): Promise<void> {
    if (this.destroyed) return;
    this.replayController?.stop();
    if (this.activeWorkspaceId && this.activeWorkspaceId !== id) {
      this.destroyRuntimeCells();
      this.flushState();
    }
    this.activeWorkspaceId = id;
    this.state = await this.workspaces.loadState(id);
    if (this.destroyed) return;
    if (this.isReady) this.mountWorkspace();
    this.emitter.emit("workspace:switched", { meta: this.workspaces.active() });
    this.emitStateChanged();
  }

  private mountWorkspace(): void {
    if (!this.body) return;
    this.ensureCellSlots();
    this.syncRuntimeCells();
    this.syncHeader();
    this.ensureWorkspaceShell();
    if (!this.grid) {
      this.grid = new WorkspaceGrid(this.document);
      this.center?.appendChild(this.grid.element);
    }
    this.refreshGrid();
    this.replayController?.syncCells();
    if (!this.dockController && this.main) {
      this.dockController = new WorkspaceDockController({
        workspace: this,
        document: this.document,
        placements: {
          left: this.leftDock ?? this.document.createElement("div"),
          right: this.rightDock ?? this.document.createElement("div"),
          bottom: this.bottomDock ?? this.document.createElement("div"),
        },
        main: this.main,
        body: this.body,
        onError: (error) => this.reportError(error),
        onDockOpened: (id, placement) => this.emitter.emit("dock:opened", { id, placement }),
        onDockClosed: (placement) => this.emitter.emit("dock:closed", { placement }),
      });
      this.docks = this.dockController;
    } else {
      this.dockController?.refresh();
    }
    this.header?.refresh();
  }

  private ensureWorkspaceShell(): void {
    if (!this.body) return;
    if (!this.main) {
      const main = this.document.createElement("div");
      main.className = "atlas-workspace-main";
      main.setAttribute("data-atlas-workspace-main", "");
      main.style.position = "relative";
      main.style.display = "flex";
      main.style.flexDirection = "row";
      main.style.flex = "1 1 auto";
      main.style.minWidth = "0";
      main.style.minHeight = "0";
      main.style.overflow = "hidden";
      this.body.appendChild(main);
      this.main = main;
    }
    if (!this.center) {
      const left = this.document.createElement("div");
      left.className = "atlas-workspace-dock atlas-workspace-dock--left";
      left.setAttribute("data-atlas-workspace-dock", "left");
      left.style.display = "none";
      const center = this.document.createElement("div");
      center.className = "atlas-workspace-center";
      center.setAttribute("data-atlas-workspace-center", "");
      center.style.position = "relative";
      center.style.display = "flex";
      center.style.flex = "1 1 auto";
      center.style.minWidth = "0";
      center.style.minHeight = "0";
      center.style.overflow = "hidden";
      const right = this.document.createElement("div");
      right.className = "atlas-workspace-dock atlas-workspace-dock--right";
      right.setAttribute("data-atlas-workspace-dock", "right");
      right.style.display = "none";
      this.main.appendChild(left);
      this.main.appendChild(center);
      this.main.appendChild(right);
      this.leftDock = left;
      this.center = center;
      this.rightDock = right;
    }
    if (!this.bottomDock) {
      const bottom = this.document.createElement("div");
      bottom.className = "atlas-workspace-dock atlas-workspace-dock--bottom";
      bottom.setAttribute("data-atlas-workspace-dock", "bottom");
      bottom.style.display = "none";
      this.body.appendChild(bottom);
      this.bottomDock = bottom;
    }
  }

  private syncHeader(): void {
    if (!this.body) return;
    if (!this.state.chrome.header) {
      this.header?.destroy();
      this.header = null;
      return;
    }
    if (!this.header) {
      this.header = new WorkspaceHeader(this, { document: this.document });
      const first = this.body.children[0];
      if (first && typeof this.body.insertBefore === "function") {
        this.body.insertBefore(this.header.element, first);
      } else {
        this.body.appendChild(this.header.element);
      }
    } else {
      this.header.refresh();
    }
  }

  private syncRuntimeCells(): void {
    const wanted = new Set(this.state.cells.map((cell) => cell.id));
    for (const [id, cell] of [...this.runtimeCells]) {
      if (wanted.has(id)) continue;
      cell.destroy();
      this.runtimeCells.delete(id);
      this.pendingSync.delete(id);
      this.emitter.emit("cell:destroyed", { cell });
    }
    for (const cellState of this.state.cells) {
      const existing = this.runtimeCells.get(cellState.id);
      if (existing) {
        existing.setState(cellState);
        continue;
      }
      const cell = new WorkspaceCellImpl(cellState, this.document, this.cellHooks());
      this.runtimeCells.set(cellState.id, cell);
      this.emitter.emit("cell:created", { cell });
    }
    this.ensureActiveVisible();
    this.refreshActiveVisuals();
  }

  private refreshGrid(): void {
    this.grid?.setLayout(this.state.layout);
    const visibleCount = this.visibleCount();
    const visible: WorkspaceCellImpl[] = [];
    for (let index = 0; index < visibleCount; index += 1) {
      const stateCell = this.state.cells[index];
      if (!stateCell) continue;
      const cell = this.runtimeCells.get(stateCell.id);
      if (!cell) continue;
      visible.push(cell);
      if (!cell.chart) cell.mount();
      cell.setActiveVisual(cell.id === this.state.activeCellId);
    }
    for (const cell of this.runtimeCells.values()) {
      if (!visible.includes(cell)) {
        cell.unmount();
        cell.setActiveVisual(false);
        this.pendingSync.delete(cell.id);
      }
    }
    this.grid?.setCells(visible);
    this.replayController?.syncCells();
  }

  private refreshActiveVisuals(): void {
    for (const cell of this.runtimeCells.values()) {
      cell.setActiveVisual(cell.id === this.state.activeCellId);
    }
  }

  private ensureCellSlots(): void {
    const count = this.visibleCount();
    while (this.state.cells.length < count) {
      const source = this.activeCellState() ?? this.state.cells[this.state.cells.length - 1];
      const id = this.nextCellId();
      const seed = source
        ? seedCellState(source, id)
        : createDefaultCellState(id, this.stateDefaults());
      this.state.cells.push(seed);
    }
  }

  private ensureActiveVisible(): void {
    const count = this.visibleCount();
    const index = this.state.cells.findIndex((cell) => cell.id === this.state.activeCellId);
    if (index >= 0 && index < count) return;
    const next = this.state.cells[Math.min(Math.max(0, count - 1), this.state.cells.length - 1)];
    if (next) this.state.activeCellId = next.id;
    else {
      const seed = createDefaultCellState("cell-1", this.stateDefaults());
      this.state.cells.push(seed);
      this.state.activeCellId = seed.id;
    }
  }

  private nextCellId(): string {
    const used = new Set(this.state.cells.map((cell) => cell.id));
    for (let index = 1; index <= 16; index += 1) {
      const id = `cell-${index}`;
      if (!used.has(id)) return id;
    }
    throw new Error("A workspace cannot contain more than 16 cells.");
  }

  private activeCellState(): WorkspaceCellState | undefined {
    return this.state.cells.find((cell) => cell.id === this.state.activeCellId);
  }

  private activeCellImpl(): WorkspaceCellImpl {
    const cell = this.runtimeCells.get(this.state.activeCellId);
    if (!cell) throw new Error("The active workspace cell is not mounted.");
    return cell;
  }

  private visibleCount(): number {
    return this.state.layout.rows * this.state.layout.cols;
  }

  private captureMountedCells(): void {
    // Chart events keep state current; this is a defensive sync for fields that
    // only change through public chart API calls.
    for (const cell of this.runtimeCells.values()) {
      if (cell.chart) cell.state.viewport = cell.chart.getViewport();
    }
  }

  private cellHooks(): WorkspaceCellHooks {
    return {
      getFeed: () => this.feed,
      getTheme: () => this.getTheme(),
      getScriptResolver: () => this.options.scriptResolver,
      isActive: (id) => id === this.state.activeCellId,
      isSyncSuppressed: () => this.suppressSync > 0,
      activate: (id) => {
        try {
          this.setActiveCell(id);
        } catch {
          // A dormant cell cannot be activated.
        }
      },
      stateChanged: () => {
        this.header?.refresh();
        this.scheduleStateChange();
      },
      loadingChanged: (cell, loading) => this.handleCellLoading(cell, loading),
      sync: (origin, change) => this.applySync(origin, change),
      error: (_cell, error) => this.reportError(error),
    };
  }

  private applySync(origin: WorkspaceCellImpl, change: CellSyncChange): void {
    if (!this.isReady || this.suppressSync > 0 || origin.id !== this.state.activeCellId) return;
    const sync = this.state.sync;
    const visible = this.visibleCells();
    for (const target of visible) {
      if (target.id === origin.id) continue;
      switch (change.type) {
        case "symbol":
          if (sync.symbol) {
            this.queueCellAction(target, "symbol", () => target.setSymbol(change.symbol));
          }
          if (sync.interval) {
            this.queueCellAction(target, "interval", () => target.setTimeframe(change.timeframe));
          }
          break;
        case "style":
          if (sync.style) {
            this.queueCellAction(target, "style", () => target.applyStyle(change.settings));
          }
          break;
        case "time":
          if (sync.time) {
            this.queueCellAction(target, "time", () => {
              target.applyTimeRange(change.fromTime, change.toTime);
            });
          }
          break;
        case "crosshair":
          if (sync.crosshair && !target.isLoading) {
            target.applyCrosshair(change.time);
          }
          break;
      }
    }
  }

  private queueCellAction(cell: WorkspaceCellImpl, key: string, action: () => void): void {
    if (!cell.chart) return;
    if (!cell.isLoading) {
      action();
      return;
    }
    let pending = this.pendingSync.get(cell.id);
    if (!pending) {
      pending = new Map<string, () => void>();
      this.pendingSync.set(cell.id, pending);
    }
    pending.set(key, action);
  }

  private handleCellLoading(cell: WorkspaceCellImpl, loading: boolean): void {
    if (loading) return;
    const pending = this.pendingSync.get(cell.id);
    if (pending) {
      this.pendingSync.delete(cell.id);
      for (const action of pending.values()) action();
    }
    this.replayController?.syncCells();
  }

  private visibleCells(): WorkspaceCellImpl[] {
    const cells: WorkspaceCellImpl[] = [];
    const count = this.visibleCount();
    for (let index = 0; index < count; index += 1) {
      const stateCell = this.state.cells[index];
      if (!stateCell) continue;
      const cell = this.runtimeCells.get(stateCell.id);
      if (cell) cells.push(cell);
    }
    return cells;
  }

  private destroyRuntimeCells(): void {
    for (const cell of this.runtimeCells.values()) cell.destroy();
    this.runtimeCells.clear();
    this.pendingSync.clear();
    this.grid?.setCells([]);
  }

  private scheduleStateChange(): void {
    if (this.destroyed || !this.isReady) return;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.emitStateChanged();
      this.persistState();
    }, SAVE_DEBOUNCE_MS);
  }

  private emitStateChanged(): void {
    if (this.destroyed) return;
    this.emitter.emit("state:changed", { state: cloneWorkspaceState(this.state) });
  }

  private persistState(): void {
    if (!this.activeWorkspaceId || this.destroyed) return;
    void this.workspaces.saveState(this.activeWorkspaceId, cloneWorkspaceState(this.state));
  }

  private flushState(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.activeWorkspaceId) {
      void this.workspaces.saveState(this.activeWorkspaceId, cloneWorkspaceState(this.state));
    }
  }

  private reportError(error: Error): void {
    if (this.destroyed) return;
    this.emitter.emit("error", { error });
  }

  private assertAlive(method: string): void {
    if (this.destroyed) throw new WorkspaceDestroyedError(method);
  }

  private stateDefaults(): WorkspaceStateDefaults {
    const layout = this.options.layout === false
      ? { rows: 1, cols: 1 }
      : { ...this.options.layout };
    return {
      layout,
      header: this.options.header,
      symbol: this.options.symbol,
      timeframe: this.options.timeframe,
      chartType: this.options.chartType,
    };
  }

  private createShell(): HTMLElement {
    const root = this.document.createElement("div");
    root.className = ROOT_CLASS;
    root.setAttribute("data-atlas-workspace", "");
    root.setAttribute("data-atlas-workspace-state", "loading");
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Chart workspace");
    root.setAttribute("aria-busy", "true");
    root.style.position = "relative";
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.display = "block";
    return root;
  }

  private renderLoadingShell(): void {
    const loading = this.document.createElement("div");
    loading.className = LOADING_CLASS;
    loading.setAttribute("data-atlas-workspace-loading", "");
    loading.setAttribute("role", "status");
    loading.setAttribute("aria-live", "polite");
    loading.textContent = "Loading workspace…";
    loading.style.position = "absolute";
    loading.style.inset = "0";
    loading.style.display = "flex";
    this.root.appendChild(loading);
    this.loading = loading;
  }

  private setShellState(state: "ready" | "error"): void {
    this.root.setAttribute("data-atlas-workspace-state", state);
    this.root.setAttribute("aria-busy", "false");

    if (state === "error") {
      const loading = this.loading;
      if (!loading) return;
      loading.setAttribute("data-atlas-workspace-error", "");
      loading.setAttribute("role", "alert");
      loading.textContent = "Workspace failed to load.";
      return;
    }

    this.loading?.remove();
    this.loading = null;
    if (this.body) return;
    const body = this.document.createElement("div");
    body.className = BODY_CLASS;
    body.setAttribute("data-atlas-workspace-body", "");
    body.style.position = "relative";
    body.style.display = "flex";
    body.style.flexDirection = "column";
    body.style.width = "100%";
    body.style.height = "100%";
    body.style.minWidth = "0";
    body.style.minHeight = "0";
    body.style.overflow = "hidden";
    this.root.appendChild(body);
    this.body = body;
  }
}

function parseFavorites(values: readonly string[] | undefined): Timeframe[] {
  if (!values) return [];
  const parsed: Timeframe[] = [];
  for (const value of values) {
    const timeframe = parseTimeframe(value);
    if (timeframe) parsed.push(timeframe);
  }
  return parsed;
}

function applyThemeTokens(root: HTMLElement, theme: ThemeName): void {
  root.setAttribute("data-atlas-theme", theme);
  // Chrome tokens mirror the chart THEMES palette so canvas, header, and dock
  // surfaces stay in one visual system. Hosts can still override any token.
  const palette = theme === "light"
    ? {
        surface: "#f8f5ed",
        text: "#20272c",
        border: "#d8d1c3",
        header: "#f8f5ed",
        panel: "#f8f5ed",
        cell: "#f7f4ec",
        dock: "#f8f5ed",
        rail: "#ffffff",
        button: "#ffffff",
        input: "#ffffff",
        accent: "#a56a25",
        accentSoft: "rgba(165, 106, 37, 0.10)",
        accentText: "#fff9ee",
        toast: "#f8f5ed",
        cellActive: "#a56a25",
        cellRibbon: "#a56a25",
        workspaceBorder: "#d8d1c3",
        layoutCell: "#ffffff",
        dockActive: "rgba(165, 106, 37, 0.10)",
        muted: "#68747b",
        faint: "#988f7f",
        borderSoft: "#e6dfd2",
        up: "#177f63",
        upSoft: "rgba(23, 127, 99, 0.12)",
        scrim: "rgba(58, 48, 32, 0.24)",
        shadow: "0 18px 50px rgba(58, 48, 32, 0.18)",
      }
    : {
        surface: "#10161c",
        text: "#e5ebee",
        border: "#24303a",
        header: "#10161c",
        panel: "#10161c",
        cell: "#0c1116",
        dock: "#10161c",
        rail: "#161f27",
        button: "#161f27",
        input: "#161f27",
        accent: "#d7a45f",
        accentSoft: "rgba(215, 164, 95, 0.13)",
        accentText: "#181006",
        toast: "#10161c",
        cellActive: "#d7a45f",
        cellRibbon: "#d7a45f",
        workspaceBorder: "#24303a",
        layoutCell: "#161f27",
        dockActive: "rgba(215, 164, 95, 0.13)",
        muted: "#8998a3",
        faint: "#5c6c77",
        borderSoft: "#1a242c",
        up: "#52c7a4",
        upSoft: "rgba(82, 199, 164, 0.14)",
        scrim: "rgba(3, 6, 9, 0.56)",
        shadow: "0 18px 50px rgba(0, 0, 0, 0.45)",
      };
  setToken(root, "--atlas-surface", palette.surface);
  setToken(root, "--atlas-text", palette.text);
  setToken(root, "--atlas-border", palette.border);
  setToken(root, "--atlas-header-background", palette.header);
  setToken(root, "--atlas-panel-background", palette.panel);
  setToken(root, "--atlas-cell-background", palette.cell);
  setToken(root, "--atlas-dock-background", palette.dock);
  setToken(root, "--atlas-dock-rail", palette.rail);
  setToken(root, "--atlas-dock-active", palette.dockActive);
  setToken(root, "--atlas-button", palette.button);
  setToken(root, "--atlas-input", palette.input);
  setToken(root, "--atlas-accent", palette.accent);
  setToken(root, "--atlas-accent-soft", palette.accentSoft);
  setToken(root, "--atlas-accent-text", palette.accentText);
  setToken(root, "--atlas-toast", palette.toast);
  setToken(root, "--atlas-cell-active", palette.cellActive);
  setToken(root, "--atlas-cell-ribbon", palette.cellRibbon);
  setToken(root, "--atlas-workspace-border", palette.workspaceBorder);
  setToken(root, "--atlas-layout-cell", palette.layoutCell);
  setToken(root, "--atlas-muted", palette.muted);
  setToken(root, "--atlas-faint", palette.faint);
  setToken(root, "--atlas-border-soft", palette.borderSoft);
  setToken(root, "--atlas-up", palette.up);
  setToken(root, "--atlas-up-soft", palette.upSoft);
  setToken(root, "--atlas-scrim", palette.scrim);
  setToken(root, "--atlas-shadow", palette.shadow);
  root.style.color = `var(--atlas-text, ${palette.text})`;
}

function setToken(element: HTMLElement, name: string, value: string): void {
  const style = element.style as CSSStyleDeclaration & {
    setProperty?: (property: string, tokenValue: string) => void;
  };
  if (typeof style.setProperty === "function") style.setProperty(name, value);
}

function cloneDockPlacement(state: DockPlacementState | null): DockPlacementState | null {
  return state ? { ...state } : null;
}

function seedCellState(source: WorkspaceCellState, id: string): WorkspaceCellState {
  return {
    id,
    symbol: source.symbol,
    timeframe: source.timeframe,
    chartType: source.chartType,
    settings: cloneChartSettings(source.settings),
    chartTypeOptions: { ...source.chartTypeOptions },
    studies: JSON.parse(JSON.stringify(source.studies)) as WorkspaceCellState["studies"],
    // New cells never inherit drawings.
    drawings: { version: DRAWING_DOCUMENT_VERSION, byKey: {} },
    paneLayout: source.paneLayout
      ? JSON.parse(JSON.stringify(source.paneLayout)) as WorkspaceCellState["paneLayout"]
      : null,
    viewport: null,
    ...(source.legendCollapsed !== undefined ? { legendCollapsed: source.legendCollapsed } : {}),
  };
}

function createFeedSetup(options: ResolvedWorkspaceOptions): FeedSetup {
  if (options.feed) {
    return { feed: options.feed, owned: null, error: null };
  }

  try {
    const providers: Record<string, MarketDataProvider> = {};
    for (const [name, factory] of Object.entries(options.providers)) {
      if (typeof factory !== "function") {
        throw new TypeError(`Market data provider factory "${name}" must be a function.`);
      }
      providers[name] = factory();
    }
    const feed = new MarketDataFeed({ providers });
    return { feed, owned: feed, error: null };
  } catch (error) {
    return { feed: null, owned: null, error: toError(error) };
  }
}

function isHostElement(value: unknown): value is HTMLElement {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { appendChild?: unknown }).appendChild === "function"
  );
}

function resolveDocument(host: HTMLElement): Document {
  const owner = host.ownerDocument;
  if (owner) return owner;
  if (typeof document !== "undefined") return document;
  throw new Error("AtlasWorkspace requires a DOM document.");
}
