import type { IChartRenderer, RendererCapabilities } from "../ports/IChartRenderer.js";
import type { AtlasTheme } from "../types.js";

/**
 * A thin facade over the active renderer. It triggers renderer/UI operations
 * directly; it does not hold engine state and it does not manage events.
 */
export class RendererController {
  constructor(private readonly renderer: IChartRenderer) {}

  get name(): string {
    return this.renderer.name;
  }

  get capabilities(): RendererCapabilities {
    return this.renderer.capabilities;
  }

  get theme(): AtlasTheme {
    return this.renderer.theme;
  }

  setTheme(theme: AtlasTheme): this {
    this.renderer.setTheme(theme);
    return this;
  }
}
