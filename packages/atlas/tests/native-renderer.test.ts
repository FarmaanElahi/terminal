import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  RENDER_LAYER_ALL,
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_GRID,
  RENDER_LAYER_NONE,
  RENDER_LAYER_OVERLAY,
} from "../src/core/ports/IChartRenderer.js";
import { NativeRenderer } from "../src/render/native/NativeRenderer.js";
import { EngineOrchestrator } from "../src/core/engine/EngineOrchestrator.js";
import { MultiProviderFeed } from "../src/data/feed/MultiProviderFeed.js";
import { PineEngine } from "../src/engines/pine/PineEngine.js";
import { PineSourceLibrary } from "../src/engines/pine/PineSourceLibrary.js";
import type { IRenderBackend, RenderSurface } from "../src/render/native/backend/IRenderBackend.js";
import type { RenderLayer } from "../src/core/ports/IChartRenderer.js";
import type { DrawingsPointerEvent } from "../src/core/ports/IDrawingsRendererPort.js";
import type { Bar, RendererSize } from "../src/core/types.js";
import type { NativeFrame } from "../src/render/native/painters/projection.js";
import { asElement, clearFakeDom, installFakeDom } from "./helpers/fake-dom.js";
import type { FakeElement } from "./helpers/fake-dom.js";

const BARS: readonly Bar[] = [
  { t: 1_700_000_000_000, o: 100, h: 102, l: 99, c: 101, v: 10 },
];

const MANY_BARS: readonly Bar[] = Array.from({ length: 240 }, (_, index) => {
  const close = 100 + Math.sin(index / 5) * 10;
  return {
    t: 1_700_000_000_000 + index * 60_000,
    o: close - 1,
    h: close + 2,
    l: close - 2,
    c: close,
    v: 10,
  };
});

class FakeBackend implements IRenderBackend {
  readonly kind = "canvas2d" as const;
  readonly layers: RenderLayer[] = [];
  readonly frames: NativeFrame[] = [];
  readonly destroyed: RenderSurface[] = [];

  createSurface(id: RenderLayer, container: HTMLElement, size: RendererSize): RenderSurface {
    const canvas = document.createElement("canvas");
    const surface = {
      id,
      canvas: canvas as unknown as HTMLCanvasElement,
      width: size.width,
      height: size.height,
      dpr: size.dpr,
    };
    container.appendChild(canvas);
    return surface;
  }

  resizeSurface(): void {}

  destroySurface(surface: RenderSurface): void {
    this.destroyed.push(surface);
  }

  render(_surface: RenderSurface, frame: NativeFrame, layer: RenderLayer): void {
    this.layers.push(layer);
    this.frames.push(frame);
  }
}

let dom: ReturnType<typeof installFakeDom>;

beforeEach(() => {
  dom = installFakeDom();
});

afterEach(() => {
  clearFakeDom();
});

