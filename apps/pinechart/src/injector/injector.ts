/**
 * PineEngine — Zerodha Kite & TradingView Synchronous Indicator Injector (MAIN world)
 *
 * Built as a standalone IIFE bundle (injector.js).
 * Executes synchronously at document_start in the MAIN page execution context
 * before any page scripts or TradingView runs, chaining Terminal Smart Candles into custom_indicators_getter.
 */

import { PineEngine } from "../engine/pine-engine.js";
import type { BrokerChartOptions } from "../types.js";

declare global {
  interface Window {
    __pineEngineZerodhaPatched?: boolean;
    TradingView?: {
      widget?: unknown;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  }
}

(function () {
  "use strict";

  if (typeof window === "undefined" || window.__pineEngineZerodhaPatched) {
    return;
  }
  window.__pineEngineZerodhaPatched = true;

  console.log(
    "%c[PineEngine]%c Synchronous injector initialized at document_start (MAIN world)",
    "color: #10b981; font-weight: bold;",
    ""
  );

  const pineEngine = new PineEngine();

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
      if (!OriginalWidget || typeof OriginalWidget !== "function" || ((OriginalWidget as unknown) as Record<string, unknown>).__terminalWrapped) {
        return OriginalWidget;
      }

      function PatchedWidget(this: unknown, options: BrokerChartOptions, ...args: unknown[]) {
        if (options && typeof options === "object") {
          hookOptionsObject(options);
        }
        return new (OriginalWidget as any)(options, ...args);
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
