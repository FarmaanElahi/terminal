/**
 * One workspace-owned keymap for every shortcut in the workspace.
 *
 * Chart shortcut definitions are registered into the same registry. When the
 * chart already handled an event it calls preventDefault, and the workspace
 * keymap defers to it; remapped chart chords are dispatched here instead.
 */

import type { AtlasChart } from "../chart.js";
import { SHORTCUT_AREA_LABELS, SHORTCUTS, isTypingTarget, normalizeShortcut, shortcutFromEvent } from "../core/shortcuts.js";
import type { ShortcutDefinition } from "../core/shortcuts.js";
import type { ChartTool } from "../core/types.js";
import type { KeyBinding, KeyScope, KeymapContext, ResolvedKeyBinding, WorkspaceKeymap } from "./keymap.js";
import type { Unsubscribe } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

export interface WorkspaceKeymapControllerOptions {
  workspace: AtlasWorkspace;
  host: HTMLElement;
  document: Document;
  onError(error: Error): void;
  openSymbolSearch(query?: string): void;
  openIntervalPalette(seed?: string): void;
}

const SCOPE_RANK: Record<KeyScope, number> = {
  text: 5,
  dialog: 4,
  chart: 3,
  workspace: 2,
  global: 1,
};

interface Registration {
  binding: KeyBinding;
  defaultKeys: readonly string[];
}

export class WorkspaceKeymapController implements WorkspaceKeymap {
  private readonly workspace: AtlasWorkspace;
  private readonly host: HTMLElement;
  private readonly document: Document;
  private readonly onError: (error: Error) => void;
  private readonly openSymbolSearch: (query?: string) => void;
  private readonly openIntervalPalette: (seed?: string) => void;
  private readonly registrations = new Map<string, Registration>();
  private panel: HTMLElement | null = null;
  private panelError: HTMLElement | null = null;
  private dialogOpen = false;
  private destroyed = false;

  constructor(options: WorkspaceKeymapControllerOptions) {
    this.workspace = options.workspace;
    this.host = options.host;
    this.document = options.document;
    this.onError = options.onError;
    this.openSymbolSearch = options.openSymbolSearch;
    this.openIntervalPalette = options.openIntervalPalette;
    this.host.addEventListener("keydown", this.handleKeyDown);
    this.installDefaults();
  }

  register(binding: KeyBinding): Unsubscribe {
    if (this.destroyed) return () => {};
    this.registrations.set(binding.id, {
      binding,
      defaultKeys: normalizedKeys(binding.keys),
    });
    this.reportConflicts(binding.id);
    return () => {
      const current = this.registrations.get(binding.id);
      if (current?.binding === binding) this.registrations.delete(binding.id);
    };
  }

  unregister(id: string): void {
    this.registrations.delete(id);
  }

  rebind(id: string, keys: string | readonly string[]): void {
    const registration = this.registrations.get(id);
    if (!registration) {
      this.onError(new Error(`Unknown key binding "${id}".`));
      return;
    }
    const normalized = normalizedKeys(keys);
    if (normalized.length === 0) {
      this.onError(new Error("A key binding must contain at least one chord."));
      return;
    }
    const conflicts = this.conflictsFor(id, normalized);
    if (conflicts.length > 0) {
      this.onError(new Error(`Shortcut conflict: ${normalized.join(", ")} is already used by ${conflicts.join(", ")}.`));
      return;
    }
    const overrides = this.workspace.getKeymapOverrides();
    overrides[id] = normalized;
    this.workspace.setKeymapOverrides(overrides);
    this.renderPanel();
  }

  reset(id?: string): void {
    const overrides = this.workspace.getKeymapOverrides();
    if (id === undefined) {
      this.workspace.setKeymapOverrides({});
    } else {
      delete overrides[id];
      this.workspace.setKeymapOverrides(overrides);
    }
    this.renderPanel();
  }

  resetAll(): void {
    this.workspace.setKeymapOverrides({});
    this.renderPanel();
  }

