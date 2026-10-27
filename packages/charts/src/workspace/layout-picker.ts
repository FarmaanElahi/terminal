/** 4x4 rectangle layout picker with the five workspace sync switches. */

import type { WorkspaceLayout, WorkspaceSync } from "./state.js";
import type { ThemeName } from "./theme.js";

export interface WorkspaceLayoutPickerOptions {
  document: Document;
  layout: WorkspaceLayout;
  sync: WorkspaceSync;
  onLayout(layout: WorkspaceLayout): void;
  onSync(key: keyof WorkspaceSync, value: boolean): void;
  theme?: ThemeName;
}

const SYNC_SWITCHES: readonly { key: keyof WorkspaceSync; label: string }[] = [
  { key: "symbol", label: "Symbol" },
  { key: "interval", label: "Interval" },
  { key: "crosshair", label: "Crosshair" },
  { key: "style", label: "Style" },
  { key: "time", label: "Time" },
];

export class WorkspaceLayoutPicker {
  readonly element: HTMLElement;
  private readonly document: Document;
  private readonly trigger: HTMLButtonElement;
  private readonly popover: HTMLElement;
  private readonly gridButtons: HTMLButtonElement[] = [];
  private readonly syncInputs = new Map<keyof WorkspaceSync, HTMLInputElement>();
  private readonly onLayout: (layout: WorkspaceLayout) => void;
  private readonly onSync: (key: keyof WorkspaceSync, value: boolean) => void;
  private layout: WorkspaceLayout;
  private sync: WorkspaceSync;
  private theme: ThemeName;
  private enabled = true;
  private preview: WorkspaceLayout | null = null;

