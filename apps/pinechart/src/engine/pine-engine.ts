/**
 * PineEngine — Broker-Agnostic Pine Script Compilation & Indicator Engine
 *
 * Encapsulates:
 * 1. Pine Script transpilation to PineJS via @opus-aether-ai/pine-transpiler.
 * 2. TradingView CustomStudy generation with transparent anchor plots and metainfo.
 * 3. Chained custom_indicators_getter integration for any broker or Charting Library widget.
 * 4. Optional visual events drawing (box, line, label, table) on TradingView charts.
 *    - If enableDrawings is false: all drawing code is completely bypassed, and events are not even ingested.
 */

import { transpileToPineJS } from "@opus-aether-ai/pine-transpiler";
import { VisualEventsHostBridge } from "../injector/visual-renderer.js";
import type {
  BrokerChartOptions,
  CustomIndicatorsGetter,
  CustomStudy,
  PineJSRuntime,
} from "../types.js";

export interface PineScriptItem {
  id: string;
  name: string;
  code: string;
}

export interface PineEngineOptions {
  /**
   * Whether to enable visual drawing events (box, line, label, table).
   * If false, NO drawing-related code is executed, and visual events are not even ingested.
   * Defaults to true.
   */
  enableDrawings?: boolean;

  /**
   * Function or object to retrieve the active TradingView chart widget / chart API.
   * Can be set at construction or dynamically via attachChart().
   */
  getChartApi?: (() => any) | any;

  /**
   * Function or element to retrieve the chart container DOM element (for table overlays).
   */
  getContainer?: (() => HTMLElement | null) | HTMLElement | null;

  /**
   * Metainfo version number (default: 51).
   */
  metainfoVersion?: number;

  /**
   * Optional callback fired when visual events are emitted from Pine Script execution.
   */
  onVisualEvents?: (events: unknown[], barIndex?: number, timeMs?: number | null) => void;
}

/**
 * Extract indicator name from Pine Script declaration: indicator("Name", ...)
 */
