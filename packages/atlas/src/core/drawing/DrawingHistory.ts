import type { DrawingDocument } from "./types.js";

/** Snapshot-based undo/redo for the drawing document. */
export class DrawingHistory {
  private readonly undoStack: DrawingDocument[] = [];
  private readonly redoStack: DrawingDocument[] = [];
  private readonly cap: number;

  constructor(cap = 100) {
    this.cap = cap;
  }

  record(before: DrawingDocument): void {
    this.undoStack.push(cloneDocument(before));
    if (this.undoStack.length > this.cap) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  undo(current: DrawingDocument): DrawingDocument | null {
    const previous = this.undoStack.pop();
    if (!previous) return null;
    this.redoStack.push(cloneDocument(current));
    return previous;
  }

  redo(current: DrawingDocument): DrawingDocument | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(cloneDocument(current));
    return next;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}

function cloneDocument(document: DrawingDocument): DrawingDocument {
  return {
    version: document.version,
    drawings: document.drawings.map((drawing) => ({
      ...drawing,
      anchors: drawing.anchors.map((anchor) => ({ ...anchor })),
      style: { ...drawing.style },
    })),
  };
}
