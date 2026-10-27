/**
 * Atlas workspace surface.
 *
 * The workspace owns state, persistence, shared chrome, cells, docks, keymap,
 * replay, and extension points. Chart instances remain the per-cell rendering
 * and data surface.
 */

import type { ChartFeed } from "../core/feed.js";
import { MarketDataFeed } from "../core/market-data-feed.js";
import type { MarketDataProvider } from "../core/provider.js";
import type { ChartType, Timeframe } from "../core/types.js";
import type { WorkspaceDocks } from "./dock.js";
import { notImplemented, toError, WorkspaceDestroyedError } from "./errors.js";
import type { WorkspaceEvents } from "./events.js";
import type { WorkspaceKeymap } from "./keymap.js";
import { WorkspaceEmitter } from "./lifecycle.js";
import { WorkspaceManager } from "./manager.js";
import { resolveWorkspaceOptions } from "./options.js";
import { WorkspacePicker } from "./picker.js";
import type { AtlasWorkspaceOptions, ResolvedWorkspaceOptions } from "./options.js";
import type { WorkspaceReplayController } from "./replay.js";
import {
  cloneWorkspaceState,
  createDefaultWorkspaceState,
  normalizeWorkspaceState,
} from "./state.js";
import type {
  WorkspaceLayout,
  WorkspaceState,
  WorkspaceStateDefaults,
} from "./state.js";
import type { ThemeName } from "./theme.js";
import type { Unsubscribe, WorkspaceCell } from "./types.js";
import { createDocksStub, createKeymapStub, createReplayStub } from "./stubs.js";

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
  /** Shared feed used by every cell; mounted by the grid phase. */
  private readonly feed: ChartFeed | null;
  private readonly ownedFeed: MarketDataFeed | null;
  private readonly setupError: Error | null;
  private readonly readyPromise: Promise<void>;
  private state: WorkspaceState;
  private activeWorkspaceId: string | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private picker: WorkspacePicker | null = null;
  private loading: HTMLElement | null = null;
  private body: HTMLElement | null = null;
  private destroyed = false;
  private isReady = false;

  readonly workspaces: WorkspaceManager;
  readonly keymap: WorkspaceKeymap;
  readonly docks: WorkspaceDocks;
  readonly replay: WorkspaceReplayController;

  constructor(host: HTMLElement, options: AtlasWorkspaceOptions = {}) {
    if (!isHostElement(host)) {
      throw new TypeError("AtlasWorkspace requires a host HTMLElement.");
    }

    const resolved = resolveWorkspaceOptions(options);
    this.host = host;
    this.document = resolveDocument(host);
    this.options = resolved;
    this.state = createDefaultWorkspaceState(this.stateDefaults());
    this.root = this.createShell();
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
    this.keymap = createKeymapStub(this);
    this.docks = createDocksStub(this);
    this.replay = createReplayStub(this);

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
    return this.options.theme;
  }

  setTheme(_theme: ThemeName): void {
    throw notImplemented("ws.setTheme", "Phase 7");
  }

  getState(): WorkspaceState {
    this.assertAlive("ws.getState");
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
    this.state = parsed.state;
    this.scheduleStateChange();
    this.emitter.emit("layout:changed", { layout: { ...this.state.layout } });
  }

  getLayout(): WorkspaceLayout {
    this.assertAlive("ws.getLayout");
    return { ...this.state.layout };
  }

  setLayout(_layout: { rows: number; cols: number }): void {
    throw notImplemented("ws.setLayout", "Phase 2");
  }

  cells(): WorkspaceCell[] {
    throw notImplemented("ws.cells", "Phase 2");
  }

  getCell(_id: string): WorkspaceCell | null {
    throw notImplemented("ws.getCell", "Phase 2");
  }

  get activeCell(): WorkspaceCell {
    throw notImplemented("ws.activeCell", "Phase 2");
  }

  setActiveCell(_id: string): void {
    throw notImplemented("ws.setActiveCell", "Phase 2");
  }

  setSymbol(_symbol: string): void {
    throw notImplemented("ws.setSymbol", "Phase 2");
  }

  setTimeframe(_timeframe: Timeframe): void {
    throw notImplemented("ws.setTimeframe", "Phase 2");
  }

  setChartType(_type: ChartType): void {
    throw notImplemented("ws.setChartType", "Phase 3");
  }

  refreshContributions(): void {
    throw notImplemented("ws.refreshContributions", "Phase 5");
  }

  destroy(): void {
    if (this.destroyed) return;
    this.flushState();
    this.destroyed = true;
    this.isReady = false;
    this.picker?.destroy();
    this.picker = null;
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
    this.isReady = true;
    this.setShellState("ready");
    this.emitter.emit("ready", { workspace: this });
  }

  private async activateWorkspace(id: string): Promise<void> {
    if (this.destroyed) return;
    if (this.activeWorkspaceId && this.activeWorkspaceId !== id) this.flushState();
    this.activeWorkspaceId = id;
    this.state = await this.workspaces.loadState(id);
    if (this.destroyed) return;
    this.emitter.emit("workspace:switched", { meta: this.workspaces.active() });
    this.emitStateChanged();
  }

  private scheduleStateChange(): void {
    if (this.destroyed) return;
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
    this.root.appendChild(body);
    this.body = body;
  }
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
