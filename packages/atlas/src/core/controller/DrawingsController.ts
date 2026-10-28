import type { EngineOrchestrator } from "../engine/EngineOrchestrator.js";
import type { Drawing, DrawingType } from "../drawing/types.js";
import { CURSOR_TOOL, isDrawingType } from "../drawing/tools.js";
import { DrawingService } from "../drawing/DrawingService.js";
import type { AddDrawingOptions, DrawingPatch } from "../drawing/DrawingService.js";
import type {
  RendererDrawingPointerEvent,
  RendererTextEditEvent,
} from "../ports/IChartRenderer.js";

/** Public user-drawing surface. The rail/UI is external to the renderer. */
export class DrawingsController {
  private readonly service = new DrawingService();

  constructor(private readonly orchestrator: EngineOrchestrator) {}

  get tool(): DrawingType | "cursor" {
    return this.service.tool;
  }

  setTool(tool: DrawingType | "cursor"): this {
    if (tool !== CURSOR_TOOL && !isDrawingType(tool)) return this;
    this.service.setTool(tool);
    this.orchestrator.emit("tool:changed", { tool });
    this.changed();
    return this;
  }

  cancelTool(): this {
    return this.setTool(CURSOR_TOOL);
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

  handleTextEdit(event: RendererTextEditEvent): void {
    if (this.service.editingText !== event.id) return;
    if (event.action === "change") this.service.setEditingText(event.text);
    else if (event.action === "commit") this.service.commitTextEdit(event.text);
    else this.service.cancelTextEdit();
    this.changed();
  }

  /**
   * Renderer-level drawing input. Placement and live preview live here, not in
   * the demo or the toolbar.
   */
  handlePointer(event: RendererDrawingPointerEvent): void {
    const tool = this.service.tool;
    if (tool === CURSOR_TOOL) return;

    if (event.phase === "move") {
      if (!this.service.hasDraft) return;
      if (this.service.previewAnchor(event.anchor, event.paneId)) this.changed();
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
      this.orchestrator.emit("tool:changed", { tool: this.service.tool });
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

  private changed(): void {
    const scene = this.service.scene();
    this.orchestrator.setDrawingScene(scene);
    this.orchestrator.emit("drawings:changed", { drawings: scene.drawings });
  }
}
