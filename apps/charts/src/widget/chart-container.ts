/**
 * TradingView Trading Terminal Container.
 *
 * Configures and mounts the TradingView widget inside chart.html,
 * wired to the local save_load_adapter, symbol cache, Upstox datafeed,
 * and typed host RPC bridge.
 */

import { ChartBridge } from "../bridge/chart-bridge.js";
import { WsChartTransport } from "../datafeed/ws-chart-transport.js";
import { WsDatafeed } from "../datafeed/ws-datafeed.js";
import { getCustomIndicators } from "../indicators/custom-indicators.js";
import { localSaveLoadAdapter } from "../storage/local-save-load-adapter.js";
import { symbolCache } from "../storage/symbol-cache.js";

declare const TradingView: any;

export interface ChartInitOptions {
  chartId?: string;
  containerId?: string;
  initialSymbol?: string;
  initialResolution?: string;
  theme?: "dark" | "light";
  libraryPath?: string;
}

export class ChartContainer {
  public readonly chartId: string;
  public widget: any = null;
  private bridge: ChartBridge;
  private datafeed: WsDatafeed;
  private ready = false;
  private currentSymbol: string;
  private currentResolution: string;
  private autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts?: ChartInitOptions) {
    this.chartId =
      opts?.chartId ||
      `ch_${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)}`;
    this.bridge = new ChartBridge();
    this.datafeed = new WsDatafeed(this.chartId);
    this.currentSymbol = opts?.initialSymbol || "NSE:NIFTY";
    this.currentResolution = opts?.initialResolution || "15";
    this.registerBridgeHandlers();

    // Forward realtime market feed connection status to the host bridge
    WsChartTransport.getInstance().onMarketStatus((status) => {
      this.bridge.emit("marketStatus", status);
    });

    void this.init(opts);
  }

  private async init(opts?: ChartInitOptions): Promise<void> {
    const containerId = opts?.containerId || "tv_chart_container";
    const theme = opts?.theme || "dark";
    const libraryPath = opts?.libraryPath || "/cl/";

    // 1. Ensure symbol cache is loaded
    await symbolCache.load();

    // 2. Wait for TradingView namespace if script is still loading
    if (typeof TradingView === "undefined") {
      await this.waitForTradingView();
    }

    // 3. Initialize TradingView Widget
    this.widget = new TradingView.widget({
      symbol: this.currentSymbol,
      interval: this.currentResolution,
      container: containerId,
      datafeed: this.datafeed,
      library_path: libraryPath,
      locale: "en",
      autosize: true,
      theme,
      timezone: "exchange",
      save_load_adapter: localSaveLoadAdapter,
      load_last_chart: true,
      auto_save_delay: 2,
      custom_indicators_getter: (PineJS: any) => {
        return Promise.resolve(getCustomIndicators(PineJS));
      },
      enabled_features: [
        "study_templates",
        "show_symbol_logos",
        "show_symbol_logo_in_legend",
        "show_exchange_logos",
        "saveload_separate_drawings_storage",
      ],
      disabled_features: [
        "header_saveload_to_the_cloud",
        "show_object_tree",
        "right_toolbar",
        "trading_account_manager",
        "open_account_manager",
        "bottom_widget",
      ],
      loading_screen: {
        backgroundColor: theme === "dark" ? "#09090b" : "#ffffff",
        foregroundColor: "#6366f1",
      },
      overrides: {
        "paneProperties.background": theme === "dark" ? "#09090b" : "#ffffff",
        "paneProperties.backgroundType": "solid",
      },
    });

    // 4. Wire up chart-ready callback
    const onWidgetReady = () => {
      this.ready = true;
      document.getElementById("chart_loading")?.classList.add("hidden");
      this.bridge.emit("ready");

      try {
        const chart = this.widget.activeChart();

        // If a URL-param symbol was explicitly supplied and differs from the loaded layout, update it
        if (
          opts?.initialSymbol &&
          typeof chart.symbol === "function" &&
          chart.symbol() !== opts.initialSymbol
        ) {
          try {
            chart.setSymbol(opts.initialSymbol);
            this.currentSymbol = opts.initialSymbol;
          } catch (err) {
            console.warn("[ChartContainer] setSymbol on init failed:", err);
          }
        }

        chart.onSymbolChanged().subscribe(null, () => {
          const sym = chart.symbol();
          if (sym && sym !== this.currentSymbol) {
            this.currentSymbol = sym;
            this.bridge.emit("symbolChanged", sym);
            this.triggerSave("symbolChanged");
          }
        });

        chart.onIntervalChanged().subscribe(null, (interval: string) => {
          if (interval !== this.currentResolution) {
            this.currentResolution = interval;
            this.bridge.emit("intervalChanged", interval);
            this.triggerSave("intervalChanged");
          }
        });

        // When TradingView detects indicators/drawings/settings changes, trigger onAutoSaveNeeded and then save it
        this.widget.subscribe("onAutoSaveNeeded", () => {
          this.triggerSave("onAutoSaveNeeded");
        });
      } catch (err) {
        console.warn("[ChartContainer] subscribe chart events failed:", err);
      }
    };

    if (typeof this.widget.chartReady === "function") {
      this.widget.chartReady().then(onWidgetReady).catch((err: any) => {
        console.warn("[ChartContainer] chartReady rejected:", err);
        onWidgetReady();
      });
    } else {
      this.widget.onChartReady(onWidgetReady);
    }
  }

  /**
   * Triggers chart saving through TradingView's engine via saveChartToServer().
   * This routes directly through localSaveLoadAdapter.saveChart(chartData).
   */
  public triggerSave(reason = "manual"): void {
    if (!this.widget || !this.ready) return;
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
    }
    this.autoSaveTimer = setTimeout(() => {
      this.autoSaveTimer = null;
      try {
        if (typeof this.widget.saveChartToServer === "function") {
          const res = this.widget.saveChartToServer({
            defaultChartName: "Default Layout",
          });
          if (res && typeof res.catch === "function") {
            res.catch((err: any) => {
              console.warn(`[ChartContainer] saveChartToServer error (${reason}):`, err);
            });
          }
        }
      } catch (err) {
        console.warn(`[ChartContainer] triggerSave error (${reason}):`, err);
      }
    }, 250);
  }

  private registerBridgeHandlers(): void {
    this.bridge.registerRpc("setSymbol", async (symbol: string) => {
      if (!this.widget || !this.ready) {
        this.currentSymbol = symbol;
        return;
      }
      this.widget.activeChart().setSymbol(symbol);
      this.currentSymbol = symbol;
      this.triggerSave("bridgeSetSymbol");
    });

    this.bridge.registerRpc("setResolution", async (resolution: string) => {
      if (!this.widget || !this.ready) {
        this.currentResolution = resolution;
        return;
      }
      this.widget.activeChart().setResolution(resolution);
      this.currentResolution = resolution;
      this.triggerSave("bridgeSetResolution");
    });

    this.bridge.registerRpc("setTheme", async (theme: "dark" | "light") => {
      if (!this.widget) return;
      this.widget.changeTheme(theme);
    });

    this.bridge.registerRpc("applyIndicator", async (args: { name: string; inputs?: Record<string, any> }) => {
      if (!this.widget || !this.ready) return;
      const inputs = Array.isArray(args.inputs) ? {} : (args.inputs ?? {});
      try {
        const res = await this.widget.activeChart().createStudy(args.name, false, false, inputs);
        this.triggerSave("applyIndicator");
        return res;
      } catch (err) {
        console.error("[ChartContainer] createStudy failed:", err);
      }
    });

    this.bridge.registerRpc("getChartState", async () => {
      if (!this.widget || !this.ready) return null;
      return new Promise<any>((resolve) => {
        if (typeof this.widget.save === "function") {
          try {
            const result = this.widget.save((state: any) => resolve(state));
            if (result && typeof result.then === "function") {
              result.then(resolve).catch(() => resolve(null));
            }
          } catch {
            resolve(null);
          }
        } else {
          resolve(null);
        }
      });
    });

    this.bridge.registerRpc("loadChartState", async (state: any) => {
      if (!this.widget || !this.ready || !state) return;
      this.widget.load(state);
    });

    this.bridge.registerRpc("setUpstoxToken", async (_token: string | null) => {
      // Backend handles broker auth opaquely
    });

    this.bridge.registerRpc("getMarketStatus", async () => {
      return WsChartTransport.getInstance().getMarketStatus();
    });
  }

  private waitForTradingView(timeoutMs = 10000): Promise<void> {
    const start = Date.now();
    return new Promise((resolve, reject) => {
      const check = () => {
        if (typeof TradingView !== "undefined") {
          resolve();
          return;
        }
        if (Date.now() - start > timeoutMs) {
          reject(new Error("TradingView library failed to load in time"));
          return;
        }
        setTimeout(check, 50);
      };
      check();
    });
  }

  dispose(): void {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
    localSaveLoadAdapter.dispose();
    this.datafeed.dispose();
    if (this.widget) {
      try {
        this.widget.remove();
      } catch {}
      this.widget = null;
    }
  }
}
