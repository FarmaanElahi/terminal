import type { IChartRenderer } from "../ports/IChartRenderer.js";
import type {
  DrawingsActionEvent,
  DrawingsEditEvent,
  DrawingsPointerEvent,
  DrawingsTextEditEvent,
} from "../ports/IDrawingsRendererPort.js";
import type { Drawing, DrawingType } from "../drawing/types.js";
import { CURSOR_TOOL, isDrawingType } from "../drawing/registry.js";
import { DrawingService } from "../drawing/DrawingService.js";
import type { AddDrawingOptions, DrawingPatch } from "../drawing/DrawingService.js";

/** Events exposed by the drawing controller without coupling it to the engine. */
export interface DrawingEventSink {
  toolChanged(tool: string): void;
  drawingsChanged(drawings: readonly Drawing[]): void;
  measureChanged?(active: boolean): void;
}

/**
 * Engine-level drawing controller. It owns the renderer-independent drawing
 * state and command flow. The renderer contributes projection, hit-testing,
 * gesture acquisition and text chrome through {@link IDrawingsRendererPort}.
 */
export class DrawingController {
  private readonly service = new DrawingService();

  constructor(
    private readonly renderer: IChartRenderer,
    private readonly events: DrawingEventSink,
  ) {
    const port = this.renderer.drawings;
    port?.setPointerHandler((event) => this.handlePointer(event));
    port?.setTextEditHandler((event) => this.handleTextEdit(event));
    port?.setSelectionHandler((id) => this.handleSelection(id));
    port?.setEditHandler((event) => this.handleEdit(event));
    port?.setActionHandler((event) => this.handleAction(event));
    port?.setMeasureChangeHandler?.((active) => this.events.measureChanged?.(active));
    port?.setScene(this.service.scene());
  }

  get tool(): DrawingType | "cursor" {
    return this.service.tool;
  }

  setTool(tool: DrawingType | "cursor"): this {
    if (tool !== CURSOR_TOOL && !isDrawingType(tool)) return this;
    this.renderer.drawings?.setMeasureActive?.(false);
    this.service.select(null);
    this.service.setTool(tool);
    this.events.toolChanged(tool);
    this.changed();
    return this;
  }

  cancelTool(): this {
    return this.setTool(CURSOR_TOOL);
  }

  /** Toggle the transient measurement ruler. Arming it clears tool/selection state. */
  toggleMeasure(): boolean {
    const active = this.renderer.drawings?.toggleMeasure?.() ?? false;
    if (active) {
      this.service.cancelDraft();
      if (this.service.editingText) this.service.cancelTextEdit();
      this.service.select(null);
      this.service.setTool(CURSOR_TOOL);
      this.events.toolChanged(CURSOR_TOOL);
      this.changed();
    }
    return active;
  }

  cancelPlacement(): this {
    if (this.service.cancelDraft()) this.changed();
    return this;
  }

  /** Open the inline editor for an existing text-bearing drawing. */
  editText(id: string): this {
    if (this.service.beginTextEdit(id)) this.changed();
    return this;
  }

  handleTextEdit(event: DrawingsTextEditEvent): void {
    if (event.action === "open") {
      if (this.service.beginTextEdit(event.id)) this.changed();
      return;
    }
    if (this.service.editingText !== event.id) return;
    if (event.action === "change") this.service.setEditingText(event.text);
    else if (event.action === "commit") this.service.commitTextEdit(event.text);
    else this.service.cancelTextEdit();
    this.changed();
  }

  handleSelection(id: string | null): void {
    this.service.select(id);
    this.changed();
  }

  handleEdit(event: DrawingsEditEvent): void {
    if (!this.service.get(event.id)) return;
    this.service.update(event.id, event.patch);
    this.changed();
  }

  handleAction(event: DrawingsActionEvent): void {
    if (event.kind === "delete") this.remove(event.id);
    else if (event.kind === "duplicate") this.duplicate(event.id);
  }

  /** Renderer-level drawing input. Placement and live preview live here. */
  handlePointer(event: DrawingsPointerEvent): void {
    const tool = this.service.tool;
    if (tool === CURSOR_TOOL) return;

    if (event.phase === "move") {
      if (!this.service.hasDraft) return;
      if (this.service.previewAnchor(event.anchor, event.paneId)) this.changed();
      return;
    }

    if (event.phase === "finish") {
      const previousTool = this.service.tool;
      this.service.finishDraft();
      this.changed();
      if (this.service.tool !== previousTool) {
        this.events.toolChanged(this.service.tool);
      }
      return;
    }

    if (event.phase === "cancel") {
      this.cancelPlacement();
      return;
    }

    if (!event.anchor || !event.paneId) return;
    const previousTool = this.service.tool;
    this.service.placeAnchor(event.anchor, event.paneId);
    this.changed();
    if (this.service.tool !== previousTool) {
      this.events.toolChanged(this.service.tool);
    }
  }

  add(type: DrawingType, options: AddDrawingOptions = {}): Drawing {
    const drawing = this.service.add(type, options);
    this.changed();
    return drawing;
  }

  update(id: string, patch: DrawingPatch): Drawing {
    const drawing = this.service.update(id, patch);
    this.changed();
    return drawing;
  }

  remove(id: string): boolean {
    const removed = this.service.remove(id);
    if (removed) this.changed();
    return removed;
  }

  duplicate(id: string): Drawing | null {
    const copy = this.service.duplicate(id);
    if (copy) this.changed();
    return copy;
  }

  get(id: string): Drawing | undefined {
    return this.service.get(id);
  }

  list(): readonly Drawing[] {
    return this.service.list();
  }

  clear(): void {
    this.service.clear();
    this.changed();
  }

  undo(): this {
    if (this.service.undo()) this.changed();
    return this;
  }

  redo(): this {
    if (this.service.redo()) this.changed();
    return this;
  }

  select(id: string | null): this {
    this.service.select(id);
    this.changed();
    return this;
  }

  scene() {
    return this.service.scene();
  }

  toJSON() {
    return this.service.toJSON();
  }

  load(value: unknown): this {
    this.service.load(value);
    this.changed();
    return this;
  }

  destroy(): void {
    const port = this.renderer.drawings;
    port?.setPointerHandler(null);
    port?.setTextEditHandler(null);
    port?.setSelectionHandler(null);
    port?.setEditHandler(null);
    port?.setActionHandler(null);
    port?.setMeasureChangeHandler?.(null);
    port?.setMeasureActive?.(false);
  }

  private changed(): void {
    const scene = this.service.scene();
    this.renderer.drawings?.setScene(scene);
    this.events.drawingsChanged(scene.drawings);
  }
}
