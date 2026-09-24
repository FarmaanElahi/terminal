/**
 * PineChart — Zerodha Kite & TradingView Synchronous Monkey Patcher (MAIN world)
 *
 * Built as a standalone IIFE bundle.
 * Executes synchronously at document_start before any page scripts or TradingView runs.
 */

import { PineEngine } from "../engine/pine-engine.js";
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
    "%c[PineChart:Visual]%c Synchronous injector initialized at document_start (MAIN world)",
    "color: #10b981; font-weight: bold;",
    ""
  );

  const getActiveWidget = (): any => {
    if (window.__pineChartActiveWidget) return window.__pineChartActiveWidget;

    // 1. Zerodha Kite's chartGlobalVars.tvWidget (primary chart widget in tv.zerodha.com)
    const cgv = (window as any).chartGlobalVars;
    if (cgv?.tvWidget && (typeof cgv.tvWidget.activeChart === "function" || typeof cgv.tvWidget.chart === "function")) {
      window.__pineChartActiveWidget = cgv.tvWidget;
      try { if (window.top && window.top !== window) window.top.__pineChartActiveWidget = cgv.tvWidget; } catch {}
      return cgv.tvWidget;
    }

    // 2. Direct tradingViewApi / tvWidget
    const directCandidates = [
      (window as any).tradingViewApi,
      (window as any).tradingviewApi,
      (window as any).tvWidget,
      (window as any)._tvWidget,
    ];
    for (const cand of directCandidates) {
      if (cand && (typeof cand.activeChart === "function" || typeof cand.chart === "function")) {
        window.__pineChartActiveWidget = cand;
        try { if (window.top && window.top !== window) window.top.__pineChartActiveWidget = cand; } catch {}
        return cand;
      }
    }

    // 3. Scan window for any object with activeChart or chart
    for (const key of Object.keys(window)) {
      try {
        const cand = (window as any)[key];
        if (cand && typeof cand === "object" && (typeof cand.activeChart === "function" || typeof cand.chart === "function")) {
          window.__pineChartActiveWidget = cand;
          try { if (window.top && window.top !== window) window.top.__pineChartActiveWidget = cand; } catch {}
          return cand;
        }
      } catch {}
    }

    // 4. Scan parent / top if accessible
    try {
      if (window.parent && window.parent !== window) {
        const pCgv = (window.parent as any).chartGlobalVars;
        if (pCgv?.tvWidget && typeof pCgv.tvWidget.activeChart === "function") {
          return pCgv.tvWidget;
        }
      }
    } catch {}

    return null;
  };

  const getChartApi = () => {
    const w = getActiveWidget();
    if (!w) return null;
    try {
      if (typeof w.activeChart === "function") {
        const c = w.activeChart();
        if (c && (typeof c.createMultipointShape === "function" || typeof c.createShape === "function")) {
          return c;
        }
      }
      if (typeof w.chart === "function") {
        const c = w.chart();
        if (c && (typeof c.createMultipointShape === "function" || typeof c.createShape === "function")) {
          return c;
        }
      }
    } catch {}
    return null;
  };

  const getContainer = () => {
    return (
      document.querySelector(".chart-container") ||
      document.querySelector(".chart-page") ||
      document.querySelector('[id^="tradingview_"]') ||
      document.body
    ) as HTMLElement | null;
  };

  const pineEngine = new PineEngine({
    enableDrawings: true,
    getChartApi,
    getContainer,
  });

  // 1. Immediately load any persisted scripts from localStorage into PineEngine
  try {
    const raw = localStorage.getItem(RUNTIME_STUDIES_STORAGE_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        pineEngine.setScripts(list);
        console.log(
          `%c[PineChart:Visual]%c Loaded ${pineEngine.getScripts().length} persisted user study/studies from localStorage:`,
          "color: #8b5cf6; font-weight: bold;",
          "",
          pineEngine.getScripts().map((s) => s.name)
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
        pineEngine.setScripts(payload);
      } else if (payload.id && typeof payload.code === "string" && payload.code.trim()) {
        pineEngine.setScript(payload.code, payload.name, payload.id);
      }

      // Sync into localStorage
      try {
        const list = pineEngine.getScripts();
        if (list.length > 0) {
          localStorage.setItem(RUNTIME_STUDIES_STORAGE_KEY, JSON.stringify(list));
        } else {
          localStorage.removeItem(RUNTIME_STUDIES_STORAGE_KEY);
        }
      } catch {}
    }
  });

  // 3. Hook broker options object
  function hookOptionsObject(opts: BrokerChartOptions): void {
    pineEngine.hookBrokerOptions(opts);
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
            if (
              typeof (val as any).activeChart === "function" ||
              typeof (val as any).chart === "function"
            ) {
              window.__pineChartActiveWidget = val;
              attachPineButtonToWidget(val);
              pineEngine.commitDrawings();
            }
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

  // 10. Helper to toggle Pine Studio across frames
  function triggerTogglePineStudio(): void {
    console.log(
      "%c[PineChart]%c Toggling Pine Studio from chart button / shortcut",
      "color: #10b981; font-weight: bold;",
      ""
    );
    window.postMessage({ type: "TOGGLE_PINE_STUDIO", source: "pinechart-injector" }, "*");
    try {
      if (window.top && window.top !== window) {
        window.top.postMessage({ type: "TOGGLE_PINE_STUDIO", source: "pinechart-injector" }, "*");
      }
    } catch {}
    try {
      if (window.parent && window.parent !== window && window.parent !== window.top) {
        window.parent.postMessage({ type: "TOGGLE_PINE_STUDIO", source: "pinechart-injector" }, "*");
      }
    } catch {}
  }

  // Keyboard shortcut (Alt+P / Option+P) inside chart window
  window.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        e.stopPropagation();
        triggerTogglePineStudio();
      }
    },
    true
  );

  // 11. Attach Pine Studio button to TradingView widget header toolbar via createButton() API
  function attachPineButtonToWidget(widget: unknown): void {
    if (!widget || typeof widget !== "object") return;
    const w = widget as Record<string, unknown>;
    if (w.__pineButtonAttached) return;

    const tryCreateButton = () => {
      if (w.__pineButtonAttached) return;

      try {
        if (typeof w.createButton === "function") {
          w.__pineButtonAttached = true;
          const btn = (w.createButton as (opts: { align: string }) => HTMLElement)({ align: "right" });
          if (btn) {
            btn.setAttribute("title", "Pine Studio (Alt+P)");
            btn.setAttribute("data-role", "button");
            btn.classList.add("apply-common-tooltip", "pinechart-tv-button");
            btn.innerHTML = `
              <div style="display:flex;align-items:center;gap:4px;padding:0 8px;height:100%;font-weight:600;font-size:12px;color:#10b981;cursor:pointer;user-select:none;">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="16 18 22 12 16 6"></polyline>
                  <polyline points="8 6 2 12 8 18"></polyline>
                </svg>
                <span>Pine</span>
              </div>
            `;

            btn.addEventListener("mouseenter", () => {
              btn.style.backgroundColor = "rgba(16, 185, 129, 0.12)";
            });
            btn.addEventListener("mouseleave", () => {
              btn.style.backgroundColor = "transparent";
            });
            btn.addEventListener("click", (e: MouseEvent) => {
              e.preventDefault();
              e.stopPropagation();
              triggerTogglePineStudio();
            });

            console.log(
              "%c[PineChart]%c Successfully created Pine Studio button in TradingView header toolbar via widget.createButton({ align: 'right' })",
              "color: #10b981; font-weight: bold;",
              ""
            );
          }
        }
      } catch (err) {
        console.warn("[PineChart] Error calling widget.createButton:", err);
      }
    };

    // 1. Try headerReady() Promise (recommended by TradingView documentation)
    if (typeof w.headerReady === "function") {
      try {
        const hr = (w.headerReady as () => Promise<void>)();
        if (hr && typeof hr.then === "function") {
          hr.then(tryCreateButton).catch(() => {});
        }
      } catch {}
    }

    // 2. Also hook onChartReady()
    if (typeof w.onChartReady === "function") {
      try {
        (w.onChartReady as (cb: () => void) => void)(() => {
          tryCreateButton();
          console.log(
            "%c[PineChart:Visual]%c widget.onChartReady fired! Flushing drawings...",
            "color: #10b981; font-weight: bold;",
            ""
          );
          pineEngine.commitDrawings();
        });
      } catch {}
    }

    // 3. Fallback delayed attempts in case events already fired
    setTimeout(tryCreateButton, 600);
    setTimeout(tryCreateButton, 1800);
    setTimeout(tryCreateButton, 3500);

    // 4. Ultimate DOM fallback if createButton is not supported by broker build
    setTimeout(() => {
      if (w.__pineButtonAttached) return;
      try {
        const toolbar = document.querySelector(
          '[data-name="header-toolbar"], [data-role="group"], .group-toolbar, .tv-header'
        );
        if (toolbar && !toolbar.querySelector(".pinechart-tv-button")) {
          w.__pineButtonAttached = true;
          const btn = document.createElement("div");
          btn.setAttribute("title", "Pine Studio (Alt+P)");
          btn.setAttribute("data-role", "button");
          btn.className = "apply-common-tooltip pinechart-tv-button";
          btn.innerHTML = `
            <div style="display:flex;align-items:center;gap:4px;padding:0 8px;height:100%;font-weight:600;font-size:12px;color:#10b981;cursor:pointer;user-select:none;">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="16 18 22 12 16 6"></polyline>
                <polyline points="8 6 2 12 8 18"></polyline>
              </svg>
              <span>Pine</span>
            </div>
          `;
          btn.addEventListener("click", (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            triggerTogglePineStudio();
          });
          toolbar.appendChild(btn);
        }
      } catch {}
    }, 4500);
  }

  // Inject CSS stylesheet for button styling
  try {
    const styleEl = document.createElement("style");
    styleEl.textContent = `
      .pinechart-tv-button {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        height: 28px !important;
        margin: 0 2px !important;
        border-radius: 4px !important;
        cursor: pointer !important;
        transition: background-color 0.15s ease !important;
      }
      .pinechart-tv-button:hover {
        background-color: rgba(16, 185, 129, 0.15) !important;
      }
    `;
    (document.head || document.documentElement).appendChild(styleEl);
  } catch {}

  // 12. Hook window.TradingView and TradingView.widget constructor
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
        ((OriginalWidget as unknown) as Record<string, unknown>).__terminalWrapped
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
        attachPineButtonToWidget(instance);
        return instance;
      }

      InterceptedWidget.prototype = (OriginalWidget as { prototype: unknown }).prototype;
      Object.setPrototypeOf(InterceptedWidget, OriginalWidget);
      ((InterceptedWidget as unknown) as Record<string, unknown>).__terminalWrapped = true;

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

  // 13. Trap and poll window.chartGlobalVars for Zerodha Kite tvWidget
  let _cgv = (window as any).chartGlobalVars;
  try {
    Object.defineProperty(window, "chartGlobalVars", {
      configurable: true,
      enumerable: true,
      get() {
        return _cgv;
      },
      set(newCgv) {
        _cgv = newCgv;
        if (_cgv?.tvWidget) {
          const w = _cgv.tvWidget;
          window.__pineChartActiveWidget = w;
          attachPineButtonToWidget(w);
          pineEngine.commitDrawings();
        }
      },
    });
  } catch {}

  const pollForWidget = () => {
    const w = getActiveWidget();
    if (w) {
      attachPineButtonToWidget(w);
      if (typeof w.onChartReady === "function" && !(w as any).__pineChartReadyHooked) {
        (w as any).__pineChartReadyHooked = true;
        try {
          w.onChartReady(() => {
            attachPineButtonToWidget(w);
            pineEngine.commitDrawings();
          });
        } catch {}
      }
    }
  };

  scanAndTrapContainers();
  pollForWidget();
  const scanInterval = setInterval(scanAndTrapContainers, 5);
  const widgetInterval = setInterval(pollForWidget, 100);
  setTimeout(() => clearInterval(scanInterval), 5000);
  setTimeout(() => clearInterval(widgetInterval), 25000);
})();
