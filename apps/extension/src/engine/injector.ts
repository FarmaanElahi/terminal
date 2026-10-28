/**
 * PineEngine — Synchronous Broker Indicator Injector & Symbol Switcher (MAIN world)
 *
 * Built as a standalone IIFE bundle (indicator-injector.js).
 * Executes synchronously at document_start in the MAIN page execution context
 * before any page scripts or TradingView runs:
 * 1. Chains Terminal studies into custom_indicators_getter / getCustomIndicators.
 * 2. Traps TradingView.widget constructor & container properties to capture widget instances.
 * 3. Bridges incoming "kiteChangeSymbol" window postMessages to switch active chart symbol in-place across all iframes (Kite terminal mode, embedded charts, and pop-outs).
 * 4. NEVER performs full page reloads.
 *
 * Works with any broker running the TradingView Charting Library, including
 * Zerodha Kite (kite.zerodha.com / tv.zerodha.com) and Dhan
 * (tv.dhan.co / tv-web.dhan.co).
 */

import { PineEngine } from "./pine-engine.js";
import type { BrokerChartOptions } from "./types.js";

declare global {
  interface Window {
    __terminalPineEnginePatched?: boolean;
    __pineEngineZerodhaPatched?: boolean;
    __terminalActiveWidget?: unknown;
    __terminalKiteActiveWidget?: unknown;
    __kiteActiveWidget?: unknown;
    tvWidget?: unknown;
    TradingView?: {
      widget?: unknown;
      __terminalWidgets?: Set<unknown>;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  }
}

(function () {
  "use strict";

  if (
    typeof window === "undefined" ||
    window.__terminalPineEnginePatched ||
    window.__pineEngineZerodhaPatched
  ) {
    return;
  }
  window.__terminalPineEnginePatched = true;
  window.__pineEngineZerodhaPatched = true;

  const host = window.location.hostname || "chart";

  console.log(
    "%c[PineEngine]%c Synchronous injector & symbol switcher initialized at document_start (MAIN world) on %s",
    "color: #10b981; font-weight: bold;",
    "",
    host,
  );

  const pineEngine = new PineEngine();

  interface TrackedWidget {
    instance: any;
    options?: BrokerChartOptions;
    isReady: boolean;
  }

  const trackedWidgets = new Set<TrackedWidget>();

  function registerActiveWidget(instance: any, options?: BrokerChartOptions): void {
    if (!instance) return;

    for (const tw of trackedWidgets) {
      if (tw.instance === instance) return;
    }

    const tracked: TrackedWidget = { instance, options, isReady: false };
    trackedWidgets.add(tracked);
    window.__terminalActiveWidget = instance;
    // Preserve the Kite-specific globals for existing consumers.
    window.__terminalKiteActiveWidget = instance;
    window.__kiteActiveWidget = instance;

    const tv = window.TradingView;
    if (tv) {
      if (!tv.__terminalWidgets) {
        tv.__terminalWidgets = new Set();
      }
      tv.__terminalWidgets.add(instance);
    }

    console.log(
      "%c[PineEngine:%s]%c Registered TradingView widget instance",
      "color: #10b981; font-weight: bold;",
      "",
      host,
      instance,
    );

    if (typeof instance.onChartReady === "function") {
      try {
        instance.onChartReady(() => {
          tracked.isReady = true;
          console.log(
            "%c[PineEngine:%s]%c Chart widget onChartReady fired",
            "color: #10b981; font-weight: bold;",
            "",
            host,
          );
        });
      } catch (err) {
        console.warn(`[PineEngine:${host}] onChartReady registration error:`, err);
      }
    } else {
      setTimeout(() => {
        tracked.isReady = true;
      }, 500);
    }
  }

  // 1. Hook broker options object
  function hookOptionsObject(opts: BrokerChartOptions): void {
    if (!opts || typeof opts !== "object" || opts.__terminalHooked) {
      return;
    }
    pineEngine.hookBrokerOptions(opts);
  }

  // 2. Trap window.tradingview_<hash> container properties
  function trapContainerProperty(containerId: string): void {
    if (!containerId || (window as Record<string, unknown>)["__trapped_" + containerId]) {
      return;
    }
    (window as Record<string, unknown>)["__trapped_" + containerId] = true;

    let val = window[containerId] as BrokerChartOptions | undefined;
    if (val && typeof val === "object") {
      hookOptionsObject(val);
      if (
        typeof (val as any).activeChart === "function" ||
        typeof (val as any).chart === "function" ||
        typeof (val as any).setSymbol === "function"
      ) {
        registerActiveWidget(val);
      }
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
            if (
              typeof (newVal as any).activeChart === "function" ||
              typeof (newVal as any).chart === "function" ||
              typeof (newVal as any).setSymbol === "function"
            ) {
              registerActiveWidget(newVal);
            }
          }
        },
      });
    } catch {}
  }

  // 3. Scan existing properties
  try {
    for (const key of Object.keys(window)) {
      if (key.startsWith("tradingview_")) {
        trapContainerProperty(key);
      }
    }
  } catch {}

  // 4. Trap new tradingview_* properties via MutationObserver
  if (typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (let i = 0; i < m.addedNodes.length; i++) {
          const node = m.addedNodes[i];
          if (node && node.nodeType === 1) {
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

  // 5. Hook window.TradingView and TradingView.widget constructor
  let tv = window.TradingView;

  const hookWidget = (targetTv: typeof tv) => {
    if (!targetTv || typeof targetTv !== "object" || (targetTv as Record<string, unknown>).__terminalHooked) {
      return;
    }
    (targetTv as Record<string, unknown>).__terminalHooked = true;

    const wrapWidgetConstructor = (OriginalWidget: unknown) => {
      if (
        !OriginalWidget ||
        typeof OriginalWidget !== "function" ||
        ((OriginalWidget as unknown) as Record<string, unknown>).__terminalWrapped
      ) {
        return OriginalWidget;
      }

      function PatchedWidget(this: unknown, options: BrokerChartOptions, ...args: unknown[]) {
        if (options && typeof options === "object") {
          hookOptionsObject(options);
        }
        const instance = new (OriginalWidget as any)(options, ...args);
        registerActiveWidget(instance, options);
        return instance;
      }

      PatchedWidget.prototype = (OriginalWidget as any).prototype;
      Object.assign(PatchedWidget, OriginalWidget);
      ((PatchedWidget as unknown) as Record<string, unknown>).__terminalWrapped = true;

      return PatchedWidget;
    };

    if (targetTv.widget) {
      targetTv.widget = wrapWidgetConstructor(targetTv.widget);
    } else {
      let currentWidget = targetTv.widget;
      try {
        Object.defineProperty(targetTv, "widget", {
          configurable: true,
          enumerable: true,
          get: () => currentWidget,
          set: (w) => {
            currentWidget = wrapWidgetConstructor(w);
          },
        });
      } catch {
        targetTv.widget = wrapWidgetConstructor(currentWidget);
      }
    }
  };

  if (tv) {
    hookWidget(tv);
  } else {
    try {
      Object.defineProperty(window, "TradingView", {
        configurable: true,
        enumerable: true,
        get: () => tv,
        set: (val) => {
          tv = val;
          if (tv && typeof tv === "object") {
            hookWidget(tv);
          }
        },
      });
    } catch {}
  }

})();

