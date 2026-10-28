import type { Drawing } from "./types.js";

/** Renderer-independent storage for drawings. Owns identity and paint order. */
export class DrawingStore {
  private readonly drawings = new Map<string, Drawing>();
  private readonly listeners = new Set<() => void>();
  private sequence = 0;

  nextId(): string {
    this.sequence += 1;
    return `drawing-${this.sequence}`;
  }

  add(drawing: Drawing): Drawing {
    this.drawings.set(drawing.id, drawing);
    this.bumpSequencePast(drawing.id);
    this.emit();
    return drawing;
  }

  replace(drawing: Drawing): Drawing {
    this.drawings.set(drawing.id, drawing);
    this.emit();
    return drawing;
  }

  get(id: string): Drawing | undefined {
    return this.drawings.get(id);
  }

  has(id: string): boolean {
    return this.drawings.has(id);
  }

  size(): number {
    return this.drawings.size;
  }

  list(): readonly Drawing[] {
    return [...this.drawings.values()].sort((a, b) => a.zOrder - b.zOrder);
  }

  remove(id: string): boolean {
    const removed = this.drawings.delete(id);
    if (removed) this.emit();
    return removed;
  }

  clear(): void {
    if (this.drawings.size === 0) return;
    this.drawings.clear();
    this.emit();
  }

  load(drawings: readonly Drawing[]): void {
    this.drawings.clear();
    this.sequence = 0;
    for (const drawing of drawings) {
      this.drawings.set(drawing.id, drawing);
      this.bumpSequencePast(drawing.id);
    }
    this.emit();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private bumpSequencePast(id: string): void {
    const match = /^drawing-(\d+)$/.exec(id);
    if (match) this.sequence = Math.max(this.sequence, Number(match[1]));
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
