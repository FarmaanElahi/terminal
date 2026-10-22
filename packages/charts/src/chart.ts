import { DataStore, MockFeed } from "./core/data.js";
import { PriceScale, TimeScale } from "./core/scale.js";
import { computeStudies } from "./core/indicators.js";
import {
  barsForChartType,
  isChartType,
  isCloseOnlyChartType,
} from "./core/chart-types.js";
import { CommandStack, createDrawing, hitTest, screenPoints } from "./core/drawings.js";
import { clamp } from "./core/utils.js";
import {
  THEMES,
  LayerStack,
  computeLayout,
  drawData,
  drawDrawings,
  drawGrid,
  drawOverlay,
} from "./render/renderer.js";
import type { ThemeName, RenderState } from "./render/renderer.js";
import type {
  Bar,
  ChartLayout,
  ChartPoint,
  ChartTheme,
  ChartTool,
  ChartType,
  DataPoint,
  Drawing,
  DrawingAnchor,
  DrawingType,
  HoverState,
  PendingDrawing,
  PendingPreview,
  PriceScaleMode,
  StudiesData,
  StudiesFlags,
  Timeframe,
  VisibleRange,
} from "./core/types.js";

const TOOLS = new Set<ChartTool>(["cursor", "trendline", "hline", "rect"]);

const DEFAULT_STUDIES: StudiesFlags = {
  sma20: true,
  sma50: true,
  bb: false,
  rsi: true,
  volume: true,
};

export interface ChartFeed {
  snapshot?(symbol: string, timeframe: Timeframe): Bar[];
  load(symbol: string, timeframe: Timeframe): Promise<Bar[]>;
}

export interface LegendPayload {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  index: number;
  total: number;
  bar: Bar;
  previousClose: number;
  change: number;
  changePct: number;
  studies: {
    sma20: number | null | undefined;
    sma50: number | null | undefined;
    bbUpper: number | null | undefined;
    bbLower: number | null | undefined;
    rsi: number | null | undefined;
  };
  active: StudiesFlags;
}

export interface StatusPayload {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  bars: number;
  frameMs: number;
  scaleMode: PriceScaleMode;
  loading: boolean;
}

export interface LoadingPayload {
  loading: boolean;
  symbol: string;
  timeframe: Timeframe;
}

export interface SymbolPayload {
  symbol: string;
  timeframe: Timeframe;
}

export interface HistoryPayload {
  canUndo: boolean;
  canRedo: boolean;
}

export interface SelectionPayload {
  hasSelection: boolean;
}

export type AtlasChartEventName =
  | "symbol"
  | "chartType"
  | "studies"
  | "loading"
  | "error"
  | "legend"
  | "status"
  | "history"
  | "selection"
  | "tool"
  | "scale";

export interface AtlasChartOptions {
  feed?: ChartFeed;
  symbol?: string;
  timeframe?: Timeframe;
  chartType?: ChartType;
  theme?: ThemeName;
  studies?: Partial<StudiesFlags>;
  onLegend?: (payload: LegendPayload) => void;
  onStatus?: (payload: StatusPayload) => void;
  onLoading?: (payload: LoadingPayload) => void;
  onSymbol?: (payload: SymbolPayload) => void;
  onChartType?: (chartType: ChartType) => void;
  onStudies?: (payload: StudiesFlags) => void;
  onHistory?: (payload: HistoryPayload) => void;
  onSelection?: (payload: SelectionPayload) => void;
  onTool?: (tool: ChartTool) => void;
  onScale?: (mode: PriceScaleMode) => void;
  onError?: (error: unknown) => void;
}

interface DirtyState {
  grid: boolean;
  data: boolean;
  drawings: boolean;
  overlay: boolean;
}

interface PanState {
  x: number;
  startX: number;
  startY: number;
  moved: boolean;
}

export class AtlasChart {
  readonly host: HTMLElement;
  readonly options: AtlasChartOptions;
  readonly feed: ChartFeed;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  themeName: ThemeName;
  theme: ChartTheme;
  scaleMode: PriceScaleMode = "linear";
  studies: StudiesFlags;

