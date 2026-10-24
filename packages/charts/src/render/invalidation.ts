/**
 * Typed frame invalidation for the Atlas renderer.
 *
 * The mask is the single source of truth for *why* a frame paints. Legacy
 * string channels in AtlasChart are translated into these events, but new code
 * should invalidate with the narrowest event it can describe.
 */

export enum InvalidationLevel {
  None = 0,
  Cursor = 1,
  Light = 2,
  Full = 3,
}

export type InvalidationChannel = "grid" | "data" | "drawings" | "overlay";

export interface PaneInvalidation {
  level: InvalidationLevel;
  autoScale?: boolean;
  /** Pane is collapsed; only Full may repaint it. */
  collapsed?: boolean;
}

export interface DataInvalidation {
  revision: number;
  firstIndex?: number;
  clearData?: boolean;
}

export type TimeScaleInvalidation =
  | { type: "fit-content" }
  | { type: "apply-range"; from: number; to: number }
  | { type: "apply-bar-spacing"; value: number }
  | { type: "apply-right-offset"; value: number }
  | { type: "reset" }
  | { type: "scroll-animation"; from: number; to: number }
  | { type: "stop-animation" };

export type InvalidationEvent =
  | { type: "none" }
  | { type: "cursor" }
  | { type: "hover"; paneId?: string; sourceId?: string; affectsBase?: boolean }
  | { type: "viewport"; paneId?: string }
  | { type: "pane"; paneId: string; change: "height" | "order" | "collapse" | "maximize" }
  | { type: "axis"; paneId: string; scaleId: string; autoScale?: boolean }
  | { type: "series"; paneId?: string; seriesId: string; data: DataInvalidation }
  | { type: "study"; paneId?: string; studyId: string; plotId?: string; data?: DataInvalidation }
  | { type: "drawing"; paneId?: string; drawingId?: string; change: "geometry" | "style" | "selection" }
  | { type: "overlay"; change: "alert" | "price-line" | "labels" }
  | { type: "theme" }
  | { type: "layout" }
  | { type: "dpr"; bitmapWidth: number; bitmapHeight: number };

const ALL_CHANNELS: readonly InvalidationChannel[] = ["grid", "data", "drawings", "overlay"];

export class InvalidationMask {
  private _global = InvalidationLevel.None;
  private readonly _panes = new Map<string, PaneInvalidation>();
  private readonly _scales = new Map<string, InvalidationLevel>();
  private readonly _channels = new Set<InvalidationChannel>();
  private readonly _events: InvalidationEvent[] = [];
  private readonly _timeScale: TimeScaleInvalidation[] = [];
  private readonly _validationActions: (() => void)[] = [];
  private _invalidateStubs = false;
  private _panesOrderChanged = false;
  private _keepVisibleTimeRangeOnResize = false;
  private readonly _legendLayout = new Set<string>();

  static none(): InvalidationMask {
    return new InvalidationMask();
  }

  static cursor(): InvalidationMask {
    return new InvalidationMask().invalidate({ type: "cursor" });
  }

  static light(): InvalidationMask {
    return new InvalidationMask().invalidate({ type: "viewport" });
  }

  static full(): InvalidationMask {
    return new InvalidationMask().invalidate({ type: "layout" });
  }

  invalidate(event: InvalidationEvent): this {
    this._events.push(event);
    switch (event.type) {
      case "none":
        break;
      case "cursor":
        this._pane().level = Math.max(this._pane().level, InvalidationLevel.Cursor);
        this._channels.add("overlay");
        break;
      case "hover":
        if (event.affectsBase) {
          this._pane(event.paneId).level = Math.max(
            this._pane(event.paneId).level,
            InvalidationLevel.Light,
          );
          this._channels.add("data");
          this._channels.add("drawings");
          this._channels.add("overlay");
        } else {
          this._pane(event.paneId).level = Math.max(
            this._pane(event.paneId).level,
            InvalidationLevel.Cursor,
          );
          this._channels.add("overlay");
        }
        break;
      case "viewport":
        this._pane(event.paneId).level = Math.max(
          this._pane(event.paneId).level,
          InvalidationLevel.Light,
        );
        this._raise(InvalidationLevel.Light);
        this._addChannels(ALL_CHANNELS);
        break;
      case "pane":
        this._pane(event.paneId).level = Math.max(
          this._pane(event.paneId).level,
          InvalidationLevel.Full,
        );
        this._raise(InvalidationLevel.Full);
        this._addChannels(ALL_CHANNELS);
        if (event.change === "order") this._panesOrderChanged = true;
        if (event.change === "collapse" || event.change === "maximize") this._panesOrderChanged = true;
        break;
      case "axis":
        this._pane(event.paneId).level = Math.max(
          this._pane(event.paneId).level,
          InvalidationLevel.Light,
        );
        this._pane(event.paneId).autoScale = this._pane(event.paneId).autoScale || event.autoScale === true;
        this._scales.set(
          event.scaleId,
          Math.max(this._scales.get(event.scaleId) ?? InvalidationLevel.None, InvalidationLevel.Full),
        );
        this._channels.add("grid");
        this._channels.add("data");
        this._channels.add("overlay");
        break;
      case "series":
        this._pane(event.paneId).level = Math.max(
          this._pane(event.paneId).level,
          InvalidationLevel.Light,
        );
        this._channels.add("grid");
        this._channels.add("data");
        this._channels.add("overlay");
        break;
      case "study":
        this._pane(event.paneId).level = Math.max(
          this._pane(event.paneId).level,
          InvalidationLevel.Light,
        );
        if (event.data && event.data.revision >= 0) this._pane(event.paneId).autoScale = true;
        this._channels.add("grid");
        this._channels.add("data");
        this._channels.add("overlay");
        break;
      case "drawing":
        this._pane(event.paneId).level = Math.max(
          this._pane(event.paneId).level,
          InvalidationLevel.Light,
        );
        this._channels.add("drawings");
        this._channels.add("overlay");
        break;
      case "overlay":
        this._pane().level = Math.max(this._pane().level, InvalidationLevel.Cursor);
        this._channels.add("overlay");
        break;
      case "theme":
      case "layout":
      case "dpr":
        this._raise(InvalidationLevel.Full);
        this._addChannels(ALL_CHANNELS);
        break;
    }
    return this;
  }