  constructor(options: WorkspaceLayoutPickerOptions) {
    this.document = options.document;
    this.layout = { ...options.layout };
    this.sync = { ...options.sync };
    this.theme = options.theme ?? "dark";
    this.onLayout = options.onLayout;
    this.onSync = options.onSync;

    const element = this.document.createElement("div");
    element.className = "atlas-layout-picker";
    element.setAttribute("data-atlas-layout-picker", "");
    element.style.position = "relative";
    element.style.display = "inline-flex";
    this.element = element;

    const trigger = this.document.createElement("button");
    trigger.type = "button";
    trigger.className = "atlas-layout-picker__trigger";
    trigger.setAttribute("data-atlas-layout-trigger", "");
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", "Choose workspace layout");
    trigger.style.padding = "4px 8px";
    trigger.style.borderRadius = "6px";
    trigger.style.border = "1px solid var(--atlas-border, #2d3440)";
    trigger.style.background = "var(--atlas-button, #202735)";
    trigger.style.color = "inherit";
    trigger.style.cursor = "pointer";
    trigger.addEventListener("click", () => this.toggle());
    element.appendChild(trigger);
    this.trigger = trigger;

    const popover = this.document.createElement("div");
    popover.className = "atlas-layout-picker__popover";
    popover.setAttribute("data-atlas-layout-popover", "");
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", "Layout and synchronization");
    popover.style.position = "absolute";
    popover.style.top = "calc(100% + 6px)";
    popover.style.right = "0";
    popover.style.zIndex = "40";
    popover.style.display = "none";
    popover.style.width = "236px";
    popover.style.padding = "10px";
    popover.style.borderRadius = "8px";
    popover.style.background = "var(--atlas-surface, #171a21)";
    popover.style.border = "1px solid var(--atlas-border, #2d3440)";
    popover.style.boxShadow = "var(--atlas-shadow, 0 18px 50px rgba(0, 0, 0, 0.45))";
    popover.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault?.();
        this.close();
      }
    });
    element.appendChild(popover);
    this.popover = popover;

    this.render();
  }

  get isOpen(): boolean {
    return this.popover.style.display !== "none";
  }

  setLayout(layout: WorkspaceLayout): void {
    this.layout = { ...layout };
    this.render();
  }

  setSync(sync: WorkspaceSync): void {
    this.sync = { ...sync };
    this.render();
  }

  setTheme(theme: ThemeName): void {
    this.theme = theme;
    this.element.setAttribute("data-atlas-theme", theme);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.element.setAttribute("aria-disabled", enabled ? "false" : "true");
    this.trigger.setAttribute("aria-disabled", enabled ? "false" : "true");
    this.trigger.style.display = enabled ? "" : "none";
    if (!enabled) this.close();
  }

  open(): void {
    if (!this.enabled) return;
    this.popover.style.display = "block";
    this.trigger.setAttribute("aria-expanded", "true");
  }

  close(): void {
    this.popover.style.display = "none";
    this.trigger.setAttribute("aria-expanded", "false");
    this.preview = null;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  destroy(): void {
    this.element.remove();
  }

  private render(): void {
    this.trigger.textContent = `${this.layout.rows}×${this.layout.cols}`;
    this.element.setAttribute("data-atlas-theme", this.theme);
    clearChildren(this.popover);

    const grid = this.document.createElement("div");
    grid.className = "atlas-layout-picker__grid";
    grid.setAttribute("data-atlas-layout-grid", "");
    grid.style.display = "grid";
    grid.style.gridTemplateColumns = "repeat(4, 1fr)";
    grid.style.gap = "3px";
    grid.style.marginBottom = "10px";
    grid.addEventListener("mouseleave", () => {
      this.preview = null;
      this.paintGrid();
    });
    this.gridButtons.length = 0;
    for (let row = 1; row <= 4; row += 1) {
      for (let col = 1; col <= 4; col += 1) {
        const button = this.document.createElement("button");
        button.type = "button";
        button.className = "atlas-layout-picker__cell";
        button.setAttribute("data-layout-rows", String(row));
        button.setAttribute("data-layout-cols", String(col));
        button.setAttribute("aria-label", `${row} rows by ${col} columns`);
        button.style.height = "24px";
        button.style.borderRadius = "3px";
        button.style.border = "1px solid var(--atlas-border, #2d3440)";
        button.style.background = "var(--atlas-layout-cell, #11151c)";
        button.style.cursor = "pointer";
        button.addEventListener("mouseenter", () => {
          this.preview = { rows: row, cols: col };
          this.paintGrid();
        });
        button.addEventListener("click", () => {
          this.onLayout({ rows: row, cols: col });
          this.close();
        });
        grid.appendChild(button);
        this.gridButtons.push(button);
      }
    }
    this.popover.appendChild(grid);

    const switches = this.document.createElement("div");
    switches.className = "atlas-layout-picker__sync";
    switches.setAttribute("data-atlas-layout-sync", "");
    switches.style.display = "grid";
    switches.style.gap = "4px";
    this.syncInputs.clear();
    for (const item of SYNC_SWITCHES) {
      const label = this.document.createElement("label");
      label.style.display = "flex";
      label.style.alignItems = "center";
      label.style.gap = "6px";
      label.style.fontSize = "12px";
      label.style.cursor = "pointer";
      const input = this.document.createElement("input");
      input.type = "checkbox";
      input.checked = this.sync[item.key];
      input.setAttribute("data-atlas-sync-key", item.key);
      input.addEventListener("change", () => {
        this.onSync(item.key, input.checked);
      });
      label.appendChild(input);
      const text = this.document.createElement("span");
      text.textContent = item.label;
      label.appendChild(text);
      switches.appendChild(label);
      this.syncInputs.set(item.key, input);
    }
    this.popover.appendChild(switches);
    this.paintGrid();
  }

  private paintGrid(): void {
    const shape = this.preview ?? this.layout;
    for (const button of this.gridButtons) {
      const row = Number(button.getAttribute("data-layout-rows"));
      const col = Number(button.getAttribute("data-layout-cols"));
      const active = row <= this.layout.rows && col <= this.layout.cols;
      const preview = row <= shape.rows && col <= shape.cols;
      button.setAttribute("data-layout-active", active ? "true" : "false");
      button.setAttribute("data-layout-preview", preview ? "true" : "false");
      button.style.background = preview
        ? "var(--atlas-accent, #4c8dff)"
        : "var(--atlas-layout-cell, #11151c)";
      button.style.borderColor = active
        ? "var(--atlas-accent, #4c8dff)"
        : "var(--atlas-border, #2d3440)";
    }
  }
}

function clearChildren(element: HTMLElement): void {
  while (element.children[0]) element.removeChild(element.children[0]);
}