  readonly store = new DataStore();
  paintBars: readonly Bar[] = [];
  studiesData: StudiesData | null = null;
  readonly priceScale = new PriceScale();
  readonly timeScale = new TimeScale();
  layout: ChartLayout | null = null;
  visible: VisibleRange = { from: 0, to: 0 };

  readonly layers: LayerStack;
  tool: ChartTool = "cursor";
  drawings: Drawing[] = [];
  readonly drawingsByKey = new Map<string, Drawing[]>();
  selectedId: string | null = null;
  pending: PendingDrawing | null = null;
  pointer: ChartPoint | null = null;
  hover: HoverState | null = null;
  panning: PanState | null = null;
  loadToken = 0;
  destroyed = false;
  raf = 0;
  dirty: DirtyState = { grid: true, data: true, drawings: true, overlay: true };
  readonly stats = { frameMs: 0 };
  private _legendKey = "";
  private _lastStatusAt = -Infinity;
  private _loading = false;
  private resizeObserver: ResizeObserver | null = null;

  readonly history: CommandStack;

  private readonly _onPointerDown: (event: PointerEvent) => void;
  private readonly _onPointerMove: (event: PointerEvent) => void;
  private readonly _onPointerUp: (event: PointerEvent) => void;
  private readonly _onPointerLeave: () => void;
  private readonly _onWheel: (event: WheelEvent) => void;
  private readonly _onDoubleClick: (event: MouseEvent) => void;
  private readonly _onKeyDown: (event: KeyboardEvent) => void;

  constructor(host: HTMLElement, options: AtlasChartOptions = {}) {
    this.host = host;
    this.options = options;
    this.feed = options.feed ?? new MockFeed();
    this.symbol = options.symbol ?? "NVDA";
    this.timeframe = options.timeframe ?? "1D";
    this.chartType = isChartType(options.chartType) ? options.chartType : "candle";
    this.themeName = options.theme ?? "dark";
    this.theme = THEMES[this.themeName] ?? THEMES.dark;
    this.studies = {
      ...DEFAULT_STUDIES,
      ...(options.studies ?? {}),
    };

    this.layers = new LayerStack(host);

    this.history = new CommandStack(() => this._emitHistory());
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerLeave = this._handlePointerLeave.bind(this);
    this._onWheel = this._handleWheel.bind(this);
    this._onDoubleClick = this._handleDoubleClick.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);

    this._bind();
    this._observeResize();
    this._updateCursor();

