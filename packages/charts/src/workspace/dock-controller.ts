/**
 * Dock placements, rails, panels, and panel lifecycle.
 *
 * Registration is global; geometry is persisted in the workspace document.
 * Content and maximize state are transient.
 */

import type { AtlasChart } from "../chart.js";
import { registeredDockPanels } from "./registry.js";
import type {
  DockContext,
  DockHeader,
  DockPanelDescriptor,
  DockPanelLifecycle,
  DockPlacement,
  DockPlacementState,
  DockState,
  WorkspaceDocks,
} from "./dock.js";
import type { Unsubscribe, WorkspaceCell } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

export interface WorkspaceDockControllerOptions {
  workspace: AtlasWorkspace;
  document: Document;
  placements: {
    left: HTMLElement;
    right: HTMLElement;
    bottom: HTMLElement;
  };
  main: HTMLElement;
  body: HTMLElement;
  onError(error: Error): void;
  onDockOpened(id: string, placement: DockPlacement): void;
  onDockClosed(placement: DockPlacement): void;
}

interface MountedPanel {
  descriptor: DockPanelDescriptor;
  placement: DockPlacement;
  panel: HTMLElement;
  header: DockHeaderImpl;
  lifecycle: DockPanelLifecycle | null;
}

const RAIL_SIZE = 30;
const DEFAULT_SIZE = { left: 300, right: 300, bottom: 240 } as const;

