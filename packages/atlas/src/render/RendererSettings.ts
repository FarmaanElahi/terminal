import type { AtlasTheme } from "../core/types.js";
import type { LineStyle } from "../core/indicator/model/series.js";
import type {
  RendererPriceLabelOptions,
  RendererSettingsPatch,
  RendererSettingsSnapshot,
} from "../core/ports/IChartRenderer.js";

export type {
  RendererPriceLabelOptions,
  RendererSettingsPatch,
  RendererSettingsSnapshot,
};

const DEFAULT_PRICE_LABELS: RendererPriceLabelOptions = {
  lastPriceLineVisible: true,
  lastPriceLabelVisible: true,
  lastPriceLineStyle: "dotted",
  indicatorValuesVisible: true,
};

const LINE_STYLES: readonly LineStyle[] = ["solid", "dashed", "dotted"];

/**
 * One serializable home for renderer settings. Keep behavior in the renderer;
 * this class only validates, stores, and round-trips user configuration.
 */
export class RendererSettings {
  private _theme: AtlasTheme = "dark";
  private _lastPriceLineVisible = true;
  private _lastPriceLabelVisible = true;
  private _lastPriceColor: string | undefined;
  private _lastPriceLineStyle: LineStyle = "dotted";
  private _indicatorValuesVisible = true;

  constructor(initial: RendererSettingsPatch = {}) {
    this.update(initial);
  }

  get theme(): AtlasTheme {
    return this._theme;
  }

  set theme(value: AtlasTheme) {
    if (value === "dark" || value === "light") this._theme = value;
  }

  get lastPriceLineVisible(): boolean {
    return this._lastPriceLineVisible;
  }

  set lastPriceLineVisible(value: boolean) {
    this._lastPriceLineVisible = value;
  }

  get lastPriceLabelVisible(): boolean {
    return this._lastPriceLabelVisible;
  }

  set lastPriceLabelVisible(value: boolean) {
    this._lastPriceLabelVisible = value;
  }

  get lastPriceColor(): string | undefined {
    return this._lastPriceColor;
  }

  set lastPriceColor(value: string | undefined) {
    this._lastPriceColor = value && value.length > 0 ? value : undefined;
  }

  get lastPriceLineStyle(): LineStyle {
    return this._lastPriceLineStyle;
  }

  set lastPriceLineStyle(value: LineStyle) {
    if (isLineStyle(value)) this._lastPriceLineStyle = value;
  }

  get indicatorValuesVisible(): boolean {
    return this._indicatorValuesVisible;
  }

  set indicatorValuesVisible(value: boolean) {
    this._indicatorValuesVisible = value;
  }

  /** Read-only aggregate for frame construction and display. */
  get priceLabels(): RendererPriceLabelOptions {
    return {
      lastPriceLineVisible: this._lastPriceLineVisible,
      lastPriceLabelVisible: this._lastPriceLabelVisible,
      ...(this._lastPriceColor !== undefined ? { lastPriceColor: this._lastPriceColor } : {}),
      lastPriceLineStyle: this._lastPriceLineStyle,
      indicatorValuesVisible: this._indicatorValuesVisible,
    };
  }

  update(patch: RendererSettingsPatch): this {
    if (patch.theme === "dark" || patch.theme === "light") {
      this.theme = patch.theme;
    }
    const labels = patch.priceLabels;
    if (labels) {
      if (typeof labels.lastPriceLineVisible === "boolean") {
        this.lastPriceLineVisible = labels.lastPriceLineVisible;
      }
      if (typeof labels.lastPriceLabelVisible === "boolean") {
        this.lastPriceLabelVisible = labels.lastPriceLabelVisible;
      }
      if (typeof labels.indicatorValuesVisible === "boolean") {
        this.indicatorValuesVisible = labels.indicatorValuesVisible;
      }
      if (isLineStyle(labels.lastPriceLineStyle)) {
        this.lastPriceLineStyle = labels.lastPriceLineStyle;
      }
      if ("lastPriceColor" in labels) {
        this.lastPriceColor = labels.lastPriceColor;
      }
    }
    return this;
  }

  toJSON(): RendererSettingsSnapshot {
    return {
      version: 1,
      theme: this.theme,
      priceLabels: this.priceLabels,
    };
  }

  static fromJSON(value: unknown): RendererSettings {
    if (!value || typeof value !== "object") return new RendererSettings();
    const raw = value as {
      theme?: unknown;
      priceLabels?: Record<string, unknown>;
    };
    const theme = raw.theme === "light" ? "light" : raw.theme === "dark" ? "dark" : undefined;
    const labels = raw.priceLabels;
    const priceLabels: Partial<RendererPriceLabelOptions> = {};
    if (labels) {
      if (typeof labels.lastPriceLineVisible === "boolean") {
        priceLabels.lastPriceLineVisible = labels.lastPriceLineVisible;
      }
      if (typeof labels.lastPriceLabelVisible === "boolean") {
        priceLabels.lastPriceLabelVisible = labels.lastPriceLabelVisible;
      }
      if (typeof labels.indicatorValuesVisible === "boolean") {
        priceLabels.indicatorValuesVisible = labels.indicatorValuesVisible;
      }
      if (isLineStyle(labels.lastPriceLineStyle)) {
        priceLabels.lastPriceLineStyle = labels.lastPriceLineStyle;
      }
      if (typeof labels.lastPriceColor === "string" && labels.lastPriceColor.length > 0) {
        priceLabels.lastPriceColor = labels.lastPriceColor;
      }
    }
    return new RendererSettings({
      ...(theme ? { theme } : {}),
      priceLabels,
    });
  }
}

function isLineStyle(value: unknown): value is LineStyle {
  return typeof value === "string" && (LINE_STYLES as readonly string[]).includes(value);
}
