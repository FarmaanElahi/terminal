/**
 * PineEngine — Broker-Agnostic TradingView Indicator Engine
 *
 * Provides:
 * 1. Native, static custom studies (such as "Terminal Smart Candles") with zero eval/transpilation (100% CSP compliant).
 * 2. Broker-agnostic custom_indicators_getter chaining for any TradingView Charting Library widget.
 * 3. Strict deduplication to guarantee studies are never initialized or listed more than once.
 */

import { createTerminalEmaCrossStudy } from "./indicators/terminal-ema-cross.js";
import { createTerminalSmartCandlesStudy } from "./indicators/terminal-smart-candles.js";
import { createTurnoverStudy } from "./indicators/turnover.js";
import type {
  BrokerChartOptions,
  CustomIndicatorsGetter,
  CustomStudy,
  PineJSRuntime,
} from "./types.js";

export type StudyFactory = (PineJS: PineJSRuntime) => CustomStudy;

export interface PineEngineOptions {
  /**
   * Metainfo version number (default: 51).
   */
  metainfoVersion?: number;
}

export class PineEngine {
  private options: PineEngineOptions;
  private studyFactories: Map<string, StudyFactory> = new Map();

  constructor(options: PineEngineOptions = {}) {
    this.options = {
      metainfoVersion: options.metainfoVersion ?? 51,
      ...options,
    };

    // Register built-in static indicators
    this.registerStudy("terminal_smart_candles", createTerminalSmartCandlesStudy);
    this.registerStudy("terminal_ema_cross", createTerminalEmaCrossStudy);
    this.registerStudy("turnover", createTurnoverStudy);
  }

  /**
   * Register a custom study factory function
   */
  public registerStudy(id: string, factory: StudyFactory): void {
    this.studyFactories.set(id, factory);
  }

  /**
   * Unregister a custom study factory by ID
   */
  public unregisterStudy(id: string): void {
    this.studyFactories.delete(id);
  }

  /**
   * Generate TradingView CustomStudy objects for all registered studies.
   * Strictly deduplicates studies so each indicator is returned exactly once.
   */
  public getStudies(PineJS: PineJSRuntime): CustomStudy[] {
    const studies: CustomStudy[] = [];
    const seen = new Set<string>();

    for (const [id, factory] of this.studyFactories.entries()) {
      try {
        const study = factory(PineJS);
        if (!study) continue;

        const studyKey = (study.metainfo?.id || study.name || id).toLowerCase().trim();
        if (seen.has(studyKey)) continue;
        seen.add(studyKey);

        if (study.metainfo) {
          study.metainfo._metainfoVersion = this.options.metainfoVersion ?? 51;
          study.metainfo.isCustomIndicator = true;
          study.metainfo.is_price_study = true;
          study.metainfo.linkedToSeries = true;
          if (!study.metainfo.format) study.metainfo.format = { type: "inherit" };
          if (study.metainfo.precision === undefined) study.metainfo.precision = 2;
        }

        studies.push(study);
      } catch (err) {
        console.error(`[PineEngine] Error creating study "${id}":`, err);
      }
    }

    return studies;
  }

  /**
   * Return a chained CustomIndicatorsGetter compatible with TradingView's
   * custom_indicators_getter or getCustomIndicators option.
   * Merges any existing broker indicators with PineEngine custom studies,
   * strictly deduplicating by ID and name to prevent double initialization.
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

        const seen = new Set<string>();
        const merged: CustomStudy[] = [];

        // Prioritize custom studies, then add non-conflicting broker studies
        for (const s of [...cList, ...bList]) {
          if (!s) continue;
          const idKey = (s.metainfo?.id || "").toLowerCase().trim();
          const nameKey = (s.name || "").toLowerCase().trim();

          if (idKey && seen.has(idKey)) continue;
          if (nameKey && seen.has(nameKey)) continue;

          if (idKey) seen.add(idKey);
          if (nameKey) seen.add(nameKey);
          merged.push(s);
        }

        console.log(
          `%c[PineEngine]%c Indicators ready (1x initialization):`,
          "color: #10b981; font-weight: bold;",
          "",
          merged.map((s) => s.name)
        );

        return merged;
      });
    };
  }

  /**
   * Hook any broker's TradingView widget options object directly.
   * Attaches chained custom_indicators_getter without hardcoding broker internals.
   * Guaranteed to only hook each options object once.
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
}
