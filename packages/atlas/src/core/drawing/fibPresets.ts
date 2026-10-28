import type { FibLevel } from "./types.js";
import { levelColor } from "./levelPalette.js";

/** The complete retracement ladder. Unused entries stay present but disabled. */
export const MASTER_FIB_RATIOS = [
  0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 0.886, 1,
  1.272, 1.414, 1.618, 2, 2.272, 2.414, 2.618, 3,
  3.272, 3.618, 4.236, 4.618, -0.272, -0.618, -1,
] as const;

export type FibPresetKey = "classic" | "extension" | "ote";

export interface FibPreset {
  key: FibPresetKey;
  label: string;
  reverse: boolean;
  levels: FibLevel[];
}

function ladder(enabled: readonly number[], colors: Readonly<Record<string, string>> = {}): FibLevel[] {
  const active = new Set(enabled);
  return MASTER_FIB_RATIOS.map((ratio, index) => ({
    ratio,
    color: colors[String(ratio)] ?? levelColor(ratio, index),
    enabled: active.has(ratio),
  }));
}

export const FIB_PRESETS: readonly FibPreset[] = [
  {
    key: "classic",
    label: "Classic",
    reverse: false,
    levels: ladder([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]),
  },
  {
    key: "extension",
    label: "Extension",
    reverse: true,
    levels: ladder([0, 1, 1.272, 1.414, 1.618, 2, 2.618, 3.618, 4.236]),
  },
  {
    key: "ote",
    label: "OTE",
    reverse: false,
    levels: ladder(
      [0, 0.5, 0.618, 0.705, 0.786, 1, -0.272, -0.618],
      { "0.618": "#ffb74d", "0.786": "#ffb74d" },
    ),
  },
];

export function defaultFibLevels(preset: FibPresetKey = "classic"): FibLevel[] {
  const source = FIB_PRESETS.find((item) => item.key === preset) ?? FIB_PRESETS[0];
  return (source?.levels ?? []).map((level) => ({ ...level }));
}

/** Extension ladders use the same colour convention but a smaller target set. */
export function defaultExtensionLevels(trend = false): FibLevel[] {
  const ratios = trend
    ? [0, 0.382, 0.5, 0.618, 1, 1.618, 2.618]
    : [0, 0.382, 0.5, 0.618, 1, 1.272, 1.618, 2.618];
  return ratios.map((ratio, index) => ({
    ratio,
    color: levelColor(ratio, index),
    enabled: true,
  }));
}
