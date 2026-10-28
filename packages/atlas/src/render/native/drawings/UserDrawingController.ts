import type { Drawing, DrawingScene } from "../../../core/drawing/types.js";
import type {
  DrawingsActionHandler,
  DrawingsAnchorHit,
  DrawingsEditHandler,
  DrawingsPointerEvent,
  DrawingsPointerHandler,
  DrawingsPoint,
  DrawingsSelectionHandler,
  DrawingsTextEditEvent,
  DrawingsTextEditHandler,
  IDrawingsRendererPort,
} from "../../../core/ports/IDrawingsRendererPort.js";
import type { RendererSize } from "../../../core/types.js";
import type { RendererThemeTokens } from "../../../core/ports/IChartRenderer.js";
import type { NativeMeasurement } from "../painters/projection.js";
import {
  buildDrawingGeometry,
  drawingAtPoint,
  type DrawingHandle,
  type DrawingProjection,
} from "../../../core/drawing/geometry.js";
import { drawingTool } from "../../../core/drawing/registry.js";
import {
  TEXT_BUBBLE_PAD_X,
  TEXT_BUBBLE_PAD_Y,
  TEXT_CARET_ROOM,
  TEXT_FRAME_INSET,
  TEXT_FRAME_RISE,
  drawingTextFontSize,
  drawingTextLines,
  textLineHeight,
} from "../../../core/drawing/text.js";
import {
  DrawingSettingsToolbar,
} from "./DrawingToolbar.js";

interface TextEditorLayout {
  mode: "text" | "bubble";
  rect: { left: number; top: number; width: number; height: number };
  fontSize: number;
  lineHeight: number;
  lines: string[];
  align: "left" | "center" | "right";
}

interface DrawingDrag {
  id: string;
  type: Drawing["type"];
  paneId: string;
  startTime: number;
  startPrice: number;
  original: Drawing["anchors"];
  handle: DrawingHandle | null;
}

interface DrawingHit {
  drawing: Drawing;
  handle: DrawingHandle | null;
}

export interface UserDrawingControllerDeps {
  host(): HTMLElement | null;
  theme(): RendererThemeTokens;
  size(): RendererSize;
  projection(paneId: string): DrawingProjection | null;
  anchorAt(point: DrawingsPoint): DrawingsAnchorHit | null;
  requestRender(): void;
  /** Clear the renderer's own pointer/pan session before the editor takes focus. */
  cancelInput(): void;
  /** Clear the resting crosshair when a renderer-local mode takes over. */
  clearCrosshair?(): void;
}

const EMPTY_SCENE: DrawingScene = {
  drawings: [],
  preview: null,
  selectedId: null,
  hoveredId: null,
  activeTool: "cursor",
  editingTextId: null,
};

/**
 * Native renderer implementation of the drawing presentation port.
 *
 * This class is deliberately renderer-owned: projection, hit-testing, the
 * inline text editor and pointer acquisition live here. The core controller
 * only sees scene + normalized drawing intents.
 */
export class UserDrawingController implements IDrawingsRendererPort {
  private scene: DrawingScene = EMPTY_SCENE;
  private pointerHandler: DrawingsPointerHandler | null = null;
  private textEditHandler: DrawingsTextEditHandler | null = null;
  private textEditor: {
    id: string;
    element: HTMLTextAreaElement;
    ready: boolean;
  } | null = null;
  private textMeasureContext: CanvasRenderingContext2D | null | undefined;
  private selectionHandler: DrawingsSelectionHandler | null = null;
  private editHandler: DrawingsEditHandler | null = null;
  private actionHandler: DrawingsActionHandler | null = null;
  private measureChangeHandler: ((active: boolean) => void) | null = null;
  private drag: DrawingDrag | null = null;
  private settings: DrawingSettingsToolbar | null = null;
  private measureMode = false;
  private measurement: NativeMeasurement | null = null;
  private measurePress: DrawingsPoint | null = null;

  constructor(private readonly deps: UserDrawingControllerDeps) {}

  setScene(scene: DrawingScene): void {
    this.scene = scene;
    this.syncTextEditor();
    this.syncSettings();
    this.deps.requestRender();
  }

