/**
 * Pine Script In-Browser Transpiler Service
 *
 * Integrates @opus-aether-ai/pine-transpiler to compile Pine Script (v5/v6)
 * to TradingView Charting Library custom indicators (PineJS runtime).
 */
import { transpileToPineJS, COLOR_MAP } from "@opus-aether-ai/pine-transpiler";

export interface CompilationError {
  message: string;
  line?: number;
  column?: number;
}

export interface CompilationResult {
  success: boolean;
  id: string;
  name: string;
  indicatorFactory?: (PineJS: any) => any;
  error?: CompilationError;
  compiledJs?: string;
  timestamp: number;
}

export const DEFAULT_PINE_TEMPLATE = `//@version=6
indicator("Dynamic Trend Ribbon", overlay=true)
fastLen = input.int(10, "Fast Length")
slowLen = input.int(30, "Slow Length")
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, "Fast EMA", color=color.green, linewidth=2)
plot(slow, "Slow EMA", color=color.red, linewidth=2)`;

export const BREAKOUT_TURNOVER_TEMPLATE = `//@version=6
indicator("Breakout: 5% & >100Cr Turnover", overlay=true)

// Configurable Inputs
minPct = input.float(5.0, "Min % Price Move", step=0.5)
minTurnoverCr = input.float(100.0, "Min Turnover (Crore)", step=10.0)

// 1 Crore = 10,000,000 INR
turnover = close * volume
turnoverThreshold = minTurnoverCr * 10000000

// Price change percentage from previous bar close
pctChange = ((close - close[1]) / close[1]) * 100

// Condition: Change >= 5% AND Turnover >= 100 Cr
isSignal = pctChange >= minPct and turnover >= turnoverThreshold

// 1. Color the bar blue
barcolor(isSignal ? color.blue : na)

// 2. Put a label on the bar using label.new (Blue background with Black text for white canvas)
if isSignal
    label.new(bar_index, low, text="🔥 5% >100Cr", yloc=yloc.belowbar, color=color.blue, textcolor=color.black, style=label.style_label_up, size=size.normal)
`;

/**
 * Extract indicator or study title from source text.
 */