export class WorkspaceDockController implements WorkspaceDocks {
  private readonly workspace: AtlasWorkspace;
  private readonly document: Document;
  private readonly hosts: WorkspaceDockControllerOptions["placements"];
  private readonly main: HTMLElement;
  private readonly body: HTMLElement;
  private readonly onError: (error: Error) => void;
  private readonly onDockOpened: (id: string, placement: DockPlacement) => void;
  private readonly onDockClosed: (placement: DockPlacement) => void;
  private readonly unsubscribe: Unsubscribe;
  private resizeCleanup: (() => void) | null = null;
  private readonly mounted = new Map<DockPlacement, MountedPanel>();
  private panels: DockPanelDescriptor[] = [];
  private maximized: DockPlacement | null = null;
  private activeCell: WorkspaceCell | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: WorkspaceDockControllerOptions) {
    this.workspace = options.workspace;
    this.document = options.document;
    this.hosts = options.placements;
    this.main = options.main;
    this.body = options.body;
    this.onError = options.onError;
    this.onDockOpened = options.onDockOpened;
    this.onDockClosed = options.onDockClosed;
    this.unsubscribe = options.workspace.on("cell:active", ({ cell }) => {
      this.activeCell = cell;
      this.notifyActiveCell();
    });
    this.main.style.position = "relative";
    this.refresh();
  }

  list(): DockState {
    return this.state();
  }

  open(id: string): void {
    const descriptor = this.panels.find((panel) => panel.id === id);
    if (!descriptor) throw new Error(`Unknown dock panel "${id}".`);
    const placement = descriptor.placement;
    const state = this.placementState(placement);
    if (state.openId === id) return;
    const previous = state.openId;
    state.openId = id;
    if (state.size == null) state.size = descriptor.size ?? DEFAULT_SIZE[placement];
    this.maximized = null;
    this.workspace.updateDockPlacement(placement, state);
    if (previous) this.onDockClosed(placement);
    this.renderPlacement(placement);
    this.onDockOpened(id, placement);
  }

  close(placement: DockPlacement): void {
    const state = this.placementState(placement);
    if (state.openId == null) return;
    state.openId = null;
    this.destroyMounted(placement);
    this.maximized = null;
    this.workspace.updateDockPlacement(placement, state);
    this.renderPlacement(placement);
    this.onDockClosed(placement);
  }

  toggle(id: string): void {
    const descriptor = this.panels.find((panel) => panel.id === id);
    if (!descriptor) throw new Error(`Unknown dock panel "${id}".`);
    const state = this.placementState(descriptor.placement);
    if (state.openId === id) this.close(descriptor.placement);
    else this.open(id);
  }

  state(): DockState {
    return this.workspace.getDockState();
  }

  /** Re-project the global registry. Late registrations call this through ws.refreshContributions(). */
  refresh(): void {
    this.panels = [...registeredDockPanels()].sort((a, b) => {
      const order = (a.order ?? 0) - (b.order ?? 0);
      return order !== 0 ? order : a.id.localeCompare(b.id);
    });
    const valid = new Set(this.panels.map((panel) => panel.id));
    for (const placement of ["left", "right", "bottom"] as const) {
      const state = this.placementState(placement);
      if (state.openId && !valid.has(state.openId)) {
        state.openId = null;
        this.workspace.updateDockPlacement(placement, state);
        this.destroyMounted(placement);
        this.onDockClosed(placement);
      }
    }
    this.renderAll();
    this.requestSave();
  }

  setTheme(_theme: string): void {
    this.renderAll();
  }

  notifyActiveCell(): void {
    let cell: WorkspaceCell;
    try {
      cell = this.activeCell ?? this.workspace.activeCell;
    } catch {
      return;
    }
    this.activeCell = cell;
    for (const mounted of this.mounted.values()) {
      mounted.lifecycle?.onActiveCell?.(cell);
    }
  }

  destroy(): void {
    this.resizeCleanup?.();
    this.resizeCleanup = null;
    this.unsubscribe();
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    for (const placement of ["left", "right", "bottom"] as const) {
      this.destroyMounted(placement);
      clearChildren(this.hosts[placement]);
      this.hosts[placement].style.display = "none";
    }
  }

  private renderAll(): void {
    for (const placement of ["left", "right", "bottom"] as const) {
      this.renderPlacement(placement);
    }
  }

  private renderPlacement(placement: DockPlacement): void {
    const host = this.hosts[placement];
    const panels = this.panels.filter((panel) => panel.placement === placement);
    if (panels.length === 0) {
      this.destroyMounted(placement);
      clearChildren(host);
      host.style.display = "none";
      return;
    }
    host.style.display = "flex";
    host.style.position = placement === "bottom" ? "relative" : "relative";
    host.style.background = "var(--atlas-dock-background, #12161d)";
    host.style.borderColor = "var(--atlas-border, #2d3440)";
    host.style.borderStyle = "solid";
    host.style.borderWidth = placement === "bottom" ? "1px 0 0" : placement === "left" ? "0 1px 0 0" : "0 0 0 1px";
    host.style.minWidth = "0";
    host.style.minHeight = "0";
    host.style.zIndex = "10";

    const state = this.placementState(placement);
    const descriptor = state.openId ? panels.find((panel) => panel.id === state.openId) : undefined;
    if (!descriptor) {
      this.destroyMounted(placement);
      clearChildren(host);
      host.appendChild(this.renderRail(placement, panels));
      this.applyClosedGeometry(placement);
      return;
    }

    const overlay = descriptor.overlay === true && !state.pinned;
    if (overlay) {
      host.style.position = "absolute";
      if (placement === "left") {
        host.style.left = "0";
        host.style.top = "0";
        host.style.bottom = "0";
      } else if (placement === "right") {
        host.style.right = "0";
        host.style.top = "0";
        host.style.bottom = "0";
      } else {
        host.style.left = "0";
        host.style.right = "0";
        host.style.bottom = "0";
      }
      host.style.zIndex = "35";
      host.setAttribute("data-atlas-dock-overlay", "true");
    } else {
      host.removeAttribute("data-atlas-dock-overlay");
      if (placement === "bottom") {
        host.style.position = "relative";
      } else {
        host.style.position = "relative";
      }
    }

    const existing = this.mounted.get(placement);
    if (existing && existing.descriptor.id === descriptor.id &&
      existing.descriptor === descriptor && !overlay) {
      clearChildren(host);
      host.appendChild(this.renderRail(placement, panels));
      host.appendChild(existing.panel);
      this.applyPanelGeometry(placement, existing.panel, descriptor, state);
      return;
    }

    this.destroyMounted(placement);
    clearChildren(host);
    host.appendChild(this.renderRail(placement, panels));
    const mounted = this.mountPanel(descriptor, placement, state);
    if (mounted) {
      host.appendChild(mounted.panel);
      this.mounted.set(placement, mounted);
      this.applyPanelGeometry(placement, mounted.panel, descriptor, state);
      mounted.lifecycle?.onOpen?.();
    }
    this.applyHostGeometry(placement, descriptor, state);
  }

  private renderRail(placement: DockPlacement, panels: readonly DockPanelDescriptor[]): HTMLElement {
    const rail = this.document.createElement("div");
    rail.className = "atlas-dock-rail";
    rail.setAttribute("data-atlas-dock-rail", placement);
    rail.setAttribute("role", "toolbar");
    rail.setAttribute("aria-label", `${placement} dock panels`);
    rail.style.display = "flex";
    rail.style.flexDirection = placement === "bottom" ? "row" : "column";
    rail.style.alignItems = "center";
    rail.style.gap = "2px";
    rail.style.padding = "2px";
    rail.style.flex = "0 0 auto";
    rail.style.background = "var(--atlas-dock-rail, #10131a)";
    const state = this.placementState(placement);
    for (const panel of panels) {
      const button = this.document.createElement("button");
      button.type = "button";
      button.setAttribute("data-atlas-dock-panel", panel.id);
      button.setAttribute("aria-label", panel.title);
      button.setAttribute("title", panel.title);
      button.textContent = panel.icon ? iconGlyph(panel.icon) : panel.title.slice(0, 1);
      button.style.width = `${RAIL_SIZE - 4}px`;
      button.style.height = `${RAIL_SIZE - 4}px`;
      button.style.padding = "0";
      button.style.borderRadius = "4px";
      button.style.border = state.openId === panel.id
        ? "1px solid var(--atlas-accent, #4c8dff)"
        : "1px solid transparent";
      button.style.background = state.openId === panel.id
        ? "var(--atlas-dock-active, #1d2636)"
        : "transparent";
      button.style.color = "inherit";
      button.style.cursor = "pointer";
      button.addEventListener("click", () => this.toggle(panel.id));
      rail.appendChild(button);
    }
    return rail;
  }

  private mountPanel(
    descriptor: DockPanelDescriptor,
    placement: DockPlacement,
    state: DockPlacementState,
  ): MountedPanel | null {
    const panel = this.document.createElement("section");
    panel.className = "atlas-dock-panel";
    panel.setAttribute("data-atlas-dock-host", descriptor.id);
    panel.setAttribute("data-atlas-dock-placement", placement);
    panel.setAttribute("role", "complementary");
    panel.setAttribute("aria-label", descriptor.title);
    panel.style.display = "flex";
    panel.style.flexDirection = "column";
    panel.style.minWidth = "0";
    panel.style.minHeight = "0";
    panel.style.position = "relative";
    panel.style.background = "var(--atlas-panel-background, #171a21)";

    const header = new DockHeaderImpl({
      document: this.document,
      title: descriptor.title,
      placement,
      pinned: state.pinned,
      maximizable: descriptor.maximizable === true,
      onClose: () => this.close(placement),
      onPin: (pinned) => {
        state.pinned = pinned;
        this.workspace.updateDockPlacement(placement, state);
        this.renderPlacement(placement);
      },
      onMaximize: () => this.toggleMaximize(placement),
    });
    panel.appendChild(header.element);

    if (this.maximized === placement) {
      panel.setAttribute("data-atlas-dock-maximized", "true");
      panel.style.position = "fixed";
      panel.style.inset = "0";
      panel.style.zIndex = "100";
      panel.style.width = "100%";
      panel.style.height = "100%";
    }

    const body = this.document.createElement("div");
    body.className = "atlas-dock-panel__body";
    body.setAttribute("data-atlas-dock-body", descriptor.id);
    body.style.flex = "1";
    body.style.minHeight = "0";
    body.style.overflow = "auto";
    body.style.padding = "8px";
    panel.appendChild(body);

    let lifecycle: DockPanelLifecycle | null = null;
    try {
      const chart = this.workspace.activeCell.chart;
      if (!chart) throw new Error("The active chart is not ready.");
      lifecycle = descriptor.mount(this.context(placement), body, header);
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      this.onError(failure);
      body.textContent = "Panel failed to load.";
    }

    if (descriptor.resizable) {
      panel.appendChild(this.resizeHandle(placement, descriptor, state, panel));
    }

    return { descriptor, placement, panel, header, lifecycle };
  }

  private context(placement: DockPlacement): DockContext {
    const chart = this.workspace.activeCell.chart;
    if (!chart) throw new Error("The active chart is not ready.");
    return {
      workspace: this.workspace,
      activeCell: this.workspace.activeCell,
      activeChart: chart as AtlasChart,
      theme: this.workspace.getTheme(),
      toast: (message) => this.toast(message),
      requestSave: () => this.requestSave(),
      openPanel: (id) => this.open(id),
      closePlacement: (target) => this.close(target),
    };
  }

  private resizeHandle(
    placement: DockPlacement,
    descriptor: DockPanelDescriptor,
    state: DockPlacementState,
    panel: HTMLElement,
  ): HTMLElement {
    const handle = this.document.createElement("div");
    handle.setAttribute("data-atlas-dock-resize", placement);
    handle.style.position = "absolute";
    if (placement === "bottom") {
      handle.style.top = "-3px";
      handle.style.left = "0";
      handle.style.right = "0";
      handle.style.height = "6px";
      handle.style.cursor = "ns-resize";
    } else {
      handle.style.top = "0";
      handle.style.bottom = "0";
      handle.style.width = "6px";
      handle.style[(placement === "left" ? "right" : "left")] = "-3px";
      handle.style.cursor = "ew-resize";
    }
    handle.addEventListener("dblclick", () => {
      state.size = descriptor.size ?? DEFAULT_SIZE[placement];
      panel.style.width = `${state.size}px`;
      panel.style.height = `${state.size}px`;
      this.workspace.updateDockPlacement(placement, state);
    });
    handle.addEventListener("pointerdown", (event) => {
      this.resizeCleanup?.();
      const pointer = event as PointerEvent;
      const start = placement === "bottom" ? pointer.clientY : pointer.clientX;
      const startSize = state.size ?? descriptor.size ?? DEFAULT_SIZE[placement];
      const direction = placement === "right" ? -1 : placement === "bottom" ? -1 : 1;
      let pendingSize: number | null = null;
      let frame: number | null = null;
      let stopped = false;
      const applySize = (next: number) => {
        state.size = next;
        if (placement === "bottom") panel.style.height = `${next}px`;
        else panel.style.width = `${next}px`;
        this.applyHostGeometry(placement, descriptor, state);
        this.workspace.updateDockPlacement(placement, state);
      };
      const schedule = (next: number) => {
        pendingSize = next;
        if (frame !== null) return;
        frame = requestFrame(() => {
          frame = null;
          if (stopped || pendingSize === null) return;
          const value = pendingSize;
          pendingSize = null;
          applySize(value);
        });
      };
      const move = (moveEvent: Event) => {
        if (stopped) return;
        const current = moveEvent as PointerEvent;
        const now = placement === "bottom" ? current.clientY : current.clientX;
        const min = descriptor.minSize ?? 140;
        const max = descriptor.maxSize ?? 1000;
        schedule(Math.max(min, Math.min(max, startSize + direction * (now - start))));
      };
      const cleanup = () => {
        stopped = true;
        globalThis.window?.removeEventListener?.("pointermove", move);
        globalThis.window?.removeEventListener?.("pointerup", up);
        if (frame !== null) cancelFrame(frame);
        frame = null;
        if (this.resizeCleanup === cleanup) this.resizeCleanup = null;
      };
      const up = () => {
        const finalSize = pendingSize;
        pendingSize = null;
        cleanup();
        if (finalSize !== null && finalSize !== state.size) applySize(finalSize);
      };
      this.resizeCleanup = cleanup;
      globalThis.window?.addEventListener?.("pointermove", move);
      globalThis.window?.addEventListener?.("pointerup", up);
      pointer.preventDefault?.();
    });
    return handle;
  }

  private toggleMaximize(placement: DockPlacement): void {
    const mounted = this.mounted.get(placement);
    if (!mounted) return;
    if (this.maximized === placement) {
      this.maximized = null;
      mounted.panel.removeAttribute("data-atlas-dock-maximized");
      mounted.panel.style.position = "relative";
      mounted.panel.style.inset = "";
      mounted.panel.style.zIndex = "";
      mounted.panel.style.width = "";
      mounted.panel.style.height = "";
      mounted.header.setMaximized(false);
      this.applyPanelGeometry(placement, mounted.panel, mounted.descriptor, this.placementState(placement));
      return;
    }
    this.maximized = placement;
    mounted.panel.setAttribute("data-atlas-dock-maximized", "true");
    mounted.panel.style.position = "fixed";
    mounted.panel.style.inset = "0";
    mounted.panel.style.zIndex = "100";
    mounted.panel.style.width = "100%";
    mounted.panel.style.height = "100%";
    mounted.header.setMaximized(true);
  }

  private applyClosedGeometry(placement: DockPlacement): void {
    const host = this.hosts[placement];
    if (placement === "bottom") {
      host.style.width = "100%";
      host.style.height = `${RAIL_SIZE}px`;
    } else {
      host.style.width = `${RAIL_SIZE}px`;
      host.style.height = "100%";
    }
  }

  private applyHostGeometry(
    placement: DockPlacement,
    descriptor: DockPanelDescriptor,
    state: DockPlacementState,
  ): void {
    const host = this.hosts[placement];
    const size = state.size ?? descriptor.size ?? DEFAULT_SIZE[placement];
    if (placement === "bottom") {
      host.style.width = "100%";
      host.style.height = `${size + RAIL_SIZE}px`;
    } else {
      host.style.width = `${size + RAIL_SIZE}px`;
      host.style.height = "100%";
    }
  }

  private applyPanelGeometry(
    placement: DockPlacement,
    panel: HTMLElement,
    descriptor: DockPanelDescriptor,
    state: DockPlacementState,
  ): void {
    const size = state.size ?? descriptor.size ?? DEFAULT_SIZE[placement];
    if (placement === "bottom") {
      panel.style.height = `${size}px`;
      panel.style.width = "100%";
    } else {
      panel.style.width = `${size}px`;
      panel.style.height = "100%";
    }
  }

  private placementState(placement: DockPlacement): DockPlacementState {
    const docks = this.workspace.getDockState();
    return docks[placement] ?? { openId: null, size: null, pinned: false };
  }

  private requestSave(): void {
    this.workspace.requestSave();
  }

  private destroyMounted(placement: DockPlacement): void {
    const mounted = this.mounted.get(placement);
    if (!mounted) return;
    this.resizeCleanup?.();
    this.resizeCleanup = null;
    this.mounted.delete(placement);
    try {
      mounted.lifecycle?.destroy?.();
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private toast(message: string): void {
    const existing = this.body.querySelector?.("[data-atlas-dock-toast]");
    existing?.remove();
    const toast = this.document.createElement("div");
    toast.setAttribute("data-atlas-dock-toast", "");
    toast.setAttribute("role", "status");
    toast.textContent = message;
    toast.style.position = "absolute";
    toast.style.bottom = "12px";
    toast.style.left = "50%";
    toast.style.transform = "translateX(-50%)";
    toast.style.zIndex = "120";
    toast.style.padding = "6px 10px";
    toast.style.borderRadius = "6px";
    toast.style.background = "var(--atlas-toast, #202735)";
    toast.style.color = "var(--atlas-text, #e7eaf0)";
    toast.style.border = "1px solid var(--atlas-border, #2d3440)";
    this.body.appendChild(toast);
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      toast.remove();
      this.toastTimer = null;
    }, 2600);
  }
}

