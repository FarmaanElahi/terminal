import { createTerminalEmaCrossStudy } from "./terminal-ema-cross.js";
import { createTerminalSmartCandlesStudy } from "./terminal-smart-candles.js";
import { createTurnoverStudy } from "./turnover.js";
import type { CustomStudy, PineJSRuntime } from "./types.js";

export * from "./types.js";
export * from "./terminal-smart-candles.js";
export * from "./terminal-ema-cross.js";
export * from "./turnover.js";

/**
 * Returns the custom indicator studies for TradingView Charting Library
 * (Terminal Smart Candles, Terminal EMA Cross, and Turnover Cr).
 */
export function getCustomIndicators(PineJS?: PineJSRuntime): Promise<CustomStudy[]> {
  if (typeof self !== "undefined" && PineJS) {
    (self as any).PineJS = PineJS;
    (self as any).Std = PineJS.Std;
  }
  return Promise.resolve([
    createTerminalSmartCandlesStudy(PineJS),
    createTerminalEmaCrossStudy(PineJS),
    createTurnoverStudy(PineJS),
  ]);
}
