import type { EngineOrchestrator } from "../engine/EngineOrchestrator.js";
import type { DrawingRecord } from "../types.js";

export const CURSOR_TOOL = "cursor";

/**
 * Drawing object surface. The current slice is the identity model and the
 * active drawing tool; anchors, geometry, hit testing, and persistence arrive
 * with the drawing capability.
 */
export class DrawingsController {
  private readonly records = new Map<string, DrawingRecord>();
  private sequence = 0;
  private currentTool = CURSOR_TOOL;

  constructor(private readonly orchestrator: EngineOrchestrator) {}

  get tool(): string {
    return this.currentTool;
  }

  setTool(tool: string): this {
    if (this.currentTool === tool) return this;
    this.currentTool = tool;
    this.orchestrator.emit("tool:changed", { tool });
    return this;
  }

  cancelTool(): this {
    return this.setTool(CURSOR_TOOL);
  }

  add(type: string, options: { id?: string } = {}): DrawingRecord {
    const id = options.id ?? `drawing-${++this.sequence}`;
    if (this.records.has(id)) throw new Error(`Drawing "${id}" already exists`);
    const record: DrawingRecord = { id, type };
    this.records.set(id, record);
    this.changed();
    return record;
  }

  update(id: string, type: string): DrawingRecord {
    const record = this.records.get(id);
    if (!record) throw new Error(`Unknown drawing "${id}"`);
    const next: DrawingRecord = { id, type };
    this.records.set(id, next);
    this.changed();
    return next;
  }

  remove(id: string): boolean {
    const removed = this.records.delete(id);
    if (removed) this.changed();
    return removed;
  }

  get(id: string): DrawingRecord | undefined {
    return this.records.get(id);
  }

  list(): readonly DrawingRecord[] {
    return [...this.records.values()];
  }

  clear(): void {
    if (this.records.size === 0) return;
    this.records.clear();
    this.changed();
  }

  private changed(): void {
    this.orchestrator.emit("drawings:changed", { drawings: this.list() });
  }
}