class DockHeaderImpl implements DockHeader {
  readonly element: HTMLElement;
  readonly slot: HTMLElement;
  private readonly titleElement: HTMLElement;
  private readonly pinButton: HTMLButtonElement;
  private readonly maximizeButton: HTMLButtonElement;
  private readonly onClose: () => void;

  constructor(options: {
    document: Document;
    title: string;
    placement: DockPlacement;
    pinned: boolean;
    maximizable: boolean;
    onClose(): void;
    onPin(pinned: boolean): void;
    onMaximize(): void;
  }) {
    const document = options.document;
    this.onClose = options.onClose;
    const element = document.createElement("header");
    element.className = "atlas-dock-header";
    element.setAttribute("data-atlas-dock-header", options.placement);
    element.style.display = "flex";
    element.style.alignItems = "center";
    element.style.gap = "6px";
    element.style.padding = "5px 7px";
    element.style.borderBottom = "1px solid var(--atlas-border, #2d3440)";
    element.style.flex = "0 0 auto";
    this.element = element;

    const title = document.createElement("span");
    title.textContent = options.title;
    title.style.fontSize = "12px";
    title.style.fontWeight = "600";
    element.appendChild(title);
    this.titleElement = title;

    const slot = document.createElement("div");
    slot.setAttribute("data-atlas-dock-header-slot", "");
    slot.style.display = "flex";
    slot.style.alignItems = "center";
    slot.style.gap = "4px";
    slot.style.flex = "1";
    slot.style.minWidth = "0";
    element.appendChild(slot);
    this.slot = slot;

    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("data-atlas-dock-close", "");
    close.setAttribute("aria-label", "Close panel");
    close.addEventListener("click", options.onClose);
    element.appendChild(close);

    const pin = document.createElement("button");
    pin.type = "button";
    pin.textContent = options.pinned ? "Unpin" : "Pin";
    pin.setAttribute("data-atlas-dock-pin", "");
    pin.setAttribute("aria-label", options.pinned ? "Unpin panel" : "Pin panel");
    pin.addEventListener("click", () => options.onPin(!options.pinned));
    element.appendChild(pin);
    this.pinButton = pin;

    const maximize = document.createElement("button");
    maximize.type = "button";
    maximize.textContent = "□";
    maximize.setAttribute("data-atlas-dock-maximize", "");
    maximize.setAttribute("aria-label", "Maximize panel");
    maximize.style.display = options.maximizable ? "" : "none";
    maximize.addEventListener("click", options.onMaximize);
    element.appendChild(maximize);
    this.maximizeButton = maximize;

    for (const button of [close, pin, maximize]) {
      button.style.padding = "1px 5px";
      button.style.borderRadius = "4px";
      button.style.border = "1px solid var(--atlas-border, #2d3440)";
      button.style.background = "var(--atlas-button, #202735)";
      button.style.color = "inherit";
      button.style.cursor = "pointer";
    }
  }