  setPointerHandler(handler: DrawingsPointerHandler | null): void {
    this.pointerHandler = handler;
  }

  setTextEditHandler(handler: DrawingsTextEditHandler | null): void {
    this.textEditHandler = handler;
    if (!handler) this.closeTextEditor();
    else this.syncTextEditor();
  }

  setSelectionHandler(handler: DrawingsSelectionHandler | null): void {
    this.selectionHandler = handler;
  }

  setEditHandler(handler: DrawingsEditHandler | null): void {
    this.editHandler = handler;
  }

  setActionHandler(handler: DrawingsActionHandler | null): void {
    this.actionHandler = handler;
  }

  setMeasureChangeHandler(handler: ((active: boolean) => void) | null): void {
    this.measureChangeHandler = handler;
  }

  anchorAt(point: DrawingsPoint): DrawingsAnchorHit | null {
    return this.deps.anchorAt(point);
  }

  drawingAt(point: DrawingsPoint): string | null {
    return this.hitAt(point)?.drawing.id ?? null;
  }

  sceneState(): DrawingScene {
    return this.scene;
  }

  isToolActive(): boolean {
    return this.scene.activeTool !== "cursor";
  }

  isEditingText(): boolean {
    return this.scene.editingTextId !== null;
  }

  isDragging(): boolean {
    return this.drag !== null;
  }

  isMeasureActive(): boolean {
    return this.measureMode;
  }

  measurementState(): NativeMeasurement | null {
    return this.measurement;
  }

  setMeasureActive(active: boolean): void {
    if (this.measureMode === active) {
      if (!active) this.clearMeasure();
      return;
    }
    this.measureMode = active;
    this.measurement = null;
    this.measurePress = null;
    this.measureChangeHandler?.(active);
    if (active) {
      this.settings?.close();
      this.deps.cancelInput();
      this.deps.clearCrosshair?.();
    }
    this.deps.requestRender();
  }

  toggleMeasure(): boolean {
    this.setMeasureActive(!this.measureMode);
    return this.measureMode;
  }

  clearMeasure(): void {
    if (!this.measurement && !this.measurePress) return;
    this.measurement = null;
    this.measurePress = null;
    this.deps.requestRender();
  }

  cancelMeasure(): boolean {
    if (!this.measureMode && !this.measurement) return false;
    const wasActive = this.measureMode;
    this.measureMode = false;
    this.measurement = null;
    this.measurePress = null;
    if (wasActive) this.measureChangeHandler?.(false);
    this.deps.requestRender();
    return true;
  }

  /** NativeRenderer forwards its pointer surface here. */
  pointerDown(point: DrawingsPoint, button: number): boolean {
    if (this.scene.editingTextId) {
      if (button === 0) this.commitTextEditor();
      return true;
    }
    if (button !== 0) {
      if (this.measureMode) {
        this.cancelMeasure();
        return true;
      }
      return false;
    }
    if (this.measureMode) {
      this.measureDown(point);
      return true;
    }
    if (this.scene.activeTool !== "cursor") {
      this.emitPointer("anchor", point);
      return true;
    }

    const hit = this.hitAt(point);
    if (!hit) {
      if (this.scene.selectedId) this.selectionHandler?.(null);
      return false;
    }
    if (this.scene.selectedId !== hit.drawing.id) {
      this.selectionHandler?.(hit.drawing.id);
    }
    if (hit.drawing.locked) return true;
    const projected = this.anchorAt(point);
    if (!projected) return true;
    this.drag = {
      id: hit.drawing.id,
      type: hit.drawing.type,
      paneId: hit.drawing.paneId,
      startTime: projected.anchor.time,
      startPrice: projected.anchor.price,
      original: hit.drawing.anchors.map((anchor) => ({ ...anchor })),
      handle: hit.handle,
    };
    return true;
  }

