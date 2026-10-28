import type {
  Drawing,
  DrawingAnchor,
  DrawingScene,
  DrawingStyle,
  DrawingType,
} from "./types.js";
import { drawingDefaultStyle, drawingTool } from "./tools.js";

export interface DrawingPatch {
  anchors?: readonly DrawingAnchor[];
  style?: Partial<DrawingStyle>;
  text?: string;
  visible?: boolean;
  locked?: boolean;
  zOrder?: number;
  paneId?: string;
}

export interface AddDrawingOptions extends DrawingPatch {
  id?: string;
}

export interface DrawingDocument {
  version: 1;
  drawings: Drawing[];
}

/** Serialized, renderer-independent drawing state. */
export class DrawingService {
  private readonly drawings = new Map<string, Drawing>();
  private sequence = 0;
  private activeTool: DrawingType | "cursor" = "cursor";
  private selectedId: string | null = null;
  private hoveredId: string | null = null;
  private preview: Drawing | null = null;

  get tool(): DrawingType | "cursor" {
    return this.activeTool;
  }

  setTool(tool: DrawingType | "cursor"): void {
    this.activeTool = tool;
    this.preview = null;
  }

  setPreview(preview: Drawing | null): void {
    this.preview = preview;
  }

  select(id: string | null): void {
    this.selectedId = id && this.drawings.has(id) ? id : null;
  }

  hover(id: string | null): void {
    this.hoveredId = id && this.drawings.has(id) ? id : null;
  }

  get selected(): string | null {
    return this.selectedId;
  }

  get hovered(): string | null {
    return this.hoveredId;
  }

  add(type: DrawingType, options: AddDrawingOptions = {}): Drawing {
    const definition = drawingTool(type);
    const id = options.id ?? `drawing-${++this.sequence}`;
    if (this.drawings.has(id)) throw new Error(`Drawing "${id}" already exists`);
    const drawing: Drawing = {
      id,
      type,
      paneId: options.paneId ?? "main",
      anchors: options.anchors?.map((anchor) => ({ ...anchor })) ?? [],
      style: {
        ...drawingDefaultStyle(definition.category),
        ...(options.style ?? {}),
      },
      ...(options.text !== undefined ? { text: options.text } : {}),
      visible: options.visible ?? true,
      locked: options.locked ?? false,
      zOrder: options.zOrder ?? this.drawings.size,
    };
    this.drawings.set(id, drawing);
    return drawing;
  }

  update(id: string, patch: DrawingPatch): Drawing {
    const current = this.drawings.get(id);
    if (!current) throw new Error(`Unknown drawing "${id}"`);
    const next: Drawing = {
      ...current,
      ...(patch.anchors ? { anchors: patch.anchors.map((anchor) => ({ ...anchor })) } : {}),
      ...(patch.style ? { style: { ...current.style, ...patch.style } } : {}),
      ...(patch.text !== undefined ? { text: patch.text } : {}),
      ...(patch.visible !== undefined ? { visible: patch.visible } : {}),
      ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      ...(patch.zOrder !== undefined ? { zOrder: patch.zOrder } : {}),
      ...(patch.paneId !== undefined ? { paneId: patch.paneId } : {}),
    };
    this.drawings.set(id, next);
    return next;
  }

  remove(id: string): boolean {
    const removed = this.drawings.delete(id);
    if (removed && this.selectedId === id) this.selectedId = null;
    if (removed && this.hoveredId === id) this.hoveredId = null;
    return removed;
  }

  clear(): void {
    this.drawings.clear();
    this.selectedId = null;
    this.hoveredId = null;
    this.preview = null;
  }

  get(id: string): Drawing | undefined {
    return this.drawings.get(id);
  }

  list(): readonly Drawing[] {
    return [...this.drawings.values()].sort((a, b) => a.zOrder - b.zOrder);
  }

  scene(): DrawingScene {
    return {
      drawings: this.list(),
      preview: this.preview,
      selectedId: this.selectedId,
      hoveredId: this.hoveredId,
      activeTool: this.activeTool,
    };
  }

  toJSON(): DrawingDocument {
    return { version: 1, drawings: this.list().map(cloneDrawing) };
  }

  load(value: unknown): void {
    this.clear();
    if (!value || typeof value !== "object") return;
    const raw = value as { drawings?: unknown };
    if (!Array.isArray(raw.drawings)) return;
    for (const entry of raw.drawings) {
      if (!entry || typeof entry !== "object") continue;
      const drawing = entry as Drawing;
      if (!drawing.id || !drawing.type || !Array.isArray(drawing.anchors)) continue;
      if (!drawingToolSafe(drawing.type)) continue;
      this.drawings.set(drawing.id, cloneDrawing(drawing));
    }
    this.sequence = this.drawings.size;
  }
}

function cloneDrawing(drawing: Drawing): Drawing {
  return {
    ...drawing,
    anchors: drawing.anchors.map((anchor) => ({ ...anchor })),
    style: { ...drawing.style },
  };
}

function drawingToolSafe(type: unknown): type is DrawingType {
  try {
    drawingTool(type as DrawingType);
    return true;
  } catch {
    return false;
  }
}
