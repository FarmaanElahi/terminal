import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NativeRenderer } from "../src/render/native/NativeRenderer.js";
import type { IRenderBackend, RenderSurface } from "../src/render/native/backend/IRenderBackend.js";
import type { RenderLayer, RendererLayout } from "../src/core/ports/IChartRenderer.js";
import type { RenderScene } from "../src/render/native/scene/SceneBuilder.js";
import type { AtlasTheme, Bar, RendererSize } from "../src/core/types.js";
import { asElement, clearFakeDom, installFakeDom } from "./helpers/fake-dom.js";

const BARS: readonly Bar[] = [
  { t: 1_700_000_000_000, o: 100, h: 102, l: 99, c: 101, v: 10 },
];

class FakeBackend implements IRenderBackend {
  readonly kind = "canvas2d" as const;
  readonly layers: RenderLayer[] = [];
  readonly destroyed: RenderSurface[] = [];

  createSurface(id: string, container: HTMLElement, size: RendererSize): RenderSurface {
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

  render(
    _surface: RenderSurface,
    _scene: RenderScene,
    _layout: RendererLayout,
    _theme: AtlasTheme,
    layer: RenderLayer,
  ): void {
    this.layers.push(layer);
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
  it("paints only the invalidated layer", () => {
    const backend = new FakeBackend();
    const renderer = new NativeRenderer(backend);
    const container = asElement(dom.document.createElement("div"));
    renderer.mount(container);

    renderer.render({ bars: BARS, visibleRange: null, revision: 1 }, { overlay: true });
    renderer.flush();
    expect(backend.layers).toEqual(["overlay"]);

    renderer.render({ bars: BARS, visibleRange: null, revision: 2 }, { grid: true, data: true });
    renderer.flush();
    expect(backend.layers).toEqual(["overlay", "grid", "data"]);

    renderer.destroy();
  });
});