  pointerMove(point: DrawingsPoint): boolean {
    if (this.scene.editingTextId) return true;
    if (this.measureMode) {
      if (this.measurement && !this.measurement.finished) {
        this.measurement = { ...this.measurement, end: { ...point } };
        this.deps.requestRender();
      }
      return true;
    }
    if (this.drag) {
      this.dragTo(point);
      return true;
    }
    if (this.scene.activeTool === "cursor") return false;
    this.emitPointer("move", point);
    return true;
  }

  pointerUp(point?: DrawingsPoint): boolean {
    if (this.measureMode) {
      const measurement = this.measurement;
      const press = this.measurePress;
      if (measurement && !measurement.finished && press && point) {
        if (Math.hypot(point.x - press.x, point.y - press.y) > 3) {
          this.measurement = { ...measurement, end: { ...point }, finished: true };
          this.measurePress = null;
        }
      }
      this.deps.requestRender();
      return true;
    }
    const hadDrag = this.drag !== null;
    this.drag = null;
    return hadDrag;
  }

  pointerCancel(point: DrawingsPoint | null): boolean {
    if (this.measureMode) {
      this.clearMeasure();
      return true;
    }
    if (this.drag) {
      this.editHandler?.({
        id: this.drag.id,
        patch: { anchors: this.drag.original },
      });
      this.drag = null;
      return true;
    }
    if (this.scene.editingTextId || this.scene.activeTool === "cursor") return false;
    const projected = point ? this.anchorAt(point) : null;
    this.pointerHandler?.({
      phase: "cancel",
      point: point ?? { x: 0, y: 0 },
      anchor: projected?.anchor ?? null,
      paneId: projected?.paneId ?? null,
    });
    return true;
  }

  pointerLeave(): void {
    if (this.drag || this.scene.editingTextId || this.scene.activeTool === "cursor") return;
    this.pointerHandler?.({
      phase: "move",
      point: { x: 0, y: 0 },
      anchor: null,
      paneId: null,
    });
  }

  /**
   * Double-click edits inline text directly. Other drawings open the full
   * settings panel; the settings bar has its own double-click handler.
   */
  doubleClick(point: DrawingsPoint): boolean {
    if (this.scene.editingTextId) return false;
    if (this.scene.activeTool !== "cursor") {
      this.emitPointer("finish", point);
      return true;
    }
    const hit = this.hitAt(point);
    if (!hit) return false;
    if (this.scene.selectedId !== hit.drawing.id) {
      this.selectionHandler?.(hit.drawing.id);
    }
    if (drawingTool(hit.drawing.type).inlineText) {
      this.textEditHandler?.({
        id: hit.drawing.id,
        text: hit.drawing.text ?? "",
        action: "open",
      });
      return true;
    }
    const settings = this.ensureSettings();
    settings?.sync(hit.drawing);
    settings?.openFull();
    return true;
  }

  /** Enter finishes a continuous placement. */
  finishPlacement(): boolean {
    if (!this.pointerHandler || this.scene.activeTool === "cursor") return false;
    this.emitPointer("finish", { x: 0, y: 0 });
    return true;
  }

  /** Mount lifecycle: if the scene already requested text editing, open it now. */
  refresh(): void {
    this.syncTextEditor();
    this.syncSettings();
  }

  detach(): void {
    this.closeTextEditor();
    this.settings?.destroy();
    this.settings = null;
  }

  private measureDown(point: DrawingsPoint): void {
    if (this.measurement?.finished) this.measurement = null;
    if (!this.measurement) {
      this.measurement = {
        start: { ...point },
        end: { ...point },
        finished: false,
      };
      this.measurePress = { ...point };
    } else {
      this.measurement = {
        ...this.measurement,
        end: { ...point },
        finished: true,
      };
      this.measurePress = null;
    }
    this.deps.requestRender();
  }

  private emitPointer(phase: "anchor" | "move" | "finish", point: DrawingsPoint): void {
    if (!this.pointerHandler) return;
    const projected = this.anchorAt(point);
    const event: DrawingsPointerEvent = {
      phase,
      point,
      anchor: projected?.anchor ?? null,
      paneId: projected?.paneId ?? null,
    };
    this.pointerHandler(event);
  }

