import {
  RENDER_LAYER_ALL,
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_GRID,
  RENDER_LAYER_NONE,
  RENDER_LAYER_OVERLAY,
} from "../../core/ports/IChartRenderer.js";
import type {
  ChartState,
  IChartRenderer,
  RenderInvalidation,
  RenderLayer,
  RendererCapabilities,
  RendererDrawingPointerEvent,
  RendererDrawingPointerHandler,
  RendererEventMap,
  RendererRect,
  RendererTextEditHandler,
  RendererLayout,
  RendererPaneLayout,
  RendererPaneScale,
  RendererScaleMode,
  RendererSettingsSnapshot,
} from "../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../core/types.js";
import { AtlasEmitter } from "../../core/util/events.js";
import { RendererSettings } from "../RendererSettings.js";
import type { NativeIndicatorOutput } from "../../core/indicator/NativeIndicator.js";
import type { Drawing, DrawingScene } from "../../core/drawing/types.js";
import {
  TEXT_BUBBLE_PAD_X,
  TEXT_BUBBLE_PAD_Y,
  TEXT_CARET_ROOM,
  TEXT_FRAME_INSET,
  TEXT_FRAME_RISE,
  drawingTextFontSize,
  drawingTextLines,
  textLineHeight,
} from "../../core/drawing/text.js";
import { buildDrawingGeometry, drawingAtPoint } from "../../core/drawing/geometry.js";
import type { DrawingProjection } from "../../core/drawing/geometry.js";
import type {
  RendererIndicatorHandle,
  RendererIndicatorModel,
} from "../../core/indicator/renderer.js";
import { Canvas2DBackend } from "./backend/Canvas2DBackend.js";
import type { IRenderBackend, RenderSurface } from "./backend/IRenderBackend.js";
import {
  CoordinateSystem,
  type PaneBounds,
  type PriceScale,
} from "./core/CoordinateSystem.js";
import { InputController } from "./core/InputController.js";
import type { InputPoint } from "./core/InputController.js";
import { KeyboardController } from "./core/KeyboardController.js";
import { computeChartLayout } from "./core/layout.js";
import { PaneScales } from "./core/PaneScales.js";
import { Scheduler } from "./core/scheduler.js";
import {
  clampBarSpacing,
  defaultViewport,
  type ViewportState,
} from "./core/ViewportState.js";
import type {
  NativeCrosshair,
  NativeFrame,
  NativeIndicatorScene,
  NativePane,
} from "./painters/projection.js";

/** Bottom-to-top. A repaint starts at one layer and continues up. */
const LAYERS: readonly RenderLayer[] = [
  RENDER_LAYER_GRID,
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_OVERLAY,
];

const DEFAULT_VISIBLE_BARS = 120;
const RIGHT_MARGIN_BARS = 6;

interface NativeTextEditorLayout {
  mode: "text" | "bubble";
  rect: RendererRect;
  fontSize: number;
  lineHeight: number;
  lines: string[];
  align: "left" | "center" | "right";
}

function devicePixelRatio(): number {
  const value = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
}

function measureContainer(container: HTMLElement): RendererSize {
  return {
    width: Math.max(1, container.clientWidth || 1),
    height: Math.max(1, container.clientHeight || 1),
    dpr: devicePixelRatio(),
  };
}

/**
 * Native chart renderer. It owns the layer stack, coordinate system, viewport,
 * and rAF scheduler. It repaints from the requested layer upward and hands each
 * layer to the backend.
 */
export class NativeRenderer implements IChartRenderer {
  readonly name = "native";
  readonly input = new InputController();
  private readonly keyboard = new KeyboardController({
    panByBars: (bars) => this.panByBars(bars),
    zoomByStep: (direction) => this.zoomByStep(direction),
    stepCrosshair: (delta) => this.stepCrosshair(delta),
    jumpToEdge: (edge) => this.jumpToEdge(edge),
    resetView: () => this.resetView(),
    scrollToRealtime: () => this.scrollToRealtime(),
    clearCrosshair: () => this.clearCrosshair(),
  });
  readonly capabilities: RendererCapabilities = {
    panes: true,
    axes: true,
    series: true,
    studies: true,
    drawings: true,
    alerts: false,
    crosshair: true,
    hitTesting: true,
    labels: true,
  };

  private readonly backend: IRenderBackend;
  private readonly events = new AtlasEmitter<RendererEventMap>();
  /** Bottom-to-top layer surfaces. */
  private layers: RenderSurface[] = [];
  private readonly scheduler = new Scheduler(() => this.renderFrame());
  private readonly coords = new CoordinateSystem();
  private readonly indicators = new Map<string, NativeIndicatorScene>();
  private readonly scales = new PaneScales();
  private readonly nativeData = new Map<string, unknown>();
  private drawingScene: DrawingScene = {
    drawings: [],
    preview: null,
    selectedId: null,
    hoveredId: null,
    activeTool: "cursor",
    editingTextId: null,
  };
  private drawingPointerHandler: RendererDrawingPointerHandler | null = null;
  private drawingTextEditHandler: RendererTextEditHandler | null = null;
  private textEditor: {
    id: string;
    element: HTMLTextAreaElement;
    ready: boolean;
  } | null = null;
  private textMeasureContext: CanvasRenderingContext2D | null | undefined;
  private viewport: ViewportState = defaultViewport();
  private size: RendererSize = { width: 1, height: 1, dpr: 1 };
  private host: HTMLElement | null = null;
  private lastState: ChartState | null = null;
  private repaintFrom: RenderInvalidation = RENDER_LAYER_NONE;
  private layout: RendererLayout | null = null;
  private viewportReady = false;
  private lastRevision = -1;
  private crosshair: NativeCrosshair | null = null;
  private pinchScale = 1;
  private settings = new RendererSettings();
  private axisDrag: {
    paneId: string;
    startY: number;
    min: number;
    max: number;
    height: number;
  } | null = null;
  private paneDrag: {
    paneId: string;
    startY: number;
    height: number;
  } | null = null;