describe("NativeRenderer", () => {
  it("repaints from the requested layer upward", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);

    renderer.render({ bars: BARS, visibleRange: null, revision: 1 }, RENDER_LAYER_OVERLAY);
    renderer.flush();
    expect(backend.layers).toEqual([RENDER_LAYER_OVERLAY]);

    renderer.render({ bars: BARS, visibleRange: null, revision: 2 }, RENDER_LAYER_OVERLAY);
    renderer.render({ bars: BARS, visibleRange: null, revision: 3 }, RENDER_LAYER_DATA);
    renderer.flush();
    expect(backend.layers.slice(1)).toEqual([
      RENDER_LAYER_DATA,
      RENDER_LAYER_DRAWINGS,
      RENDER_LAYER_OVERLAY,
    ]);

    renderer.render({ bars: BARS, visibleRange: null, revision: 4 }, RENDER_LAYER_GRID);
    renderer.flush();
    expect(backend.layers.slice(4)).toEqual([
      RENDER_LAYER_GRID,
      RENDER_LAYER_DATA,
      RENDER_LAYER_DRAWINGS,
      RENDER_LAYER_OVERLAY,
    ]);

    renderer.render({ bars: BARS, visibleRange: null, revision: 5 }, RENDER_LAYER_NONE);
    renderer.flush();
    expect(backend.layers).toHaveLength(8);

    renderer.render({ bars: BARS, visibleRange: null, revision: 6 }, RENDER_LAYER_ALL);
    renderer.flush();
    expect(backend.layers.slice(8)).toEqual([
      RENDER_LAYER_GRID,
      RENDER_LAYER_DATA,
      RENDER_LAYER_DRAWINGS,
      RENDER_LAYER_OVERLAY,
    ]);

    renderer.destroy();
  });

  it("draws the crosshair from pointer input", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();

    const overlay = (container as unknown as FakeElement).children.at(-1);
    overlay?.dispatch("pointermove", {
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      buttons: 0,
      clientX: 100,
      clientY: 100,
      timeStamp: 0,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      pressure: 0,
      tiltX: 0,
      tiltY: 0,
      preventDefault: () => undefined,
    });
    renderer.flush();

    expect(backend.frames.at(-1)?.crosshair).toEqual({ x: 100, y: 100 });
    renderer.destroy();
  });

  it("keeps a left margin before the first bar", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();

    (container as unknown as FakeElement).dispatch("keydown", {
      key: "Home",
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      preventDefault: () => undefined,
    });
    renderer.flush();
    const frame = backend.frames.at(-1);
    if (!frame) throw new Error("missing frame");
    const viewport = frame.coords.getViewport();
    expect(frame.coords.visibleLogicalRange().from).toBeGreaterThanOrEqual(
      -viewport.leftOffset - 0.01,
    );
    expect(frame.coords.logicalToX(0)).toBeCloseTo(
      viewport.leftOffset * viewport.barSpacing,
      5,
    );
    renderer.destroy();
  });

  it("handles keyboard navigation through the renderer", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();

    const preventDefault = vi.fn();
    (container as unknown as FakeElement).dispatch("keydown", {
      key: "ArrowLeft",
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      preventDefault,
    });
    renderer.flush();

    expect(preventDefault).toHaveBeenCalled();
    expect(backend.frames.at(-1)?.crosshair).not.toBeNull();
    renderer.destroy();
  });

  it("mounts engine indicators and layer data into the frame", async () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    const engine = new EngineOrchestrator(
      renderer,
      new MultiProviderFeed(),
      [],
      { data: MANY_BARS },
    );
    await engine.ready();

    engine.addNativeIndicator("sma", { inputs: { length: 20 } });
    engine.addNativeIndicator("volume");
    await Promise.resolve();
    renderer.flush();

    const frame = backend.frames.at(-1);
    expect(frame?.indicators.map((indicator) => indicator.id)).toContain("native-1");
    expect(frame?.indicators[0]?.output.series?.length).toBeGreaterThan(0);
    expect(frame?.nativeData.has("volume")).toBe(true);
    engine.destroy();
  });

  it("routes non-overlay indicators into study panes", async () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    const engine = new EngineOrchestrator(
      renderer,
      new MultiProviderFeed(),
      [],
      { data: MANY_BARS },
    );
    await engine.ready();

    engine.addNativeIndicator("rsi");
    await Promise.resolve();
    renderer.flush();

    const frame = backend.frames.at(-1);
    expect(frame?.panes).toHaveLength(2);
    expect(frame?.panes[1]?.kind).toBe("study");
    expect(frame?.indicators[0]?.paneId).toContain("study:");
    expect(Number.isFinite(frame?.panes[1]?.scale.min ?? Number.NaN)).toBe(true);

    const layout = renderer.getLayout();
    expect(layout.panes.map((pane) => pane.id)).toEqual(["main", "study:native-1"]);
    expect(layout.panes[1]?.studyIds).toEqual(["native-1"]);
    expect(layout.panes[1]?.scales[0]).toMatchObject({
      mode: "price",
      format: "number",
    });
    engine.destroy();
  });

  it("renders a PineTS script indicator through the same scene path", async () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    const library = new PineSourceLibrary().set("sma", `//@version=6
indicator("Pine SMA", overlay=true)
len = input.int(5, "Length")
plot(ta.sma(close, len), "SMA")
`);
    const pine = new PineEngine({ sourceResolver: library.resolve, streamIntervalMs: 16 });
    const engine = new EngineOrchestrator(
      renderer,
      new MultiProviderFeed(),
      [pine],
      { data: MANY_BARS },
    );
    await engine.ready();
    const emitted = new Promise<void>((resolve) => {
      engine.events.on("indicator:output", () => resolve());
    });
    await engine.addScriptIndicator(
      "pine",
      { engine: "pine", scriptId: "sma" },
      { inputs: { len: 5 } },
    );
    await emitted;
    renderer.flush();

    const frame = backend.frames.at(-1);
    expect(frame?.indicators[0]?.id).toBe("pine-1");
    expect(frame?.indicators[0]?.output.series?.length).toBe(1);
    engine.destroy();
  });

  it("puts a non-overlay PineTS script in a study pane", async () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    const library = new PineSourceLibrary().set("rsi", `//@version=6
indicator("Pine RSI", overlay=false)
plot(ta.rsi(close, 14), "RSI")
`);
    const pine = new PineEngine({ sourceResolver: library.resolve, streamIntervalMs: 16 });
    const engine = new EngineOrchestrator(
      renderer,
      new MultiProviderFeed(),
      [pine],
      { data: MANY_BARS },
    );
    await engine.ready();
    const emitted = new Promise<void>((resolve) => {
      engine.events.on("indicator:output", () => resolve());
    });
    await engine.addScriptIndicator("pine", { engine: "pine", scriptId: "rsi" });
    await emitted;
    renderer.flush();

    const frame = backend.frames.at(-1);
    expect(frame?.panes).toHaveLength(2);
    expect(frame?.panes[1]?.kind).toBe("study");
    expect(frame?.indicators[0]?.paneId).toContain("study:");
    engine.destroy();
  });

  it("applies scale mode controls to study panes", async () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    const engine = new EngineOrchestrator(
      renderer,
      new MultiProviderFeed(),
      [],
      { data: MANY_BARS },
    );
    await engine.ready();
    engine.addNativeIndicator("rsi");
    await Promise.resolve();
    renderer.flush();

    const paneId = backend.frames.at(-1)?.indicators[0]?.paneId;
    expect(paneId).toContain("study:");
    if (!paneId) throw new Error("missing study pane");
    renderer.setScaleMode(paneId, "percent");
    renderer.flush();
    expect(renderer.getScaleMode(paneId)).toBe("percent");
    expect(backend.frames.at(-1)?.panes[1]?.scale.mode).toBe("percent");
    engine.destroy();
  });

  it("autoscales own-pane indicator columns from their baseline", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    const points = MANY_BARS.map((bar, index) => ({
      time: bar.t,
      value: 100 + index,
    }));
    renderer.mountIndicator({
      id: "columns",
      title: "Columns",
      overlay: false,
      paneHint: "new",
      output: {
        series: [{
          id: "columns-series",
          title: "Columns",
          paneId: "study",
          kind: "columns",
          points,
          style: { color: "#2196f3", width: 1, lineStyle: "solid", base: 0 },
        }],
      },
    });
    renderer.flush();

    const frame = backend.frames.at(-1);
    expect(frame?.panes).toHaveLength(2);
    expect(frame?.panes[1]?.scale.min).toBeLessThanOrEqual(0);
    expect(frame?.panes[1]?.scale.max).toBeGreaterThanOrEqual(239);
    renderer.destroy();
  });

  it("drags the price axis and resizes a study pane", async () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    const engine = new EngineOrchestrator(
      renderer,
      new MultiProviderFeed(),
      [],
      { data: MANY_BARS },
    );
    await engine.ready();
    engine.addNativeIndicator("rsi");
    await Promise.resolve();
    renderer.flush();

    const overlay = (container as unknown as FakeElement).children.at(-1);
    const pointer = (pointerId: number, x: number, y: number, buttons: number) => ({
      pointerId,
      pointerType: "mouse",
      button: 0,
      buttons,
      clientX: x,
      clientY: y,
      timeStamp: 0,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      pressure: 0,
      tiltX: 0,
      tiltY: 0,
      preventDefault: () => undefined,
    });
    const layout = renderer.getLayout();
    const initialMin = backend.frames.at(-1)?.panes[0]?.scale.min ?? 0;
    overlay?.dispatch("pointerdown", pointer(1, layout.plotRight + 10, layout.main.top + 40, 1));
    overlay?.dispatch("pointermove", pointer(1, layout.plotRight + 10, layout.main.top + 70, 1));
    overlay?.dispatch("pointerup", pointer(1, layout.plotRight + 10, layout.main.top + 70, 0));
    renderer.flush();
    expect(backend.frames.at(-1)?.panes[0]?.scale.min).not.toBe(initialMin);

    const study = renderer.getLayout().studyPanes[0];
    if (!study) throw new Error("missing study pane");
    const beforeHeight = study.height;
    const dividerY = study.top - 4;
    overlay?.dispatch("pointerdown", pointer(2, 200, dividerY, 1));
    overlay?.dispatch("pointermove", pointer(2, 200, dividerY + 20, 1));
    overlay?.dispatch("pointerup", pointer(2, 200, dividerY + 20, 0));
    renderer.flush();
    expect(renderer.getLayout().studyPanes[0]?.height).not.toBe(beforeHeight);
    engine.destroy();
  });

  it("configures last-price and indicator value labels", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();

    expect(renderer.getSettings().priceLabels).toMatchObject({
      lastPriceLineVisible: true,
      lastPriceLabelVisible: true,
      lastPriceLineStyle: "dotted",
      indicatorValuesVisible: true,
    });
    const settings = renderer.getSettings();
    renderer.setSettings({
      ...settings,
      priceLabels: {
        ...settings.priceLabels,
        lastPriceLineVisible: false,
        lastPriceLabelVisible: false,
        lastPriceColor: "#123456",
        indicatorValuesVisible: false,
      },
    });
    renderer.flush();
    expect(backend.frames.at(-1)?.labels).toEqual({
      lastPriceLineVisible: false,
      lastPriceLabelVisible: false,
      lastPriceColor: "#123456",
      lastPriceLineStyle: "dotted",
      indicatorValuesVisible: false,
    });

    const light = renderer.getSettings();
    light.theme.mode = "light";
    renderer.setSettings(light);
    expect(renderer.theme).toBe("light");
    expect(renderer.getSettings().theme.mode).toBe("light");
    renderer.destroy();
  });

  it("reports pane, study, and hit-testing capabilities", () => {
    const renderer = new NativeRenderer(new FakeBackend());
    expect(renderer.capabilities).toMatchObject({
      panes: true,
      studies: true,
      hitTesting: true,
    });
    renderer.destroy();
  });

  it("supports price, percent, and log pane scale controls", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();

    renderer.setScaleMode("main", "percent");
    renderer.flush();
    expect(renderer.getScaleMode("main")).toBe("percent");
    expect(backend.frames.at(-1)?.panes[0]?.scale.mode).toBe("percent");
    expect(backend.frames.at(-1)?.panes[0]?.scale.base).toBeGreaterThan(0);
    expect(renderer.getLayout().panes[0]?.scales[0]).toMatchObject({
      mode: "percent",
      format: "percent",
    });

    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 2 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();
    expect(backend.frames.at(-1)?.panes[0]?.scale.mode).toBe("percent");

    renderer.setScaleRange("main", 90, 110);
    renderer.flush();
    expect(backend.frames.at(-1)?.panes[0]?.scale).toMatchObject({
      min: 90,
      max: 110,
      mode: "percent",
    });

    renderer.setScaleMode("main", "log");
    renderer.flush();
    expect(backend.frames.at(-1)?.panes[0]?.scale.log).toBe(true);

    renderer.resetScale("main");
    renderer.flush();
    expect(renderer.getScaleMode("main")).toBe("price");
    expect(backend.frames.at(-1)?.panes[0]?.scale.log).toBeUndefined();
    expect(backend.frames.at(-1)?.panes[0]?.scale.mode).toBeUndefined();
    renderer.destroy();
  });

  it("renders and hit-tests a drawing scene", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    const first = MANY_BARS[200];
    const second = MANY_BARS[220];
    if (!first || !second) throw new Error("missing bars");
    const drawing = {
      id: "trend-1",
      type: "trendline" as const,
      paneId: "main",
      anchors: [
        { time: first.t, price: first.c },
        { time: second.t, price: second.c },
      ],
      style: { color: "#ff0000", width: 2, lineStyle: "solid" as const },
      visible: true,
      locked: false,
      zOrder: 0,
    };
    renderer.drawings.setScene({
      drawings: [drawing],
      preview: null,
      selectedId: null,
      hoveredId: null,
      activeTool: "cursor",
      editingTextId: null,
    });
    renderer.flush();
    const frame = backend.frames.at(-1);
    if (!frame) throw new Error("missing frame");
    expect(frame.drawings.drawings).toHaveLength(1);
    const x1 = frame.coords.timeToX(first.t);
    const x2 = frame.coords.timeToX(second.t);
    const y1 = frame.coords.priceToY(first.c, frame.panes[0]!.scale, frame.panes[0]!.bounds);
    const y2 = frame.coords.priceToY(second.c, frame.panes[0]!.scale, frame.panes[0]!.bounds);
    expect(renderer.drawings.drawingAt({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 })).toBe("trend-1");
    renderer.destroy();
  });

  it("routes drawing anchors and live pointer previews to the core handler", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();
    renderer.drawings.setScene({
      drawings: [],
      preview: null,
      selectedId: null,
      hoveredId: null,
      activeTool: "trendline",
      editingTextId: null,
    });
    renderer.flush();

    const events: DrawingsPointerEvent[] = [];
    renderer.drawings.setPointerHandler((event) => events.push(event));
    const overlay = (container as unknown as FakeElement).children.at(-1);
    const layout = renderer.getLayout();
    const pointer = (x: number, y: number, buttons: number) => ({
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      buttons,
      clientX: x,
      clientY: y,
      timeStamp: 0,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      pressure: 0,
      tiltX: 0,
      tiltY: 0,
      preventDefault: () => undefined,
    });
    const x = layout.plotWidth / 2;
    const y = layout.main.top + layout.main.height / 2;
    overlay?.dispatch("pointerdown", pointer(x, y, 1));
    overlay?.dispatch("pointermove", pointer(x + 40, y + 20, 0));

    expect(events.map((event) => event.phase)).toEqual(["anchor", "move"]);
    expect(events[0]?.paneId).toBe("main");
    expect(events[0]?.anchor?.time).toBeTypeOf("number");
    expect(events[1]?.anchor?.time).not.toBe(events[0]?.anchor?.time);
    renderer.destroy();
  });

  it("selects and drags a drawing body", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();
    const first = MANY_BARS[200];
    const second = MANY_BARS[220];
    if (!first || !second) throw new Error("missing bars");
    renderer.drawings.setScene({
      drawings: [
        {
          id: "trend-1",
          type: "trendline",
          paneId: "main",
          anchors: [
            { time: first.t, price: first.c },
            { time: second.t, price: second.c },
          ],
          style: { color: "#2962ff", width: 2, lineStyle: "solid" },
          visible: true,
          locked: false,
          zOrder: 0,
        },
      ],
      preview: null,
      selectedId: null,
      hoveredId: null,
      activeTool: "cursor",
      editingTextId: null,
    });
    renderer.flush();

    const frame = backend.frames.at(-1);
    if (!frame) throw new Error("missing frame");
    const x1 = frame.coords.timeToX(first.t);
    const x2 = frame.coords.timeToX(second.t);
    const y1 = frame.coords.priceToY(first.c, frame.panes[0]!.scale, frame.panes[0]!.bounds);
    const y2 = frame.coords.priceToY(second.c, frame.panes[0]!.scale, frame.panes[0]!.bounds);
    const overlay = (container as unknown as FakeElement).children.at(-1);
    const pointer = (x: number, y: number, buttons: number) => ({
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      buttons,
      clientX: x,
      clientY: y,
      timeStamp: 0,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      pressure: 0,
      tiltX: 0,
      tiltY: 0,
      preventDefault: () => undefined,
    });
    const selections: Array<string | null> = [];
    const edits: Array<{ id: string; anchors: readonly { time: number; price: number }[] }> = [];
    renderer.drawings.setSelectionHandler((id) => selections.push(id));
    renderer.drawings.setEditHandler((event) => {
      if (event.patch.anchors) edits.push({ id: event.id, anchors: event.patch.anchors });
    });

    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    overlay?.dispatch("pointerdown", pointer(midX, midY, 1));
    overlay?.dispatch("pointermove", pointer(midX + 30, midY + 12, 1));
    overlay?.dispatch("pointerup", pointer(midX + 30, midY + 12, 0));
    expect(selections).toEqual(["trend-1"]);
    expect(edits.at(-1)?.id).toBe("trend-1");
    expect(edits.at(-1)?.anchors[0]?.time).not.toBe(first.t);
    expect(edits.at(-1)?.anchors[1]?.time).not.toBe(second.t);
    renderer.destroy();
  });

  it("opens an inline editor for a text drawing and commits on Enter", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();
    const first = MANY_BARS[200];
    if (!first) throw new Error("missing bar");
    renderer.drawings.setScene({
      drawings: [
        {
          id: "text-1",
          type: "text",
          paneId: "main",
          anchors: [{ time: first.t, price: first.c }],
          style: { color: "#2962ff", width: 2, lineStyle: "solid" },
          visible: true,
          locked: false,
          zOrder: 0,
        },
      ],
      preview: null,
      selectedId: "text-1",
      hoveredId: null,
      activeTool: "cursor",
      editingTextId: "text-1",
    });

    const events: Array<{ id: string; text: string; action: string }> = [];
    renderer.drawings.setTextEditHandler((event) => events.push(event));
    const editor = (container as unknown as FakeElement).children.find(
      (child) => child.tagName === "textarea",
    );
    if (!editor) throw new Error("missing text editor");
    (editor as unknown as { value: string }).value = "Edited inline";
    editor.dispatch("input", {});
    editor.dispatch("keydown", {
      key: "Enter",
      shiftKey: false,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(events).toEqual([
      { id: "text-1", text: "Edited inline", action: "change" },
      { id: "text-1", text: "Edited inline", action: "commit" },
    ]);
    renderer.destroy();
  });

  it("detaches keyboard input on unmount", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);
    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();
    const frames = backend.frames.length;

    renderer.unmount();
    (container as unknown as FakeElement).dispatch("keydown", {
      key: "ArrowLeft",
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      preventDefault: vi.fn(),
    });
    renderer.flush();

    expect(backend.frames.length).toBe(frames);
    renderer.destroy();
  });

  it("pans, zooms, and pinches the viewport", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);

    renderer.render(
      { bars: MANY_BARS, visibleRange: null, revision: 1 },
      RENDER_LAYER_GRID,
    );
    renderer.flush();

    const start = backend.frames.at(-1);
    expect(start?.coords.barCount).toBe(MANY_BARS.length);
    const startOffset = start?.coords.getViewport().rightOffset ?? 0;
    const startSpacing = start?.coords.getViewport().barSpacing ?? 0;
    const startPrice = start?.panes[0]?.scale.min ?? 0;

    renderer.pan(-60, 0);
    renderer.flush();
    expect(backend.frames.at(-1)?.coords.getViewport().rightOffset).toBeGreaterThan(
      startOffset,
    );

    renderer.pan(0, 20);
    renderer.flush();
    expect(backend.frames.at(-1)?.panes[0]?.scale.min).toBeGreaterThan(startPrice);

    renderer.zoom(1.5, 100);
    renderer.flush();
    expect(backend.frames.at(-1)?.coords.getViewport().barSpacing).toBeGreaterThan(
      startSpacing,
    );

    const beforePinch = backend.frames.at(-1)?.coords.getViewport().barSpacing ?? 0;
    renderer.pinch(1.2, 100);
    renderer.flush();
    expect(backend.frames.at(-1)?.coords.getViewport().barSpacing).toBeGreaterThan(
      beforePinch,
    );

    renderer.destroy();
  });
});