  private hitAt(point: DrawingsPoint): DrawingHit | null {
    const selected = this.scene.selectedId
      ? this.scene.drawings.find((drawing) => drawing.id === this.scene.selectedId)
      : undefined;
    if (selected) {
      const geometry = this.geometryFor(selected);
      if (geometry) {
        const handle = geometry.handles.find(
          (item) => Math.hypot(item.x - point.x, item.y - point.y) <= 8,
        );
        if (handle && this.canResize(selected)) {
          return { drawing: selected, handle };
        }
        if (drawingAtPoint(geometry, point, 4, false)) {
          return { drawing: selected, handle: null };
        }
      }
    }

    for (const drawing of [...this.scene.drawings].reverse()) {
      if (drawing.id === selected?.id) continue;
      const geometry = this.geometryFor(drawing);
      if (!geometry) continue;
      const handle = geometry.handles.find(
        (item) => Math.hypot(item.x - point.x, item.y - point.y) <= 8,
      );
      if (handle && this.canResize(drawing)) {
        return { drawing, handle };
      }
      if (drawingAtPoint(geometry, point, 4, false)) {
        return { drawing, handle: null };
      }
    }
    return null;
  }

  private geometryFor(drawing: Drawing) {
    const projection = this.deps.projection(drawing.paneId);
    return projection ? buildDrawingGeometry(drawing, projection) : null;
  }

  private canResize(drawing: Drawing): boolean {
    return drawingTool(drawing.type).resizable !== false;
  }

  private dragTo(point: DrawingsPoint): void {
    const drag = this.drag;
    if (!drag) return;
    const projected = this.anchorAt(point);
    if (!projected || projected.paneId !== drag.paneId) return;
    const anchor = projected.anchor;
    const dt = anchor.time - drag.startTime;
    const dp = anchor.price - drag.startPrice;
    const handle = drag.handle;
    const bodyMove = drawingTool(drag.type).bodyMove;
    const anchors = handle?.index !== null && handle?.index !== undefined
      ? drag.original.map((original, index) => (
          index === handle.index ? { ...anchor } : { ...original }
        ))
      : bodyMove === "last"
        ? drag.original.map((original, index) => index === 0
          ? { ...original }
          : { time: original.time + dt, price: original.price + dp })
        : drag.original.map((original) => ({
            time: original.time + dt,
            price: original.price + dp,
          }));
    this.editHandler?.({ id: drag.id, patch: { anchors } });
  }

  private syncSettings(): void {
    if (this.scene.activeTool !== "cursor" || this.scene.editingTextId) {
      this.settings?.close();
      return;
    }
    const id = this.scene.selectedId;
    const drawing = id ? this.scene.drawings.find((item) => item.id === id) : undefined;
    if (!drawing) {
      this.settings?.close();
      return;
    }
    this.ensureSettings()?.sync(drawing);
  }

  private ensureSettings(): DrawingSettingsToolbar | null {
    const host = this.deps.host();
    if (!host) return null;
    if (!this.settings) {
      this.settings = new DrawingSettingsToolbar(host, () => this.deps.theme(), {
        edit: (id, patch) => this.editHandler?.({ id, patch }),
        remove: (id) => this.actionHandler?.({ kind: "delete", id }),
        duplicate: (id) => this.actionHandler?.({ kind: "duplicate", id }),
        dismiss: () => this.selectionHandler?.(null),
      });
    }
    return this.settings;
  }

  private syncTextEditor(): void {
    if (!this.textEditHandler) {
      this.closeTextEditor();
      return;
    }
    const id = this.scene.editingTextId;
    if (!id) {
      this.closeTextEditor();
      return;
    }
    const drawing = this.scene.drawings.find((item) => item.id === id);
    if (!drawing) {
      this.closeTextEditor();
      return;
    }
    if (!this.textEditor || this.textEditor.id !== id) {
      this.openTextEditor(drawing);
      return;
    }
    this.positionTextEditor(drawing);
  }