export function extractPineIndicatorName(code: string, fallback: string = "Custom Indicator"): string {
  const match = code.match(/indicator\s*\(\s*["']([^"']+)["']/i);
  return match?.[1]?.trim() || fallback;
}

export class PineEngine {
  private scripts: Map<string, PineScriptItem> = new Map();
  private options: PineEngineOptions;
  private hostBridge: VisualEventsHostBridge | null = null;
  private commitTimer: ReturnType<typeof setTimeout> | null = null;
  private commitRetries = 0;

  constructor(options: PineEngineOptions = {}) {
    this.options = {
      enableDrawings: options.enableDrawings ?? true,
      metainfoVersion: options.metainfoVersion ?? 51,
      ...options,
    };

    if (this.options.enableDrawings && (this.options.getChartApi || this.options.getContainer)) {
      this.initHostBridge();
    }
  }

  // ---------------------------------------------------------------------------
  // Chart & Bridge Binding
  // ---------------------------------------------------------------------------

  private getChartApiFn(): () => any {
    const raw = this.options.getChartApi;
    if (typeof raw === "function") return raw;
    return () => raw ?? null;
  }

  private getContainerFn(): () => HTMLElement | null {
    const raw = this.options.getContainer;
    if (typeof raw === "function") return raw;
    return () => (raw as HTMLElement) ?? null;
  }

  private initHostBridge(): void {
    if (!this.options.enableDrawings) return;
    this.hostBridge = new VisualEventsHostBridge(
      this.getChartApiFn(),
      this.getContainerFn()
    );
  }

  /**
   * Attach or update the active chart API and container dynamically.
   * Works with any broker or chart implementation.
   */
  public attachChart(
    chartApi: any | (() => any),
    container?: (HTMLElement | null) | (() => HTMLElement | null)
  ): this {
    this.options.getChartApi = chartApi;
    if (container !== undefined) {
      this.options.getContainer = container;
    }

    if (this.options.enableDrawings) {
      this.initHostBridge();
      this.commitDrawings();
    }
    return this;
  }

  // ---------------------------------------------------------------------------
  // Drawings Configuration
  // ---------------------------------------------------------------------------

  /**
   * Enable or disable visual drawings.
   * If false: all drawing code is completely bypassed, and visual events are not even ingested.
   */
  public setDrawingsEnabled(enabled: boolean): void {
    if (this.options.enableDrawings === enabled) return;
    this.options.enableDrawings = enabled;

    if (!enabled) {
      // Clear any active drawings and table overlays
      if (this.commitTimer) {
        clearTimeout(this.commitTimer);
        this.commitTimer = null;
      }
      this.clearDrawings();
      this.hostBridge = null;
    } else {
      this.initHostBridge();
    }
  }

  public isDrawingsEnabled(): boolean {
    return Boolean(this.options.enableDrawings);
  }

  // ---------------------------------------------------------------------------
  // Script Management
  // ---------------------------------------------------------------------------

  /**
   * Set or update a single Pine Script.
   */
  public setScript(code: string, name?: string, id?: string): string {
    const scriptId = id || "pine_script_" + Math.random().toString(36).substring(2, 9);
    const scriptName = name || extractPineIndicatorName(code);
    this.scripts.set(scriptId, { id: scriptId, name: scriptName, code });
    return scriptId;
  }

  /**
   * Add or replace a script in the engine.
   */
  public addScript(code: string, name?: string, id?: string): string {
    return this.setScript(code, name, id);
  }

  /**
   * Replace all active scripts in bulk.
   */
  public setScripts(items: PineScriptItem[]): void {
    this.scripts.clear();
    if (this.hostBridge) {
      this.hostBridge.clear();
    }
    for (const item of items) {
      if (item && item.id && typeof item.code === "string" && item.code.trim()) {
        const resolvedName = item.name || extractPineIndicatorName(item.code);
        this.scripts.set(item.id, {
          id: item.id,
          name: resolvedName,
          code: item.code,
        });
      }
    }
  }

  public removeScript(id: string): boolean {
    const deleted = this.scripts.delete(id);
    if (deleted && this.hostBridge) {
      this.commitDrawings();
    }
    return deleted;
  }

  public clearScripts(): void {
    this.scripts.clear();
    if (this.hostBridge) {
      this.hostBridge.clear();
    }
  }

  public getScripts(): PineScriptItem[] {
    return Array.from(this.scripts.values());
  }

  // ---------------------------------------------------------------------------
  // Study Generation (TradingView CustomStudy)
  // ---------------------------------------------------------------------------

  /**
   * Transpile and generate TradingView CustomStudy objects for all active scripts.
   * If drawings are disabled, no event ingestion or drawing code is attached to the study.
   */
  public getStudies(PineJS: PineJSRuntime): CustomStudy[] {
    const studies: CustomStudy[] = [];
    const self = this;

    for (const item of this.scripts.values()) {
      try {
        if (!item.code || !item.code.trim()) continue;

        const res = transpileToPineJS(item.code, item.id, item.name);
        if (!res.success || !res.indicatorFactory) {
          console.warn(`[PineEngine] Transpilation failed for "${item.name}":`, res.error);
          continue;
        }

        const userStudy = res.indicatorFactory(PineJS as any) as unknown as CustomStudy;
        if (!userStudy) continue;

        userStudy.name = item.name;
        if (userStudy.metainfo) {
          userStudy.metainfo.id = `${item.name}@tv-basicstudies-1`;
          userStudy.metainfo._metainfoVersion = this.options.metainfoVersion ?? 51;
          userStudy.metainfo.name = item.name;
          userStudy.metainfo.description = item.name;
          if (!userStudy.metainfo.shortDescription) {
            userStudy.metainfo.shortDescription = item.name;
          }
          userStudy.metainfo.isCustomIndicator = true;
          userStudy.metainfo.is_price_study = true;
          userStudy.metainfo.linkedToSeries = true;
          if (!userStudy.metainfo.format) userStudy.metainfo.format = { type: "inherit" };
          if (userStudy.metainfo.precision === undefined) userStudy.metainfo.precision = 2;

          // Ensure at least one plot exists so TradingView calculation engine computes the study
          if (!userStudy.metainfo.plots || userStudy.metainfo.plots.length === 0) {
            userStudy.metainfo.plots = [{ id: "plot_anchor", type: "line" }];
            userStudy.metainfo.styles = {
              plot_anchor: { title: "Visual Anchor", histogramBase: 0 },
            };
            userStudy.metainfo.defaults = userStudy.metainfo.defaults || {};
            userStudy.metainfo.defaults.styles = {
              plot_anchor: {
                linestyle: 0,
                visible: false,
                linewidth: 1,
                plottype: 2,
                color: "rgba(0, 0, 0, 0)",
                transparency: 100,
                trackPrice: false,
              },
            };
          }
        }

        // Hook study constructor and main()
        const OrigCtor = userStudy.constructor;
        userStudy.constructor = function (this: any) {
          const target = this && typeof this === "object" ? this : {};
          const instance = typeof OrigCtor === "function" ? (OrigCtor as any).call(target) || target : target;
          const origMain = instance.main || target.main;

          let callBarCount = 0;
          const wrappedMain = function (this: any, ctx: any, inputs: any) {
            const vals = origMain ? origMain.call(this, ctx, inputs) : [];

            // CRITICAL REQUIREMENT:
            // If drawing is disabled, NO drawing-related code is executed, not even event ingestion!
            if (!self.options.enableDrawings) {
              return vals;
            }

            // --- Visual Drawings Code (Executed ONLY when enableDrawings is true) ---
            let barTimeMs: number | null = null;
            if (typeof PineJS?.Std?.time === "function") {
              try {
                const t = Number(PineJS.Std.time(ctx));
                if (Number.isFinite(t) && t > 0) barTimeMs = t;
              } catch {}
            }
            if (!barTimeMs && (ctx as any)?.symbol?.time) {
              const t = Number((ctx as any).symbol.time);
              if (Number.isFinite(t) && t > 0) barTimeMs = t;
            }
            if (!barTimeMs && typeof (ctx as any)?.f_time === "function") {
              try {
                const t = Number((ctx as any).f_time());
                if (Number.isFinite(t) && t > 0) barTimeMs = t;
              } catch {}
            }
            if (!barTimeMs && (ctx as any)?.time) {
              const t = Number((ctx as any).time);
              if (Number.isFinite(t) && t > 0) barTimeMs = t;
            }

            const rawEvents = vals && (vals as any).__visualEvents;
            const currentCallIdx = callBarCount++;
            const barIdx =
              typeof ctx?.bar_index === "number"
                ? ctx.bar_index
                : typeof (ctx as any)?.barIndex === "number"
                ? (ctx as any).barIndex
                : Array.isArray(rawEvents) && rawEvents[0]?.barIndex !== undefined
                ? rawEvents[0].barIndex
                : currentCallIdx;

            if (!self.hostBridge) {
              self.initHostBridge();
            }

            if (barIdx !== undefined && barTimeMs !== null && self.hostBridge) {
              self.hostBridge.recordBarTime(barIdx, barTimeMs);
            }

            if (Array.isArray(rawEvents) && rawEvents.length > 0) {
              if (self.options.onVisualEvents) {
                self.options.onVisualEvents(rawEvents, barIdx, barTimeMs);
              }
              if (self.hostBridge) {
                self.hostBridge.ingestBarEvents(rawEvents);
                self.scheduleCommit();
              }
            }

            // If plot_anchor was injected to force calculation, ensure return array has an element
            if ((!Array.isArray(vals) || vals.length === 0) && userStudy.metainfo?.plots?.length) {
              const fallbackVals = [NaN];
              if (rawEvents) {
                Object.defineProperty(fallbackVals, "__visualEvents", {
                  value: rawEvents,
                  enumerable: false,
                });
              }
              return fallbackVals;
            }

            return vals;
          };

          target.main = wrappedMain;
          instance.main = wrappedMain;
          return instance;
        } as unknown as CustomStudy["constructor"];

        studies.push(userStudy);
      } catch (err) {
        console.warn(`[PineEngine] Error creating study for "${item.name}":`, err);
      }
    }

    return studies;
  }

  /**
   * Return a chained CustomIndicatorsGetter compatible with TradingView's
   * custom_indicators_getter or getCustomIndicators option.
   * Merges any existing broker indicators with PineEngine custom studies.
   */
  public getCustomIndicatorsGetter(originalGetter?: CustomIndicatorsGetter): CustomIndicatorsGetter {
    const self = this;
    return function (this: unknown, PineJS: PineJSRuntime) {
      const brokerPromise =
        typeof originalGetter === "function"
          ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
          : Promise.resolve([]);

      const customPromise = Promise.resolve().then(() => self.getStudies(PineJS));

      return Promise.allSettled([brokerPromise, customPromise]).then(([bRes, cRes]) => {
        const bList = bRes.status === "fulfilled" && Array.isArray(bRes.value) ? bRes.value : [];
        const cList = cRes.status === "fulfilled" && Array.isArray(cRes.value) ? cRes.value : [];
        return [...bList, ...cList];
      });
    };
  }

  /**
   * Hook any broker's TradingView widget options object directly.
   * Attaches chained custom_indicators_getter without hardcoding broker internals.
   */
  public hookBrokerOptions(opts: BrokerChartOptions): void {
    if (!opts || typeof opts !== "object" || opts.__terminalHooked) {
      return;
    }
    opts.__terminalHooked = true;

    const originalGetter = (opts.getCustomIndicators ||
      opts.custom_indicators_getter) as CustomIndicatorsGetter | undefined;
    const chainedGetter = this.getCustomIndicatorsGetter(originalGetter);

    opts.getCustomIndicators = chainedGetter;
    opts.custom_indicators_getter = chainedGetter;
  }

  // ---------------------------------------------------------------------------
  // Drawing Synchronization
  // ---------------------------------------------------------------------------

  public scheduleCommit(): void {
    if (!this.options.enableDrawings) return;

    if (this.commitTimer) clearTimeout(this.commitTimer);
    this.commitTimer = setTimeout(() => {
      const chartApiFn = this.getChartApiFn();
      const chart = chartApiFn();
      if (!chart) {
        if (this.commitRetries < 20) {
          this.commitRetries++;
          const delay = Math.min(200 * this.commitRetries, 2000);
          this.commitTimer = setTimeout(() => this.scheduleCommit(), delay);
        }
        return;
      }
      this.commitRetries = 0;
      this.commitDrawings();
    }, 60);
  }

  /**
   * Immediately commit pending drawings to chart.
   */
  public commitDrawings(): void {
    if (!this.options.enableDrawings || !this.hostBridge) return;
    this.hostBridge.commit();
  }

  /**
   * Clear all active drawings from the chart.
   */
  public clearDrawings(): void {
    if (this.hostBridge) {
      this.hostBridge.clear();
    }
  }

  /**
   * Clean up all timers, scripts, and drawings.
   */
  public dispose(): void {
    if (this.commitTimer) {
      clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
    this.clearDrawings();
    this.scripts.clear();
    this.hostBridge = null;
  }
}
