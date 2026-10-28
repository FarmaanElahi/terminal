/**
 * Shared colour semantics for levelled drawing tools.
 *
 * Fibonacci tools use `levelColor(ratio)` so the same ratio reads the same way
 * across retracement, extension, fan, and time tools. Sequence-only tools use
 * `cycleColor(index)` to guarantee adjacent contrast.
 */

export const BULLISH = "#089981";
export const BEARISH = "#f23645";
export const NEUTRAL = "#787b86";
export const WARNING = "#ff9800";
export const INFO = "#2962ff";

export const LEVEL_ANCHOR = NEUTRAL;
export const LEVEL_RED = BEARISH;
export const LEVEL_ORANGE = WARNING;
export const LEVEL_GREEN = "#4caf50";
export const LEVEL_TEAL = BULLISH;
export const LEVEL_AMBER = "#ffb74d";
export const LEVEL_BLUE = INFO;
export const LEVEL_PURPLE = "#9c27b0";
export const LEVEL_AQUA = "#26a69a";
export const LEVEL_VIOLET = "#ab47bc";
export const LEVEL_PINK = "#e91e63";
export const LEVEL_CORAL = "#ef5350";
export const LEVEL_CYAN = "#38c0fd";

const RATIO_COLORS: Readonly<Record<string, string>> = {
  "-1": LEVEL_AQUA,
  "-0.618": LEVEL_BLUE,
  "-0.272": LEVEL_CYAN,
  "-0.27": LEVEL_CYAN,
  "0": LEVEL_ANCHOR,
  "0.125": LEVEL_RED,
  "0.236": LEVEL_RED,
  "0.25": LEVEL_RED,
  "0.382": LEVEL_ORANGE,
  "0.5": LEVEL_GREEN,
  "0.618": LEVEL_TEAL,
  "0.705": LEVEL_AMBER,
  "0.75": LEVEL_BLUE,
  "0.786": LEVEL_BLUE,
  "0.886": LEVEL_PURPLE,
  "1": LEVEL_ANCHOR,
  "1.272": LEVEL_BLUE,
  "1.414": LEVEL_AQUA,
  "1.618": LEVEL_RED,
  "2": LEVEL_ANCHOR,
  "2.272": LEVEL_VIOLET,
  "2.414": LEVEL_PINK,
  "2.618": LEVEL_ORANGE,
  "3": LEVEL_ANCHOR,
  "3.272": LEVEL_CORAL,
  "3.618": LEVEL_PURPLE,
  "4.236": LEVEL_GREEN,
  "4.618": LEVEL_PINK,
};

const CYCLE = [
  INFO,
  BULLISH,
  WARNING,
  BEARISH,
  LEVEL_PURPLE,
  LEVEL_AQUA,
  LEVEL_PINK,
  LEVEL_AMBER,
  LEVEL_VIOLET,
  LEVEL_CYAN,
] as const;

export function cycleColor(index: number): string {
  return CYCLE[((index % CYCLE.length) + CYCLE.length) % CYCLE.length] ?? INFO;
}

export function levelColor(ratio: number, index = 0): string {
  const key = Number.isInteger(ratio) ? String(ratio) : String(Number(ratio.toFixed(6)));
  return RATIO_COLORS[key] ?? cycleColor(index);
}
