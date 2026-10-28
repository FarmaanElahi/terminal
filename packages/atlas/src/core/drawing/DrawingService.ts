import type {
  Drawing,
  DrawingAnchor,
  DrawingDocument,
  DrawingProps,
  DrawingScene,
  DrawingStyle,
  DrawingType,
} from "./types.js";
import { DrawingHistory } from "./DrawingHistory.js";
import { DrawingStore } from "./DrawingStore.js";
import { drawingDefaultStyle, drawingTool } from "./registry.js";

export type { DrawingDocument } from "./types.js";

export interface DrawingPatch {
  anchors?: readonly DrawingAnchor[];
  style?: Partial<DrawingStyle>;
  /** `null` removes the optional property (used by settings Cancel). */
  text?: string | null;
  glyph?: string | null;
  size?: "small" | "normal" | "large" | "huge" | null;
  props?: Partial<DrawingProps> | null;
  visible?: boolean;
  locked?: boolean;
  zOrder?: number;
  paneId?: string;
}

export interface AddDrawingOptions extends DrawingPatch {
  id?: string;
}

interface DrawingDraft {
  readonly type: DrawingType;
  readonly paneId: string;
  readonly anchors: DrawingAnchor[];
}

/**
 * Renderer-independent drawing document service. Storage, history and screen
 * projection are separate seams; this class owns commands, tool/draft state and
 * the live preview document.
 */
export class DrawingService {
  private readonly store = new DrawingStore();
  private readonly history = new DrawingHistory();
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

  get canUndo(): boolean {
    return this.history.canUndo();
  }

  get canRedo(): boolean {
    return this.history.canRedo();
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

    if (!definition.continuous && this.draft.anchors.length >= definition.anchors) {
      return this.commitDraft();
    }

    this.preview = this.previewFromDraft(this.draft, null);
    return null;
  }

  /** Finish a continuous draft (path) after an explicit double-click. */
  finishDraft(): Drawing | null {
    const draft = this.draft;
    if (!draft) return null;
    const definition = drawingTool(draft.type);
    if (draft.anchors.length < definition.anchors) return null;
    return this.commitDraft();
  }

  private commitDraft(): Drawing | null {
    const draft = this.draft;
    if (!draft) return null;
    const definition = drawingTool(draft.type);
    const anchors = draft.anchors.filter((anchor, index) => {
      const previous = draft.anchors[index - 1];
      return !previous || previous.time !== anchor.time || previous.price !== anchor.price;
    });
    if (anchors.length < definition.anchors) return null;
    const drawing = this.add(draft.type, {
      anchors,
      paneId: draft.paneId,
    });
    this.selectedId = drawing.id;
    this.activeTool = "cursor";
    this.draft = null;
    this.preview = null;
    if (definition.inlineText) {
      this.editingTextId = drawing.id;
      this.editingNew = true;
      this.editingOriginalText = undefined;
    }
    return drawing;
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
    const drawing = this.store.get(id);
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
    this.clearTextEditState();
    if (!this.store.has(id)) return null;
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
    this.clearTextEditState();
    if (!id) return false;
    if (wasNew) this.remove(id);
    else this.writeText(id, original);
    return true;
  }

  private clearTextEditState(): void {
    this.editingTextId = null;
    this.editingNew = false;
    this.editingOriginalText = undefined;
  }

  private writeText(id: string, text: string | undefined): Drawing | null {
    const current = this.store.get(id);
    if (!current) return null;
    const next = { ...current };
    if (text === undefined) delete next.text;
    else next.text = text;
    return this.store.replace(next);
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
    this.selectedId = id && this.store.has(id) ? id : null;
  }

  hover(id: string | null): void {
    this.hoveredId = id && this.store.has(id) ? id : null;
  }

  get selected(): string | null {
    return this.selectedId;
  }

  get hovered(): string | null {
    return this.hoveredId;
  }

  add(type: DrawingType, options: AddDrawingOptions = {}): Drawing {
    const definition = drawingTool(type);
    const id = options.id ?? this.store.nextId();
    if (this.store.has(id)) throw new Error(`Drawing "${id}" already exists`);
    const before = this.toJSON();
    const drawing: Drawing = {
      id,
      type,
      paneId: options.paneId ?? "main",
      anchors: options.anchors?.map((anchor) => ({ ...anchor })) ?? [],
      style: {
        ...drawingDefaultStyle(definition.category),
        ...(options.style ?? {}),
      },
      ...(options.text !== undefined && options.text !== null ? { text: options.text } : {}),
      ...(options.glyph !== undefined && options.glyph !== null ? { glyph: options.glyph } : {}),
      ...(options.size !== undefined && options.size !== null ? { size: options.size } : {}),
      ...(definition.defaultProps || options.props
        ? { props: { ...definition.defaultProps, ...options.props } }
        : {}),
      visible: options.visible ?? true,
      locked: options.locked ?? false,
      zOrder: options.zOrder ?? this.store.size(),
    };
    this.store.add(drawing);
    this.history.record(before);
    return drawing;
  }