    const snapshot = this.feed.snapshot?.(this.symbol, this.timeframe);
    if (snapshot?.length) {
      this.store.setBars(snapshot);
      this._refreshPaintBars();
      this.studiesData = computeStudies(snapshot);
      this.resize();
      this.timeScale.scrollToLatest(this.store.length, this._defaultVisibleBars());
      this.invalidate("full");
      this.emit("symbol", { symbol: this.symbol, timeframe: this.timeframe });
      this.emit("chartType", this.chartType);
      this.emit("studies", { ...this.studies });
      requestAnimationFrame(() => this.invalidate("full"));
    } else {
      void this.loadData();
    }
  }

  private _defaultVisibleBars(): number {
    return this.timeframe === "1D" ? 150 : this.timeframe === "1W" ? 105 : 64;
  }

  private _refreshPaintBars(): void {
    this.paintBars = barsForChartType(this.store.bars, this.chartType);
  }

  key(): string {
    return `${this.symbol}|${this.timeframe}`;
  }

  emit(name: AtlasChartEventName, payload: unknown): void {
    const handlerName = `on${name.charAt(0).toUpperCase()}${name.slice(1)}` as keyof AtlasChartOptions;
    const handler = this.options[handlerName];
    if (typeof handler === "function") {
      (handler as (value: unknown) => void)(payload);
    }
  }

  private _bind(): void {
    const canvas = this.layers.overlayCanvas;
    canvas.addEventListener("pointerdown", this._onPointerDown);
    canvas.addEventListener("pointermove", this._onPointerMove);
    canvas.addEventListener("pointerup", this._onPointerUp);
    canvas.addEventListener("pointercancel", this._onPointerUp);
    canvas.addEventListener("pointerleave", this._onPointerLeave);
    canvas.addEventListener("wheel", this._onWheel, { passive: false });
    canvas.addEventListener("dblclick", this._onDoubleClick);
    window.addEventListener("keydown", this._onKeyDown);
  }

  private _observeResize(): void {
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    requestAnimationFrame(() => this.resize());
  }

  async loadData({ quiet = false } = {}): Promise<void> {
    const token = ++this.loadToken;
    if (!quiet) this._setLoading(true);
    try {
      const bars = await this.feed.load(this.symbol, this.timeframe);
      if (token !== this.loadToken || this.destroyed) return;
      this.store.setBars(bars);
      this._refreshPaintBars();
      this.studiesData = computeStudies(bars);
      this.selectedId = null;
      this.pending = null;
      this.drawings = this.drawingsByKey.get(this.key()) ?? [];
      this.history.clear();
      if (!this.layout) this.resize();
      this.timeScale.scrollToLatest(this.store.length, this._defaultVisibleBars());
      this.invalidate("full");
      this.emit("symbol", { symbol: this.symbol, timeframe: this.timeframe });
      this.emit("chartType", this.chartType);
      this.emit("studies", { ...this.studies });
      this._setLoading(false);
      this._updateLegend();
    } catch (error) {
      console.error(error);
      this._setLoading(false);
      this.emit("error", error);
    }
  }

  private _setLoading(loading: boolean): void {
    this._loading = loading;
    this.emit("loading", { loading, symbol: this.symbol, timeframe: this.timeframe });
  }

  resize(): void {
    if (this.destroyed) return;
    const rect = this.host.getBoundingClientRect();
    const width = Math.max(220, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    if (!width || !height) return;
    const wasAtRight = this.store.length ? this.timeScale.isAtRight(this.store.length) : true;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.layers.resize(width, height, dpr);
    this.layout = computeLayout(width, height, this.studies.rsi);
    this.timeScale.setBounds(0, this.layout.plotWidth);
    this.priceScale.setBounds(this.layout.main.top, this.layout.main.height);
    if (this.store.length) {
      if (wasAtRight) this.timeScale.firstBar = this.store.length - this.timeScale.visibleCount + 4;
      this.timeScale.clampToData(this.store.length);
    }
    this.invalidate("full");
  }

  invalidate(level = "full"): void {
    if (this.destroyed) return;
    if (level === "full" || level === "data" || level === "grid") {
      this.dirty.grid = true;
      this.dirty.data = true;
      this.dirty.drawings = true;
      this.dirty.overlay = true;
    } else if (level === "drawings") {
      this.dirty.drawings = true;
      this.dirty.overlay = true;
    } else {
      this.dirty.overlay = true;
    }
    this._schedule();
  }

  private _schedule(): void {
    if (this.raf || this.destroyed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this._frame();
    });
  }

  private _visibleBounds(): VisibleRange {
    if (!this.store.length) return { from: 0, to: -1 };
    const from = Math.max(0, Math.floor(this.timeScale.firstBar) - 1);
    const to = Math.min(this.store.length - 1, Math.ceil(this.timeScale.firstBar + this.timeScale.visibleCount) + 1);
    return { from, to };
  }

  private _updateScales(): void {
    if (!this.layout || !this.store.length) return;
    const visible = this._visibleBounds();
    this.visible = visible;
    const paintBars = this.paintBars.length === this.store.length ? this.paintBars : this.store.bars;
    const closeOnly = isCloseOnlyChartType(this.chartType);
    let low = Infinity;
    let high = -Infinity;
    for (let i = visible.from; i <= visible.to; i += 1) {
      const bar = paintBars[i];
      if (!bar) continue;
      if (closeOnly) {
        low = Math.min(low, bar.c);
        high = Math.max(high, bar.c);
      } else {
        low = Math.min(low, bar.l);
        high = Math.max(high, bar.h);
      }
    }
    if (this.studies.bb && this.studiesData) {
      const { upper, lower } = this.studiesData.bb;
      for (let i = visible.from; i <= visible.to; i += 1) {
        const upperValue = upper[i];
        const lowerValue = lower[i];
        if (upperValue != null) high = Math.max(high, upperValue);
        if (lowerValue != null) low = Math.min(low, lowerValue);
      }
    }
    if (!Number.isFinite(low) || !Number.isFinite(high)) return;
    const baseIndex = clamp(Math.round(this.timeScale.firstBar), 0, this.store.length - 1);
    const baseBar = paintBars[baseIndex] ?? this.store.at(baseIndex);
    this.priceScale.setBounds(this.layout.main.top, this.layout.main.height);
    this.priceScale.setMode(this.scaleMode, baseBar?.c ?? 1);
    this.priceScale.setPriceRange(low, high, 0.08);
  }

  private _frame(): void {
    if (!this.layout || !this.store.length || !this.studiesData) return;
    const start = performance.now();
    const { grid, data, drawings, overlay } = this.dirty;
    if (grid || data) this._updateScales();

    const state = this._renderState();
    if (grid) drawGrid(this.layers.layers.grid.ctx, state);
    if (data) drawData(this.layers.layers.data.ctx, state);
    if (drawings) drawDrawings(this.layers.layers.drawings.ctx, state);
    if (overlay) drawOverlay(this.layers.layers.overlay.ctx, state);

    this.dirty = { grid: false, data: false, drawings: false, overlay: false };
    const elapsed = performance.now() - start;
    this.stats.frameMs = elapsed;
    this._updateLegend(this.hover?.index ?? null);
    this._emitStatus();
  }

  private _screenForPoint(point: DrawingAnchor): ChartPoint {
    const index = this.store.indexForTime(point.t);
    return { x: this.timeScale.xForIndex(index), y: this.priceScale.toY(point.price) };
  }

  private _renderState(): RenderState {
    let pending: PendingPreview | null = null;
    if (this.pending && this.pointer) {
      const first = this._screenForPoint(this.pending.point);
      pending = {
        type: this.pending.type,
        preview: [first, { x: this.pointer.x, y: this.pointer.y }],
      };
    }
    if (!this.layout || !this.studiesData) {
      throw new Error("Cannot build render state before layout and studies exist");
    }
    return {
      layout: this.layout,
      theme: this.theme,
      priceScale: this.priceScale,
      timeScale: this.timeScale,
      bars: this.store.bars,
      paintBars: this.paintBars,
      chartType: this.chartType,
      visible: this.visible,
      studies: this.studiesData,
      show: this.studies,
      timeframe: this.timeframe,
      symbol: this.symbol,
      hover: this.hover,
      lastBar: this.store.last(),
      drawings: this.drawings,
      selectedId: this.selectedId,
      pending,
      showCurrentPrice: true,
      rsiLabel: "RSI 14",
      screenFor: (drawing) =>
        screenPoints(drawing, this.timeScale, this.priceScale, (t) => this.store.indexForTime(t)),
    };
  }

  private _defaultLegendIndex(): number {
    if (!this.store.length) return -1;
    return clamp(Math.ceil(this.timeScale.firstBar + this.timeScale.visibleCount) - 1, 0, this.store.length - 1);
  }

  private _updateLegend(index: number | null = null): void {
    if (!this.store.length || !this.studiesData) return;
    const idx = clamp(index ?? this._defaultLegendIndex(), 0, this.store.length - 1);
    const bar = this.store.at(idx);
    if (!bar) return;
    const previous = this.store.at(idx - 1) ?? bar;
    const change = bar.c - previous.c;
    const changePct = previous.c ? (change / previous.c) * 100 : 0;
    const active = Object.entries(this.studies).filter(([, on]) => on).map(([key]) => key).join(",");
    const key = [this.symbol, this.timeframe, this.chartType, idx, active, this.scaleMode, bar.c].join("|");
    if (key === this._legendKey) return;
    this._legendKey = key;
    this.emit("legend", {
      symbol: this.symbol,
      timeframe: this.timeframe,
      chartType: this.chartType,
      index: idx,
      total: this.store.length,
      bar,
      previousClose: previous.c,
      change,
      changePct,
      studies: {
        sma20: this.studiesData.sma20[idx],
        sma50: this.studiesData.sma50[idx],
        bbUpper: this.studiesData.bb.upper[idx],
        bbLower: this.studiesData.bb.lower[idx],
        rsi: this.studiesData.rsi[idx],
      },
      active: { ...this.studies },
    });
  }

  private _emitStatus(): void {
    const now = performance.now();
    if (now - this._lastStatusAt < 120) return;
    this._lastStatusAt = now;
    this.emit("status", {
      symbol: this.symbol,
      timeframe: this.timeframe,
      chartType: this.chartType,
      bars: this.store.length,
      frameMs: this.stats.frameMs,
      scaleMode: this.scaleMode,
      loading: this._loading,
    });
  }

  private _emitHistory(): void {
    this.emit("history", {
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
    });
  }

  private _updateCursor(): void {
    const canvas = this.layers.overlayCanvas;
    if (this.panning) canvas.style.cursor = "grabbing";
    else if (this.tool !== "cursor") canvas.style.cursor = "crosshair";
    else canvas.style.cursor = "default";
  }

  private _point(event: { clientX: number; clientY: number }): ChartPoint {
    const rect = this.host.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private _insidePlot(point: ChartPoint): boolean {
    if (!this.layout) return false;
    return point.x >= 0 && point.x <= this.layout.plotRight && point.y >= this.layout.top && point.y <= this.layout.plotBottom;
  }

  private _insideMain(point: ChartPoint): boolean {
    if (!this.layout) return false;
    return point.x >= 0 && point.x <= this.layout.plotRight && point.y >= this.layout.main.top && point.y <= this.layout.main.bottom;
  }

  private _dataPointAt(point: ChartPoint): DataPoint | null {
    const index = clamp(Math.round(this.timeScale.indexForX(point.x)), 0, this.store.length - 1);
    const bar = this.store.at(index);
    if (!bar) return null;
    let price = this.priceScale.fromY(point.y);
    // Light magnet: snap to the closest OHLC value when the pointer is near it.
    const candidates = [bar.o, bar.h, bar.l, bar.c];
    let best: number | null = null;
    let bestDistance = 7;
    for (const value of candidates) {
      const distance = Math.abs(this.priceScale.toY(value) - point.y);
      if (distance < bestDistance) { bestDistance = distance; best = value; }
    }
    if (best != null) price = best;
    return { index, t: bar.t, price };
  }

  private _handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !this.layout || !this.store.length) return;
    const point = this._point(event);
    if (!this._insidePlot(point)) return;
    this.layers.overlayCanvas.setPointerCapture(event.pointerId);
    this.pointer = point;

    if (this.tool !== "cursor") {
      if (!this._insideMain(point)) return;
      const dataPoint = this._dataPointAt(point);
      if (!dataPoint) return;
      if (this.tool === "hline") {
        this._commitDrawing(this.tool, [dataPoint]);
      } else if (!this.pending) {
        this.pending = { type: this.tool, point: dataPoint };
        this.invalidate("drawings");
      } else {
        const first = this.pending.point;
        const dx = Math.abs(this.timeScale.xForIndex(dataPoint.index) - this.timeScale.xForIndex(first.index));
        if (dx >= 2) {
          this._commitDrawing(this.pending.type, [first, dataPoint]);
        }
      }
      return;
    }

    this.panning = { x: point.x, startX: point.x, startY: point.y, moved: false };
    this.hover = null;
    this._updateCursor();
    this.invalidate("overlay");
  }

  private _handlePointerMove(event: PointerEvent): void {
    if (!this.layout || !this.store.length) return;
    const point = this._point(event);
    this.pointer = point;

    if (this.panning) {
      const dx = point.x - this.panning.x;
      if (Math.abs(dx) > 0) {
        this.timeScale.panByPixels(dx);
        this.timeScale.clampToData(this.store.length);
        this.panning.x = point.x;
        this.panning.moved = this.panning.moved || Math.abs(point.x - this.panning.startX) > 2;
        this.invalidate("data");
      }
      return;
    }

    if (!this._insidePlot(point)) {
      if (this.hover) {
        this.hover = null;
        this.invalidate("overlay");
      }
      return;
    }

    const index = clamp(Math.round(this.timeScale.indexForX(point.x)), 0, this.store.length - 1);
    this.hover = { x: point.x, y: point.y, index };
    this._updateLegend(index);
    this.invalidate("overlay");
    if (this.pending) this.invalidate("drawings");
  }

  private _handlePointerUp(event: PointerEvent): void {
    if (!this.layout) return;
    if (this.layers.overlayCanvas.hasPointerCapture?.(event.pointerId)) {
      this.layers.overlayCanvas.releasePointerCapture(event.pointerId);
    }
    if (this.panning) {
      const wasClick = !this.panning.moved;
      const point = this._point(event);
      this.panning = null;
      this._updateCursor();
      if (wasClick) this._selectAt(point);
    }
  }

  private _handlePointerLeave(): void {
    if (this.panning) return;
    this.pointer = null;
    this.hover = null;
    this.invalidate("overlay");
  }

  private _handleWheel(event: WheelEvent): void {
    if (!this.layout || !this.store.length) return;
    const point = this._point(event);
    if (!this._insidePlot(point)) return;
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0013);
    if (this.timeScale.zoomAt(factor, clamp(point.x, 0, this.layout.plotRight), this.store.length)) {
      this.invalidate("data");
    }
  }

  private _handleDoubleClick(event: MouseEvent): void {
    if (!this._insidePlot(this._point(event))) return;
    this.resetView();
  }

  private _handleKeyDown(event: KeyboardEvent): void {
    const target = event.target;
    const tag = target instanceof HTMLElement ? target.tagName : "";
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || (target instanceof HTMLElement && target.isContentEditable)) return;
    if (!this.layout || !this.store.length) return;
    const mod = event.metaKey || event.ctrlKey;

    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      if (this.selectedId) {
        event.preventDefault();
        this.deleteSelected();
      }
      return;
    }
    if (event.key === "Escape") {
      if (this.pending) {
        this.pending = null;
        this.invalidate("drawings");
      } else if (this.tool !== "cursor") {
        this.setTool("cursor");
      }
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = event.key === "ArrowLeft" ? 52 : -52;
      this.timeScale.panByPixels(delta);
      this.timeScale.clampToData(this.store.length);
      this.invalidate("data");
      return;
    }
    if (event.key === "+" || event.key === "=") { this.zoom(1.18); return; }
    if (event.key === "-" || event.key === "_") { this.zoom(1 / 1.18); return; }
    if (!mod) {
      const shortcuts: Record<string, ChartTool> = { v: "cursor", t: "trendline", h: "hline", r: "rect" };
      const tool = shortcuts[event.key.toLowerCase()];
      if (tool) this.setTool(tool);
    }
  }

  private _selectAt(point: ChartPoint): void {
    if (!this.layout) return;
    const tolerance = 6;
    for (let i = this.drawings.length - 1; i >= 0; i -= 1) {
      const drawing = this.drawings[i];
      if (!drawing) continue;
      const points = screenPoints(drawing, this.timeScale, this.priceScale, (t) => this.store.indexForTime(t));
      if (hitTest(drawing, points, point.x, point.y, tolerance)) {
        this.selectedId = drawing.id;
        this.invalidate("drawings");
        this.emit("selection", { hasSelection: true });
        return;
      }
    }
    if (this.selectedId) {
      this.selectedId = null;
      this.invalidate("drawings");
    }
    this.emit("selection", { hasSelection: false });
  }

  private _commitDrawing(type: DrawingType, points: readonly DrawingAnchor[]): void {
    const drawing = createDrawing(type, points);
    this.pending = null;
    this.history.run({
      do: () => {
        this.drawings.push(drawing);
        this.selectedId = drawing.id;
        this.invalidate("drawings");
      },
      undo: () => {
        this.drawings = this.drawings.filter((item) => item.id !== drawing.id);
        if (this.selectedId === drawing.id) this.selectedId = null;
        this.invalidate("drawings");
      },
    });
    this.setTool("cursor");
    this.emit("selection", { hasSelection: true });
  }

  deleteSelected(): void {
    const drawing = this.drawings.find((item) => item.id === this.selectedId);
    if (!drawing) return;
    const index = this.drawings.indexOf(drawing);
    this.history.run({
      do: () => {
        this.drawings = this.drawings.filter((item) => item.id !== drawing.id);
        this.selectedId = null;
        this.invalidate("drawings");
      },
      undo: () => {
        if (!this.drawings.some((item) => item.id === drawing.id)) this.drawings.splice(index, 0, drawing);
        this.selectedId = drawing.id;
        this.invalidate("drawings");
      },
    });
    this.emit("selection", { hasSelection: false });
    this.setTool("cursor");
  }

  undo(): void {
    if (this.history.undo()) {
      this.selectedId = null;
      this.invalidate("drawings");
      this.emit("selection", { hasSelection: false });
    }
  }

  redo(): void {
    if (this.history.redo()) {
      this.selectedId = null;
      this.invalidate("drawings");
      this.emit("selection", { hasSelection: false });
    }
  }

  setTool(tool: ChartTool): void {
    if (!TOOLS.has(tool)) return;
    this.tool = tool;
    this.pending = null;
    this._updateCursor();
    this.invalidate("drawings");
    this.emit("tool", tool);
  }

  setStudy(key: keyof StudiesFlags, enabled: boolean): void {
    if (!(key in this.studies)) return;
    this.studies[key] = !!enabled;
    if (key === "rsi") this._relayout();
    this.invalidate("full");
    this._legendKey = "";
    this._updateLegend(this.hover?.index ?? null);
    this.emit("studies", { ...this.studies });
  }

  setChartType(chartType: ChartType): void {
    if (!isChartType(chartType) || chartType === this.chartType) return;
    this.chartType = chartType;
    this._refreshPaintBars();
    this.invalidate("full");
    this._legendKey = "";
    this._updateLegend(this.hover?.index ?? null);
    this.emit("chartType", this.chartType);
  }

  private _relayout(): void {
    if (!this.layout) return;
    const wasAtRight = this.store.length ? this.timeScale.isAtRight(this.store.length) : true;
    this.layout = computeLayout(this.layout.width, this.layout.height, this.studies.rsi);
    this.timeScale.setBounds(0, this.layout.plotWidth);
    this.priceScale.setBounds(this.layout.main.top, this.layout.main.height);
    if (this.store.length) {
      if (wasAtRight) this.timeScale.firstBar = this.store.length - this.timeScale.visibleCount + 4;
      this.timeScale.clampToData(this.store.length);
    }
  }

  setScaleMode(mode: PriceScaleMode): void {
    if (!["linear", "log", "percent"].includes(mode)) return;
    this.scaleMode = mode;
    this.invalidate("full");
    this.emit("scale", mode);
  }

  setTheme(theme: ThemeName): void {
    if (!THEMES[theme]) return;
    this.themeName = theme;
    this.theme = THEMES[theme];
    this.invalidate("full");
  }

  setSymbol(symbol: string): void {
    if (!symbol || symbol === this.symbol) return;
    this.drawingsByKey.set(this.key(), this.drawings);
    this.symbol = symbol;
    void this.loadData();
  }

  setTimeframe(timeframe: Timeframe): void {
    if (!timeframe || timeframe === this.timeframe) return;
    this.drawingsByKey.set(this.key(), this.drawings);
    this.timeframe = timeframe;
    void this.loadData();
  }

  resetView(): void {
    if (!this.store.length) return;
    this.timeScale.scrollToLatest(this.store.length, this._defaultVisibleBars());
    this.invalidate("full");
  }

  zoom(factor: number): void {
    if (!this.layout || !this.store.length) return;
    if (this.timeScale.zoomAt(factor, this.layout.plotWidth / 2, this.store.length)) {
      this.invalidate("data");
    }
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    const canvas = this.layers.overlayCanvas;
    canvas.removeEventListener("pointerdown", this._onPointerDown);
    canvas.removeEventListener("pointermove", this._onPointerMove);
    canvas.removeEventListener("pointerup", this._onPointerUp);
    canvas.removeEventListener("pointercancel", this._onPointerUp);
    canvas.removeEventListener("pointerleave", this._onPointerLeave);
    canvas.removeEventListener("wheel", this._onWheel);
    canvas.removeEventListener("dblclick", this._onDoubleClick);
    window.removeEventListener("keydown", this._onKeyDown);
  }
}
