/** User-facing chart settings and resolved theme overrides. Pure; no DOM. */

import type { ChartTheme } from "./types.js";

export type GridStyle = "solid" | "dashed" | "dotted";

export interface ChartAppearanceSettings {
  background: string | null;
  paneBackground: string | null;
  axisBackground: string | null;
  gridColor: string | null;
  gridVisible: boolean;
  gridStyle: GridStyle;
  axisTextColor: string | null;
  axisLineColor: string | null;
  candleUp: string | null;
  candleDown: string | null;
  wickUp: string | null;
  wickDown: string | null;
  volumeUp: string | null;
  volumeDown: string | null;
  volumeOpacity: number;
  crosshairColor: string | null;
  crosshairStyle: GridStyle;
  lastPriceVisible: boolean;
  lastPriceColor: string | null;
  watermarkVisible: boolean;
}

export interface ChartInteractionSettings {
  wheelMode: "zoom" | "pan";
  momentum: boolean;
}

export interface ChartSettingsPatch {
  appearance?: Partial<ChartAppearanceSettings>;
  interaction?: Partial<ChartInteractionSettings>;
}

export interface ChartSettings {
  appearance: ChartAppearanceSettings;
  interaction: ChartInteractionSettings;
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  appearance: {
    background: null,
    paneBackground: null,
    axisBackground: null,
    gridColor: null,
    gridVisible: true,
    gridStyle: "solid",
    axisTextColor: null,
    axisLineColor: null,
    candleUp: null,
    candleDown: null,
    wickUp: null,
    wickDown: null,
    volumeUp: null,
    volumeDown: null,
    volumeOpacity: 1,
    crosshairColor: null,
    crosshairStyle: "dashed",
    lastPriceVisible: true,
    lastPriceColor: null,
    watermarkVisible: true,
  },
  interaction: {
    wheelMode: "zoom",
    momentum: true,
  },
};

export function mergeChartSettings(base: ChartSettings, patch: ChartSettingsPatch): ChartSettings {
  return {
    appearance: { ...base.appearance, ...(patch.appearance ?? {}) },
    interaction: { ...base.interaction, ...(patch.interaction ?? {}) },
  };
}

function colorOr<T extends string>(override: string | null, fallback: T): string {
  return override && override.length ? override : fallback;
}

export function resolveChartTheme(base: ChartTheme, settings: ChartSettings): ChartTheme {
  const appearance = settings.appearance;
  return {
    ...base,
    bg: colorOr(appearance.background, base.bg),
    pane: colorOr(appearance.paneBackground, base.pane),
    axis: colorOr(appearance.axisBackground, base.axis),
    grid: appearance.gridVisible ? colorOr(appearance.gridColor, base.grid) : "rgba(0,0,0,0)",
    separator: colorOr(appearance.axisLineColor, base.separator),
    muted: colorOr(appearance.axisTextColor, base.muted),
    candleUp: colorOr(appearance.candleUp, base.up),
    candleDown: colorOr(appearance.candleDown, base.down),
    wickUp: colorOr(appearance.wickUp, base.up),
    wickDown: colorOr(appearance.wickDown, base.down),
    volumeUp: colorOr(appearance.volumeUp, base.upSoft),
    volumeDown: colorOr(appearance.volumeDown, base.downSoft),
    volumeOpacity: appearance.volumeOpacity,
    crosshair: colorOr(appearance.crosshairColor, base.crosshair),
    lastPriceVisible: appearance.lastPriceVisible,
    lastPriceColor: appearance.lastPriceColor ?? undefined,
    watermarkVisible: appearance.watermarkVisible,
    gridVisible: appearance.gridVisible,
    gridStyle: appearance.gridStyle,
    crosshairStyle: appearance.crosshairStyle,
  };
}