  constructor(backend: IRenderBackend = new Canvas2DBackend()) {
    this.backend = backend;
    this.registerInputs();
  }

  mount(container: HTMLElement): void {
    this.prepareContainer(container);
    const size = measureContainer(container);
    this.createLayerSurfaces(container, size);
    this.attachInputSurface();
    this.registerKeyboard(container);
    this.applySize(size);
  }

  private prepareContainer(container: HTMLElement): void {
    if (!container.style.position) container.style.position = "relative";
  }

  private createLayerSurfaces(container: HTMLElement, size: RendererSize): void {
    this.layers = LAYERS.map((layer, index) => {
      const surface = this.backend.createSurface(layer, container, size);
      surface.canvas.style.zIndex = String(index + 1);
      surface.canvas.style.pointerEvents =
        layer === RENDER_LAYER_OVERLAY ? "auto" : "none";
      return surface;
    });
  }

  private attachInputSurface(): void {
    const overlay = this.layers.find((surface) => surface.id === RENDER_LAYER_OVERLAY);
    if (overlay) this.input.attach(overlay.canvas);
  }

  private applySize(size: RendererSize): void {
    this.size = size;
    this.recomputeLayout();
  }

  /** Detach host listeners without destroying the layer surfaces. */
  unmount(): void {
    this.closeTextEditor();
    this.keyboard.detach();
    this.input.detach();
    this.host = null;
  }

  resize(size: RendererSize): void {
    for (const surface of this.layers) {
      this.backend.resizeSurface(surface, size);
    }
    this.applySize(size);
  }

  render(state: ChartState, invalidation: RenderInvalidation = RENDER_LAYER_ALL): void {
    this.lastState = state;
    this.syncViewport(state);
    if (invalidation === RENDER_LAYER_NONE) return;
    if (this.repaintFrom === RENDER_LAYER_NONE || invalidation < this.repaintFrom) {
      this.repaintFrom = invalidation;
    }
    this.scheduler.schedule();
  }

  /** Pan the viewport by a content delta in pixels. */
  pan(deltaX: number, deltaY: number, paneId = "main"): void {
    const state = this.lastState;
    const layout = this.layout;
    if (!state || !layout || !this.viewportReady) return;

    if (deltaX !== 0) {
      this.viewport.rightOffset -= deltaX / this.viewport.barSpacing;
    }
    if (deltaY !== 0) {
      const bounds = this.paneBounds(paneId);
      if (bounds) this.scales.pan(paneId, deltaY, bounds.height);
    }

    this.clampViewport(state);
    this.recalculateScales(state);
    this.render(state, RENDER_LAYER_GRID);
  }

  /**
   * Zoom time around a pixel anchor. Omitting the anchor keeps the right edge
   * fixed.
   */
  zoom(factor: number, anchorX: number | null = null): void {
    const state = this.lastState;
    const layout = this.layout;
    if (!state || !layout || !this.viewportReady || !(factor > 0)) return;

    const width = layout.plotWidth;
    const anchor = anchorX === null ? width : clamp(anchorX, 0, width);
    const anchorLogical = this.coords.xToLogical(anchor);
    const maxSpacing = Math.max(0.5, width / 2);
    const nextSpacing = clamp(this.viewport.barSpacing * factor, 0.5, maxSpacing);
    if (nextSpacing === this.viewport.barSpacing) return;

    this.viewport.barSpacing = nextSpacing;
    this.viewport.rightOffset =
      anchorLogical +
      (width - anchor) / nextSpacing -
      (state.bars.length - 1);
    this.clampViewport(state);
    this.recalculateScales(state);
    this.render(state, RENDER_LAYER_GRID);
  }

  /** Apply one pinch step around its midpoint. */
  pinch(factor: number, anchorX: number): void {
    this.zoom(factor, anchorX);
  }

  getSettings(): RendererSettingsSnapshot {
    return this.settings.toJSON();
  }

