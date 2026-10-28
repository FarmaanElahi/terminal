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
  theme: AtlasTheme = "dark";
  priceLabels: RendererPriceLabelOptions = { ...DEFAULT_PRICE_LABELS };

  constructor(initial: RendererSettingsPatch = {}) {
    this.update(initial);
  }

  update(patch: RendererSettingsPatch): this {
    if (patch.theme === "dark" || patch.theme === "light") {
      this.theme = patch.theme;
    }
    const labels = patch.priceLabels;
    if (labels) {
      if (typeof labels.lastPriceLineVisible === "boolean") {
        this.priceLabels.lastPriceLineVisible = labels.lastPriceLineVisible;
      }
      if (typeof labels.lastPriceLabelVisible === "boolean") {
        this.priceLabels.lastPriceLabelVisible = labels.lastPriceLabelVisible;
      }
      if (typeof labels.indicatorValuesVisible === "boolean") {
        this.priceLabels.indicatorValuesVisible = labels.indicatorValuesVisible;
      }
      if (isLineStyle(labels.lastPriceLineStyle)) {
        this.priceLabels.lastPriceLineStyle = labels.lastPriceLineStyle;
      }
      if ("lastPriceColor" in labels) {
        if (typeof labels.lastPriceColor === "string" && labels.lastPriceColor.length > 0) {
          this.priceLabels.lastPriceColor = labels.lastPriceColor;
        } else {
          delete this.priceLabels.lastPriceColor;
        }
      }
    }
    return this;
  }

  toJSON(): RendererSettingsSnapshot {
    return {
      version: 1,
      theme: this.theme,
      priceLabels: { ...this.priceLabels },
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
