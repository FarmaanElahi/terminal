import type { AtlasTheme } from "../core/types.js";
import type { LineStyle } from "../core/indicator/model/series.js";
import type {
  RendererPriceLabelOptions,
  RendererSettingsSnapshot,
  RendererThemeSettings,
  RendererThemeTokens,
} from "../core/ports/IChartRenderer.js";

export type {
  RendererPriceLabelOptions,
  RendererSettingsSnapshot,
  RendererThemeSettings,
  RendererThemeTokens,
};

const LINE_STYLES: readonly LineStyle[] = ["solid", "dashed", "dotted"];

const DEFAULT_THEME_TOKENS: Record<AtlasTheme, RendererThemeTokens> = {
  dark: {
    background: "#0C1116",
    axis: "#0A0F14",
    grid: "#1A242C",
    text: "#DCE4E8",
    muted: "#7F909B",
    font: "11px ui-sans-serif, system-ui, -apple-system, sans-serif",
    up: "#52C7A4",
    down: "#E27474",
    crosshair: "#8FA1AC",
    chip: "#26323B",
    chipText: "#E9EFF2",
  },
  light: {
    background: "#FFFFFF",
    axis: "#F4F0E8",
    grid: "#E4E0D6",
    text: "#1F2933",
    muted: "#68737D",
    font: "11px ui-sans-serif, system-ui, -apple-system, sans-serif",
    up: "#1F8A70",
    down: "#C0504D",
    crosshair: "#5D6C74",
    chip: "#E6DFD2",
    chipText: "#20272C",
  },
};

/**
 * One serializable home for renderer settings. Keep behavior in the renderer;
 * this class only validates, stores, and round-trips user configuration.
 */
export class RendererSettings {
  private _theme: AtlasTheme = "dark";
  private _themeTokens: RendererThemeTokens = { ...DEFAULT_THEME_TOKENS.dark };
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
    if (value !== "dark" && value !== "light") return;
    this._theme = value;
    this._themeTokens = { ...DEFAULT_THEME_TOKENS[value] };
  }

  get themeTokens(): RendererThemeTokens {
    return { ...this._themeTokens };
  }

  get background(): string {
    return this._themeTokens.background;
  }

  set background(value: string) {
    this.setToken("background", value);
  }

  get axis(): string {
    return this._themeTokens.axis;
  }

  set axis(value: string) {
    this.setToken("axis", value);
  }

  get grid(): string {
    return this._themeTokens.grid;
  }

  set grid(value: string) {
    this.setToken("grid", value);
  }

  get text(): string {
    return this._themeTokens.text;
  }

  set text(value: string) {
    this.setToken("text", value);
  }

  get muted(): string {
    return this._themeTokens.muted;
  }

  set muted(value: string) {
    this.setToken("muted", value);
  }

  get font(): string {
    return this._themeTokens.font;
  }

  set font(value: string) {
    this.setToken("font", value);
  }

  get up(): string {
    return this._themeTokens.up;
  }

  set up(value: string) {
    this.setToken("up", value);
  }

  get down(): string {
    return this._themeTokens.down;
  }

  set down(value: string) {
    this.setToken("down", value);
  }

  get crosshair(): string {
    return this._themeTokens.crosshair;
  }

  set crosshair(value: string) {
    this.setToken("crosshair", value);
  }

  get chip(): string {
    return this._themeTokens.chip;
  }

  set chip(value: string) {
    this.setToken("chip", value);
  }

  get chipText(): string {
    return this._themeTokens.chipText;
  }

  set chipText(value: string) {
    this.setToken("chipText", value);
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
      theme: {
        mode: this.theme,
        ...this.themeTokens,
      },
      priceLabels: this.priceLabels,
      paneHeights: this.paneHeights,
    };
  }

  static fromJSON(value: unknown): RendererSettings {
    if (!value || typeof value !== "object") return new RendererSettings();
    const raw = value as {
      theme?: unknown;
      themeTokens?: Record<string, unknown>;
      priceLabels?: Record<string, unknown>;
      paneHeights?: Record<string, unknown>;
    };
    const settings = new RendererSettings();
    const rawTheme = raw.theme && typeof raw.theme === "object"
      ? raw.theme as Record<string, unknown>
      : null;
    const mode = rawTheme?.mode ?? raw.theme;
    if (mode === "light" || mode === "dark") settings.theme = mode;
    const tokenSource = rawTheme ?? raw.themeTokens;
    if (tokenSource) {
      for (const key of TOKEN_KEYS) {
        const token = tokenSource[key];
        if (typeof token === "string" && token.length > 0) {
          settings.setToken(key, token);
        }
      }
    }

    const labels = raw.priceLabels;
    if (labels) {
      if (typeof labels.lastPriceLineVisible === "boolean") {
        settings.lastPriceLineVisible = labels.lastPriceLineVisible;
      }
      if (typeof labels.lastPriceLabelVisible === "boolean") {
        settings.lastPriceLabelVisible = labels.lastPriceLabelVisible;
      }
      if (typeof labels.indicatorValuesVisible === "boolean") {
        settings.indicatorValuesVisible = labels.indicatorValuesVisible;
      }
      if (isLineStyle(labels.lastPriceLineStyle)) {
        settings.lastPriceLineStyle = labels.lastPriceLineStyle;
      }
      if (typeof labels.lastPriceColor === "string" && labels.lastPriceColor.length > 0) {
        settings.lastPriceColor = labels.lastPriceColor;
      }
    }

    if (raw.paneHeights && typeof raw.paneHeights === "object") {
      for (const [paneId, height] of Object.entries(raw.paneHeights)) {
        if (typeof height === "number" && Number.isFinite(height) && height > 0) {
          settings.setPaneHeight(paneId, height);
        }
      }
    }
    return settings;
  }

  private setToken(key: TokenKey, value: string): void {
    if (value.length > 0) this._themeTokens[key] = value;
  }
}

const TOKEN_KEYS = [
  "background",
  "axis",
  "grid",
  "text",
  "muted",
  "font",
  "up",
  "down",
  "crosshair",
  "chip",
  "chipText",
] as const;

type TokenKey = (typeof TOKEN_KEYS)[number];

function isLineStyle(value: unknown): value is LineStyle {
  return typeof value === "string" && (LINE_STYLES as readonly string[]).includes(value);
}