  setSettings(settings: RendererSettingsSnapshot): void {
    const previousTheme = this.settings.theme;
    this.settings = RendererSettings.fromJSON(settings);
    this.recomputeLayout();
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_ALL);
    if (previousTheme !== this.settings.theme) {
      this.events.emit("theme:changed", { theme: this.settings.theme });
    }
  }

  setScaleMode(paneId: string, mode: RendererScaleMode): void {
    if (!this.paneBounds(paneId)) return;
    const state = this.lastState;
    if (!state) return;
    this.scales.setMode(paneId, mode, this.scaleContext(state));
    this.render(state, RENDER_LAYER_GRID);
  }

  getScaleMode(paneId: string): RendererScaleMode | null {
    if (!this.paneBounds(paneId)) return null;
    return this.scales.getMode(paneId);
  }

  setScaleRange(paneId: string, min: number, max: number): void {
    if (!this.paneBounds(paneId) || !this.scales.setRange(paneId, min, max)) return;
    const state = this.lastState;
    if (state) this.render(state, RENDER_LAYER_GRID);
  }

  resetScale(paneId: string): void {
    if (!this.paneBounds(paneId)) return;
    const state = this.lastState;
    if (!state) return;
    this.scales.reset(paneId, this.scaleContext(state));
    this.render(state, RENDER_LAYER_GRID);
  }

  getLayout(): RendererLayout {
    const layout = this.layout ?? computeChartLayout(this.size.width, this.size.height);
    return { ...layout, panes: this.buildPaneLayouts(layout) };
  }

  paneAt(point: { x: number; y: number }): string | null {
    const layout = this.layout;
    if (!layout) return null;
    if (point.y >= layout.main.top && point.y <= layout.main.bottom) return "main";
    for (const pane of layout.studyPanes) {
      if (point.y >= pane.top && point.y <= pane.bottom) return pane.id;
    }
    return null;
  }

  scaleAt(point: { x: number; y: number }): { paneId: string; scaleId: string; side: "left" | "right" } | null {
    const layout = this.layout;
    if (!layout || point.x < layout.plotRight) return null;
    const paneId = this.paneAt(point);
    if (!paneId) return null;
    return { paneId, scaleId: `${paneId}:right`, side: "right" };
  }

  private buildPaneLayouts(layout: RendererLayout): RendererPaneLayout[] {
    const main = this.buildPaneLayout("main", layout.main, true, layout);
    const studies = layout.studyPanes.map((pane) =>
      this.buildPaneLayout(
        pane.id,
        { top: pane.top, bottom: pane.bottom, height: pane.height },
        false,
        layout,
      ),
    );
    return [main, ...studies];
  }

  private buildPaneLayout(
    paneId: string,
    rect: { top: number; bottom: number; height: number },
    main: boolean,
    layout: RendererLayout,
  ): RendererPaneLayout {
    const scale = this.scales.get(paneId) ?? { min: 0, max: 1 };
    const mode = this.scales.getMode(paneId);
    const percent = mode === "percent" || scale.mode === "percent";
    const scaleLayout: RendererPaneScale = {
      id: `${paneId}:right`,
      side: "right",
      mode: percent ? "percent" : "price",
      log: scale.log === true,
      min: scale.min,
      max: scale.max,
      domain: main ? "price" : "ratio",
      format: percent ? "percent" : main ? "price" : "number",
      axisVisible: true,
      axisX: layout.plotRight,
      axisWidth: layout.priceAxisW,
      top: rect.top,
      bottom: rect.bottom,
      height: rect.height,
    };
    const indicator = [...this.indicators.values()].find(
      (item) => item.paneId === paneId,
    );
    return {
      id: paneId,
      main,
      collapsed: false,
      visible: true,
      studyIds: indicator ? [indicator.id] : [],
      scales: [scaleLayout],
      plotLeft: 0,
      plotRight: layout.plotRight,
      top: rect.top,
      bottom: rect.bottom,
      height: rect.height,
    };
  }

  mountIndicator(model: RendererIndicatorModel): RendererIndicatorHandle {
    const scene = {
      ...model,
      paneId: model.overlay || model.paneHint === "price" ? "main" : `study:${model.id}`,
    };
    this.indicators.set(model.id, scene);
    this.recomputeLayout();
    if (this.lastState) {
      this.recalculateScales(this.lastState);
      this.render(this.lastState, RENDER_LAYER_GRID);
    }
    return { id: model.id };
  }

  updateIndicator(handle: RendererIndicatorHandle, output: NativeIndicatorOutput): void {
    const model = this.indicators.get(handle.id);
    if (!model) return;
    model.output = output;
    if (this.lastState) {
      this.recalculateScales(this.lastState);
      this.render(this.lastState, RENDER_LAYER_GRID);
    }
  }

  removeIndicator(handle: RendererIndicatorHandle): void {
    const model = this.indicators.get(handle.id);
    if (!this.indicators.delete(handle.id)) return;
    if (model && model.paneId !== "main") {
      this.scales.remove(model.paneId);
      this.settings.clearPaneHeight(model.paneId);
    }
    this.recomputeLayout();
    if (this.lastState) {
      this.recalculateScales(this.lastState);
      this.render(this.lastState, RENDER_LAYER_GRID);
    }
  }

  setNativeData(type: string, data: unknown): void {
    if (data === undefined || data === null) this.nativeData.delete(type);
    else this.nativeData.set(type, data);
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_GRID);
  }

  setDrawingScene(scene: DrawingScene): void {
    this.drawingScene = scene;
    this.syncTextEditor();
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_DRAWINGS);
  }

  setDrawingPointerHandler(handler: RendererDrawingPointerHandler | null): void {
    this.drawingPointerHandler = handler;
  }

  setDrawingTextEditHandler(handler: RendererTextEditHandler | null): void {
    this.drawingTextEditHandler = handler;
    this.syncTextEditor();
  }

  drawingAnchorAt(point: { x: number; y: number }): { anchor: { time: number; price: number }; paneId: string } | null {
    const state = this.lastState;
    const layout = this.layout;
    if (!state || !layout) return null;
    if (point.x < 0 || point.x > layout.plotWidth || point.y < layout.top || point.y > layout.plotBottom) {
      return null;
    }
    const paneId = this.paneAt(point);
    const bounds = paneId ? this.paneBounds(paneId) : null;
    const scale = paneId ? this.paneScale(paneId) : null;
    if (!paneId || !bounds || !scale) return null;
    const logical = this.coords.xToLogical(point.x);
    return {
      paneId,
      anchor: {
        time: this.coords.logicalToTime(logical),
        price: this.coords.yToPrice(point.y, scale, bounds),
      },
    };
  }

  drawingAt(point: { x: number; y: number }): string | null {
    const state = this.lastState;
    const layout = this.layout;
    if (!state || !layout) return null;
    for (const drawing of [...this.drawingScene.drawings].reverse()) {
      const projection = this.drawingProjection(drawing.paneId, state);
      if (!projection) continue;
      if (drawingAtPoint(buildDrawingGeometry(drawing, projection), point, 4, false)) {
        return drawing.id;
      }
    }
    return null;
  }

  private handleDrawingPointer(
    phase: RendererDrawingPointerEvent["phase"],
    point: { x: number; y: number },
  ): boolean {
    const handler = this.drawingPointerHandler;
    if (!handler || this.drawingScene.activeTool === "cursor") return false;
    const projected = this.drawingAnchorAt(point);
    handler({
      phase,
      point,
      anchor: projected?.anchor ?? null,
      paneId: projected?.paneId ?? null,
    });
    return true;
  }

  private clearDrawingPreview(point: { x: number; y: number } | null): void {
    const handler = this.drawingPointerHandler;
    if (!handler || this.drawingScene.activeTool === "cursor") return;
    handler({
      phase: "move",
      point: point ?? { x: 0, y: 0 },
      anchor: null,
      paneId: null,
    });
  }

  private cancelDrawingPointer(point: { x: number; y: number } | null): void {
    const handler = this.drawingPointerHandler;
    if (!handler || this.drawingScene.activeTool === "cursor") return;
    handler({
      phase: "cancel",
      point: point ?? { x: 0, y: 0 },
      anchor: null,
      paneId: null,
    });
  }

  private syncTextEditor(): void {
    if (!this.drawingTextEditHandler) {
      this.closeTextEditor();
      return;
    }
    const id = this.drawingScene.editingTextId;
    if (!id) {
      this.closeTextEditor();
      return;
    }
    const drawing = this.drawingScene.drawings.find((item) => item.id === id);
    if (!drawing) {
      this.closeTextEditor();
      return;
    }
    if (!this.textEditor || this.textEditor.id !== id) {
      this.openTextEditor(drawing);
      return;
    }
    this.positionTextEditor(drawing);
  }

  private openTextEditor(drawing: Drawing): void {
    const host = this.host;
    if (!host) return;
    const element = host.ownerDocument.createElement("textarea");
    element.className = "atlas-drawing-text-editor";
    element.value = drawing.text ?? "";
    element.placeholder = "Enter Text";
    element.rows = 1;
    element.spellcheck = false;
    element.setAttribute("aria-label", "Drawing text");
    this.textEditor = { id: drawing.id, element, ready: false };
    element.addEventListener("pointerdown", (event) => event.stopPropagation());
    element.addEventListener("input", () => {
      if (this.textEditor?.id !== drawing.id) return;
      this.drawingTextEditHandler?.({
        id: drawing.id,
        text: element.value,
        action: "change",
      });
    });
    element.addEventListener("blur", () => {
      if (this.textEditor?.id === drawing.id && this.textEditor.ready) {
        this.commitTextEditor();
      }
    });
    element.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        this.cancelTextEditor();
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        this.commitTextEditor();
      }
    });
    host.appendChild(element);
    this.input.cancel();
    this.styleTextEditor(element, drawing, this.textEditorLayout(drawing));
    this.positionTextEditor(drawing);
    // Pointer-down default focus opts the chart host; wait one task so focus
    // does not immediately blur the new editor and commit an empty label.
    globalThis.setTimeout(() => {
      if (this.textEditor?.id !== drawing.id) return;
      this.textEditor.ready = true;
      element.focus?.({ preventScroll: true });
      const end = element.value.length;
      element.setSelectionRange?.(end, end);
    }, 0);
  }

  private styleTextEditor(
    element: HTMLTextAreaElement,
    drawing: Drawing,
    layout: NativeTextEditorLayout | null,
  ): void {
    const theme = this.settings.themeTokens;
    const fontSize = layout?.fontSize ?? drawingTextFontSize(drawing.style.textSize);
    const lineHeight = layout?.lineHeight ?? textLineHeight(fontSize);
    const isBubble = layout?.mode === "bubble";
    const color = isBubble
      ? drawing.style.textColor ?? theme.text
      : drawing.style.textColor ?? drawing.style.color;
    element.style.position = "absolute";
    element.style.zIndex = "10";
    element.style.boxSizing = "border-box";
    element.style.margin = "0";
    element.style.resize = "none";
    element.style.overflow = "hidden";
    element.style.outline = "none";
    element.style.pointerEvents = "auto";
    element.style.whiteSpace = "pre";
    element.style.textAlign = layout?.align ?? "left";
    element.style.font = `${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    element.style.lineHeight = `${lineHeight}px`;
    element.style.color = color;
    element.style.caretColor = color;
    if (isBubble) {
      element.style.padding = `${TEXT_BUBBLE_PAD_Y - 1}px ${TEXT_BUBBLE_PAD_X - 1}px`;
      element.style.border = `1px solid ${drawing.style.color}`;
      element.style.borderRadius = "4px";
      element.style.background = blendedColor(
        drawing.style.fillColor ?? theme.background,
        theme.background,
        drawing.style.fillOpacity ?? 0.2,
      );
    } else {
      element.style.padding = `${TEXT_FRAME_RISE - 1}px ${TEXT_FRAME_INSET - 1}px`;
      element.style.border = `1px solid ${withAlpha(theme.text, 0.3)}`;
      element.style.borderRadius = "4px";
      element.style.background = "transparent";
    }
    element.style.boxShadow = isBubble ? "0 4px 12px rgba(0, 0, 0, 0.28)" : "none";
  }

  private positionTextEditor(drawing: Drawing): void {
    const editor = this.textEditor;
    if (!editor) return;
    const layout = this.textEditorLayout(drawing);
    if (!layout) return;
    this.styleTextEditor(editor.element, drawing, layout);
    editor.element.style.left = `${Math.round(layout.rect.left)}px`;
    editor.element.style.top = `${Math.round(layout.rect.top)}px`;
    editor.element.style.width = `${Math.max(1, Math.round(layout.rect.width))}px`;
    editor.element.style.height = `${Math.max(1, Math.round(layout.rect.height))}px`;
  }

  private textEditorLayout(drawing: Drawing): NativeTextEditorLayout | null {
    const state = this.lastState;
    if (!state) return null;
    const projection = this.drawingProjection(drawing.paneId, state);
    if (!projection) return null;
    const geometry = buildDrawingGeometry(drawing, projection);
    if (!geometry.visible) return null;

    const fontSize = drawingTextFontSize(drawing.style.textSize);
    const lineHeight = textLineHeight(fontSize);

    for (const primitive of geometry.primitives) {
      if (primitive.kind === "bubble") {
        return {
          mode: "bubble",
          rect: {
            left: primitive.rect.left,
            top: primitive.rect.top,
            width: Math.max(1, primitive.rect.right - primitive.rect.left),
            height: Math.max(1, primitive.rect.bottom - primitive.rect.top),
          },
          fontSize,
          lineHeight,
          lines: drawingTextLines(primitive.text, ""),
          align: primitive.align,
        };
      }
    }

    for (const primitive of geometry.primitives) {
      if (primitive.kind !== "text") continue;
      const lines = drawingTextLines(primitive.text, "");
      const width = Math.max(
        8,
        ...lines.map((line) => this.measureTextWidth(line, fontSize)),
      );
      return {
        mode: "text",
        rect: {
          left: primitive.x - TEXT_FRAME_INSET,
          top: primitive.y - (lineHeight - fontSize) / 2 - TEXT_FRAME_RISE,
          width: width + TEXT_CARET_ROOM + TEXT_FRAME_INSET * 2,
          height: lines.length * lineHeight + TEXT_FRAME_RISE * 2,
        },
        fontSize,
        lineHeight,
        lines,
        align: primitive.align,
      };
    }

    const anchor = drawing.anchors[drawing.anchors.length - 1] ?? drawing.anchors[0];
    if (!anchor) return null;
    const x = projection.timeToX(anchor.time);
    const y = projection.priceToY(anchor.price);
    return {
      mode: "text",
      rect: {
        left: x + 2 - TEXT_FRAME_INSET,
        top: y + 2 - TEXT_FRAME_RISE,
        width: 160,
        height: lineHeight + TEXT_FRAME_RISE * 2,
      },
      fontSize,
      lineHeight,
      lines: [""],
      align: "left",
    };
  }

  private measureTextWidth(value: string, fontSize: number): number {
    const context = this.getTextMeasureContext();
    if (!context) return Math.max(8, value.length * fontSize * 0.6);
    const previous = context.font;
    context.font = `${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    const width = context.measureText(value).width;
    context.font = previous;
    return width;
  }

  private getTextMeasureContext(): CanvasRenderingContext2D | null {
    if (this.textMeasureContext !== undefined) return this.textMeasureContext;
    const host = this.host;
    if (!host) {
      this.textMeasureContext = null;
      return null;
    }
    const canvas = host.ownerDocument.createElement("canvas");
    this.textMeasureContext = canvas.getContext?.("2d") ?? null;
    return this.textMeasureContext;
  }

  private commitTextEditor(): void {
    const editor = this.textEditor;
    if (!editor) return;
    const text = editor.element.value;
    this.closeTextEditor();
    this.drawingTextEditHandler?.({ id: editor.id, text, action: "commit" });
  }

  private cancelTextEditor(): void {
    const editor = this.textEditor;
    if (!editor) return;
    this.closeTextEditor();
    this.drawingTextEditHandler?.({ id: editor.id, text: "", action: "cancel" });
  }

  private closeTextEditor(): void {
    const editor = this.textEditor;
    if (!editor) return;
    this.textEditor = null;
    editor.element.remove();
  }

  private panByBars(bars: number): void {
    if (!this.viewportReady) return;
    this.pan(-bars * this.viewport.barSpacing, 0);
  }

  private zoomByStep(direction: 1 | -1): void {
    this.zoom(direction > 0 ? 1.18 : 1 / 1.18, null);
  }

  private stepCrosshair(delta: number): void {
    const state = this.lastState;
    if (!state || !this.viewportReady || state.bars.length === 0) return;
    const current = this.crosshair
      ? Math.round(this.coords.xToLogical(this.crosshair.x))
      : Math.round(this.coords.rightEdgeLogical);
    this.focusBar(current + delta);
  }

  private jumpToEdge(edge: "first" | "last"): void {
    const state = this.lastState;
    if (!state || state.bars.length === 0) return;
    this.focusBar(edge === "first" ? 0 : state.bars.length - 1);
  }

  private resetView(): void {
    const state = this.lastState;
    if (!state) return;
    this.resetViewport(state, true);
    this.lastRevision = state.revision;
    this.crosshair = null;
    this.render(state, RENDER_LAYER_GRID);
  }

  private scrollToRealtime(): void {
    const state = this.lastState;
    if (!state || state.bars.length === 0) return;
    this.viewport.rightOffset = RIGHT_MARGIN_BARS;
    this.clampViewport(state);
    this.recalculateScales(state);
    this.render(state, RENDER_LAYER_GRID);
  }

  private focusBar(index: number): void {
    const state = this.lastState;
    if (!state || state.bars.length === 0) return;
    const next = clamp(Math.round(index), 0, state.bars.length - 1);
    const range = this.coords.visibleLogicalRange();
    if (next === 0) {
      const visibleBars = this.coords.width / Math.max(0.5, this.viewport.barSpacing);
      this.viewport.rightOffset =
        visibleBars - this.viewport.leftOffset - (state.bars.length - 1);
    } else if (next < range.from) {
      this.viewport.rightOffset -= range.from - next;
    } else if (next > range.to) {
      this.viewport.rightOffset += next - range.to;
    }
    this.clampViewport(state);
    this.recalculateScales(state);

    const layout = this.layout;
    const y =
      this.crosshair?.y ??
      (layout ? layout.main.top + layout.main.height / 2 : 0);
    this.crosshair = {
      x: clamp(this.coords.logicalToX(next), 0, layout?.plotWidth ?? 0),
      y,
    };
    this.render(state, RENDER_LAYER_GRID);
  }

  /** Paint the scheduled frame immediately. Useful for tests and forced frames. */
  flush(): void {
    this.scheduler.flush();
  }

  get theme(): AtlasTheme {
    return this.settings.theme;
  }

  setTheme(theme: AtlasTheme): void {
    if (this.settings.theme === theme) return;
    this.settings.theme = theme;
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_ALL);
    this.events.emit("theme:changed", { theme });
  }

  on<K extends keyof RendererEventMap>(
    event: K,
    handler: (payload: RendererEventMap[K]) => void,
  ): () => void {
    return this.events.on(event, handler);
  }

  destroy(): void {
    this.unmount();
    this.input.destroy();
    this.scheduler.cancel();
    for (const surface of this.layers) {
      this.backend.destroySurface(surface);
    }
    this.layers = [];
    this.events.clear();
  }

  private registerKeyboard(container: HTMLElement): void {
    if (container.tabIndex < 0) container.tabIndex = 0;
    this.host = container;
    this.keyboard.attach(container);
  }

  private registerInputs(): void {
    this.input.on("pointer:down", (event) => {
      if (this.drawingScene.editingTextId) {
        this.commitTextEditor();
        return;
      }
      this.host?.focus?.({ preventScroll: true });
      if (event.button === 0 && this.handleDrawingPointer("anchor", event.point)) return;
      const scale = this.scaleAt(event.point);
      if (scale) {
        this.startAxisDrag(scale.paneId, event.point.y);
        return;
      }
      const paneId = this.paneResizeAt(event.point);
      if (paneId) {
        this.startPaneDrag(paneId, event.point.y);
        return;
      }
      this.updateCrosshair(event.point);
    });
    this.input.on("pointer:move", (event) => {
      if (this.drawingScene.editingTextId) return;
      if (this.handleDrawingPointer("move", event.point)) {
        this.updateCrosshair(event.point);
        return;
      }
      if (this.axisDrag) {
        this.handleAxisDrag(event.point.y);
        return;
      }
      if (this.paneDrag) {
        this.handlePaneDrag(event.point.y);
        return;
      }
      this.updateCrosshair(event.point);
    });
    this.input.on("pointer:up", () => this.endGestures());
    this.input.on("pointer:cancel", (event) => {
      this.cancelDrawingPointer(event.point);
      this.endGestures();
    });
    this.input.on("pointer:leave", () => {
      this.clearDrawingPreview(this.crosshair);
      if (!this.axisDrag && !this.paneDrag) this.clearCrosshair();
    });
    this.input.on("pan", (event) => {
      if (this.drawingScene.editingTextId) return;
      if (this.drawingScene.activeTool !== "cursor") return;
      if (this.axisDrag || this.paneDrag) return;
      if (event.phase === "change") {
        this.pan(event.deltaX, event.deltaY, this.paneAt(event.point) ?? "main");
      }
    });
    this.input.on("fling", (event) => {
      if (this.drawingScene.editingTextId) return;
      if (this.drawingScene.activeTool !== "cursor") return;
      if (this.axisDrag || this.paneDrag) return;
      this.pan(
        clamp(event.velocityX * 120, -240, 240),
        clamp(event.velocityY * 120, -160, 160),
        this.paneAt(event.point) ?? "main",
      );
    });
    this.input.on("zoom", (event) => {
      if (this.drawingScene.editingTextId) return;
      if (event.source !== "wheel") return;
      this.zoom(event.factor, event.anchor.kind === "cursor" ? event.anchor.x : null);
    });
    this.input.on("pinch", (event) => {
      if (this.drawingScene.editingTextId) return;
      if (event.phase === "start") {
        this.pinchScale = 1;
        return;
      }
      if (event.phase === "end" || event.phase === "cancel") {
        this.pinchScale = 1;
        return;
      }
      const factor = event.scale / this.pinchScale;
      this.pinchScale = event.scale;
      if (factor > 0 && factor !== 1) this.pinch(factor, event.midpoint.x);
    });
  }

  private renderFrame(): void {
    const state = this.lastState;
    const layout = this.layout;
    const from = this.repaintFrom;
    this.repaintFrom = RENDER_LAYER_NONE;
    if (!state || !layout || from === RENDER_LAYER_NONE) return;

    const panes: NativePane[] = [
      {
        id: "main",
        kind: "price",
        bounds: { top: layout.main.top, height: layout.main.height },
        scale: this.scales.get("main") ?? { min: 0, max: 1 },
      },
    ];
    for (const studyPane of layout.studyPanes) {
      panes.push({
        id: studyPane.id,
        kind: "study",
        bounds: { top: studyPane.top, height: studyPane.height },
        scale: this.paneScale(studyPane.id) ?? {
          min: 0,
          max: 1,
        },
      });
    }
    const frame: NativeFrame = {
      state,
      layout,
      theme: this.settings.themeTokens,
      coords: this.coords,
      panes,
      indicators: [...this.indicators.values()],
      nativeData: this.nativeData,
      drawings: this.drawingScene,
      labels: this.settings.priceLabels,
      crosshair: this.crosshair,
    };
    for (const surface of this.layers) {
      if (!this.shouldRender(surface.id, from)) continue;
      this.backend.render(surface, frame, surface.id);
    }
    this.syncTextEditor();
  }

  private shouldRender(layer: RenderLayer, from: RenderLayer): boolean {
    return layer >= from;
  }

  private recomputeLayout(): void {
    const studyPanes = [...this.indicators.values()]
      .filter((indicator) => indicator.paneId !== "main")
      .map((indicator) => ({
        id: indicator.paneId,
        title: indicator.title,
        ...(this.settings.getPaneHeight(indicator.paneId) !== undefined
          ? { height: this.settings.getPaneHeight(indicator.paneId) }
          : {}),
      }));
    this.layout = computeChartLayout(this.size.width, this.size.height, studyPanes);
    this.syncCoordinateSize();
    if (this.lastState && this.viewportReady) {
      this.clampViewport(this.lastState);
      this.recalculateScales(this.lastState);
    }
  }

  private syncCoordinateSize(): void {
    const layout = this.layout;
    if (!layout) return;
    this.coords.setSize(
      layout.plotWidth,
      layout.plotBottom - layout.top,
      this.size.dpr,
    );
    this.coords.setViewport(this.viewport);
  }

  private syncViewport(state: ChartState): void {
    if (!this.layout) return;
    if (!this.viewportReady || state.revision !== this.lastRevision) {
      this.resetViewport(state);
      this.lastRevision = state.revision;
      return;
    }
    this.clampViewport(state);
    this.recalculateScales(state);
  }

  private resetScaleState(): void {
    this.scales.resetAll();
  }

  private resetViewport(state: ChartState, resetScales = false): void {
    const layout = this.layout;
    if (!layout) return;
    this.coords.setBars(state.bars.map((bar) => bar.t));
    this.coords.setSize(layout.plotWidth, layout.main.height, this.size.dpr);

    if (state.bars.length === 0) {
      this.viewport = defaultViewport();
      this.scales.set("main", { min: 0, max: 1 });
      if (resetScales) this.resetScaleState();
      this.viewportReady = true;
      this.coords.setViewport(this.viewport);
      return;
    }

    const range = state.visibleRange;
    const visible = range
      ? Math.max(1, Math.ceil(range.to) - Math.floor(range.from) + 1)
      : Math.min(DEFAULT_VISIBLE_BARS, state.bars.length);
    this.viewport = {
      barSpacing: clamp(layout.plotWidth / visible, 0.5, Math.max(0.5, layout.plotWidth / 2)),
      rightOffset: range
        ? state.bars.length - 1 - range.to
        : Math.min(RIGHT_MARGIN_BARS, Math.max(0, state.bars.length - 1)),
      leftOffset: this.viewport.leftOffset,
    };
    if (resetScales) this.resetScaleState();
    this.viewportReady = true;
    this.clampViewport(state);
    this.recalculateScales(state);
  }

  private clampViewport(state: ChartState): void {
    this.viewport.barSpacing = clampBarSpacing(this.viewport.barSpacing);
    const maxSpacing = this.layout ? Math.max(0.5, this.layout.plotWidth / 2) : 1000;
    this.viewport.barSpacing = Math.min(this.viewport.barSpacing, maxSpacing);
    const count = Math.max(1, state.bars.length);
    const visibleBars = this.coords.width / Math.max(0.5, this.viewport.barSpacing);
    const minRightOffset = visibleBars - this.viewport.leftOffset - (count - 1);
    this.viewport.rightOffset = clamp(
      this.viewport.rightOffset,
      Math.min(minRightOffset, count + 500),
      count + 500,
    );
    this.coords.setViewport(this.viewport);
  }

  private drawingProjection(paneId: string, state: ChartState): DrawingProjection | null {
    const bounds = this.paneBounds(paneId);
    const scale = this.paneScale(paneId);
    if (!bounds || !scale) return null;
    return {
      paneId,
      pane: {
        left: 0,
        top: bounds.top,
        right: this.layout?.plotWidth ?? 0,
        bottom: bounds.top + bounds.height,
      },
      timeToX: (time) => this.coords.timeToX(time),
      priceToY: (price) => this.coords.priceToY(price, scale, bounds),
      bars: state.bars,
    };
  }

  private paneBounds(paneId: string): PaneBounds | null {
    const layout = this.layout;
    if (!layout) return null;
    if (paneId === "main") {
      return { top: layout.main.top, height: layout.main.height };
    }
    const pane = layout.studyPanes.find((item) => item.id === paneId);
    return pane ? { top: pane.top, height: pane.height } : null;
  }

  private paneScale(paneId: string): PriceScale | null {
    return this.scales.get(paneId);
  }

  private scaleContext(state: ChartState): {
    bars: ChartState["bars"];
    indicators: NativeIndicatorScene[];
    from: number;
    to: number;
  } {
    const range = this.coords.visibleLogicalRange();
    return {
      bars: state.bars,
      indicators: [...this.indicators.values()],
      from: Math.max(0, Math.floor(range.from)),
      to: Math.min(state.bars.length - 1, Math.ceil(range.to)),
    };
  }

  private recalculateScales(state: ChartState): void {
    this.scales.recalculate(this.scaleContext(state));
  }

  private paneResizeAt(point: { x: number; y: number }): string | null {
    const layout = this.layout;
    if (!layout || point.x > layout.plotRight) return null;
    for (const pane of layout.studyPanes) {
      if (Math.abs(point.y - (pane.top - 4)) <= 5) return pane.id;
    }
    return null;
  }

  private startAxisDrag(paneId: string, y: number): void {
    const scale = this.paneScale(paneId);
    const bounds = this.paneBounds(paneId);
    if (!scale || !bounds) return;
    this.axisDrag = {
      paneId,
      startY: y,
      min: scale.min,
      max: scale.max,
      height: bounds.height,
    };
    if (this.host) this.host.style.cursor = "ns-resize";
  }

  private handleAxisDrag(y: number): void {
    const drag = this.axisDrag;
    const state = this.lastState;
    if (!drag || !state) return;
    const span = drag.max - drag.min;
    const delta = ((y - drag.startY) / Math.max(1, drag.height)) * span;
    this.scales.setRange(drag.paneId, drag.min - delta, drag.max - delta);
    this.render(state, RENDER_LAYER_GRID);
  }

  private endAxisDrag(): void {
    if (!this.axisDrag) return;
    this.axisDrag = null;
    if (this.host) this.host.style.cursor = "";
  }

  private startPaneDrag(paneId: string, y: number): void {
    const bounds = this.paneBounds(paneId);
    if (!bounds) return;
    this.paneDrag = { paneId, startY: y, height: bounds.height };
    if (this.host) this.host.style.cursor = "row-resize";
  }

  private handlePaneDrag(y: number): void {
    const drag = this.paneDrag;
    const state = this.lastState;
    const layout = this.layout;
    if (!drag || !state || !layout) return;
    const max = Math.max(36, layout.plotBottom - layout.top - 90);
    const next = clamp(drag.height - (y - drag.startY), 36, max);
    this.settings.setPaneHeight(drag.paneId, next);
    this.recomputeLayout();
    this.render(state, RENDER_LAYER_GRID);
  }

  private endPaneDrag(): void {
    if (!this.paneDrag) return;
    this.paneDrag = null;
    if (this.host) this.host.style.cursor = "";
  }

  private endGestures(): void {
    this.endAxisDrag();
    this.endPaneDrag();
  }

  private updateCrosshair(point: InputPoint): void {
    const layout = this.layout;
    if (!layout) return;
    const inside =
      point.x >= 0 &&
      point.x <= layout.plotWidth &&
      point.y >= layout.top &&
      point.y <= layout.plotBottom;
    const next = inside ? { x: point.x, y: point.y } : null;
    if (next === null && this.crosshair === null) return;
    if (
      next &&
      this.crosshair &&
      next.x === this.crosshair.x &&
      next.y === this.crosshair.y
    ) {
      return;
    }
    this.crosshair = next;
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_OVERLAY);
  }

  private clearCrosshair(): void {
    if (!this.crosshair) return;
    this.crosshair = null;
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_OVERLAY);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseHexColor(value: string): { r: number; g: number; b: number } | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match?.[1]) return null;
  const hex = match[1].length === 3
    ? match[1].split("").map((part) => part + part).join("")
    : match[1];
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function blendedColor(fill: string, background: string, alpha: number): string {
  const fg = parseHexColor(fill);
  const bg = parseHexColor(background);
  if (!fg) return background;
  const amount = Math.max(0, Math.min(1, alpha));
  if (!bg) return fill;
  return `rgb(${Math.round(fg.r * amount + bg.r * (1 - amount))}, ${Math.round(
    fg.g * amount + bg.g * (1 - amount),
  )}, ${Math.round(fg.b * amount + bg.b * (1 - amount))})`;
}

function withAlpha(color: string, alpha: number): string {
  const rgb = parseHexColor(color);
  if (!rgb) return color;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.max(0, Math.min(1, alpha))})`;
}
