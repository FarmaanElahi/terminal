import type { Drawing, DrawingStyle, DrawingType } from "../../../core/drawing/types.js";
import type { DrawingToolbarDefinition } from "../../../core/drawing/toolbar.js";
import type { DrawingsPatch } from "../../../core/ports/IDrawingsRendererPort.js";
import type { RendererThemeTokens } from "../../../core/ports/IChartRenderer.js";
import { drawingSettingsSchema } from "../../../core/drawing/schema.js";
import type { DrawingSettingField } from "../../../core/drawing/schema.js";

export interface DrawingToolbarOptions {
  onSelect(tool: DrawingType | "cursor"): void;
  onClear?(): void;
  className?: string;
  title?: string;
  cursorLabel?: string;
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

export interface DrawingSettingsAnchor {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DrawingSettingsActions {
  edit(id: string, patch: DrawingsPatch): void;
  remove(id: string): void;
  dismiss?(): void;
}

/**
 * Compact settings bar for the selected drawing, with a double-click/gear full
 * panel. It renders the core settings schema; it does not decide what settings
 * exist or mutate drawings directly.
 */
export class DrawingSettingsToolbar {
  private readonly root: HTMLElement;
  private readonly theme: () => RendererThemeTokens;
  private readonly actions: DrawingSettingsActions;
  private current: Drawing | null = null;
  private anchor: DrawingSettingsAnchor | null = null;
  private panel: HTMLElement | null = null;
  private readonly document: Document;
  private customPosition: { left: number; top: number } | null = null;
  private barDrag: {
    pointerId: number;
    startX: number;
    startY: number;
    left: number;
    top: number;
  } | null = null;

  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.current) return;
    const target = event.target;
    // The chart canvas owns its own outside-click handling; this listener
    // dismisses for the rest of the host padding and for external chrome (e.g.
    // a separate workspace toolbar).
    if (target instanceof Node) {
      if (this.contains(target)) return;
      if ((target as HTMLElement).tagName === "CANVAS") return;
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

  sync(drawing: Drawing, anchor: DrawingSettingsAnchor): void {
    if (this.current?.id !== drawing.id || !this.root.querySelector(".atlas-drawing-settings")) {
      this.close();
      this.build(drawing);
    }
    this.current = drawing;
    this.anchor = anchor;
    this.position();
  }

  openFull(): void {
    if (!this.current) return;
    this.panel?.remove();
    this.panel = this.buildFull(this.current);
    this.root.appendChild(this.panel);
    this.position();
  }

  contains(node: Node | null): boolean {
    const el = this.root.querySelector(".atlas-drawing-settings");
    return (
      node !== null &&
      (el?.contains(node) === true || this.panel?.contains(node) === true)
    );
  }

  close(): void {
    this.root.querySelector(".atlas-drawing-settings")?.remove();
    this.panel?.remove();
    this.panel = null;
    this.current = null;
    this.anchor = null;
    // A custom drag position belongs to one selection. Do not make the next
    // drawing's toolbar appear where the previous drawing's bar was left.
    this.customPosition = null;
  }

  private build(drawing: Drawing): void {
    const theme = this.theme();
    const bar = document.createElement("div");
    bar.className = "atlas-drawing-settings";
    bar.style.cssText =
      `position:absolute;z-index:30;display:flex;align-items:center;gap:4px;` +
      `padding:4px;border:1px solid ${theme.chip};border-radius:6px;` +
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
      event.stopPropagation();
      this.openFull();
    });

    const grip = document.createElement("span");
    grip.textContent = "⠿";
    grip.title = "Drag toolbar";
    grip.setAttribute("aria-label", "Drag toolbar");
    grip.style.cssText =
      `display:inline-flex;align-items:center;justify-content:center;width:18px;height:22px;` +
      `color:${theme.muted};cursor:grab;touch-action:none;user-select:none;`;
    grip.addEventListener("pointerdown", (event) => this.beginBarDrag(event, bar));
    bar.appendChild(grip);

    const schema = drawingSettingsSchema(drawing.type);
    for (const field of schema.fields.filter((item) => item.compact)) {
      bar.appendChild(this.control(field, drawing, false));
    }

    bar.appendChild(this.actionButton("⚙", "Settings", () => this.openFull()));
    bar.appendChild(
      this.actionButton("×", "Delete drawing", () => {
        this.actions.remove(drawing.id);
        this.close();
      }),
    );
    this.root.appendChild(bar);
  }

