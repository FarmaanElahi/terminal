import type { AtlasTheme } from "../core/types.js";
import type { LineStyle } from "../core/indicator/model/series.js";
import type {
  RendererPriceLabelOptions,
  RendererSettingsSnapshot,
} from "../core/ports/IChartRenderer.js";

export type {
  RendererPriceLabelOptions,
  RendererSettingsSnapshot,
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
  private readonly _paneHeights = new Map<string, number>();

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

  get paneHeights(): Readonly<Record<string, number>> {
    return Object.fromEntries(this._paneHeights);
  }

  getPaneHeight(paneId: string): number | undefined {
    return this._paneHeights.get(paneId);
  }

  setPaneHeight(paneId: string, height: number): void {
    if (paneId && Number.isFinite(height) && height > 0) {
      this._paneHeights.set(paneId, height);
    }
  }

  clearPaneHeight(paneId: string): void {
    this._paneHeights.delete(paneId);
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

  toJSON(): RendererSettingsSnapshot {
    return {
      version: 1,
      theme: this.theme,
      priceLabels: this.priceLabels,
      paneHeights: this.paneHeights,
    };
  }

  static fromJSON(value: unknown): RendererSettings {
    if (!value || typeof value !== "object") return new RendererSettings();
    const raw = value as {
      theme?: unknown;
      priceLabels?: Record<string, unknown>;
      paneHeights?: Record<string, unknown>;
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
    const settings = new RendererSettings();
    if (theme) settings.theme = theme;
    if (typeof priceLabels.lastPriceLineVisible === "boolean") {
      settings.lastPriceLineVisible = priceLabels.lastPriceLineVisible;
    }
    if (typeof priceLabels.lastPriceLabelVisible === "boolean") {
      settings.lastPriceLabelVisible = priceLabels.lastPriceLabelVisible;
    }
    if (typeof priceLabels.indicatorValuesVisible === "boolean") {
      settings.indicatorValuesVisible = priceLabels.indicatorValuesVisible;
    }
    if (priceLabels.lastPriceLineStyle) {
      settings.lastPriceLineStyle = priceLabels.lastPriceLineStyle;
    }
    if (priceLabels.lastPriceColor) settings.lastPriceColor = priceLabels.lastPriceColor;
    if (raw.paneHeights && typeof raw.paneHeights === "object") {
      for (const [paneId, height] of Object.entries(raw.paneHeights)) {
        if (typeof height === "number" && Number.isFinite(height) && height > 0) {
          settings.setPaneHeight(paneId, height);
        }
      }
    }
    return settings;
  }
}

function isLineStyle(value: unknown): value is LineStyle {
  return typeof value === "string" && (LINE_STYLES as readonly string[]).includes(value);
}