  /** Clone a drawing into a new selected instance. */
  duplicate(id: string): Drawing | null {
    const current = this.store.get(id);
    if (!current) return null;
    const copy = this.add(current.type, {
      anchors: current.anchors,
      paneId: current.paneId,
      style: current.style,
      ...(current.text !== undefined ? { text: current.text } : {}),
      ...(current.glyph !== undefined ? { glyph: current.glyph } : {}),
      ...(current.size !== undefined ? { size: current.size } : {}),
      ...(current.props ? { props: { ...current.props } } : {}),
      visible: current.visible,
      locked: current.locked,
    });
    this.selectedId = copy.id;
    return copy;
  }

  update(id: string, patch: DrawingPatch): Drawing {
    const current = this.store.get(id);
    if (!current) throw new Error(`Unknown drawing "${id}"`);
    const before = this.toJSON();
    const next: Drawing = {
      ...current,
      ...(patch.anchors ? { anchors: patch.anchors.map((anchor) => ({ ...anchor })) } : {}),
      ...(patch.style ? { style: { ...current.style, ...patch.style } } : {}),
      ...(patch.visible !== undefined ? { visible: patch.visible } : {}),
      ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      ...(patch.zOrder !== undefined ? { zOrder: patch.zOrder } : {}),
      ...(patch.paneId !== undefined ? { paneId: patch.paneId } : {}),
      ...(patch.props ? { props: { ...current.props, ...patch.props } } : {}),
    };
    if (patch.props === null) delete next.props;
    if (patch.text === null) delete next.text;
    else if (patch.text !== undefined) next.text = patch.text;
    if (patch.glyph === null) delete next.glyph;
    else if (patch.glyph !== undefined) next.glyph = patch.glyph;
    if (patch.size === null) delete next.size;
    else if (patch.size !== undefined) next.size = patch.size;
    this.store.replace(next);
    this.history.record(before);
    return next;
  }

  remove(id: string): boolean {
    const before = this.toJSON();
    const removed = this.store.remove(id);
    if (removed) this.history.record(before);
    if (removed && this.selectedId === id) this.selectedId = null;
    if (removed && this.hoveredId === id) this.hoveredId = null;
    if (removed && this.editingTextId === id) this.clearTextEditState();
    return removed;
  }

  clear(): void {
    if (this.store.size() > 0) this.history.record(this.toJSON());
    this.store.clear();
    this.resetInteractionState();
  }

  get(id: string): Drawing | undefined {
    return this.store.get(id);
  }

  list(): readonly Drawing[] {
    return this.store.list();
  }

  scene(): DrawingScene {
    return {
      drawings: this.store.list(),
      preview: this.preview,
      selectedId: this.selectedId,
      hoveredId: this.hoveredId,
      activeTool: this.activeTool,
      editingTextId: this.editingTextId,
    };
  }

  toJSON(): DrawingDocument {
    return { version: 1, drawings: this.store.list().map(cloneDrawing) };
  }

  load(value: unknown): void {
    this.resetInteractionState();
    if (!value || typeof value !== "object") {
      this.store.load([]);
      this.history.clear();
      return;
    }
    const raw = value as { drawings?: unknown };
    if (!Array.isArray(raw.drawings)) {
      this.store.load([]);
      this.history.clear();
      return;
    }
    const drawings: Drawing[] = [];
    for (const entry of raw.drawings) {
      if (!entry || typeof entry !== "object") continue;
      const drawing = entry as Drawing;
      if (!drawing.id || !drawing.type || !Array.isArray(drawing.anchors)) continue;
      if (!drawingToolSafe(drawing.type)) continue;
      drawings.push(cloneDrawing(drawing));
    }
    this.store.load(drawings);
    this.history.clear();
  }

  undo(): boolean {
    const previous = this.history.undo(this.toJSON());
    if (!previous) return false;
    this.restore(previous);
    return true;
  }

  redo(): boolean {
    const next = this.history.redo(this.toJSON());
    if (!next) return false;
    this.restore(next);
    return true;
  }

  private restore(document: DrawingDocument): void {
    this.store.load(document.drawings.map(cloneDrawing));
    this.resetInteractionState();
  }

  private resetInteractionState(): void {
    this.selectedId = null;
    this.hoveredId = null;
    this.preview = null;
    this.draft = null;
    this.clearTextEditState();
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