  private openTextEditor(drawing: Drawing): void {
    const host = this.deps.host();
    if (!host) return;
    const element = host.ownerDocument.createElement("textarea");
    element.className = "atlas-drawing-text-editor";
    element.value = drawing.text ?? "";
    element.placeholder = "Enter Text";
    element.rows = 1;
    element.spellcheck = false;
    element.setAttribute("aria-label", "Drawing text");
    this.textEditor = { id: drawing.id, element, ready: false };
    element.addEventListener("pointerdown", (event) => event.stopPropagation());
    element.addEventListener("input", () => {
      if (this.textEditor?.id !== drawing.id) return;
      this.textEditHandler?.({
        id: drawing.id,
        text: element.value,
        action: "change",
      });
    });
    element.addEventListener("blur", () => {
      if (this.textEditor?.id === drawing.id && this.textEditor.ready) {
        this.commitTextEditor();
      }
    });
    element.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        this.cancelTextEditor();
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        this.commitTextEditor();
      }
    });
    host.appendChild(element);
    this.deps.cancelInput();
    this.positionTextEditor(drawing);
    // Pointer-down default focus opts the chart host; wait one task so focus
    // does not immediately blur the new editor and commit an empty label.
    globalThis.setTimeout(() => {
      if (this.textEditor?.id !== drawing.id) return;
      this.textEditor.ready = true;
      element.focus?.({ preventScroll: true });
      const end = element.value.length;
      element.setSelectionRange?.(end, end);
    }, 0);
  }

  private positionTextEditor(drawing: Drawing): void {
    const editor = this.textEditor;
    if (!editor) return;
    const layout = this.textEditorLayout(drawing);
    if (!layout) return;
    this.styleTextEditor(editor.element, drawing, layout);
    editor.element.style.left = `${Math.round(layout.rect.left)}px`;
    editor.element.style.top = `${Math.round(layout.rect.top)}px`;
    editor.element.style.width = `${Math.max(1, Math.round(layout.rect.width))}px`;
    editor.element.style.height = `${Math.max(1, Math.round(layout.rect.height))}px`;
  }

  private styleTextEditor(
    element: HTMLTextAreaElement,
    drawing: Drawing,
    layout: TextEditorLayout,
  ): void {
    const theme = this.deps.theme();
    const isBubble = layout.mode === "bubble";
    const color = isBubble
      ? drawing.style.textColor ?? theme.text
      : drawing.style.textColor ?? drawing.style.color;
    element.style.position = "absolute";
    element.style.zIndex = "10";
    element.style.boxSizing = "border-box";
    element.style.margin = "0";
    element.style.resize = "none";
    element.style.overflow = "hidden";
    element.style.outline = "none";
    element.style.pointerEvents = "auto";
    element.style.whiteSpace = "pre";
    element.style.textAlign = layout.align;
    element.style.font = `${layout.fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    element.style.lineHeight = `${layout.lineHeight}px`;
    element.style.color = color;
    element.style.caretColor = color;
    if (isBubble) {
      element.style.padding = `${TEXT_BUBBLE_PAD_Y - 1}px ${TEXT_BUBBLE_PAD_X - 1}px`;
      element.style.border = `1px solid ${drawing.style.color}`;
      element.style.borderRadius = "4px";
      element.style.background = blendedColor(
        drawing.style.fillColor ?? theme.background,
        theme.background,
        drawing.style.fillOpacity ?? 0.2,
      );
    } else {
      element.style.padding = `${TEXT_FRAME_RISE - 1}px ${TEXT_FRAME_INSET - 1}px`;
      element.style.border = `1px solid ${withAlpha(theme.text, 0.3)}`;
      element.style.borderRadius = "4px";
      element.style.background = "transparent";
    }
    element.style.boxShadow = isBubble ? "0 4px 12px rgba(0, 0, 0, 0.28)" : "none";
  }

  private textEditorLayout(drawing: Drawing): TextEditorLayout | null {
    const projection = this.deps.projection(drawing.paneId);
    if (!projection) return null;
    const geometry = buildDrawingGeometry(drawing, projection);
    if (!geometry.visible) return null;

    const fontSize = drawingTextFontSize(drawing.style.textSize);
    const lineHeight = textLineHeight(fontSize);

    for (const primitive of geometry.primitives) {
      if (primitive.kind === "bubble") {
        return {
          mode: "bubble",
          rect: {
            left: primitive.rect.left,
            top: primitive.rect.top,
            width: Math.max(1, primitive.rect.right - primitive.rect.left),
            height: Math.max(1, primitive.rect.bottom - primitive.rect.top),
          },
          fontSize,
          lineHeight,
          lines: drawingTextLines(primitive.text, ""),
          align: primitive.align,
        };
      }
    }

    for (const primitive of geometry.primitives) {
      if (primitive.kind !== "text") continue;
      const lines = drawingTextLines(primitive.text, "");
      const width = Math.max(
        8,
        ...lines.map((line) => this.measureTextWidth(line, fontSize)),
      );
      return {
        mode: "text",
        rect: {
          left: primitive.x - TEXT_FRAME_INSET,
          top: primitive.y - (lineHeight - fontSize) / 2 - TEXT_FRAME_RISE,
          width: width + TEXT_CARET_ROOM + TEXT_FRAME_INSET * 2,
          height: lines.length * lineHeight + TEXT_FRAME_RISE * 2,
        },
        fontSize,
        lineHeight,
        lines,
        align: primitive.align,
      };
    }

    const anchor = drawing.anchors[drawing.anchors.length - 1] ?? drawing.anchors[0];
    if (!anchor) return null;
    const x = projection.timeToX(anchor.time);
    const y = projection.priceToY(anchor.price);
    return {
      mode: "text",
      rect: {
        left: x + 2 - TEXT_FRAME_INSET,
        top: y + 2 - TEXT_FRAME_RISE,
        width: 160,
        height: lineHeight + TEXT_FRAME_RISE * 2,
      },
      fontSize,
      lineHeight,
      lines: [""],
      align: "left",
    };
  }

  private measureTextWidth(value: string, fontSize: number): number {
    const context = this.getTextMeasureContext();
    if (!context) return Math.max(8, value.length * fontSize * 0.6);
    const previous = context.font;
    context.font = `${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    const width = context.measureText(value).width;
    context.font = previous;
    return width;
  }

  private getTextMeasureContext(): CanvasRenderingContext2D | null {
    if (this.textMeasureContext !== undefined) return this.textMeasureContext;
    const host = this.deps.host();
    if (!host) {
      this.textMeasureContext = null;
      return null;
    }
    const canvas = host.ownerDocument.createElement("canvas");
    this.textMeasureContext = canvas.getContext?.("2d") ?? null;
    return this.textMeasureContext;
  }

  private commitTextEditor(): void {
    const editor = this.textEditor;
    if (!editor) return;
    const text = editor.element.value;
    this.closeTextEditor();
    this.textEditHandler?.({ id: editor.id, text, action: "commit" });
  }

  private cancelTextEditor(): void {
    const editor = this.textEditor;
    if (!editor) return;
    this.closeTextEditor();
    this.textEditHandler?.({ id: editor.id, text: "", action: "cancel" });
  }

  private closeTextEditor(): void {
    const editor = this.textEditor;
    if (!editor) return;
    this.textEditor = null;
    editor.element.remove();
  }
}

function parseHexColor(value: string): { r: number; g: number; b: number } | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match?.[1]) return null;
  const hex = match[1].length === 3
    ? match[1].split("").map((part) => part + part).join("")
    : match[1];
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function blendedColor(fill: string, background: string, alpha: number): string {
  const fg = parseHexColor(fill);
  const bg = parseHexColor(background);
  if (!fg) return background;
  const amount = Math.max(0, Math.min(1, alpha));
  if (!bg) return fill;
  return `rgb(${Math.round(fg.r * amount + bg.r * (1 - amount))}, ${Math.round(
    fg.g * amount + bg.g * (1 - amount),
  )}, ${Math.round(fg.b * amount + bg.b * (1 - amount))})`;
}

function withAlpha(color: string, alpha: number): string {
  const rgb = parseHexColor(color);
  if (!rgb) return color;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.max(0, Math.min(1, alpha))})`;
}
