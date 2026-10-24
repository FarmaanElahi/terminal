/**
 * Pane splitter drag state. The controller owns the boundary identity and the
 * incremental pointer delta; pane-layout normalization remains in
 * core/pane-layout.
 */

export interface SplitterRelease {
  boundaryIndex: number;
  moved: boolean;
}

export class SplitterController {
  private _boundaryIndex = -1;
  private _lastY = 0;
  private _moved = false;

  get active(): boolean {
    return this._boundaryIndex >= 0;
  }

  get boundaryIndex(): number {
    return this._boundaryIndex;
  }

  begin(boundaryIndex: number, y: number): boolean {
    if (this.active || !Number.isInteger(boundaryIndex) || boundaryIndex < 0 || !Number.isFinite(y)) {
      return false;
    }
    this._boundaryIndex = boundaryIndex;
    this._lastY = y;
    this._moved = false;
    return true;
  }

  /** Return the incremental y delta since the previous move. */
  move(y: number): number {
    if (!this.active || !Number.isFinite(y)) return 0;
    const delta = y - this._lastY;
    this._lastY = y;
    if (delta !== 0) this._moved = true;
    return delta;
  }

  end(): SplitterRelease | null {
    if (!this.active) return null;
    const result = { boundaryIndex: this._boundaryIndex, moved: this._moved };
    this._boundaryIndex = -1;
    this._lastY = 0;
    this._moved = false;
    return result;
  }

  cancel(): void {
    this._boundaryIndex = -1;
    this._lastY = 0;
    this._moved = false;
  }
}