  merge(other: InvalidationMask): this {
    this._global = Math.max(this._global, other._global);
    for (const [paneId, next] of other._panes) {
      const current = this._pane(paneId);
      current.level = Math.max(current.level, next.level);
      current.autoScale = current.autoScale || next.autoScale;
      current.collapsed = current.collapsed || next.collapsed;
    }
    for (const [scaleId, level] of other._scales) {
      this._scales.set(scaleId, Math.max(this._scales.get(scaleId) ?? InvalidationLevel.None, level));
    }
    for (const channel of other._channels) this._channels.add(channel);
    this._events.push(...other._events);
    this._timeScale.push(...other._timeScale);
    this._validationActions.push(...other._validationActions);
    this._invalidateStubs = this._invalidateStubs || other._invalidateStubs;
    this._panesOrderChanged = this._panesOrderChanged || other._panesOrderChanged;
    this._keepVisibleTimeRangeOnResize =
      this._keepVisibleTimeRangeOnResize || other._keepVisibleTimeRangeOnResize;
    for (const paneId of other._legendLayout) this._legendLayout.add(paneId);
    return this;
  }

  invalidateTimeScale(operation: TimeScaleInvalidation, invalidateStubs = false): this {
    this._timeScale.push(operation);
    this._invalidateStubs = this._invalidateStubs || invalidateStubs;
    this._raise(InvalidationLevel.Light);
    this._channels.add("grid");
    this._channels.add("data");
    this._channels.add("overlay");
    return this;
  }

  invalidatePanesOrder(): this {
    this._panesOrderChanged = true;
    this._raise(InvalidationLevel.Full);
    this._addChannels(ALL_CHANNELS);
    return this;
  }

  lockVisibleTimeRangeOnResize(): this {
    this._keepVisibleTimeRangeOnResize = true;
    return this;
  }

  invalidateLegendLayout(paneId: string): this {
    this._legendLayout.add(paneId);
    return this;
  }

  addValidationAction(action: () => void): this {
    this._validationActions.push(action);
    return this;
  }

  fullInvalidation(): InvalidationLevel {
    return this._global;
  }

  maxPaneInvalidation(): InvalidationLevel {
    let max = this._global;
    for (const pane of this._panes.values()) max = Math.max(max, pane.level);
    return max;
  }

  forPane(paneId = "main"): PaneInvalidation {
    const pane = this._panes.get(paneId);
    return {
      level: Math.max(this._global, pane?.level ?? InvalidationLevel.None),
      ...(pane?.autoScale ? { autoScale: true } : {}),
      ...(pane?.collapsed ? { collapsed: true } : {}),
    };
  }

  forScale(scaleId: string): InvalidationLevel {
    return Math.max(this._global, this._scales.get(scaleId) ?? InvalidationLevel.None);
  }

  hasChannel(channel: InvalidationChannel): boolean {
    return this._channels.has(channel);
  }

  channels(): ReadonlySet<InvalidationChannel> {
    return this._channels;
  }

  events(): readonly InvalidationEvent[] {
    return this._events;
  }

  timeScaleInvalidations(): readonly TimeScaleInvalidation[] {
    return this._timeScale;
  }

  get invalidateStubs(): boolean {
    return this._invalidateStubs;
  }

  get panesOrderChanged(): boolean {
    return this._panesOrderChanged;
  }

  get keepVisibleTimeRangeOnResize(): boolean {
    return this._keepVisibleTimeRangeOnResize;
  }

  validateActions(): void {
    for (const action of this._validationActions) action();
  }

  isEmpty(): boolean {
    return (
      this._global === InvalidationLevel.None &&
      this._panes.size === 0 &&
      this._channels.size === 0 &&
      this._events.every((event) => event.type === "none")
    );
  }

  private _pane(paneId = "main"): PaneInvalidation {
    const id = paneId || "main";
    let pane = this._panes.get(id);
    if (!pane) {
      pane = { level: InvalidationLevel.None };
      this._panes.set(id, pane);
    }
    return pane;
  }

  private _raise(level: InvalidationLevel): void {
    this._global = Math.max(this._global, level);
  }

  private _addChannels(channels: readonly InvalidationChannel[]): void {
    for (const channel of channels) this._channels.add(channel);
  }
}

export type LegacyInvalidation = "full" | "data" | "grid" | "drawings" | "overlay";

/** Translate the chart's legacy string channels into one typed event. */
export function legacyInvalidationEvent(
  level: LegacyInvalidation,
  paneId = "main",
): InvalidationEvent {
  switch (level) {
    case "full":
      return { type: "layout" };
    case "data":
    case "grid":
      return { type: "viewport", paneId };
    case "drawings":
      return { type: "drawing", paneId, change: "geometry" };
    case "overlay":
      return { type: "cursor" };
  }
}
