/**
 * PineChart — Zerodha Kite & TradingView Synchronous Monkey Patcher (MAIN world)
 *
 * Built as a standalone IIFE bundle.
 * Executes synchronously at document_start before any page scripts or TradingView runs.
 */

import { transpileToPineJS } from "@opus-aether-ai/pine-transpiler";
import type {
  BrokerChartOptions,
  CustomIndicatorsGetter,
  CustomStudy,
  PineJSContext,
  PineJSRuntime,
  UserPineScript,
} from "../types.js";

declare global {
  interface Window {
    __pineChartZerodhaPatched?: boolean;
    __pineChartActiveWidget?: unknown;
    TradingView?: {
      widget?: unknown;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  }
}

const RUNTIME_STUDIES_STORAGE_KEY = "terminal_pine_runtime_studies_v1";

(function () {
  "use strict";

  if (typeof window === "undefined" || window.__pineChartZerodhaPatched) {
    return;
  }
  window.__pineChartZerodhaPatched = true;

  console.log(
    "%c[PineChart]%c Synchronous injector initialized at document_start (MAIN world)",
    "color: #10b981; font-weight: bold;",
    ""
  );

  const dynamicStudies: Map<string, { id: string; name: string; code: string }> = new Map();

  // 1. Immediately load any persisted scripts from localStorage into memory
  try {
    const raw = localStorage.getItem(RUNTIME_STUDIES_STORAGE_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.id && typeof item.code === "string" && item.code.trim()) {
            dynamicStudies.set(item.id, {
              id: item.id,
              name: item.name || "Custom Indicator",
              code: item.code,
            });
          }
        }
        console.log(
          `%c[PineChart]%c Loaded ${dynamicStudies.size} persisted user study/studies from localStorage`,
          "color: #8b5cf6; font-weight: bold;",
          ""
        );
      }
    }
  } catch {}

  // 2. Listen for messages from companion bridge or Pine Studio
  window.addEventListener("message", (event: MessageEvent) => {
    if (!event.data || typeof event.data !== "object") return;

    const { type, payload } = event.data;

    if (
      (type === "PINE_SAVE_SCRIPT" ||
        type === "PINE_UPDATE_CHART" ||
        type === "PINE_SYNC_STUDIES") &&
      payload
    ) {
      if (Array.isArray(payload)) {
        for (const item of payload) {
          if (item && item.id && typeof item.code === "string" && item.code.trim()) {
            dynamicStudies.set(item.id, {
              id: item.id,
              name: item.name || "Custom Indicator",
              code: item.code,
            });
          }
        }
      } else if (payload.id && typeof payload.code === "string" && payload.code.trim()) {
        dynamicStudies.set(payload.id, {
          id: payload.id,
          name: payload.name || "Custom Indicator",
          code: payload.code,
        });
      }

      // Sync into localStorage
      try {
        const list = Array.from(dynamicStudies.values());
        localStorage.setItem(RUNTIME_STUDIES_STORAGE_KEY, JSON.stringify(list));
      } catch {}
    }
  });

  // 3. Create Minimal MAs Study (10, 20, 50, 200)
  function createMAsStudy(PineJS: PineJSRuntime): CustomStudy {
    return {
      name: "MAs",
      metainfo: {
        _metainfoVersion: 51,
        id: "MAs@tv-basicstudies-1",
        name: "MAs",
        description: "MAs",
        shortDescription: "MAs",
        is_price_study: true,
        linkedToSeries: true,
        isCustomIndicator: true,
        format: { type: "inherit" },
        precision: 2,
        plots: [
          { id: "plot_ema10", type: "line" },
          { id: "plot_ema20", type: "line" },
          { id: "plot_ema50", type: "line" },
          { id: "plot_ema200", type: "line" },
        ],
        styles: {
          plot_ema10: { title: "EMA 10", histogramBase: 0 },
          plot_ema20: { title: "EMA 20", histogramBase: 0 },
          plot_ema50: { title: "EMA 50", histogramBase: 0 },
          plot_ema200: { title: "EMA 200", histogramBase: 0 },
        },
        defaults: {
          styles: {
            plot_ema10: { linestyle: 0, visible: true, linewidth: 2, plottype: 0, trackPrice: false, color: "#2962FF" },
            plot_ema20: { linestyle: 0, visible: true, linewidth: 2, plottype: 0, trackPrice: false, color: "#10B981" },
            plot_ema50: { linestyle: 0, visible: true, linewidth: 2, plottype: 0, trackPrice: false, color: "#EF4444" },
            plot_ema200: { linestyle: 0, visible: true, linewidth: 2, plottype: 0, trackPrice: false, color: "#F59E0B" },
          },
          inputs: { in_0: 10, in_1: 20, in_2: 50, in_3: 200 },
        },
        inputs: [
          { id: "in_0", name: "EMA 1 Length", defval: 10, type: "integer", min: 1, max: 2000 },
          { id: "in_1", name: "EMA 2 Length", defval: 20, type: "integer", min: 1, max: 2000 },
          { id: "in_2", name: "EMA 3 Length", defval: 50, type: "integer", min: 1, max: 2000 },
          { id: "in_3", name: "EMA 4 Length", defval: 200, type: "integer", min: 1, max: 2000 },
        ],
      },
      constructor: function (this: {
        _context?: PineJSContext;
        _input?: (index: number) => unknown;
        main: (ctx: PineJSContext, inputCallback: (index: number) => unknown) => unknown[];
      }) {
        this.main = function (ctx: PineJSContext, inputCallback: (index: number) => unknown) {
          this._context = ctx;
          this._input = inputCallback;

          const len1 = Number(this._input(0)) || 10;
          const len2 = Number(this._input(1)) || 20;
          const len3 = Number(this._input(2)) || 50;
          const len4 = Number(this._input(3)) || 200;

          const Std = PineJS.Std;
          const close = Std.close(this._context);
          const closeSeries = this._context.new_var(close);

          const ema10 = Std.ema(closeSeries, len1, this._context);
          const ema20 = Std.ema(closeSeries, len2, this._context);
          const ema50 = Std.ema(closeSeries, len3, this._context);
          const ema200 = Std.ema(closeSeries, len4, this._context);

          return [ema10, ema20, ema50, ema200];
        };
      } as unknown as CustomStudy["constructor"],
    };
  }

  // 4. Generate all custom studies
  function getCustomStudies(PineJS: PineJSRuntime): CustomStudy[] {
    const studies: CustomStudy[] = [];

    // MAs study
    try {
      const mas = createMAsStudy(PineJS);
      if (mas) studies.push(mas);
    } catch (err) {
      console.error("[PineChart] Failed to instantiate MAs study:", err);
    }

    // Dynamic user Pine scripts
    for (const item of dynamicStudies.values()) {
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
        }
      } catch (err) {
        console.warn(`[PineChart] Could not instantiate study "${item.name}":`, err);
      }
    }

    return studies;
  }

  // 5. Chained indicators getter
  function createChainedGetter(originalGetter?: CustomIndicatorsGetter): CustomIndicatorsGetter {
    return function (this: unknown, PineJS: PineJSRuntime) {
      console.log(
        "%c[PineChart]%c Custom indicators requested by TradingView chart",
        "color: #3b82f6; font-weight: bold;",
        ""
      );

      const zerodhaPromise =
        typeof originalGetter === "function"
          ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
          : Promise.resolve([]);

      const customPromise = Promise.resolve().then(() => getCustomStudies(PineJS));

      return Promise.allSettled([zerodhaPromise, customPromise]).then(([zRes, cRes]) => {
        const zList = zRes.status === "fulfilled" && Array.isArray(zRes.value) ? zRes.value : [];
        const cList = cRes.status === "fulfilled" && Array.isArray(cRes.value) ? cRes.value : [];

        console.log(
          `%c[PineChart]%c Merged ${zList.length} Zerodha studies with ${cList.length} Custom studies:`,
          "color: #10b981; font-weight: bold;",
          "",
          cList.map((s) => s.name)
        );

        return [...zList, ...cList];
      });
    };
  }

  // 6. Hook options object
  function hookOptionsObject(opts: BrokerChartOptions): void {
    if (!opts || typeof opts !== "object" || opts.__terminalHooked) {
      return;
    }
    opts.__terminalHooked = true;

    console.log(
      "%c[PineChart]%c Intercepted chart config options object!",
      "color: #10b981; font-weight: bold;",
      "",
      opts
    );

    const originalGetter = (opts.getCustomIndicators ||
      opts.custom_indicators_getter) as CustomIndicatorsGetter | undefined;
    const chainedGetter = createChainedGetter(originalGetter);

    opts.getCustomIndicators = chainedGetter;
    opts.custom_indicators_getter = chainedGetter;
  }

  // 7. Trap window.tradingview_<hash> container properties
  function trapContainerProperty(containerId: string): void {
    if (!containerId || (window as Record<string, unknown>)["__trapped_" + containerId]) {
      return;
    }
    (window as Record<string, unknown>)["__trapped_" + containerId] = true;

    let val = window[containerId] as BrokerChartOptions | undefined;
    if (val && typeof val === "object") {
      hookOptionsObject(val);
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
            hookOptionsObject(val);
          }
        },
      });
    } catch {}
  }

  // 8. Scan for container properties
  function scanAndTrapContainers(): void {
    for (const key of Object.keys(window)) {
      if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
        trapContainerProperty(key);
        const candidate = window[key];
        if (candidate && typeof candidate === "object") {
          hookOptionsObject(candidate as BrokerChartOptions);
        }
      }
    }
  }

  // 9. Observe DOM for instant container creation
  if (typeof document !== "undefined") {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (let i = 0; i < m.addedNodes.length; i++) {
          const node = m.addedNodes[i];
          if (node.nodeType === 1) {
            const el = node as HTMLElement;
            if (el.id && el.id.startsWith("tradingview_")) {
              trapContainerProperty(el.id);
            }
          }
        }
      }
    });

    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
    });
  }

  // 10. Hook window.TradingView and TradingView.widget constructor
  let tv = window.TradingView;

  const hookWidget = (targetTv: typeof tv) => {
    if (
      !targetTv ||
      typeof targetTv !== "object" ||
      (targetTv as Record<string, unknown>).__terminalHooked
    ) {
      return;
    }
    (targetTv as Record<string, unknown>).__terminalHooked = true;

    const wrapWidgetConstructor = (OriginalWidget: unknown) => {
      if (
        !OriginalWidget ||
        typeof OriginalWidget !== "function" ||
        (OriginalWidget as Record<string, unknown>).__terminalWrapped
      ) {
        return OriginalWidget;
      }

      function InterceptedWidget(this: unknown, options: BrokerChartOptions) {
        console.log(
          "%c[PineChart]%c Intercepting new TradingView.widget(options)",
          "color: #10b981; font-weight: bold;",
          "",
          options
        );
        if (options && typeof options === "object") {
          hookOptionsObject(options);
        }
        const instance = new (OriginalWidget as new (opts: BrokerChartOptions) => unknown)(options);
        window.__pineChartActiveWidget = instance;
        return instance;
      }

      InterceptedWidget.prototype = (OriginalWidget as { prototype: unknown }).prototype;
      Object.setPrototypeOf(InterceptedWidget, OriginalWidget);
      (InterceptedWidget as Record<string, unknown>).__terminalWrapped = true;

      return InterceptedWidget;
    };

    let currentWidget = wrapWidgetConstructor(targetTv.widget);

    Object.defineProperty(targetTv, "widget", {
      configurable: true,
      enumerable: true,
      get() {
        return currentWidget;
      },
      set(newWidget) {
        currentWidget = wrapWidgetConstructor(newWidget);
      },
    });

    console.log(
      "%c[PineChart]%c Synchronously hooked window.TradingView.widget constructor",
      "color: #10b981; font-weight: bold;",
      ""
    );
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

  scanAndTrapContainers();
  const scanInterval = setInterval(scanAndTrapContainers, 5);
  setTimeout(() => clearInterval(scanInterval), 5000);
})();
