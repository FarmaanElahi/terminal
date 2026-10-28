import type { Drawing, DrawingStyle, DrawingType, FibLevel } from "../../../core/drawing/types.js";
import type { DrawingToolbarDefinition } from "../../../core/drawing/toolbar.js";
import type { DrawingsPatch } from "../../../core/ports/IDrawingsRendererPort.js";
import type { RendererThemeTokens } from "../../../core/ports/IChartRenderer.js";
import { drawingTool } from "../../../core/drawing/registry.js";
import { drawingSettingsSchema } from "../../../core/drawing/schema.js";
import type { DrawingSettingField, DrawingSettingsSchema } from "../../../core/drawing/schema.js";
import { FIB_PRESETS } from "../../../core/drawing/fibPresets.js";

export interface DrawingToolbarOptions {
  onSelect(tool: DrawingType | "cursor"): void;
  onMeasure?(): void;
  onClear?(): void;
  className?: string;
  title?: string;
  cursorLabel?: string;
  measureLabel?: string;
  clearLabel?: string;
}

/**
 * Renderer-side presentation for the inert core toolbar schema. It knows only
 * tool labels/types and emits selection; it never owns drawing state.
 */
export class DrawingToolbar {
  private readonly root: HTMLElement;
  private readonly status: HTMLElement;
  private readonly buttons = new Map<DrawingType | "cursor", HTMLButtonElement>();
  private readonly labels = new Map<DrawingType | "cursor", string>();
  private readonly options: DrawingToolbarOptions;
  private active: DrawingType | "cursor" = "cursor";
  private measureButton: HTMLButtonElement | null = null;

  constructor(
    host: HTMLElement,
    definition: DrawingToolbarDefinition,
    options: DrawingToolbarOptions,
  ) {
    this.options = options;
    this.root = document.createElement("aside");
    this.root.className = options.className ?? "atlas-drawing-toolbar";

    const title = document.createElement("div");
    title.className = "atlas-demo-rail__title";
    title.textContent = options.title ?? "Drawing tools";
    this.root.appendChild(title);

    this.addButton("cursor", options.cursorLabel ?? "Cursor");
    if (options.onMeasure) {
      const measure = document.createElement("button");
      measure.type = "button";
      measure.textContent = options.measureLabel ?? "Measure";
      measure.setAttribute("aria-pressed", "false");
      measure.addEventListener("click", (event) => {
        event.stopPropagation();
        options.onMeasure?.();
      });
      this.measureButton = measure;
      this.root.appendChild(measure);
    }

    for (const group of definition.groups) {
      const heading = document.createElement("div");
      heading.className = "atlas-demo-rail__group";
      heading.textContent = String(group.label);
      this.root.appendChild(heading);
      for (const tool of group.tools) {
        this.addButton(tool.type, String(tool.label));
      }
    }

    this.status = document.createElement("div");
    this.status.className = "atlas-demo-rail__status";
    this.root.appendChild(this.status);

    if (options.onClear) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "atlas-demo-rail__clear";
      clear.textContent = options.clearLabel ?? "Clear drawings";
      clear.addEventListener("click", (event) => {
        event.stopPropagation();
        options.onClear?.();
      });
      this.root.appendChild(clear);
    }

    host.appendChild(this.root);
    this.setActive("cursor");
  }

  setActive(tool: DrawingType | "cursor"): void {
    this.active = tool;
    for (const [type, button] of this.buttons) {
      button.classList.toggle("is-active", type === tool);
    }
    this.status.textContent = this.labels.get(tool) ?? String(tool);
  }

  setMeasureActive(active: boolean): void {
    const button = this.measureButton;
    if (!button) return;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }

  destroy(): void {
    this.buttons.clear();
    this.labels.clear();
    this.root.remove();
  }

  private addButton(tool: DrawingType | "cursor", label: string): void {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.tool = tool;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.options.onSelect(tool);
    });
    this.buttons.set(tool, button);
    this.labels.set(tool, label);
    this.root.appendChild(button);
  }
}

export interface DrawingSettingsActions {
  edit(id: string, patch: DrawingsPatch): void;
  remove(id: string): void;
  duplicate?(id: string): void;
  dismiss?(): void;
}

type SettingsTab = "style" | "levels" | "text" | "coordinates" | "visibility";

const SETTINGS_TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: "style", label: "Style" },
  { id: "levels", label: "Levels" },
  { id: "text", label: "Text" },
  { id: "coordinates", label: "Coordinates" },
  { id: "visibility", label: "Visibility" },
];

const COLOR_PALETTE = [
  "#ffffff", "#d1d4dc", "#b2b5be", "#8e929b", "#5d606b", "#363a45", "#131722", "#000000",
  "#f23645", "#ff9800", "#ffeb3b", "#4caf50", "#089981", "#2962ff", "#673ab7", "#e91e63",
  "#f5c6cb", "#ffe0b2", "#fff9c4", "#c8e6c9", "#b2dfdb", "#bbdefb", "#d1c4e9", "#f8bbd0",
  "#ef9a9a", "#ffcc80", "#fff59d", "#a5d6a7", "#80cbc4", "#90caf9", "#b39ddb", "#f48fb1",
  "#e53935", "#fb8c00", "#fdd835", "#43a047", "#00897b", "#1e88e5", "#5e35b1", "#d81b60",
  "#b71c1c", "#e65100", "#f57f17", "#2e7d32", "#00695c", "#1565c0", "#4527a0", "#ad1457",
] as const;

/**
 * Compact settings bar for the selected drawing, with a schema-driven full
 * settings panel. It renders controls from the core schema; it never decides
 * which tools have which settings or mutates drawings directly.
 */
