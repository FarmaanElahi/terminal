import type {
  IChartRenderer,
  RendererCapabilities,
  RendererPriceLabelOptions,
  RendererScaleMode,
  RendererSettingsPatch,
  RendererSettingsSnapshot,
} from "../ports/IChartRenderer.js";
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

  setScaleMode(paneId: string, mode: RendererScaleMode): this {
    this.renderer.setScaleMode?.(paneId, mode);
    return this;
  }

  getScaleMode(paneId: string): RendererScaleMode | null {
    return this.renderer.getScaleMode?.(paneId) ?? null;
  }

  setScaleRange(paneId: string, min: number, max: number): this {
    this.renderer.setScaleRange?.(paneId, min, max);
    return this;
  }

  resetScale(paneId: string): this {
    this.renderer.resetScale?.(paneId);
    return this;
  }

  setPriceLabelOptions(options: Partial<RendererPriceLabelOptions>): this {
    this.renderer.setPriceLabelOptions?.(options);
    return this;
  }

  getPriceLabelOptions(): RendererPriceLabelOptions | null {
    return this.renderer.getPriceLabelOptions?.() ?? null;
  }

  getSettings(): RendererSettingsSnapshot | null {
    return this.renderer.getSettings?.() ?? null;
  }

  setSettings(settings: RendererSettingsPatch): this {
    this.renderer.setSettings?.(settings);
    return this;
  }
}
