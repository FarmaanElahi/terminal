/**
 * Zerodha Kite — TradingView Charting Library Interceptor (MAIN world)
 *
 * Runs at document_start in the MAIN page execution context.
 * Traps window.TradingView and TradingView.widget before Zerodha's initialization scripts execute,
 * chaining Zerodha's custom_indicators_getter with our custom indicator engine.
 */

(function () {
  "use strict";

  if (window.__kiteTvInterceptorInstalled) {
    return;
  }
  window.__kiteTvInterceptorInstalled = true;

  console.log("%c[KiteIndicatorEngine]%c Interceptor loaded at document_start in MAIN world.", "color: #3b82f6; font-weight: bold;", "");

  const STORAGE_KEY = "tradingview_dynamic_pine_indicators_v1";
  const CONFIG_KEY = "kite_indicator_engine_config_v1";

  // Color mapping constant matching Pine Script standard colors
  const COLOR_MAP = {
    blue: "#2962FF",
    yellow: "#FFEB3B",
    green: "#4CAF50",
    red: "#FF5252",
    orange: "#FF9800",
    purple: "#9C27B0",
    white: "#FFFFFF",
    black: "#000000",
    gray: "#9E9E9E",
    teal: "#009688",
    aqua: "#00BCD4",
    gold: "#FFD700",
  };

  /**
   * 1. Built-in: Breakout: 5% & >100Cr Turnover
   * Fully native TradingView study with bar_colorer and shapes label
   */
  function createBreakoutStudy(PineJS) {
    return {
      name: "Breakout: 5% & >100Cr Turnover",
      metainfo: {
        _metainfoVersion: 51,
        id: "breakout_5pct_100cr@tv-basicstudies-1",
        name: "Breakout: 5% & >100Cr Turnover",
        description: "Breakout: 5% & >100Cr Turnover",
        shortDescription: "Breakout 5% 100Cr",
        is_price_study: true,
        isCustomIndicator: true,
        plots: [
          {
            id: "bar_colorer",
            type: "bar_colorer",
            palette: "bar_palette",
          },
          {
            id: "breakout_label",
            type: "shapes",
            plottype: "shape_label_up",
            location: "BelowBar",
          },
        ],
        palettes: {
          bar_palette: {
            colors: [
              { name: "Blue" },
              { name: "Yellow" },
              { name: "Green" },
              { name: "Red" },
            ],
            valToIndex: { 0: 0, 1: 1, 2: 2, 3: 3 },
          },
        },
        styles: {
          breakout_label: {
            title: "Breakout Signal",
            histogramBase: 0,
            location: "BelowBar",
            text: "🔥 5% >100Cr",
            textColor: "#000000",
          },
        },
        defaults: {
          palettes: {
            bar_palette: {
              colors: [
                { color: "#2962FF", width: 1, style: 0 },
                { color: "#FFD700", width: 1, style: 0 },
                { color: "#4CAF50", width: 1, style: 0 },
                { color: "#FF5252", width: 1, style: 0 },
              ],
            },
          },
          styles: {
            breakout_label: {
              linestyle: 0,
              visible: true,
              linewidth: 1,
              plottype: "shape_label_up",
              color: "#2962FF",
              transparency: 0,
              trackPrice: false,
              location: "BelowBar",
              text: "🔥 5% >100Cr",
              textColor: "#000000",
            },
          },
          inputs: {
            in_0: 5.0,
            in_1: 100.0,
          },
        },
        inputs: [
          {
            id: "in_0",
            name: "Min % Price Move",
            defval: 5.0,
            type: "float",
            min: 0.1,
            max: 100,
          },
          {
            id: "in_1",
            name: "Min Turnover (Crore)",
            defval: 100.0,
            type: "float",
            min: 1,
            max: 10000,
          },
        ],
      },
      constructor: function () {
        this.main = function (ctx, inputCallback) {
          this._context = ctx;
          this._input = inputCallback;

          const minPct = Number(this._input(0)) || 5.0;
          const minTurnoverCr = Number(this._input(1)) || 100.0;
          const turnoverThreshold = minTurnoverCr * 10000000;

          const Std = PineJS.Std;
          const close = Std.close(this._context);
          const volume = Std.volume(this._context);

          // Track previous close
          if (!this._prevClose) {
            this._prevClose = ctx.new_var(close);
          } else {
            this._prevClose.set(close);
          }
          const prevClose = this._prevClose.get(1);

          let isSignal = false;
          if (prevClose && prevClose > 0 && typeof volume === "number") {
            const pctChange = ((close - prevClose) / prevClose) * 100;
            const turnover = close * volume;
            isSignal = pctChange >= minPct && turnover >= turnoverThreshold;
          }

          // Slot 0 = #2962FF (Blue bar)
          const barColor = isSignal ? 0 : NaN;
          // Valid number draws the label BelowBar
          const shapeVal = isSignal ? 0 : NaN;

          return [barColor, shapeVal];
        };
      },
    };
  }

  /**
   * 2. Built-in: Dynamic Trend Ribbon (Fast EMA 10 & Slow EMA 30)
   */
  function createTrendRibbonStudy(PineJS) {
    return {
      name: "Dynamic Trend Ribbon",
      metainfo: {
        _metainfoVersion: 51,
        id: "dynamic_trend_ribbon@tv-basicstudies-1",
        name: "Dynamic Trend Ribbon",
        description: "Dynamic Trend Ribbon",
        shortDescription: "Trend Ribbon",
        is_price_study: true,
        isCustomIndicator: true,
        plots: [
          { id: "plot_fast", type: "line" },
          { id: "plot_slow", type: "line" },
        ],
        styles: {
          plot_fast: { title: "Fast EMA", histogramBase: 0 },
          plot_slow: { title: "Slow EMA", histogramBase: 0 },
        },
        defaults: {
          styles: {
            plot_fast: {
              linestyle: 0,
              visible: true,
              linewidth: 2,
              plottype: 0,
              trackPrice: false,
              color: "#4CAF50",
            },
            plot_slow: {
              linestyle: 0,
              visible: true,
              linewidth: 2,
              plottype: 0,
              trackPrice: false,
              color: "#FF5252",
            },
          },
          inputs: {
            in_0: 10,
            in_1: 30,
          },
        },
        inputs: [
          { id: "in_0", name: "Fast Length", defval: 10, type: "integer", min: 1, max: 500 },
          { id: "in_1", name: "Slow Length", defval: 30, type: "integer", min: 1, max: 500 },
        ],
      },
      constructor: function () {
        this.main = function (ctx, inputCallback) {
          this._context = ctx;
          this._input = inputCallback;

          const fastLen = Number(this._input(0)) || 10;
          const slowLen = Number(this._input(1)) || 30;

          const Std = PineJS.Std;
          const close = Std.close(this._context);
          const fastEma = Std.ema(close, fastLen, this._context);
          const slowEma = Std.ema(close, slowLen, this._context);

          return [fastEma, slowEma];
        };
      },
    };
  }

  /**
   * Load all custom studies to inject into custom_indicators_getter
   */
  function getMyCustomStudies(PineJS) {
    console.log("[KiteIndicatorEngine] Generating custom studies for PineJS runtime");
    const studies = [];

    try {
      // 1. Always inject the Breakout study
      studies.push(createBreakoutStudy(PineJS));

      // 2. Always inject the Trend Ribbon study
      studies.push(createTrendRibbonStudy(PineJS));

      // 3. Load user-saved indicators from localStorage if present
      const rawStored = localStorage.getItem(STORAGE_KEY);
      if (rawStored) {
        try {
          const list = JSON.parse(rawStored);
          if (Array.isArray(list)) {
            for (const item of list) {
              if (item && item.isActive && item.compiledJs) {
                try {
                  const factoryFn = new Function("PineJS", item.compiledJs);
                  const study = factoryFn(PineJS);
                  if (study) {
                    study.name = item.name;
                    if (study.metainfo) {
                      study.metainfo.description = item.name;
                    }
                    studies.push(study);
                  }
                } catch (compileErr) {
                  console.warn("[KiteIndicatorEngine] Could not instantiate user study:", item.name, compileErr);
                }
              }
            }
          }
        } catch (parseErr) {
          console.warn("[KiteIndicatorEngine] Error parsing stored indicators:", parseErr);
        }
      }
    } catch (err) {
      console.error("[KiteIndicatorEngine] getMyCustomStudies error:", err);
    }

    return studies;
  }

  /**
   * Wrap the TradingView.widget constructor
   */
  function wrapWidgetConstructor(OriginalWidget) {
    if (!OriginalWidget || OriginalWidget.__kiteInterceptorWrapped) {
      return OriginalWidget;
    }

    function KiteInterceptedWidget(options) {
      console.log("%c[KiteIndicatorEngine]%c Intercepting new TradingView.widget(options)", "color: #10b981; font-weight: bold;", "", options);

      if (options && typeof options === "object") {
        const originalGetter = options.custom_indicators_getter;

        // Chain Zerodha's custom_indicators_getter with our custom studies
        options.custom_indicators_getter = function (PineJS) {
          console.log("[KiteIndicatorEngine] custom_indicators_getter called by TradingView Chart");

          const zerodhaPromise =
            typeof originalGetter === "function"
              ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
              : Promise.resolve([]);

          const myCustomPromise = Promise.resolve().then(() => getMyCustomStudies(PineJS));

          return Promise.allSettled([zerodhaPromise, myCustomPromise]).then(([zResult, myResult]) => {
            const zList = zResult.status === "fulfilled" && Array.isArray(zResult.value) ? zResult.value : [];
            const myList = myResult.status === "fulfilled" && Array.isArray(myResult.value) ? myResult.value : [];

            if (zResult.status === "rejected") {
              console.warn("[KiteIndicatorEngine] Zerodha indicators getter threw:", zResult.reason);
            }

            console.log(
              `%c[KiteIndicatorEngine]%c Ready with ${zList.length} Zerodha studies and ${myList.length} Custom studies:`,
              "color: #10b981; font-weight: bold;",
              "",
              myList.map((s) => s.name)
            );

            return [...zList, ...myList];
          });
        };
      }

      // Instantiate Zerodha's chart with augmented options
      const widgetInstance = new OriginalWidget(options);
      window.__kiteActiveWidget = widgetInstance;

      // When chart is ready, check if any custom indicator should auto-apply
      const handleChartReady = () => {
        console.log("%c[KiteIndicatorEngine]%c Chart ready! Custom indicators available in 'Indicators' (fx) dialog.", "color: #3b82f6; font-weight: bold;", "");

        try {
          const chart = typeof widgetInstance.activeChart === "function" ? widgetInstance.activeChart() : null;
          if (!chart) return;

          // Check if auto-apply Breakout indicator is enabled (defaults to true)
          const configRaw = localStorage.getItem(CONFIG_KEY);
          const config = configRaw ? JSON.parse(configRaw) : { autoApplyBreakout: true };

          if (config.autoApplyBreakout) {
            setTimeout(() => {
              try {
                chart.createStudy("Breakout: 5% & >100Cr Turnover", false, false);
                console.log("[KiteIndicatorEngine] Auto-applied 'Breakout: 5% & >100Cr Turnover' to chart.");
              } catch (applyErr) {
                console.warn("[KiteIndicatorEngine] Auto-apply note:", applyErr);
              }
            }, 600);
          }
        } catch (e) {
          console.warn("[KiteIndicatorEngine] onChartReady hook notice:", e);
        }
      };

      if (typeof widgetInstance.onChartReady === "function") {
        widgetInstance.onChartReady(handleChartReady);
      } else if (typeof widgetInstance.chartReady === "function") {
        widgetInstance.chartReady().then(handleChartReady).catch(handleChartReady);
      }

      return widgetInstance;
    }

    // Preserve prototype chain and static functions
    KiteInterceptedWidget.prototype = OriginalWidget.prototype;
    Object.setPrototypeOf(KiteInterceptedWidget, OriginalWidget);
    KiteInterceptedWidget.__kiteInterceptorWrapped = true;

    return KiteInterceptedWidget;
  }

  /**
   * Hook window.TradingView and its widget constructor
   */
  function hookTradingView(tv) {
    if (!tv || typeof tv !== "object" || tv.__kiteHooked) {
      return;
    }
    tv.__kiteHooked = true;

    let _widget = tv.widget;

    Object.defineProperty(tv, "widget", {
      configurable: true,
      enumerable: true,
      get() {
        return _widget;
      },
      set(newWidget) {
        _widget = wrapWidgetConstructor(newWidget);
      },
    });

    if (_widget) {
      _widget = wrapWidgetConstructor(_widget);
    }

    console.log("[KiteIndicatorEngine] Hooked window.TradingView.widget property");
  }

  // 1. Trap window.TradingView using Object.defineProperty
  let _tv = window.TradingView;

  Object.defineProperty(window, "TradingView", {
    configurable: true,
    enumerable: true,
    get() {
      return _tv;
    },
    set(val) {
      _tv = val;
      if (_tv) {
        hookTradingView(_tv);
      }
    },
  });

  if (_tv) {
    hookTradingView(_tv);
  }

  /**
   * Hook Zerodha's options object (e.g. window.tradingview_eea04)
   * Zerodha names the getter getCustomIndicators: t => { ... }
   */
  function hookOptionsObject(opts) {
    if (!opts || typeof opts !== "object" || opts.__kiteHooked) {
      return;
    }
    opts.__kiteHooked = true;

    console.log(
      "%c[KiteIndicatorEngine]%c Intercepted Zerodha chart config object!",
      "color: #10b981; font-weight: bold;",
      "",
      opts
    );

    const originalGetter = opts.getCustomIndicators || opts.custom_indicators_getter;

    const chainedGetter = function (PineJS) {
      console.log(
        "%c[KiteIndicatorEngine]%c getCustomIndicators called by TradingView!",
        "color: #3b82f6; font-weight: bold;",
        ""
      );

      const zerodhaPromise =
        typeof originalGetter === "function"
          ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
          : Promise.resolve([]);

      const myCustomPromise = Promise.resolve().then(() => getMyCustomStudies(PineJS));

      return Promise.allSettled([zerodhaPromise, myCustomPromise]).then(([zResult, myResult]) => {
        const zList = zResult.status === "fulfilled" && Array.isArray(zResult.value) ? zResult.value : [];
        const myList = myResult.status === "fulfilled" && Array.isArray(myResult.value) ? myResult.value : [];

        if (zResult.status === "rejected") {
          console.warn("[KiteIndicatorEngine] Zerodha indicators getter error:", zResult.reason);
        }

        console.log(
          `%c[KiteIndicatorEngine]%c Ready with ${zList.length} Zerodha studies and ${myList.length} Custom studies:`,
          "color: #10b981; font-weight: bold;",
          "",
          myList.map((s) => s.name)
        );

        return [...zList, ...myList];
      });
    };

    // Set BOTH getCustomIndicators and custom_indicators_getter so TradingView picks it up in all versions!
    opts.getCustomIndicators = chainedGetter;
    opts.custom_indicators_getter = chainedGetter;
  }

  /**
   * Trap any window.tradingview_<hash> property (e.g. window.tradingview_eea04)
   */
  function trapContainerProperty(containerId) {
    if (!containerId || window["__trapped_" + containerId]) return;
    window["__trapped_" + containerId] = true;

    let _val = window[containerId];
    if (_val && typeof _val === "object") {
      hookOptionsObject(_val);
    }

    try {
      Object.defineProperty(window, containerId, {
        configurable: true,
        enumerable: true,
        get() {
          return _val;
        },
        set(newVal) {
          _val = newVal;
          if (_val && typeof _val === "object") {
            hookOptionsObject(_val);
          }
        },
      });
    } catch (e) {}
  }

  // Scan and trap existing keys and DOM elements immediately
  function scanAndTrap() {
    // 1. Scan window properties matching tradingview_<hash>
    for (const key of Object.keys(window)) {
      if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
        trapContainerProperty(key);
        if (window[key] && typeof window[key] === "object") {
          hookOptionsObject(window[key]);
        }
      }
    }

    // 2. Scan DOM elements with id starting with tradingview_
    if (typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
      try {
        const els = document.querySelectorAll('[id^="tradingview_"]');
        for (const el of els) {
          if (el && el.id) {
            trapContainerProperty(el.id);
          }
        }
      } catch (e) {}
    }
  }

  scanAndTrap();

  // High-frequency scanner at startup to intercept the moment Zerodha defines tradingview_<hash>
  const startupScanInterval = setInterval(scanAndTrap, 50);
  setTimeout(() => clearInterval(startupScanInterval), 12000);

  // 2. Listen for messages from extension popup or companion bridge
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.source !== "kite-indicator-bridge") {
      return;
    }

    const { type, payload } = event.data;
    if (type === "APPLY_STUDY" && payload?.name) {
      const widget = findActiveWidget();
      if (widget && typeof widget.activeChart === "function") {
        try {
          const chart = widget.activeChart();
          // Remove existing instance first to cleanly update without duplicates
          if (typeof chart.getAllStudies === "function") {
            const allStudies = chart.getAllStudies();
            for (const s of allStudies) {
              if (s.name === payload.name || s.description === payload.name) {
                try {
                  chart.removeEntity(s.id);
                } catch (e) {}
              }
            }
          }
          chart.createStudy(payload.name, false, false);
          console.log(`[KiteIndicatorEngine] Successfully applied/updated study: "${payload.name}"`);
        } catch (err) {
          console.error(`[KiteIndicatorEngine] Failed to apply study "${payload.name}":`, err);
        }
      } else {
        console.warn("[KiteIndicatorEngine] No active widget found to apply study.");
      }
    }
  });

  /**
   * Helper to find the active chart widget on window
   * Checks window.__kiteActiveWidget, window.tradingview_eea04, or any window.tradingview_<hash>
   */
  function findActiveWidget() {
    if (window.__kiteActiveWidget && typeof window.__kiteActiveWidget.activeChart === "function") {
      return window.__kiteActiveWidget;
    }

    // Check for any window.tradingview_* instance assigned by Zerodha
    for (const key of Object.keys(window)) {
      if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
        const candidate = window[key];
        if (candidate && (typeof candidate.activeChart === "function" || typeof candidate.chart === "function")) {
          window.__kiteActiveWidget = candidate;
          window.__kiteWidgetKey = key;
          return candidate;
        }
      }
    }

    return null;
  }

  // Periodic poll to bind window.tradingview_* widget instance as soon as Zerodha instantiates it
  const pollInterval = setInterval(() => {
    const found = findActiveWidget();
    if (found) {
      clearInterval(pollInterval);
      console.log(`%c[KiteIndicatorEngine]%c Detected active Zerodha chart widget at window.${window.__kiteWidgetKey || "tradingview_widget"}`, "color: #10b981; font-weight: bold;", "");
    }
  }, 250);

  // Stop polling after 15 seconds
  setTimeout(() => clearInterval(pollInterval), 15000);

  // Global diagnostics helper available in DevTools console
  window.__kiteIndicatorEngine = {
    version: "1.0.0",
    getWidget: findActiveWidget,
    getChart: () => {
      const w = findActiveWidget();
      return w && typeof w.activeChart === "function" ? w.activeChart() : null;
    },
    applyStudy: (name) => {
      const w = findActiveWidget();
      if (!w) {
        console.error("[KiteIndicatorEngine] Chart widget not found. Open a TradingView chart on Kite first.");
        return;
      }
      const chart = w.activeChart();
      return chart.createStudy(name || "Breakout: 5% & >100Cr Turnover", false, false);
    },
    getCustomStudies: getMyCustomStudies,
  };
})();