export class DrawingSettingsToolbar {
  private readonly root: HTMLElement;
  private readonly theme: () => RendererThemeTokens;
  private readonly actions: DrawingSettingsActions;
  private current: Drawing | null = null;
  private panel: HTMLElement | null = null;
  private panelBody: HTMLElement | null = null;
  private popover: HTMLElement | null = null;
  private panelTab: SettingsTab = "style";
  private original: Drawing | null = null;
  private readonly document: Document;
  private customPosition: { left: number; top: number } | null = null;
  private panelCustomPosition: { left: number; top: number } | null = null;
  private barDrag: {
    pointerId: number;
    startX: number;
    startY: number;
    left: number;
    top: number;
  } | null = null;
  private panelDrag: {
    pointerId: number;
    startX: number;
    startY: number;
    left: number;
    top: number;
  } | null = null;

  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.current) return;
    const target = event.target;
    if (target instanceof Node) {
      if (this.contains(target)) return;
      if ((target as HTMLElement).tagName === "CANVAS") {
        this.closePopover();
        return;
      }
    }
    this.actions.dismiss?.();
  };

  constructor(
    host: HTMLElement,
    theme: () => RendererThemeTokens,
    actions: DrawingSettingsActions,
  ) {
    this.root = host;
    this.theme = theme;
    this.actions = actions;
    this.document = host.ownerDocument;
    this.document.addEventListener?.("pointerdown", this.onDocumentPointerDown, true);
  }

  destroy(): void {
    this.document.removeEventListener?.("pointerdown", this.onDocumentPointerDown, true);
    this.close();
  }

  sync(drawing: Drawing): void {
    const bar = this.root.querySelector(".atlas-drawing-settings");
    if (this.current?.id !== drawing.id || !bar) {
      this.close();
      this.build(drawing);
    }
    this.current = drawing;
    this.refreshBar();
    this.position();
  }

  openFull(): void {
    if (!this.current) return;
    this.closePopover();
    this.setBarVisible(false);
    this.original = cloneDrawing(this.current);
    this.panelTab = defaultTabFor(drawingSettingsSchema(this.current.type));
    this.panelCustomPosition = null;
    this.panel?.remove();
    this.panel = this.buildFull(this.current);
    this.root.appendChild(this.panel);
    this.position();
  }

  contains(node: Node | null): boolean {
    const el = this.root.querySelector(".atlas-drawing-settings");
    return (
      node !== null &&
      (el?.contains(node) === true ||
        this.panel?.contains(node) === true ||
        this.popover?.contains(node) === true)
    );
  }

  close(): void {
    this.root.querySelector(".atlas-drawing-settings")?.remove();
    this.closePanel();
    this.closePopover();
    this.current = null;
  }

  private closePanel(): void {
    this.closePopover();
    this.panel?.remove();
    this.panel = null;
    this.panelBody = null;
    this.original = null;
    this.panelCustomPosition = null;
    this.panelDrag = null;
    this.setBarVisible(true);
    this.position();
  }

  private setBarVisible(visible: boolean): void {
    const bar = this.root.querySelector<HTMLElement>(".atlas-drawing-settings");
    if (bar) bar.style.display = visible ? "flex" : "none";
  }

  private closePopover(): void {
    this.popover?.remove();
    this.popover = null;
  }

  private build(drawing: Drawing): void {
    const theme = this.theme();
    const bar = document.createElement("div");
    bar.className = "atlas-drawing-settings";
    bar.style.cssText =
      `position:absolute;z-index:30;display:flex;align-items:center;gap:3px;` +
      `padding:4px;border:1px solid ${theme.chip};border-radius:7px;` +
      `background:${theme.background};color:${theme.text};` +
      `font:11px ui-sans-serif,system-ui,-apple-system,sans-serif;` +
      `box-shadow:0 6px 18px rgba(0,0,0,.35);pointer-events:auto;white-space:nowrap;`;
    bar.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, button, textarea, .atlas-drawing-settings-panel")) return;
      if (target?.closest("[aria-label='Drag toolbar']")) return;
      this.beginBarDrag(event, bar);
    });
    bar.addEventListener("dblclick", (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, input, select, textarea")) return;
      event.stopPropagation();
      this.openFull();
    });

    const grip = document.createElement("span");
    grip.textContent = "⠿";
    grip.title = "Drag toolbar";
    grip.setAttribute("aria-label", "Drag toolbar");
    grip.style.cssText =
      `display:inline-flex;align-items:center;justify-content:center;width:16px;height:24px;` +
      `color:${theme.muted};cursor:grab;touch-action:none;user-select:none;`;
    grip.addEventListener("pointerdown", (event) => this.beginBarDrag(event, bar));
    bar.appendChild(grip);

    bar.appendChild(this.iconButton("⚙", "Settings", () => this.openFull()));

    const schema = drawingSettingsSchema(drawing.type);
    for (const field of schema.fields.filter((item) => item.compact)) {
      bar.appendChild(this.control(field, drawing, false));
    }

    const lock = this.iconButton(
      drawing.locked ? "🔒" : "🔓",
      drawing.locked ? "Unlock drawing" : "Lock drawing",
      () => {
        const current = this.current ?? drawing;
        this.actions.edit(current.id, { locked: !current.locked });
      },
    );
    lock.dataset.action = "lock";
    bar.appendChild(lock);

    bar.appendChild(this.iconButton("🗑", "Delete drawing", () => {
      this.actions.remove(drawing.id);
      this.close();
    }));
    bar.appendChild(this.iconButton("⋯", "More actions", () => {
      const current = this.current ?? drawing;
      this.openOverflow(current, bar);
    }));

    this.root.appendChild(bar);
  }

  private refreshBar(): void {
    const drawing = this.current;
    const bar = this.root.querySelector<HTMLElement>(".atlas-drawing-settings");
    if (!drawing || !bar) return;
    const fields = drawingSettingsSchema(drawing.type).fields;
    for (const control of bar.querySelectorAll<HTMLElement>("[data-field-path]")) {
      const path = control.dataset.fieldPath;
      const field = fields.find((item) => item.path === path);
      if (!field) continue;
      if (field.kind === "color") this.paintColorControl(control, field, drawing);
      else if (field.kind === "lineWidth") this.refreshWidthControl(control, drawing);
      else if (field.kind === "lineStyle") this.refreshStyleControl(control, drawing);
      else if (field.kind === "boolean") this.paintBooleanControl(control, field, drawing);
    }
    for (const button of bar.querySelectorAll<HTMLElement>("[data-bool-path]")) {
      const path = button.dataset.boolPath;
      const field = fields.find((item) => item.path === path);
      if (field) this.paintBooleanControl(button, field, drawing);
    }
    const lock = bar.querySelector<HTMLButtonElement>('[data-action="lock"]');
    if (lock) {
      lock.textContent = drawing.locked ? "🔒" : "🔓";
      lock.title = drawing.locked ? "Unlock drawing" : "Lock drawing";
      lock.setAttribute("aria-label", lock.title);
    }
  }

  private buildFull(drawing: Drawing): HTMLElement {
    const theme = this.theme();
    const panel = document.createElement("div");
    panel.className = "atlas-drawing-settings-panel";
    panel.style.cssText =
      `position:absolute;z-index:31;width:360px;box-sizing:border-box;` +
      `padding:0;border:1px solid ${theme.chip};border-radius:8px;` +
      `background:${theme.background};color:${theme.text};` +
      `font:11px ui-sans-serif,system-ui,-apple-system,sans-serif;` +
      `box-shadow:0 10px 28px rgba(0,0,0,.4);pointer-events:auto;overflow:hidden;`;
    panel.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, input, select, textarea, label, a")) return;
      this.beginPanelDrag(event, panel);
    });

    const header = document.createElement("div");
    header.style.cssText =
      "display:flex;align-items:center;gap:8px;" +
      "padding:10px 12px 8px;border-bottom:1px solid " + theme.chip + ";cursor:move;";
    const grip = document.createElement("span");
    grip.textContent = "⠿";
    grip.title = "Drag settings";
    grip.setAttribute("aria-label", "Drag settings");
    grip.style.cssText = `color:${theme.muted};font-size:13px;cursor:grab;user-select:none;`;
    const title = document.createElement("strong");
    title.textContent = String(drawingTool(drawing.type).label);
    title.style.cssText = "flex:1;font-size:13px;font-weight:600;";
    header.append(grip, title, this.iconButton("×", "Close settings", () => this.closePanel()));
    panel.appendChild(header);

    const tabs = document.createElement("div");
    tabs.style.cssText =
      "display:flex;gap:12px;padding:8px 12px 0;border-bottom:1px solid " + theme.chip + ";";
    const available = availableTabs(drawingSettingsSchema(drawing.type));
    for (const tab of SETTINGS_TABS.filter((item) => available.includes(item.id))) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.settingsTab = tab.id;
      button.textContent = tab.label;
      button.style.cssText =
        `height:25px;padding:0 0 6px;border:0;border-bottom:2px solid transparent;` +
        `background:transparent;color:${theme.muted};font:11px inherit;cursor:pointer;`;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        this.closePopover();
        this.panelTab = tab.id;
        this.refreshTabs(tabs);
        this.renderPanelTab();
      });
      tabs.appendChild(button);
    }
    panel.appendChild(tabs);

    const body = document.createElement("div");
    body.style.cssText = "padding:4px 14px 8px;max-height:420px;overflow:auto;";
    this.panelBody = body;
    panel.appendChild(body);

    const footer = document.createElement("div");
    footer.style.cssText =
      "display:flex;justify-content:flex-end;gap:6px;padding:8px 14px;" +
      "border-top:1px solid " + theme.chip + ";";
    footer.appendChild(this.footerButton("Cancel", false, () => this.cancelPanel()));
    footer.appendChild(this.footerButton("Ok", true, () => this.closePanel()));
    panel.appendChild(footer);

    this.refreshTabs(tabs);
    this.renderPanelTab();
    return panel;
  }

  private refreshTabs(tabs: HTMLElement): void {
    for (const button of tabs.querySelectorAll<HTMLButtonElement>("[data-settings-tab]")) {
      const active = button.dataset.settingsTab === this.panelTab;
      button.style.color = active ? this.theme().text : this.theme().muted;
      button.style.borderBottomColor = active ? this.theme().text : "transparent";
    }
  }

  private renderPanelTab(): void {
    const body = this.panelBody;
    const drawing = this.current;
    if (!body || !drawing) return;
    body.replaceChildren();
    if (this.panelTab === "coordinates") {
      this.renderCoordinates(body, drawing);
      return;
    }
    if (this.panelTab === "levels") {
      this.renderLevelEditor(body, drawing);
      return;
    }
    const groups: readonly ("line" | "fill" | "text" | "behavior")[] =
      this.panelTab === "style"
        ? ["line", "fill"]
        : this.panelTab === "text"
          ? ["text"]
          : ["behavior"];
    const fields = drawingSettingsSchema(drawing.type).fields;
    let added = false;
    for (const group of groups) {
      const groupFields = fields.filter((field) => field.group === group);
      if (groupFields.length === 0) continue;
      const heading = document.createElement("div");
      heading.textContent = group === "line" ? "Line" : group === "fill" ? "Fill" : group === "text" ? "Text" : "Visibility";
      heading.style.cssText =
        `margin:9px 0 4px;color:${this.theme().muted};font-size:9px;` +
        "font-weight:600;letter-spacing:.08em;text-transform:uppercase;";
      body.appendChild(heading);
      for (const field of groupFields) {
        body.appendChild(this.row(field, drawing));
        added = true;
      }
    }
    if (!added) {
      const empty = document.createElement("div");
      empty.textContent = "No settings for this tab.";
      empty.style.cssText = `padding:14px 0;color:${this.theme().muted};`;
      body.appendChild(empty);
    }
  }

  private renderLevelEditor(body: HTMLElement, drawing: Drawing): void {
    const levels = drawing.props?.levels ?? [];
    if (levels.length === 0) {
      const empty = document.createElement("div");
      empty.textContent = "No levels configured.";
      empty.style.cssText = `padding:14px 0;color:${this.theme().muted};`;
      body.appendChild(empty);
      return;
    }
    const theme = this.theme();
    const schema = drawingSettingsSchema(drawing.type);
    const chip = (label: string, active: boolean, run: () => void): HTMLButtonElement => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.style.cssText =
        `height:22px;padding:0 7px;border:1px solid ${active ? theme.text : theme.chip};` +
        `border-radius:3px;background:${active ? theme.chip : "transparent"};` +
        `color:${active ? theme.text : theme.muted};font:10px inherit;cursor:pointer;`;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        run();
      });
      return button;
    };

    if (schema.levelEditor === "fib-retracement") {
      const presets = document.createElement("div");
      presets.style.cssText = "display:flex;align-items:center;gap:3px;margin:8px 0 4px;";
      const label = document.createElement("span");
      label.textContent = "Preset";
      label.style.cssText = `margin-right:4px;color:${theme.muted};`;
      presets.appendChild(label);
      for (const preset of FIB_PRESETS) {
        presets.appendChild(chip(preset.label, false, () => {
          this.actions.edit(drawing.id, {
            props: {
              levels: preset.levels.map((level) => ({ ...level })),
              reverse: preset.reverse,
            },
          });
          this.renderPanelTabSoon();
        }));
      }
      body.appendChild(presets);
    }

    const display = document.createElement("div");
    display.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:4px 0 8px;";
    display.appendChild(chip("Ratios", drawing.props?.showRatios !== false, () => {
      this.actions.edit(drawing.id, { props: { showRatios: drawing.props?.showRatios === false } });
      this.renderPanelTabSoon();
    }));
    display.appendChild(chip("Prices", drawing.props?.showPrices !== false, () => {
      this.actions.edit(drawing.id, { props: { showPrices: drawing.props?.showPrices === false } });
      this.renderPanelTabSoon();
    }));
    display.appendChild(chip("Background", drawing.props?.background === true, () => {
      this.actions.edit(drawing.id, { props: { background: drawing.props?.background !== true } });
      this.renderPanelTabSoon();
    }));
    if (schema.levelEditor === "fib-retracement") {
      display.appendChild(chip("Reverse", drawing.props?.reverse === true, () => {
        this.actions.edit(drawing.id, { props: { reverse: drawing.props?.reverse !== true } });
        this.renderPanelTabSoon();
      }));
    }
    body.appendChild(display);

    const sideRow = document.createElement("label");
    sideRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px;";
    const sideLabel = document.createElement("span");
    sideLabel.textContent = "Label side";
    sideLabel.style.cssText = `color:${theme.muted};`;
    const side = document.createElement("select");
    side.title = "Label side";
    side.style.cssText =
      `height:22px;border:1px solid ${theme.chip};border-radius:3px;background:${theme.background};` +
      `color:${theme.text};font:11px inherit;`;
    for (const option of [{ value: "left", label: "Left" }, { value: "right", label: "Right" }]) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label;
      side.appendChild(item);
    }
    side.value = drawing.props?.labelSide ?? "left";
    side.addEventListener("change", () => {
      this.actions.edit(drawing.id, { props: { labelSide: side.value as "left" | "right" } });
      this.renderPanelTabSoon();
    });
    sideRow.append(sideLabel, side);
    body.appendChild(sideRow);

    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:3px 10px;margin:4px 0 10px;";
    levels.forEach((level, index) => {
      const cell = document.createElement("div");
      cell.style.cssText =
        "display:grid;grid-template-columns:16px 46px 20px;gap:4px;align-items:center;" +
        `opacity:${level.enabled ? "1" : "0.5"};`;
      const enabled = document.createElement("input");
      enabled.type = "checkbox";
      enabled.checked = level.enabled;
      enabled.title = `Enable ${level.ratio}`;
      enabled.style.cssText = "accent-color:#2962ff;margin:0;";
      enabled.addEventListener("change", () => {
        this.updateLevel(drawing, index, { enabled: enabled.checked });
      });
      const ratio = document.createElement("input");
      ratio.type = "number";
      ratio.step = "0.001";
      ratio.value = String(level.ratio);
      ratio.title = `Ratio ${level.ratio}`;
      ratio.style.cssText =
        `width:46px;height:20px;border:1px solid ${theme.chip};border-radius:3px;` +
        `background:${theme.background};color:${theme.text};font:10px inherit;padding:0 3px;`;
      ratio.addEventListener("change", () => {
        const value = Number(ratio.value);
        if (Number.isFinite(value)) this.updateLevel(drawing, index, { ratio: value });
      });
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.title = `Level ${level.ratio} color`;
      swatch.setAttribute("aria-label", swatch.title);
      swatch.style.cssText =
        `width:20px;height:20px;padding:0;border:1px solid ${theme.chip};` +
        `border-radius:3px;background:${level.color};cursor:pointer;`;
      swatch.addEventListener("pointerdown", (event) => event.stopPropagation());
      swatch.addEventListener("click", (event) => {
        event.stopPropagation();
        this.openLevelColorPopover(drawing, index, swatch);
      });
      cell.append(enabled, ratio, swatch);
      grid.appendChild(cell);
    });
    body.appendChild(grid);
  }

  private updateLevel(
    drawing: Drawing,
    index: number,
    patch: Partial<FibLevel>,
  ): void {
    const levels = (drawing.props?.levels ?? []).map((level, levelIndex) => (
      levelIndex === index ? { ...level, ...patch } : { ...level }
    ));
    this.actions.edit(drawing.id, { props: { levels } });
    this.renderPanelTabSoon();
  }

  private renderPanelTabSoon(): void {
    globalThis.setTimeout(() => this.renderPanelTab(), 0);
  }

  private openLevelColorPopover(drawing: Drawing, index: number, anchor: HTMLElement): void {
    this.closePopover();
    const theme = this.theme();
    const current = drawing.props?.levels?.[index]?.color;
    const popover = document.createElement("div");
    popover.className = "atlas-drawing-color-popover";
    popover.style.cssText =
      `position:absolute;z-index:40;width:244px;box-sizing:border-box;padding:10px;` +
      `border:1px solid ${theme.chip};border-radius:8px;background:${theme.background};` +
      `box-shadow:0 12px 32px rgba(0,0,0,.45);pointer-events:auto;`;
    popover.addEventListener("pointerdown", (event) => event.stopPropagation());
    const header = document.createElement("div");
    header.textContent = "Level color";
    header.style.cssText = `margin-bottom:8px;color:${theme.text};font-weight:600;`;
    popover.appendChild(header);
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(8,1fr);gap:4px;";
    for (const color of COLOR_PALETTE) {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.title = color;
      swatch.setAttribute("aria-label", `Level color ${color}`);
      swatch.style.cssText =
        `width:24px;height:24px;padding:0;border:1px solid ${color.toLowerCase() === current?.toLowerCase() ? theme.text : "transparent"};` +
        `border-radius:4px;background:${color};cursor:pointer;`;
      swatch.addEventListener("click", () => {
        this.updateLevel(drawing, index, { color });
        this.closePopover();
      });
      grid.appendChild(swatch);
    }
    popover.appendChild(grid);
    this.root.appendChild(popover);
    this.popover = popover;
    this.placePopover(popover, anchor);
  }

  private renderCoordinates(body: HTMLElement, drawing: Drawing): void {
    if (drawing.anchors.length === 0) {
      const empty = document.createElement("div");
      empty.textContent = "No anchors yet.";
      empty.style.cssText = `padding:14px 0;color:${this.theme().muted};`;
      body.appendChild(empty);
      return;
    }
    const heading = document.createElement("div");
    heading.textContent = "Anchors";
    heading.style.cssText =
      `margin:9px 0 4px;color:${this.theme().muted};font-size:9px;` +
      "font-weight:600;letter-spacing:.08em;text-transform:uppercase;";
    body.appendChild(heading);
    drawing.anchors.forEach((anchor, index) => {
      const row = document.createElement("div");
      row.style.cssText =
        "display:grid;grid-template-columns:24px 1fr 1fr;gap:6px;align-items:center;" +
        "margin:5px 0;color:" + this.theme().muted + ";";
      const number = document.createElement("strong");
      number.textContent = `P${index + 1}`;
      const time = document.createElement("span");
      time.textContent = formatTime(anchor.time);
      time.style.cssText = "text-align:right;";
      const price = document.createElement("span");
      price.textContent = anchor.price.toFixed(2);
      price.style.cssText = "text-align:right;color:" + this.theme().text + ";";
      row.append(number, time, price);
      body.appendChild(row);
    });
  }

  private row(field: DrawingSettingField, drawing: Drawing): HTMLElement {
    const row = document.createElement("label");
    row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin:5px 0;";
    const name = document.createElement("span");
    name.textContent = field.label;
    name.style.cssText = `color:${this.theme().muted};white-space:nowrap;`;
    row.appendChild(name);
    row.appendChild(this.control(field, drawing, true));
    return row;
  }

  private control(field: DrawingSettingField, drawing: Drawing, full: boolean): HTMLElement {
    if (field.kind === "color") return this.colorControl(field, drawing);
    if (field.kind === "lineWidth") return this.widthControl(field, drawing);
    if (field.kind === "lineStyle") return this.styleControl(field, drawing);
    const value = readValue(field.path, drawing);
    const common = "box-sizing:border-box;height:22px;border:1px solid " +
      this.theme().chip + ";border-radius:3px;background:" +
      this.theme().background + ";color:" + this.theme().text + ";font:11px inherit;";

    if (field.kind === "number") {
      const input = document.createElement("input");
      input.type = "number";
      input.title = field.label;
      input.value = typeof value === "number" ? String(value) : "";
      if (field.min !== undefined) input.min = String(field.min);
      if (field.max !== undefined) input.max = String(field.max);
      if (field.step !== undefined) input.step = String(field.step);
      input.style.cssText = common + "width:" + (full ? "78px" : "52px") + ";padding:0 4px;";
      input.addEventListener("input", () => {
        const next = Number(input.value);
        if (Number.isFinite(next)) this.actions.edit(drawing.id, patchForPath(field.path, next));
      });
      return input;
    }

    if (field.kind === "select") {
      const select = document.createElement("select");
      select.title = field.label;
      select.style.cssText = common + "width:" + (full ? "108px" : "74px") + ";";
      for (const option of field.options ?? []) {
        const item = document.createElement("option");
        item.value = option.value;
        item.textContent = option.label;
        select.appendChild(item);
      }
      select.value = String(value);
      select.addEventListener("change", () => this.actions.edit(drawing.id, patchForPath(field.path, select.value)));
      return select;
    }

    if (field.kind === "boolean") {
      if (!full) return this.compactBooleanControl(field, drawing);
      const input = document.createElement("input");
      input.type = "checkbox";
      input.title = field.label;
      input.checked = value === true;
      input.style.cssText = "accent-color:#2962ff;";
      input.addEventListener("change", () => this.actions.edit(drawing.id, patchForPath(field.path, input.checked)));
      return input;
    }

    if (full) {
      const textarea = document.createElement("textarea");
      textarea.title = field.label;
      textarea.value = typeof value === "string" ? value : "";
      textarea.rows = 2;
      textarea.style.cssText = common + "width:150px;height:42px;padding:3px 5px;resize:none;font:11px inherit;";
      textarea.addEventListener("input", () => this.actions.edit(drawing.id, patchForPath(field.path, textarea.value)));
      return textarea;
    }

    const input = document.createElement("input");
    input.type = "text";
    input.title = field.label;
    input.value = typeof value === "string" ? value : "";
    input.style.cssText = common + "width:110px;padding:0 5px;";
    input.addEventListener("input", () => this.actions.edit(drawing.id, patchForPath(field.path, input.value)));
    return input;
  }

  private compactBooleanControl(field: DrawingSettingField, drawing: Drawing): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.boolPath = field.path;
    button.title = field.label;
    button.setAttribute("aria-label", field.label);
    button.setAttribute("aria-pressed", "false");
    button.textContent = field.icon === "price" ? "ΔP" : field.icon === "date" ? "ΔD" : "✓";
    button.style.cssText =
      "display:inline-flex;align-items:center;justify-content:center;width:25px;height:24px;" +
      "border:1px solid transparent;border-radius:4px;background:transparent;" +
      "color:inherit;font:10px inherit;font-weight:600;cursor:pointer;padding:0;";
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const current = this.current?.id === drawing.id ? this.current : drawing;
      this.actions.edit(current.id, patchForPath(field.path, readValue(field.path, current) !== true));
    });
    this.paintBooleanControl(button, field, drawing);
    return button;
  }

  private paintBooleanControl(button: HTMLElement, field: DrawingSettingField, drawing: Drawing): void {
    const active = readValue(field.path, drawing) === true;
    button.style.background = active ? this.theme().chip : "transparent";
    button.style.borderColor = active ? this.theme().muted : "transparent";
    button.style.color = active ? this.theme().text : this.theme().muted;
    button.setAttribute("aria-pressed", String(active));
  }

  private colorControl(field: DrawingSettingField, drawing: Drawing): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.fieldPath = field.path;
    button.title = field.label;
    button.setAttribute("aria-label", field.label);
    button.style.cssText =
      "position:relative;display:inline-flex;align-items:center;justify-content:center;" +
      "width:25px;height:24px;border:1px solid transparent;border-radius:4px;" +
      "background:transparent;color:inherit;font:12px inherit;cursor:pointer;padding:0 0 3px;";
    const icon = document.createElement("span");
    icon.className = "atlas-color-icon";
    icon.style.cssText = "font-size:13px;line-height:1;";
    const underline = document.createElement("span");
    underline.className = "atlas-color-swatch";
    underline.style.cssText =
      "position:absolute;left:5px;right:5px;bottom:2px;height:2px;border-radius:1px;";
    button.append(icon, underline);
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.openColorPopover(field, drawing, button);
    });
    this.paintColorControl(button, field, drawing);
    return button;
  }

  private paintColorControl(button: HTMLElement, field: DrawingSettingField, drawing: Drawing): void {
    const icon = button.querySelector<HTMLElement>(".atlas-color-icon");
    const underline = button.querySelector<HTMLElement>(".atlas-color-swatch");
    if (!icon || !underline) return;
    const value = colorValue(field.path, drawing);
    const color = value ?? (field.path === "style.fillColor" ? "transparent" : this.theme().text);
    if (field.icon === "fill") {
      icon.textContent = "⬢";
      icon.style.color = color;
    } else if (field.icon === "text") {
      icon.textContent = "T";
      icon.style.color = this.theme().muted;
    } else if (field.icon === "stamp") {
      icon.textContent = "●";
      icon.style.color = color;
    } else {
      icon.textContent = "✎";
      icon.style.color = this.theme().muted;
    }
    underline.style.background = color;
    underline.style.borderTop = field.path === "style.fillColor" && !value
      ? `1px dashed ${this.theme().muted}`
      : "0";
  }

  private widthControl(field: DrawingSettingField, drawing: Drawing): HTMLElement {
    const wrap = document.createElement("div");
    wrap.dataset.fieldPath = field.path;
    wrap.style.cssText = "display:inline-flex;align-items:center;";
    const button = this.dropdownButton(field);
    const preview = document.createElement("span");
    preview.className = "atlas-width-preview";
    preview.style.cssText = "display:block;width:14px;border-radius:2px;background:" + this.theme().text + ";";
    const value = document.createElement("span");
    value.className = "atlas-width-value";
    value.style.cssText = "min-width:18px;text-align:left;";
    button.append(preview, value, this.chevron());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.openWidthDropdown(field, drawing, button, wrap);
    });
    wrap.appendChild(button);
    this.refreshWidthControl(wrap, drawing);
    return wrap;
  }

  private refreshWidthControl(wrap: HTMLElement, drawing: Drawing): void {
    const value = typeof drawing.style.width === "number" ? drawing.style.width : 2;
    const preview = wrap.querySelector<HTMLElement>(".atlas-width-preview");
    const label = wrap.querySelector<HTMLElement>(".atlas-width-value");
    const button = wrap.querySelector<HTMLButtonElement>("button");
    if (preview) preview.style.height = `${Math.max(1, value)}px`;
    if (label) label.textContent = `${value}px`;
    if (button) {
      button.title = `Line width: ${value}px`;
      button.setAttribute("aria-label", button.title);
    }
  }

  private openWidthDropdown(field: DrawingSettingField, drawing: Drawing, anchor: HTMLElement, wrap: HTMLElement): void {
    this.closePopover();
    const current = this.current?.id === drawing.id ? this.current : drawing;
    const menu = this.dropdownMenu();
    const min = Math.max(1, Math.round(field.min ?? 1));
    const max = Math.max(min, Math.round(field.max ?? 4));
    const selected = typeof current.style.width === "number" ? current.style.width : 2;
    for (let value = min; value <= max; value += 1) {
      const row = this.dropdownRow(`${value}px`, value === selected, () => {
        this.refreshWidthControl(wrap, previewStyle(current, field.path, value));
        this.actions.edit(current.id, patchForPath(field.path, value));
        this.closePopover();
      });
      const preview = document.createElement("span");
      preview.style.cssText =
        `display:block;width:18px;height:${value}px;border-radius:2px;background:${this.theme().text};`;
      row.prepend(preview);
      menu.appendChild(row);
    }
    this.root.appendChild(menu);
    this.popover = menu;
    this.placePopover(menu, anchor);
  }

  private styleControl(field: DrawingSettingField, drawing: Drawing): HTMLElement {
    const wrap = document.createElement("div");
    wrap.dataset.fieldPath = field.path;
    wrap.style.cssText = "display:inline-flex;align-items:center;";
    const button = this.dropdownButton(field);
    const preview = document.createElement("span");
    preview.className = "atlas-style-preview";
    preview.style.cssText =
      "display:block;width:16px;height:0;border-top:2px solid " + this.theme().text + ";";
    button.append(preview, this.chevron());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.openStyleDropdown(field, drawing, button, wrap);
    });
    wrap.appendChild(button);
    this.refreshStyleControl(wrap, drawing);
    return wrap;
  }

  private refreshStyleControl(wrap: HTMLElement, drawing: Drawing): void {
    const value = drawing.style.lineStyle;
    const preview = wrap.querySelector<HTMLElement>(".atlas-style-preview");
    const button = wrap.querySelector<HTMLButtonElement>("button");
    if (preview) preview.style.borderTopStyle = value;
    if (button) {
      const label = value === "dashed" ? "Dashed" : value === "dotted" ? "Dotted" : "Solid";
      button.title = `Line style: ${label}`;
      button.setAttribute("aria-label", button.title);
    }
  }

  private openStyleDropdown(field: DrawingSettingField, drawing: Drawing, anchor: HTMLElement, wrap: HTMLElement): void {
    this.closePopover();
    const current = this.current?.id === drawing.id ? this.current : drawing;
    const menu = this.dropdownMenu();
    for (const option of field.options ?? []) {
      const row = this.dropdownRow(option.label, current.style.lineStyle === option.value, () => {
        this.refreshStyleControl(wrap, previewStyle(current, field.path, option.value));
        this.actions.edit(current.id, patchForPath(field.path, option.value));
        this.closePopover();
      });
      const preview = document.createElement("span");
      preview.style.cssText =
        "display:block;width:18px;height:0;border-top:2px " +
        (option.value === "solid" ? "solid" : option.value === "dashed" ? "dashed" : "dotted") +
        " " + this.theme().text + ";";
      row.prepend(preview);
      menu.appendChild(row);
    }
    this.root.appendChild(menu);
    this.popover = menu;
    this.placePopover(menu, anchor);
  }

  private dropdownButton(field: DrawingSettingField): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.title = field.label;
    button.setAttribute("aria-label", field.label);
    button.setAttribute("aria-haspopup", "listbox");
    button.style.cssText =
      "display:inline-flex;align-items:center;gap:5px;height:24px;min-width:48px;padding:0 5px;" +
      "border:1px solid transparent;border-radius:4px;background:transparent;" +
      "color:" + this.theme().text + ";font:11px inherit;cursor:pointer;";
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    return button;
  }

  private dropdownMenu(): HTMLElement {
    const theme = this.theme();
    const menu = document.createElement("div");
    menu.className = "atlas-drawing-dropdown";
    menu.setAttribute("role", "listbox");
    menu.style.cssText =
      "position:absolute;z-index:40;min-width:116px;box-sizing:border-box;padding:4px;" +
      "border:1px solid " + theme.chip + ";border-radius:6px;background:" + theme.background + ";" +
      "box-shadow:0 12px 32px rgba(0,0,0,.45);pointer-events:auto;";
    menu.addEventListener("pointerdown", (event) => event.stopPropagation());
    return menu;
  }

  private dropdownRow(label: string, active: boolean, run: () => void): HTMLButtonElement {
    const theme = this.theme();
    const row = document.createElement("button");
    row.type = "button";
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(active));
    row.style.cssText =
      "display:flex;align-items:center;gap:8px;width:100%;height:26px;padding:0 6px;" +
      "border:0;border-radius:3px;background:" + (active ? theme.chip : "transparent") + ";" +
      "color:" + theme.text + ";font:11px inherit;text-align:left;cursor:pointer;white-space:nowrap;";
    const text = document.createElement("span");
    text.textContent = label;
    text.style.cssText = "flex:1;";
    const check = document.createElement("span");
    check.textContent = active ? "✓" : "";
    check.style.cssText = "width:10px;color:" + theme.muted + ";";
    row.append(text, check);
    row.addEventListener("click", (event) => {
      event.stopPropagation();
      run();
    });
    return row;
  }

  private chevron(): HTMLElement {
    const chevron = document.createElement("span");
    chevron.textContent = "⌄";
    chevron.style.cssText = `color:${this.theme().muted};font-size:10px;line-height:1;`;
    return chevron;
  }

  private openColorPopover(field: DrawingSettingField, drawing: Drawing, anchor: HTMLElement): void {
    this.closePopover();
    const currentDrawing = this.current?.id === drawing.id ? this.current : drawing;
    const theme = this.theme();
    const popover = document.createElement("div");
    popover.className = "atlas-drawing-color-popover";
    popover.style.cssText =
      `position:absolute;z-index:40;width:244px;box-sizing:border-box;padding:10px;` +
      `border:1px solid ${theme.chip};border-radius:8px;background:${theme.background};` +
      `box-shadow:0 12px 32px rgba(0,0,0,.45);pointer-events:auto;`;
    popover.addEventListener("pointerdown", (event) => event.stopPropagation());

    const header = document.createElement("div");
    header.textContent = field.label;
    header.style.cssText = `margin-bottom:8px;color:${theme.text};font-weight:600;`;
    popover.appendChild(header);

    const current = colorValue(field.path, currentDrawing);
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(8,1fr);gap:4px;";
    for (const color of COLOR_PALETTE) {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.title = color;
      swatch.setAttribute("aria-label", `${field.label} ${color}`);
      swatch.style.cssText =
        `width:24px;height:24px;padding:0;border:1px solid ${color.toLowerCase() === current?.toLowerCase() ? theme.text : "transparent"};` +
        `border-radius:4px;background:${color};cursor:pointer;`;
      swatch.addEventListener("click", () => {
        this.paintColorControl(anchor, field, previewStyle(currentDrawing, field.path, color));
        this.actions.edit(currentDrawing.id, patchForPath(field.path, color));
        this.closePopover();
      });
      grid.appendChild(swatch);
    }
    popover.appendChild(grid);

    const customRow = document.createElement("div");
    customRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-top:10px;";
    const customLabel = document.createElement("span");
    customLabel.textContent = "Custom";
    customLabel.style.cssText = `color:${theme.muted};`;
    const custom = document.createElement("input");
    custom.type = "color";
    custom.value = isHex(current) ? current : "#2962ff";
    custom.title = field.label;
    custom.style.cssText =
      "width:36px;height:24px;padding:1px;border:1px solid " + theme.chip + ";border-radius:4px;" +
      "background:" + theme.background + ";cursor:pointer;";
    custom.addEventListener("input", () => {
      this.paintColorControl(anchor, field, previewStyle(currentDrawing, field.path, custom.value));
      this.actions.edit(currentDrawing.id, patchForPath(field.path, custom.value));
    });
    customRow.append(customLabel, custom);
    if (field.path === "style.fillColor") {
      const none = document.createElement("button");
      none.type = "button";
      none.textContent = "No fill";
      none.style.cssText =
        `margin-left:auto;border:1px solid ${theme.chip};border-radius:3px;` +
        `background:transparent;color:${theme.muted};font:10px inherit;cursor:pointer;padding:2px 5px;`;
      none.addEventListener("click", () => {
        this.paintColorControl(anchor, field, previewStyle(currentDrawing, field.path, undefined));
        this.actions.edit(currentDrawing.id, patchForPath(field.path, undefined));
        this.closePopover();
      });
      customRow.appendChild(none);
    }
    popover.appendChild(customRow);

    if (field.path === "style.fillColor") {
      const opacityRow = document.createElement("div");
      opacityRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-top:10px;";
      const label = document.createElement("span");
      label.textContent = "Opacity";
      label.style.cssText = `color:${theme.muted};`;
      const opacity = currentDrawing.style.fillOpacity ?? 0.2;
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "1";
      slider.step = "0.05";
      slider.value = String(opacity);
      slider.style.cssText = "flex:1;accent-color:#2962ff;";
      const value = document.createElement("span");
      value.textContent = `${Math.round(opacity * 100)}%`;
      value.style.cssText = `width:32px;text-align:right;color:${theme.text};`;
      slider.addEventListener("input", () => {
        const next = Number(slider.value);
        value.textContent = `${Math.round(next * 100)}%`;
        this.actions.edit(currentDrawing.id, { style: { fillOpacity: next } });
      });
      opacityRow.append(label, slider, value);
      popover.appendChild(opacityRow);
    }

    this.root.appendChild(popover);
    this.popover = popover;
    this.placePopover(popover, anchor);
  }

  private openOverflow(drawing: Drawing, anchor: HTMLElement): void {
    this.closePopover();
    const current = this.current?.id === drawing.id ? this.current : drawing;
    const theme = this.theme();
    const menu = document.createElement("div");
    menu.className = "atlas-drawing-overflow";
    menu.style.cssText =
      `position:absolute;z-index:40;min-width:178px;box-sizing:border-box;padding:5px;` +
      `border:1px solid ${theme.chip};border-radius:7px;background:${theme.background};` +
      `box-shadow:0 12px 32px rgba(0,0,0,.45);pointer-events:auto;`;
    menu.addEventListener("pointerdown", (event) => event.stopPropagation());

    const item = (label: string, run: () => void): HTMLButtonElement => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.style.cssText =
        `display:block;width:100%;height:26px;padding:0 8px;text-align:left;` +
        `border:0;border-radius:3px;background:transparent;color:${theme.text};` +
        `font:11px inherit;cursor:pointer;white-space:nowrap;`;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        run();
      });
      menu.appendChild(button);
      return button;
    };

    item("Settings", () => {
      this.closePopover();
      this.openFull();
    });
    item("Clone", () => {
      this.actions.duplicate?.(current.id);
      this.closePopover();
    });
    item("Copy", () => {
      void this.copyDrawing(current);
      this.closePopover();
    });
    item(current.visible ? "Hide" : "Show", () => {
      this.actions.edit(current.id, { visible: !current.visible });
      this.closePopover();
    });
    const divider = document.createElement("div");
    divider.style.cssText = `height:1px;margin:4px 0;background:${theme.chip};`;
    menu.appendChild(divider);
    const deleteItem = item("Delete", () => {
      this.actions.remove(current.id);
      this.close();
    });
    deleteItem.style.color = "#e27474";

    this.root.appendChild(menu);
    this.popover = menu;
    this.placePopover(menu, anchor);
  }

  private async copyDrawing(drawing: Drawing): Promise<void> {
    try {
      await this.document.defaultView?.navigator.clipboard?.writeText(JSON.stringify(drawing));
    } catch {
      // Clipboard access is optional; the menu item still closes cleanly.
    }
  }

  private cancelPanel(): void {
    const original = this.original;
    this.closePanel();
    if (!original) return;
    const patch: DrawingsPatch = {
      anchors: original.anchors.map((anchor) => ({ ...anchor })),
      style: { ...original.style },
      visible: original.visible,
      locked: original.locked,
      zOrder: original.zOrder,
      paneId: original.paneId,
      text: original.text ?? null,
      glyph: original.glyph ?? null,
      size: original.size ?? null,
      props: original.props ? { ...original.props } : null,
    };
    this.actions.edit(original.id, patch);
  }

  private footerButton(label: string, primary: boolean, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.style.cssText =
      `height:26px;min-width:54px;padding:0 10px;border-radius:4px;` +
      `border:1px solid ${primary ? this.theme().text : this.theme().chip};` +
      `background:${primary ? this.theme().text : "transparent"};` +
      `color:${primary ? this.theme().background : this.theme().text};` +
      "font:11px inherit;cursor:pointer;";
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      run();
    });
    return button;
  }

  private iconButton(label: string, title: string, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.style.cssText =
      `display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;` +
      `border:0;border-radius:4px;background:transparent;color:${this.theme().muted};` +
      "font:12px inherit;cursor:pointer;padding:0;";
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      run();
    });
    return button;
  }

  private placePopover(popover: HTMLElement, anchor: HTMLElement): void {
    const rootRect = this.root.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    const width = popover.offsetWidth || 244;
    const height = popover.offsetHeight || 260;
    let left = rect.left - rootRect.left + rect.width / 2 - width / 2;
    let top = rect.bottom - rootRect.top + 6;
    left = Math.max(8, Math.min(left, this.root.clientWidth - width - 8));
    if (top + height > this.root.clientHeight - 8) {
      top = Math.max(8, rect.top - rootRect.top - height - 6);
    }
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  private beginBarDrag(event: PointerEvent, bar: HTMLElement): void {
    event.preventDefault();
    event.stopPropagation();
    this.closePopover();
    const left = Number.parseFloat(bar.style.left) || bar.offsetLeft;
    const top = Number.parseFloat(bar.style.top) || bar.offsetTop;
    this.barDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left,
      top,
    };
    const grip = event.currentTarget as HTMLElement;
    grip.setPointerCapture?.(event.pointerId);
    const move = (next: PointerEvent): void => {
      const drag = this.barDrag;
      if (!drag || next.pointerId !== drag.pointerId) return;
      this.customPosition = {
        left: drag.left + next.clientX - drag.startX,
        top: drag.top + next.clientY - drag.startY,
      };
      this.placeBar(bar);
    };
    const end = (next: PointerEvent): void => {
      if (!this.barDrag || next.pointerId !== this.barDrag.pointerId) return;
      this.barDrag = null;
      grip.releasePointerCapture?.(next.pointerId);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  private placeBar(bar: HTMLElement): void {
    const hostWidth = this.root.clientWidth || 800;
    const hostHeight = this.root.clientHeight || 600;
    const width = bar.offsetWidth || 180;
    const height = bar.offsetHeight || 30;
    const defaultLeft = Math.max(8, (hostWidth - width) / 2);
    const left = this.customPosition?.left ?? defaultLeft;
    const top = this.customPosition?.top ?? 12;
    bar.style.left = `${Math.round(Math.max(8, Math.min(left, hostWidth - width - 8)))}px`;
    bar.style.top = `${Math.round(Math.max(8, Math.min(top, hostHeight - height - 8)))}px`;
  }

  /**
   * Position the floating bar and the full settings dialog. Both are
   * deliberately independent: moving a drawing never moves either surface,
   * and the dialog is not tied to the compact toolbar's position.
   */
  private position(): void {
    const bar = this.root.querySelector<HTMLElement>(".atlas-drawing-settings");
    if (!bar) return;
    this.placeBar(bar);
    if (this.panel) this.placePanel(this.panel);
  }

  private placePanel(panel: HTMLElement): void {
    const hostWidth = this.root.clientWidth || 800;
    const hostHeight = this.root.clientHeight || 600;
    const width = panel.offsetWidth || 360;
    const height = panel.offsetHeight || 360;
    const left = this.panelCustomPosition?.left ?? (hostWidth - width) / 2;
    const top = this.panelCustomPosition?.top ?? (hostHeight - height) / 2;
    panel.style.left = `${Math.round(Math.max(8, Math.min(left, hostWidth - width - 8)))}px`;
    panel.style.top = `${Math.round(Math.max(8, Math.min(top, hostHeight - height - 8)))}px`;
  }

  private beginPanelDrag(event: PointerEvent, panel: HTMLElement): void {
    event.preventDefault();
    event.stopPropagation();
    this.closePopover();
    const left = Number.parseFloat(panel.style.left) || panel.offsetLeft;
    const top = Number.parseFloat(panel.style.top) || panel.offsetTop;
    this.panelDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left,
      top,
    };
    panel.setPointerCapture?.(event.pointerId);
    const move = (next: PointerEvent): void => {
      const drag = this.panelDrag;
      if (!drag || next.pointerId !== drag.pointerId) return;
      this.panelCustomPosition = {
        left: drag.left + next.clientX - drag.startX,
        top: drag.top + next.clientY - drag.startY,
      };
      this.placePanel(panel);
    };
    const end = (next: PointerEvent): void => {
      if (!this.panelDrag || next.pointerId !== this.panelDrag.pointerId) return;
      this.panelDrag = null;
      panel.releasePointerCapture?.(next.pointerId);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
}

function readValue(path: string, drawing: Drawing): unknown {
  if (path === "text") return drawing.text ?? "";
  if (path === "glyph") return drawing.glyph ?? (drawing.type === "flag-mark" ? "⚑" : "★");
  if (path === "size") return drawing.size ?? "normal";
  if (path === "visible") return drawing.visible;
  if (path === "locked") return drawing.locked;
  if (path === "props.showPrice") return drawing.props?.showPrice ?? true;
  if (path === "props.showDate") return drawing.props?.showDate ?? true;
  if (path === "props.showRatios") return drawing.props?.showRatios ?? true;
  if (path === "props.showPrices") return drawing.props?.showPrices ?? true;
  if (path === "props.labelSide") return drawing.props?.labelSide ?? "left";
  if (path.startsWith("props.")) return drawing.props?.[path.slice(6) as keyof typeof drawing.props];
  if (path.startsWith("style.")) {
    const key = path.slice(6) as keyof DrawingStyle;
    return drawing.style[key];
  }
  return undefined;
}

function patchForPath(path: string, value: unknown): DrawingsPatch {
  if (path === "text") return { text: String(value) };
  if (path === "glyph") return { glyph: String(value) };
  if (path === "size") return { size: value as Drawing["size"] };
  if (path === "visible") return { visible: Boolean(value) };
  if (path === "locked") return { locked: Boolean(value) };
  if (path.startsWith("props.")) return { props: { [path.slice(6)]: value } };
  if (path.startsWith("style.")) {
    const key = path.slice(6) as keyof DrawingStyle;
    return { style: { [key]: value } as Partial<DrawingStyle> };
  }
  return {};
}

function colorValue(path: string, drawing: Drawing): string | undefined {
  const value = readValue(path, drawing);
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function isHex(value: string | undefined): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function previewStyle(drawing: Drawing, path: string, value: unknown): Drawing {
  if (!path.startsWith("style.")) return drawing;
  const key = path.slice(6) as keyof DrawingStyle;
  return { ...drawing, style: { ...drawing.style, [key]: value } };
}

function cloneDrawing(drawing: Drawing): Drawing {
  return {
    ...drawing,
    anchors: drawing.anchors.map((anchor) => ({ ...anchor })),
    style: { ...drawing.style },
  };
}

function availableTabs(schema: DrawingSettingsSchema): SettingsTab[] {
  const tabs: SettingsTab[] = [];
  const fields = schema.fields;
  if (fields.some((field) => field.group === "line" || field.group === "fill")) tabs.push("style");
  if (schema.levelEditor) tabs.push("levels");
  if (fields.some((field) => field.path === "text")) tabs.push("text");
  tabs.push("coordinates");
  if (fields.some((field) => field.group === "behavior")) tabs.push("visibility");
  return tabs;
}

function defaultTabFor(schema: DrawingSettingsSchema): SettingsTab {
  return availableTabs(schema)[0] ?? "coordinates";
}

function formatTime(time: number): string {
  return new Date(time).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