  private buildFull(drawing: Drawing): HTMLElement {
    const theme = this.theme();
    const panel = document.createElement("div");
    panel.className = "atlas-drawing-settings-panel";
    panel.style.cssText =
      `position:absolute;z-index:31;width:238px;box-sizing:border-box;` +
      `padding:10px;border:1px solid ${theme.chip};border-radius:8px;` +
      `background:${theme.background};color:${theme.text};` +
      `font:11px ui-sans-serif,system-ui,-apple-system,sans-serif;` +
      `box-shadow:0 10px 28px rgba(0,0,0,.4);pointer-events:auto;`;
    panel.addEventListener("pointerdown", (event) => event.stopPropagation());

    const header = document.createElement("div");
    header.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;";
    const title = document.createElement("strong");
    title.textContent = "Settings";
    header.appendChild(title);
    header.appendChild(this.actionButton("×", "Close settings", () => {
      panel.remove();
      this.panel = null;
    }));
    panel.appendChild(header);

    const groups: Array<{ id: "line" | "fill" | "text" | "behavior"; label: string }> = [
      { id: "line", label: "Line" },
      { id: "fill", label: "Fill" },
      { id: "text", label: "Text" },
      { id: "behavior", label: "Behavior" },
    ];
    const fields = drawingSettingsSchema(drawing.type).fields;
    for (const group of groups) {
      const groupFields = fields.filter((field) => field.group === group.id);
      if (groupFields.length === 0) continue;
      const heading = document.createElement("div");
      heading.textContent = group.label;
      heading.style.cssText =
        `margin:8px 0 3px;color:${theme.muted};font-size:9px;` +
        `font-weight:600;letter-spacing:.08em;text-transform:uppercase;`;
      panel.appendChild(heading);
      for (const field of groupFields) {
        const row = document.createElement("label");
        row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin:5px 0;";
        const name = document.createElement("span");
        name.textContent = field.label;
        name.style.cssText = `color:${theme.muted};`;
        row.appendChild(name);
        row.appendChild(this.control(field, drawing, true));
        panel.appendChild(row);
      }
    }

    panel.appendChild(
      this.actionButton("Delete drawing", "Delete drawing", () => {
        this.actions.remove(drawing.id);
        this.close();
      }, true),
    );
    return panel;
  }

  private control(field: DrawingSettingField, drawing: Drawing, full: boolean): HTMLElement {
    const value = readValue(field.path, drawing);
    const common = "box-sizing:border-box;height:22px;border:1px solid " +
      this.theme().chip + ";border-radius:3px;background:" +
      this.theme().background + ";color:" + this.theme().text + ";font:11px inherit;";

    if (field.kind === "color") {
      const input = document.createElement("input");
      input.type = "color";
      input.title = field.label;
      input.value = typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#2962ff";
      input.style.cssText = common + "width:28px;padding:1px;cursor:pointer;";
      input.addEventListener("input", () => this.actions.edit(drawing.id, patchForPath(field.path, input.value)));
      return input;
    }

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
      select.style.cssText = common + "width:" + (full ? "100px" : "74px") + ";";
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

  private actionButton(label: string, title: string, run: () => void, wide = false): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.title = title;
    button.textContent = label;
    button.style.cssText =
      `height:22px;border:0;border-radius:3px;background:transparent;color:${this.theme().muted};` +
      `font:11px inherit;cursor:pointer;padding:0 5px;` +
      (wide ? "width:100%;text-align:left;margin-top:8px;color:#e27474;" : "");
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      run();
    });
    return button;
  }

  private beginBarDrag(event: PointerEvent, bar: HTMLElement): void {
    event.preventDefault();
    event.stopPropagation();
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
    const left = this.customPosition?.left ?? 8;
    const top = this.customPosition?.top ?? 8;
    bar.style.left = `${Math.round(Math.max(8, Math.min(left, hostWidth - width - 8)))}px`;
    bar.style.top = `${Math.round(Math.max(8, Math.min(top, hostHeight - height - 8)))}px`;
  }

  private position(): void {
    const bar = this.root.querySelector<HTMLElement>(".atlas-drawing-settings");
    const anchor = this.anchor;
    if (!bar || !anchor) return;
    const hostWidth = this.root.clientWidth || 800;
    const hostHeight = this.root.clientHeight || 600;
    const width = bar.offsetWidth || 180;
    const height = bar.offsetHeight || 30;
    if (this.customPosition) {
      this.placeBar(bar);
    } else {
      const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, hostWidth - width - 8));
      let top = anchor.top - height - 8;
      if (top < 8) top = anchor.top + anchor.height + 8;
      bar.style.left = `${Math.round(left)}px`;
      bar.style.top = `${Math.round(Math.max(8, Math.min(top, hostHeight - height - 8)))}px`;
    }

    if (this.panel) {
      const panelWidth = this.panel.offsetWidth || 238;
      const panelHeight = this.panel.offsetHeight || 240;
      const panelLeft = Math.max(8, Math.min(anchor.left + anchor.width + 8, hostWidth - panelWidth - 8));
      const panelTop = Math.max(8, Math.min(anchor.top, hostHeight - panelHeight - 8));
      this.panel.style.left = `${Math.round(panelLeft)}px`;
      this.panel.style.top = `${Math.round(panelTop)}px`;
    }
  }
}

function readValue(path: string, drawing: Drawing): unknown {
  if (path === "text") return drawing.text ?? "";
  if (path === "glyph") return drawing.glyph ?? (drawing.type === "flag-mark" ? "⚑" : "★");
  if (path === "size") return drawing.size ?? "normal";
  if (path === "visible") return drawing.visible;
  if (path === "locked") return drawing.locked;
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
  if (path.startsWith("style.")) {
    const key = path.slice(6) as keyof DrawingStyle;
    return { style: { [key]: value } as Partial<DrawingStyle> };
  }
  return {};
}