  get title(): string {
    return this.titleElement.textContent ?? "";
  }

  setTitle(title: string): void {
    this.titleElement.textContent = title;
  }

  close(): void {
    this.onClose();
  }

  setPinned(pinned: boolean): void {
    this.pinButton.textContent = pinned ? "Unpin" : "Pin";
    this.pinButton.setAttribute("aria-label", pinned ? "Unpin panel" : "Pin panel");
  }

  setMaximized(maximized: boolean): void {
    this.maximizeButton.textContent = maximized ? "❐" : "□";
    this.maximizeButton.setAttribute("aria-label", maximized ? "Restore panel" : "Maximize panel");
  }
}

function requestFrame(callback: FrameRequestCallback): number {
  if (typeof requestAnimationFrame === "function") return requestAnimationFrame(callback);
  return setTimeout(() => callback(Date.now()), 16) as unknown as number;
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
  else clearTimeout(id);
}

function clonePlacement(state: DockPlacementState | null): DockPlacementState | null {
  return state ? { ...state } : null;
}

function clearChildren(element: HTMLElement): void {
  while (element.children[0]) element.removeChild(element.children[0]);
}

function iconGlyph(icon: string): string {
  const glyphs: Record<string, string> = {
    journal: "J",
    search: "⌕",
    settings: "⚙",
    chart: "▤",
    list: "≡",
    bookmark: "★",
  };
  return glyphs[icon] ?? icon.slice(0, 1).toUpperCase();
}