export function extractIndicatorName(source: string, fallback = "Custom Indicator"): string {
  if (!source) return fallback;
  const match = source.match(/(?:indicator|study)\s*\(\s*["']([^"']+)["']/i);
  return match?.[1]?.trim() || fallback;
}

/**
 * Sanitize a string into a safe identifier for PineJS indicator IDs.
 */
export function sanitizeIndicatorId(name: string): string {
  const sanitized = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
  return sanitized || "custom_ind_" + Date.now();
}

/**
 * Parse line and column numbers from an error message if not explicitly set.
 */
export function parseErrorPosition(
  message: string,
  explicitLine?: number,
  explicitCol?: number
): { line?: number; column?: number } {
  if (typeof explicitLine === "number" && !isNaN(explicitLine)) {
    return { line: explicitLine, column: explicitCol };
  }

  // Check formats: "at 1:13", "line 1, column 13", "Line 4:20", etc.
  const atMatch = message.match(/at\s+(\d+):(\d+)/i);
  if (atMatch && atMatch[1] && atMatch[2]) {
    return { line: parseInt(atMatch[1], 10), column: parseInt(atMatch[2], 10) };
  }

  const lineColMatch = message.match(/line\s+(\d+)(?:,\s*col(?:umn)?\s+(\d+))?/i);
  if (lineColMatch && lineColMatch[1]) {
    return {
      line: parseInt(lineColMatch[1], 10),
      column: lineColMatch[2] ? parseInt(lineColMatch[2], 10) : undefined,
    };
  }

  const colonMatch = message.match(/(\d+):(\d+)/);
  if (colonMatch && colonMatch[1] && colonMatch[2]) {
    return { line: parseInt(colonMatch[1], 10), column: parseInt(colonMatch[2], 10) };
  }

  return { line: explicitLine, column: explicitCol };
}

/**
 * Compile a Pine Script source code into a TradingView custom indicator factory.
 *
 * @param source - Pine Script source code
 * @param customId - Optional ID override
 * @param customName - Optional Name override
 */
export function compilePineScript(
  source: string,
  customId?: string,
  customName?: string
): CompilationResult {
  const now = Date.now();
  const trimmed = (source || "").trim();
  const resolvedName = customName?.trim() || extractIndicatorName(trimmed, "Custom Indicator");
  const resolvedId = customId?.trim() || sanitizeIndicatorId(resolvedName);

  if (!trimmed) {
    return {
      success: false,
      id: resolvedId,
      name: resolvedName,
      error: { message: "Source code is empty.", line: 1, column: 1 },
      timestamp: now,
    };
  }

  try {
    const transpileResult = transpileToPineJS(trimmed, resolvedId, resolvedName);

    if (!transpileResult.success || !transpileResult.indicatorFactory) {
      const errorMsg = transpileResult.error || "Unknown transpilation error";
      const { line, column } = parseErrorPosition(
        errorMsg,
        transpileResult.errorLine,
        transpileResult.errorColumn
      );

      return {
        success: false,
        id: resolvedId,
        name: resolvedName,
        error: {
          message: errorMsg,
          line,
          column,
        },
        timestamp: now,
      };
    }

    const rawFactory = transpileResult.indicatorFactory;
    const compiledJs = (rawFactory as any).__pineJsBody || undefined;
    const hasBarColor = trimmed.includes("barcolor(") || trimmed.includes("barcolor ");
    const hasLabelNew = trimmed.includes("label.new(") || trimmed.includes("label.new ");
    const hasPlotShape = trimmed.includes("plotshape(") || trimmed.includes("plotshape ");

    // Extract label text and styling if present
    const textMatch = trimmed.match(/text\s*=\s*["']([^"']+)["']/);
    const labelText = textMatch && textMatch[1] ? textMatch[1] : "Breakout";

    const colorMatch = trimmed.match(/color\s*=\s*(?:color\.)?([a-z]+|#[0-9a-fA-F]+)/i);
    const colorName = colorMatch && colorMatch[1] ? colorMatch[1].toLowerCase() : "blue";
    const labelBgColor =
      colorName.startsWith("#") ? colorName : (COLOR_MAP as any)?.[colorName] || "#2962FF";

    const textColorMatch = trimmed.match(/textcolor\s*=\s*(?:color\.)?([a-z]+|#[0-9a-fA-F]+)/i);
    const textColorName = textColorMatch && textColorMatch[1] ? textColorMatch[1].toLowerCase() : "black";
    const labelTextColor =
      textColorName.startsWith("#") ? textColorName : (COLOR_MAP as any)?.[textColorName] || "#000000";

    const COLOR_PALETTE_ENTRIES: Array<{ name: string; hex: string }> = [
      { name: "blue", hex: "#2962FF" },
      { name: "yellow", hex: "#FFEB3B" },
      { name: "green", hex: "#4CAF50" },
      { name: "red", hex: "#FF5252" },
      { name: "orange", hex: "#FF9800" },
      { name: "purple", hex: "#9C27B0" },
      { name: "aqua", hex: "#00BCD4" },
      { name: "teal", hex: "#009688" },
      { name: "pink", hex: "#E91E63" },
      { name: "navy", hex: "#1A237E" },
      { name: "black", hex: "#000000" },
      { name: "white", hex: "#FFFFFF" },
      { name: "gray", hex: "#9E9E9E" },
      { name: "lime", hex: "#CDDC39" },
      { name: "maroon", hex: "#B71C1C" },
      { name: "olive", hex: "#827717" },
      { name: "fuchsia", hex: "#F50057" },
      { name: "silver", hex: "#BDBDBD" },
      { name: "gold", hex: "#FFD700" },
    ];

    // Wrap the factory to ensure TradingView createStudy lookup compatibility & bar_colorer bridging
    const indicatorFactory = (PineJS: any) => {
      const indicator = rawFactory(PineJS) as any;
      if (!indicator) return indicator;

      indicator.name = resolvedName;
      if (indicator.metainfo) {
        const meta = indicator.metainfo;
        meta.description = resolvedName;
        if (!meta.shortDescription) {
          meta.shortDescription = resolvedName;
        }

        meta.plots = meta.plots || [];
        meta.styles = meta.styles || {};
        meta.defaults = meta.defaults || {};
        meta.defaults.styles = meta.defaults.styles || {};
        meta.palettes = meta.palettes || {};
        meta.defaults.palettes = meta.defaults.palettes || {};

        const BAR_COLOR_PLOT_ID = "__pine_bar_color__";
        const BAR_PALETTE_ID = "__pine_bar_palette__";
        const LABEL_PLOT_ID = "__pine_label__";

        // 1. Bridge barcolor() calls to native TradingView bar_colorer plot with full dynamic palette
        let barColorerAdded = false;
        if (hasBarColor) {
          const alreadyHasColorer = meta.plots.some(
            (p: any) => p.type === "bar_colorer"
          );

          if (!alreadyHasColorer) {
            meta.plots.unshift({
              id: BAR_COLOR_PLOT_ID,
              type: "bar_colorer",
              palette: BAR_PALETTE_ID,
            });

            const valToIndex: Record<number, number> = {};
            const colorsMeta: Array<{ name: string }> = [];
            const defaultsColors: Array<{ color: string; width: number; style: number }> = [];

            COLOR_PALETTE_ENTRIES.forEach((entry, i) => {
              valToIndex[i] = i;
              colorsMeta.push({ name: entry.name });
              defaultsColors.push({ color: entry.hex, width: 1, style: 0 });
            });

            meta.palettes[BAR_PALETTE_ID] = {
              colors: colorsMeta,
              valToIndex,
            };

            meta.defaults.palettes[BAR_PALETTE_ID] = {
              colors: defaultsColors,
            };

            barColorerAdded = true;
          }
        }

        // 2. Bridge label.new() calls to native TradingView shapes plot
        let labelPlotAdded = false;
        if (hasLabelNew) {
          const alreadyHasLabelPlot = meta.plots.some(
            (p: any) => p.id === LABEL_PLOT_ID
          );

          if (!alreadyHasLabelPlot) {
            meta.plots.push({
              id: LABEL_PLOT_ID,
              type: "shapes",
              plottype: "shape_label_up",
              location: "BelowBar",
            });

            meta.styles[LABEL_PLOT_ID] = {
              title: "Label",
              histogramBase: 0,
              location: "BelowBar",
              text: labelText,
              textColor: labelTextColor,
            };

            meta.defaults.styles[LABEL_PLOT_ID] = {
              linestyle: 0,
              visible: true,
              linewidth: 1,
              plottype: "shape_label_up",
              color: labelBgColor,
              transparency: 0,
              trackPrice: false,
              location: "BelowBar",
              text: labelText,
              textColor: labelTextColor,
            };

            labelPlotAdded = true;
          }
        }

        // 3. Enhance existing plotshape plots with extracted text & colors
        if (hasPlotShape) {
          meta.plots.forEach((p: any) => {
            if (p.type === "shapes") {
              meta.styles[p.id] = meta.styles[p.id] || {
                title: "Shape",
                histogramBase: 0,
                location: "BelowBar",
              };
              meta.styles[p.id].text = labelText;
              meta.styles[p.id].textColor = labelTextColor;

              if (meta.defaults.styles[p.id]) {
                meta.defaults.styles[p.id].text = labelText;
                meta.defaults.styles[p.id].textColor = labelTextColor;
                meta.defaults.styles[p.id].color = labelBgColor;
              }
            }
          });
        }

        // Wrap runtime constructor and main()
        const OrigCtor = indicator.constructor;
        indicator.constructor = function (this: any) {
          const instance = typeof OrigCtor === "function" ? new (OrigCtor as any)() : this;
          const origMain = instance.main;
          instance.main = function (this: any, ctx: any, inputs: any) {
            const vals = origMain.call(this, ctx, inputs) || [];

            // Dynamically match bar color from visual event args
            let colorIndex = NaN;
            if (barColorerAdded && (vals as any).__visualEvents) {
              const bc = (vals as any).__visualEvents.find((e: any) => e.call === "barcolor");
              if (bc && bc.args && bc.args[0] && !Number.isNaN(bc.args[0])) {
                const target = String(bc.args[0]).toLowerCase();
                const foundIdx = COLOR_PALETTE_ENTRIES.findIndex(
                  (entry) =>
                    entry.hex.toLowerCase() === target ||
                    entry.name.toLowerCase() === target
                );
                colorIndex = foundIdx !== -1 ? foundIdx : 0;
              }
            }

            // Restore plotshape values if suppressed by transpiler
            if (hasPlotShape && (vals as any).__visualEvents) {
              const ps = (vals as any).__visualEvents.find(
                (e: any) => e.call === "plotshape" && Boolean(e.args?.[0])
              );
              if (ps) {
                for (let i = 0; i < vals.length; i++) {
                  if (Number.isNaN(vals[i])) {
                    vals[i] = 0;
                    break;
                  }
                }
              }
            }

            // Calculate label.new signal
            let labelValue = NaN;
            if (labelPlotAdded && (vals as any).__visualEvents) {
              const lbl = (vals as any).__visualEvents.find((e: any) => e.call === "label.new");
              if (lbl) {
                labelValue = 0;
              }
            }

            const result = barColorerAdded ? [colorIndex, ...vals] : [...vals];
            if (labelPlotAdded) {
              result.push(labelValue);
            }

            return result;
          };
          return instance;
        };
      }
      return indicator;
    };

    // Attach compiled JS for preview / introspection if available
    (indicatorFactory as any).__pineJsBody = compiledJs;

    return {
      success: true,
      id: resolvedId,
      name: resolvedName,
      indicatorFactory,
      compiledJs,
      timestamp: now,
    };
  } catch (err: any) {
    const errorMsg = err?.message || String(err);
    const { line, column } = parseErrorPosition(errorMsg, err?.line, err?.column);

    return {
      success: false,
      id: resolvedId,
      name: resolvedName,
      error: {
        message: errorMsg,
        line,
        column,
      },
      timestamp: now,
    };
  }
}