  bindings(): readonly ResolvedKeyBinding[] {
    const overrides = this.workspace.getKeymapOverrides();
    const result: ResolvedKeyBinding[] = [];
    for (const [id, registration] of this.registrations) {
      const keys = overrides[id] ?? registration.defaultKeys;
      result.push({
        id,
        keys: [...keys],
        label: registration.binding.label,
        category: registration.binding.category,
        ...(registration.binding.description !== undefined
          ? { description: registration.binding.description }
          : {}),
        scope: registration.binding.scope ?? "workspace",
        priority: registration.binding.priority ?? 0,
      });
    }
    return result;
  }

  openPanel(): void {
    if (this.destroyed) return;
    if (this.panel) {
      this.panel.querySelector?.("input")?.focus?.();
      return;
    }
    const panel = this.document.createElement("div");
    panel.setAttribute("data-atlas-shortcuts-panel", "");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Keyboard shortcuts");
    panel.style.position = "absolute";
    panel.style.inset = "0";
    panel.style.zIndex = "80";
    panel.style.display = "flex";
    panel.style.background = "var(--atlas-scrim, rgba(3, 6, 9, 0.56))";
    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault?.();
        this.closePanel();
      }
    });
    this.host.appendChild(panel);
    this.panel = panel;
    this.dialogOpen = true;
    this.renderPanel();
    this.panelError?.focus?.();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.host.removeEventListener("keydown", this.handleKeyDown);
    this.closePanel();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.destroyed) return;
    if (event.defaultPrevented) return;
    const target = event.target as unknown as {
      tagName?: string;
      isContentEditable?: boolean;
      getAttribute?: (name: string) => string | null;
      parentElement?: unknown;
      parentNode?: unknown;
    } | null;
    const typing = isTypingTarget(target ?? undefined);
    if (this.panel && target === this.panel) {
      // The shortcuts panel owns its own key handling.
      return;
    }
    const inChart = !typing && this.isInCell(target);
    const scopes: KeyScope[] = typing
      ? ["text", "global"]
      : this.dialogOpen
        ? ["dialog", "global"]
        : inChart
          ? ["chart", "workspace", "global"]
          : ["workspace", "global"];
    const chord = shortcutFromEvent(event);
    if (!chord) return;

    let best: { binding: KeyBinding; rank: number; priority: number; index: number } | null = null;
    let index = 0;
    for (const registration of this.registrations.values()) {
      index += 1;
      const binding = registration.binding;
      const scope = binding.scope ?? "workspace";
      if (!scopes.includes(scope)) continue;
      const keys = normalizedKeys(this.overridesFor(binding.id) ?? registration.defaultKeys);
      if (!keys.includes(chord)) continue;
      const rank = SCOPE_RANK[scope];
      const priority = binding.priority ?? 0;
      if (!best || rank > best.rank || (rank === best.rank && priority >= best.priority)) {
        best = { binding, rank, priority, index };
      }
    }
    if (!best) return;
    const context = this.context(event);
    if (!context) return;
    try {
      if (best.binding.when && !best.binding.when(context)) return;
    } catch {
      return;
    }
    event.preventDefault?.();
    try {
      best.binding.run(context, event);
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)));
    }
  };

  private installDefaults(): void {
    const defaults: KeyBinding[] = [
      {
        id: "workspace.shortcuts",
        keys: "?",
        label: "Keyboard shortcuts",
        category: "Workspace",
        description: "Open the workspace shortcut registry",
        scope: "workspace",
        run: () => this.openPanel(),
      },
      {
        id: "workspace.open-symbol-search",
        keys: "mod+k",
        label: "Open symbol search",
        category: "Workspace",
        scope: "workspace",
        run: (ctx) => ctx.openSymbolSearch(),
      },
      {
        id: "workspace.open-interval-palette",
        keys: "mod+i",
        label: "Open interval palette",
        category: "Workspace",
        scope: "workspace",
        run: (ctx) => ctx.openIntervalPalette(),
      },
    ];
    for (const binding of defaults) {
      this.registrations.set(binding.id, { binding, defaultKeys: normalizedKeys(binding.keys) });
    }
    for (const shortcut of SHORTCUTS) {
      if (shortcut.owner !== "engine") continue;
      const binding: KeyBinding = {
        id: shortcut.id,
        keys: shortcut.keys,
        label: shortcut.label,
        category: SHORTCUT_AREA_LABELS[shortcut.area],
        ...(shortcut.description ? { description: shortcut.description } : {}),
        scope: shortcut.scope === "dialog" ? "dialog" : shortcut.scope,
        run: (ctx, event) => {
          if (event.defaultPrevented) return;
          this.runChartShortcut(ctx.chart, shortcut);
        },
      };
      this.registrations.set(binding.id, { binding, defaultKeys: normalizedKeys(binding.keys) });
    }
  }

  private runChartShortcut(chart: AtlasChart, shortcut: ShortcutDefinition): void {
    switch (shortcut.id) {
      case "edit.undo":
        chart.undo();
        return;
      case "edit.redo":
        chart.redo();
        return;
      case "chart.zoom-in":
        chart.zoomIn();
        return;
      case "chart.zoom-out":
        chart.zoomOut();
        return;
      case "chart.reset-view":
        chart.scrollToRealtime();
        return;
      case "chart.fit-content":
        chart.fitContent();
        return;
      case "chart.pan-left":
        chart.panByBars(-3);
        return;
      case "chart.pan-right":
        chart.panByBars(3);
        return;
      case "drawing.delete":
        if (chart.selectedId) chart.removeDrawing(chart.selectedId);
        return;
      default:
        break;
    }
    if (shortcut.id.startsWith("tool.")) {
      const tool = shortcut.id.slice("tool.".length) as ChartTool;
      chart.setTool(tool);
    }
  }

  private context(event: KeyboardEvent): KeymapContext | null {
    let cell;
    try {
      cell = this.workspace.activeCell;
    } catch {
      return null;
    }
    const chart = cell.chart;
    if (!chart) return null;
    return {
      workspace: this.workspace,
      activeCell: cell,
      chart,
      event,
      replay: this.workspace.replay,
      openSymbolSearch: (query) => this.openSymbolSearch(query),
      openIntervalPalette: (seed) => this.openIntervalPalette(seed),
      openDock: (id) => this.workspace.docks.open(id),
      closeDock: (placement) => this.workspace.docks.close(placement),
      openWorkspacePicker: () => this.workspace.workspaces.openPicker(),
    };
  }

  private isInCell(target: unknown): boolean {
    let node = target as {
      getAttribute?: (name: string) => string | null;
      parentElement?: unknown;
      parentNode?: unknown;
    } | null;
    while (node) {
      const attr = node.getAttribute?.("data-atlas-workspace-cell");
      if (attr !== null && attr !== undefined) {
        return true;
      }
      const next = node.parentElement ?? node.parentNode;
      if (!next || next === this.host) return false;
      node = next as typeof node;
    }
    return false;
  }

  private overridesFor(id: string): readonly string[] | undefined {
    return this.workspace.getKeymapOverrides()[id];
  }

  private conflictsFor(id: string, keys: readonly string[]): string[] {
    const targetScope = this.registrations.get(id)?.binding.scope ?? "workspace";
    const targetRank = SCOPE_RANK[targetScope];
    const conflicts: string[] = [];
    for (const [otherId, registration] of this.registrations) {
      if (otherId === id) continue;
      const scope = registration.binding.scope ?? "workspace";
      if (SCOPE_RANK[scope] < targetRank) continue;
      const current = normalizedKeys(this.overridesFor(otherId) ?? registration.defaultKeys);
      if (current.some((key) => keys.includes(key))) conflicts.push(otherId);
    }
    return conflicts;
  }

  private reportConflicts(id: string): void {
    const registration = this.registrations.get(id);
    if (!registration) return;
    const conflicts = this.conflictsFor(id, normalizedKeys(registration.defaultKeys));
    if (conflicts.length > 0) {
      this.onError(new Error(`Shortcut conflict for "${id}" with ${conflicts.join(", ")}.`));
    }
  }

  private renderPanel(): void {
    const root = this.panel;
    if (!root) return;
    clearChildren(root);
    const panel = this.document.createElement("section");
    panel.setAttribute("data-atlas-shortcuts-panel-body", "");
    panel.style.position = "relative";
    panel.style.margin = "auto";
    panel.style.width = "min(760px, calc(100% - 40px))";
    panel.style.maxHeight = "calc(100% - 48px)";
    panel.style.overflow = "auto";
    panel.style.padding = "16px";
    panel.style.borderRadius = "10px";
    panel.style.background = "var(--atlas-surface, #171a21)";
    panel.style.color = "var(--atlas-text, #e7eaf0)";
    panel.style.border = "1px solid var(--atlas-border, #2d3440)";
    root.appendChild(panel);

    const header = this.document.createElement("div");
    header.style.display = "flex";
    header.style.alignItems = "center";
    header.style.justifyContent = "space-between";
    header.style.gap = "8px";
    const title = this.document.createElement("h2");
    title.textContent = "Keyboard shortcuts";
    title.style.margin = "0";
    title.style.fontSize = "16px";
    header.appendChild(title);
    const actions = this.document.createElement("div");
    actions.style.display = "flex";
    actions.style.gap = "4px";
    actions.appendChild(this.button("reset-all-shortcuts", "Reset all", "Reset all shortcuts", () => this.resetAll()));
    actions.appendChild(this.button("close-shortcuts", "Close", "Close shortcuts panel", () => this.closePanel()));
    header.appendChild(actions);
    panel.appendChild(header);

    const error = this.document.createElement("div");
    error.setAttribute("data-atlas-shortcuts-error", "");
    error.setAttribute("role", "alert");
    error.setAttribute("tabindex", "-1");
    error.style.minHeight = "1em";
    error.style.margin = "8px 0";
    error.style.fontSize = "12px";
    error.style.color = "#ffb4b4";
    panel.appendChild(error);
    this.panelError = error;

    const bindings = this.bindings();
    const groups = new Map<string, ResolvedKeyBinding[]>();
    for (const binding of bindings) {
      const group = groups.get(binding.category) ?? [];
      group.push(binding);
      groups.set(binding.category, group);
    }
    for (const [category, entries] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const heading = this.document.createElement("h3");
      heading.textContent = category;
      heading.style.fontSize = "12px";
      heading.style.textTransform = "uppercase";
      heading.style.letterSpacing = "0.06em";
      heading.style.opacity = "0.7";
      heading.style.margin = "12px 0 4px";
      panel.appendChild(heading);
      const list = this.document.createElement("div");
      list.style.display = "grid";
      list.style.gap = "3px";
      for (const binding of entries) {
        const row = this.document.createElement("div");
        row.setAttribute("data-atlas-shortcuts-binding", binding.id);
        row.style.display = "grid";
        row.style.gridTemplateColumns = "minmax(140px, 1fr) 150px auto auto";
        row.style.gap = "6px";
        row.style.alignItems = "center";
        row.style.padding = "3px 0";
        const label = this.document.createElement("div");
        const name = this.document.createElement("div");
        name.textContent = binding.label;
        name.style.fontSize = "12px";
        label.appendChild(name);
        const meta = this.document.createElement("div");
        meta.textContent = `${binding.scope}${binding.description ? ` · ${binding.description}` : ""}`;
        meta.style.fontSize = "10px";
        meta.style.opacity = "0.65";
        label.appendChild(meta);
        row.appendChild(label);

        const input = this.document.createElement("input");
        input.type = "text";
        input.value = binding.keys.join(", ");
        input.setAttribute("data-atlas-shortcuts-input", binding.id);
        input.setAttribute("aria-label", `Shortcut for ${binding.label}`);
        input.style.padding = "4px 6px";
        input.style.borderRadius = "4px";
        input.style.border = "1px solid var(--atlas-border, #2d3440)";
        input.style.background = "var(--atlas-input, #10131a)";
        input.style.color = "inherit";
        row.appendChild(input);

        const apply = this.button("apply-shortcut", "Apply", `Apply shortcut for ${binding.label}`, () => {
          const parts = input.value.split(",").map((part) => part.trim()).filter(Boolean);
          if (parts.length === 0) {
            this.showPanelError("A shortcut must contain at least one chord.");
            return;
          }
          this.rebind(binding.id, parts);
        });
        apply.setAttribute("data-atlas-shortcuts-apply", binding.id);
        row.appendChild(apply);

        const reset = this.button("reset-shortcut", "Reset", `Reset shortcut for ${binding.label}`, () => {
          this.reset(binding.id);
        });
        reset.setAttribute("data-atlas-shortcuts-reset", binding.id);
        row.appendChild(reset);
        list.appendChild(row);
      }
      panel.appendChild(list);
    }

    const conflicts = this.findConflicts(bindings);
    const conflictBox = this.document.createElement("div");
    conflictBox.setAttribute("data-atlas-shortcuts-conflicts", "");
    conflictBox.style.marginTop = "12px";
    conflictBox.style.fontSize = "11px";
    conflictBox.style.color = conflicts.length ? "#ffb4b4" : "inherit";
    conflictBox.textContent = conflicts.length
      ? `Conflicts: ${conflicts.map((item) => `${item.keys} → ${item.ids.join(", ")}`).join("; ")}`
      : "No shortcut conflicts.";
    panel.appendChild(conflictBox);
  }

  private findConflicts(bindings: readonly ResolvedKeyBinding[]): { keys: string; ids: string[] }[] {
    const byChord = new Map<string, string[]>();
    for (const binding of bindings) {
      for (const key of binding.keys) {
        const ids = byChord.get(key) ?? [];
        ids.push(binding.id);
        byChord.set(key, ids);
      }
    }
    const conflicts: { keys: string; ids: string[] }[] = [];
    for (const [keys, ids] of byChord) {
      if (ids.length > 1) conflicts.push({ keys, ids });
    }
    return conflicts;
  }

  private showPanelError(message: string): void {
    if (this.panelError) {
      this.panelError.textContent = message;
      this.panelError.focus?.();
    }
    this.onError(new Error(message));
  }

  private closePanel(): void {
    if (!this.panel) return;
    this.panel.remove();
    this.panel = null;
    this.panelError = null;
    this.dialogOpen = false;
  }

  private button(action: string, label: string, ariaLabel: string, run: () => void): HTMLButtonElement {
    const button = this.document.createElement("button");
    button.type = "button";
    button.setAttribute("data-atlas-shortcuts-action", action);
    button.setAttribute("aria-label", ariaLabel);
    button.textContent = label;
    button.style.padding = "3px 7px";
    button.style.borderRadius = "4px";
    button.style.border = "1px solid var(--atlas-border, #2d3440)";
    button.style.background = "var(--atlas-button, #202735)";
    button.style.color = "inherit";
    button.style.cursor = "pointer";
    button.addEventListener("click", run);
    return button;
  }
}

function normalizedKeys(keys: string | readonly string[]): readonly string[] {
  const source = typeof keys === "string" ? [keys] : keys;
  const normalized: string[] = [];
  for (const key of source) {
    const chord = normalizeShortcut(key);
    if (chord && !normalized.includes(chord)) normalized.push(chord);
  }
  return normalized;
}

function clearChildren(element: HTMLElement): void {
  while (element.children[0]) element.removeChild(element.children[0]);
}
