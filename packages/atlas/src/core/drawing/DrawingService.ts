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

interface DrawingDraft {
  readonly type: DrawingType;
  readonly paneId: string;
  readonly anchors: DrawingAnchor[];
}

/** Serialized, renderer-independent drawing state. */
export class DrawingService {
  private readonly drawings = new Map<string, Drawing>();
  private sequence = 0;
  private activeTool: DrawingType | "cursor" = "cursor";
  private selectedId: string | null = null;
  private hoveredId: string | null = null;
  private preview: Drawing | null = null;
  private draft: DrawingDraft | null = null;
  private editingTextId: string | null = null;
  private editingNew = false;
  private editingOriginalText: string | undefined;

  get tool(): DrawingType | "cursor" {
    return this.activeTool;
  }

  get hasDraft(): boolean {
    return this.draft !== null;
  }

  get editingText(): string | null {
    return this.editingTextId;
  }

  setTool(tool: DrawingType | "cursor"): void {
    this.activeTool = tool;
    this.preview = null;
    this.draft = null;
  }

  setPreview(preview: Drawing | null): void {
    this.preview = preview;
  }

  /**
   * Place one anchor for the active tool. Multi-anchor tools remain in a draft
   * with a live preview until their final anchor is placed. Completing a
   * drawing resets the active tool to the cursor.
   */
  placeAnchor(anchor: DrawingAnchor, paneId: string): Drawing | null {
    if (this.activeTool === "cursor") return null;
    if (this.draft && this.draft.paneId !== paneId) return null;

    const definition = drawingTool(this.activeTool);
    if (!this.draft) {
      this.draft = {
        type: this.activeTool,
        paneId,
        anchors: [],
      };
    }
    this.draft.anchors.push({ ...anchor });

    if (this.draft.anchors.length >= definition.anchors) {
      const draft = this.draft;
      const drawing = this.add(draft.type, {
        anchors: draft.anchors,
        paneId: draft.paneId,
      });
      this.selectedId = drawing.id;
      this.activeTool = "cursor";
      this.draft = null;
      this.preview = null;
      if (definition.requiresText) {
        this.editingTextId = drawing.id;
        this.editingNew = true;
        this.editingOriginalText = undefined;
      }
      return drawing;
    }

    this.preview = this.previewFromDraft(this.draft, null);
    return null;
  }

  /** Update the in-progress preview without committing an anchor. */
  previewAnchor(anchor: DrawingAnchor | null, paneId: string | null): boolean {
    const draft = this.draft;
    if (!draft) return false;
    if (!anchor || (paneId !== null && paneId !== draft.paneId)) {
      if (!this.preview) return false;
      this.preview = null;
      return true;
    }
    this.preview = this.previewFromDraft(draft, anchor);
    return true;
  }

  cancelDraft(): boolean {
    if (!this.draft && !this.preview) return false;
    this.draft = null;
    this.preview = null;
    return true;
  }

  /** Begin inline editing for a drawing that carries a user label. */
  beginTextEdit(id: string): boolean {
    const drawing = this.drawings.get(id);
    if (!drawing || !drawingTool(drawing.type).requiresText) return false;
    this.editingTextId = id;
    this.editingNew = false;
    this.editingOriginalText = drawing.text;
    this.selectedId = id;
    return true;
  }

  /** Update the drawing while the inline editor is open, so its box reflows live. */
  setEditingText(text: string): Drawing | null {
    const id = this.editingTextId;
    return id ? this.writeText(id, text) : null;
  }

  commitTextEdit(text: string): Drawing | null {
    const id = this.editingTextId;
    if (!id) return null;
    const wasNew = this.editingNew;
    this.editingTextId = null;
    this.editingNew = false;
    this.editingOriginalText = undefined;
    if (!this.drawings.has(id)) return null;
    if (wasNew && text.trim() === "") {
      this.remove(id);
      return null;
    }
    return this.writeText(id, text);
  }

  cancelTextEdit(): boolean {
    const id = this.editingTextId;
    const wasNew = this.editingNew;
    const original = this.editingOriginalText;
    this.editingTextId = null;
    this.editingNew = false;
    this.editingOriginalText = undefined;
    if (!id) return false;
    if (wasNew) this.remove(id);
    else this.writeText(id, original);
    return true;
  }

  private writeText(id: string, text: string | undefined): Drawing | null {
    const current = this.drawings.get(id);
    if (!current) return null;
    const next = { ...current };
    if (text === undefined) delete next.text;
    else next.text = text;
    this.drawings.set(id, next);
    return next;
  }

  private previewFromDraft(draft: DrawingDraft, hover: DrawingAnchor | null): Drawing {
    const anchors = draft.anchors.map((anchor) => ({ ...anchor }));
    if (hover) anchors.push({ ...hover });
    return {
      id: "preview",
      type: draft.type,
      paneId: draft.paneId,
      anchors,
      style: drawingDefaultStyle(drawingTool(draft.type).category),
      visible: true,
      locked: false,
      zOrder: Number.MAX_SAFE_INTEGER,
    };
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
    if (removed && this.editingTextId === id) {
      this.editingTextId = null;
      this.editingNew = false;
      this.editingOriginalText = undefined;
    }
    return removed;
  }

  clear(): void {
    this.drawings.clear();
    this.selectedId = null;
    this.hoveredId = null;
    this.preview = null;
    this.draft = null;
    this.editingTextId = null;
    this.editingNew = false;
    this.editingOriginalText = undefined;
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
      editingTextId: this.editingTextId,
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
