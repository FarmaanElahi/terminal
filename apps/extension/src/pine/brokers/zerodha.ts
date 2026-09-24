/**
 * Zerodha Kite — TradingView Chart Monkey Patcher
 *
 * Runs at document_start in the MAIN execution world.
 * Traps window.TradingView and Zerodha's dynamic window.tradingview_<hash> options,
 * chaining Zerodha's native indicators getter with our custom indicators.
 */

import { transpileToPineJS } from "@opus-aether-ai/pine-transpiler";
import { createMAsStudy } from "../studies/mas.js";
import type {
  BrokerChartOptions,
  BrokerPatcher,
  CustomIndicatorsGetter,
  CustomStudy,
  PineJSRuntime,
} from "../types.js";

declare global {
  interface Window {
    __terminalZerodhaPatched?: boolean;
    TradingView?: {
      widget?: unknown;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  }
}

interface StoredRuntimeStudy {
  id: string;
  name: string;
  code: string;
}

const RUNTIME_STUDIES_STORAGE_KEY = "terminal_pine_runtime_studies_v1";

export class ZerodhaPatcher implements BrokerPatcher {
  readonly id = "zerodha";
  readonly name = "Zerodha Kite";

  private dynamicStudies: Map<string, StoredRuntimeStudy> = new Map();

  isTargetDomain(): boolean {
    if (typeof window === "undefined" || !window.location) return false;
    const host = window.location.hostname;
    return host.endsWith("kite.zerodha.com") || host.endsWith("tv.zerodha.com");
  }

  install(): void {
    if (typeof window === "undefined" || window.__terminalZerodhaPatched) {
      return;
    }
    window.__terminalZerodhaPatched = true;

    console.log(
      "%c[Terminal Pine Engine]%c Initializing Zerodha Kite chart patcher at document_start (MAIN world)",
      "color: #10b981; font-weight: bold;",
      ""
    );

    this.loadPersistedDynamicStudies();
    this.setupMessageListener();
    this.hookTradingViewGlobal();
    this.scanAndTrapContainers();

    // High-frequency scan during startup to catch the exact moment Zerodha writes tradingview_<hash>
    const interval = setInterval(() => this.scanAndTrapContainers(), 50);
    setTimeout(() => clearInterval(interval), 12000);
  }

  /**
   * Load any previously saved dynamic Pine studies from localStorage
   */
  private loadPersistedDynamicStudies(): void {
    try {
      const raw = localStorage.getItem(RUNTIME_STUDIES_STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          for (const item of list) {
            if (item && item.id && typeof item.code === "string" && item.code.trim()) {
              this.dynamicStudies.set(item.id, {
                id: item.id,
                name: item.name || "Custom Indicator",
                code: item.code,
              });
            }
          }
        }
      }
    } catch {
      // Ignore parse errors
    }
  }

  /**
   * Save dynamic studies to localStorage
   */
  private persistDynamicStudies(): void {
    try {
      const list = Array.from(this.dynamicStudies.values());
      localStorage.setItem(RUNTIME_STUDIES_STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore quota errors
    }
  }

  /**
   * Listen for messages from Pine Studio or overlay host
   */
  private setupMessageListener(): void {
    window.addEventListener("message", (event) => {
      if (!event.data || typeof event.data !== "object") return;

      if (
        (event.data.type === "PINE_SAVE_SCRIPT" ||
          event.data.type === "PINE_UPDATE_CHART" ||
          event.data.type === "PINE_SYNC_STUDIES") &&
        event.data.payload
      ) {
        const payload = event.data.payload;
        if (Array.isArray(payload)) {
          for (const item of payload) {
            if (item && item.id && typeof item.code === "string" && item.code.trim()) {
              this.dynamicStudies.set(item.id, {
                id: item.id,
                name: item.name || "Custom Indicator",
                code: item.code,
              });
            }
          }
          this.persistDynamicStudies();
        } else if (payload.id && typeof payload.code === "string" && payload.code.trim()) {
          this.dynamicStudies.set(payload.id, {
            id: payload.id,
            name: payload.name || "Custom Indicator",
            code: payload.code,
          });
          this.persistDynamicStudies();
        }
      }
    });
  }

  /**
   * Return custom indicators to inject into TradingView
   */
  private getInjectedStudies(PineJS: PineJSRuntime): CustomStudy[] {
    const studies: CustomStudy[] = [];

    // 1. Base study: MAs (10, 20, 50, 200)
    try {
      const mas = createMAsStudy(PineJS);
      if (mas) {
        if (!mas.metainfo.format) mas.metainfo.format = { type: "inherit" };
        if (mas.metainfo.precision === undefined) mas.metainfo.precision = 2;
        studies.push(mas);
      }
    } catch (err) {
      console.error("[Terminal Pine Engine] Failed to instantiate MAs study:", err);
    }

    // 2. User Pine scripts from Pine Studio
    for (const item of this.dynamicStudies.values()) {
      try {
        if (!item.code) continue;
        const res = transpileToPineJS(item.code, item.id, item.name);
        if (res.success && res.indicatorFactory) {
          const userStudy = res.indicatorFactory(PineJS as any) as unknown as CustomStudy;
          if (userStudy) {
            userStudy.name = item.name;
            if (userStudy.metainfo) {
              userStudy.metainfo.name = item.name;
              userStudy.metainfo.description = item.name;
              if (!userStudy.metainfo.shortDescription) {
                userStudy.metainfo.shortDescription = item.name;
              }
              if (!userStudy.metainfo.format) userStudy.metainfo.format = { type: "inherit" };
              if (userStudy.metainfo.precision === undefined) userStudy.metainfo.precision = 2;
            }
            studies.push(userStudy);
          }
        } else if (res.error) {
          console.warn(`[Terminal Pine Engine] Transpiler error for "${item.name}":`, res.error);
        }
      } catch (compileErr) {
        console.warn(`[Terminal Pine Engine] Could not instantiate user study: "${item.name}"`, compileErr);
      }
    }

    return studies;
  }

  /**
   * Chains Zerodha's existing getCustomIndicators with our custom studies
   */
  private createChainedGetter(originalGetter?: CustomIndicatorsGetter): CustomIndicatorsGetter {
    const self = this;

    return function (this: unknown, PineJS: PineJSRuntime) {
      console.log(
        "%c[Terminal Pine Engine]%c Custom indicators requested by Zerodha TradingView chart",
        "color: #3b82f6; font-weight: bold;",
        ""
      );

      const zerodhaPromise =
        typeof originalGetter === "function"
          ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
          : Promise.resolve([]);

      const customPromise = Promise.resolve().then(() => self.getInjectedStudies(PineJS));

      return Promise.allSettled([zerodhaPromise, customPromise]).then(([zRes, cRes]) => {
        const zList = zRes.status === "fulfilled" && Array.isArray(zRes.value) ? zRes.value : [];
        const cList = cRes.status === "fulfilled" && Array.isArray(cRes.value) ? cRes.value : [];

        if (zRes.status === "rejected") {
          console.warn("[Terminal Pine Engine] Zerodha indicator getter warning:", zRes.reason);
        }

        console.log(
          `%c[Terminal Pine Engine]%c Merged ${zList.length} Zerodha studies with ${cList.length} Custom studies:`,
          "color: #10b981; font-weight: bold;",
          "",
          cList.map((s) => s.name)
        );

        return [...zList, ...cList];
      });
    };
  }

  /**
   * Hook an intercepted Zerodha options object
   */
  private hookOptionsObject(opts: BrokerChartOptions): void {
    if (!opts || typeof opts !== "object" || opts.__terminalHooked) {
      return;
    }
    opts.__terminalHooked = true;

    console.log(
      "%c[Terminal Pine Engine]%c Intercepted Zerodha chart config object!",
      "color: #10b981; font-weight: bold;",
      "",
      opts
    );

    const originalGetter = (opts.getCustomIndicators || opts.custom_indicators_getter) as CustomIndicatorsGetter | undefined;
    const chainedGetter = this.createChainedGetter(originalGetter);

    // Set BOTH getCustomIndicators and custom_indicators_getter
    opts.getCustomIndicators = chainedGetter;
    opts.custom_indicators_getter = chainedGetter;
  }

  /**
   * Trap dynamic window.tradingview_<hash> container properties
   */
  private trapContainerProperty(containerId: string): void {
    if (!containerId || (window as Record<string, unknown>)["__trapped_" + containerId]) {
      return;
    }
    (window as Record<string, unknown>)["__trapped_" + containerId] = true;

    let val = window[containerId] as BrokerChartOptions | undefined;
    if (val && typeof val === "object") {
      this.hookOptionsObject(val);
    }

    try {
      Object.defineProperty(window, containerId, {
        configurable: true,
        enumerable: true,
        get() {
          return val;
        },
        set: (newVal: BrokerChartOptions) => {
          val = newVal;
          if (val && typeof val === "object") {
            this.hookOptionsObject(val);
          }
        },
      });
    } catch {
      // Ignore if non-configurable
    }
  }

  /**
   * Scan window properties and DOM IDs for tradingview_<hash>
   */
  private scanAndTrapContainers(): void {
    for (const key of Object.keys(window)) {
      if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
        this.trapContainerProperty(key);
        const candidate = window[key];
        if (candidate && typeof candidate === "object") {
          this.hookOptionsObject(candidate as BrokerChartOptions);
        }
      }
    }

    if (typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
      try {
        const els = document.querySelectorAll('[id^="tradingview_"]');
        for (let i = 0; i < els.length; i++) {
          const el = els[i];
          if (el && el.id) {
            this.trapContainerProperty(el.id);
          }
        }
      } catch {
        // Ignore DOM query issues
      }
    }
  }

  /**
   * Trap window.TradingView and TradingView.widget constructor
   */
  private hookTradingViewGlobal(): void {
    let tv = window.TradingView;

    const hookWidget = (targetTv: typeof tv) => {
      if (!targetTv || typeof targetTv !== "object" || (targetTv as Record<string, unknown>).__terminalHooked) {
        return;
      }
      (targetTv as Record<string, unknown>).__terminalHooked = true;

      let widget = targetTv.widget;
      const self = this;

      function InterceptedWidget(this: unknown, options: BrokerChartOptions) {
        if (options && typeof options === "object") {
          self.hookOptionsObject(options);
        }
        if (typeof widget === "function") {
          const instance = new (widget as new (opts: BrokerChartOptions) => unknown)(options);
          window.__terminalActiveWidget = instance;
          return instance;
        }
        return this;
      }

      if (typeof widget === "function") {
        InterceptedWidget.prototype = (widget as { prototype: unknown }).prototype;
        Object.setPrototypeOf(InterceptedWidget, widget);
      }

      Object.defineProperty(targetTv, "widget", {
        configurable: true,
        enumerable: true,
        get() {
          return widget;
        },
        set(newWidget) {
          widget = newWidget;
        },
      });
    };

    Object.defineProperty(window, "TradingView", {
      configurable: true,
      enumerable: true,
      get() {
        return tv;
      },
      set: (newTv) => {
        tv = newTv;
        if (tv) {
          hookWidget(tv);
        }
      },
    });

    if (tv) {
      hookWidget(tv);
    }
  }
}

export const zerodhaPatcher = new ZerodhaPatcher();
