/**
 * TradingView Trading Terminal Container.
 *
 * Configures and mounts the TradingView widget inside chart.html,
 * wired to the local save_load_adapter, symbol cache, Upstox datafeed,
 * and typed host RPC bridge.
 */

import { ChartBridge } from "../bridge/chart-bridge.js";
import { WsDatafeed } from "../datafeed/ws-datafeed.js";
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
  private widget: any = null;
  private bridge: ChartBridge;
  private datafeed: WsDatafeed;
  private ready = false;
  private currentSymbol: string;
  private currentResolution: string;

  constructor(opts?: ChartInitOptions) {
    this.chartId =
      opts?.chartId ||
      `ch_${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)}`;
    this.bridge = new ChartBridge();
    this.datafeed = new WsDatafeed(this.chartId);
    this.currentSymbol = opts?.initialSymbol || "NSE:NIFTY";
    this.currentResolution = opts?.initialResolution || "15";

    this.registerBridgeHandlers();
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
      charts_storage_api_version: "1.1",
      load_last_chart: true,
      auto_save_delay: 5,
      enabled_features: [
        "show_symbol_logos",
        "show_symbol_logo_in_legend",
        "show_exchange_logos",
      ],
      disabled_features: [
        "header_saveload_to_the_cloud",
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

    const onWidgetReady = () => {
      this.ready = true;
      document.getElementById("chart_loading")?.classList.add("hidden");
      this.bridge.emit("ready");

      try {
        const chart = this.widget.activeChart();

        chart.onSymbolChanged().subscribe(null, () => {
          const sym = chart.symbol();
          if (sym && sym !== this.currentSymbol) {
            this.currentSymbol = sym;
            this.bridge.emit("symbolChanged", sym);
          }
        });

        chart.onIntervalChanged().subscribe(null, (interval: string) => {
          if (interval !== this.currentResolution) {
            this.currentResolution = interval;
            this.bridge.emit("intervalChanged", interval);
          }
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

  private registerBridgeHandlers(): void {
    this.bridge.registerRpc("setSymbol", async (symbol: string) => {
      if (!this.widget || !this.ready) {
        this.currentSymbol = symbol;
        return;
      }
      this.widget.activeChart().setSymbol(symbol);
      this.currentSymbol = symbol;
    });

    this.bridge.registerRpc("setResolution", async (resolution: string) => {
      if (!this.widget || !this.ready) {
        this.currentResolution = resolution;
        return;
      }
      this.widget.activeChart().setResolution(resolution);
      this.currentResolution = resolution;
    });

    this.bridge.registerRpc("setTheme", async (theme: "dark" | "light") => {
      if (!this.widget) return;
      this.widget.changeTheme(theme);
    });

    this.bridge.registerRpc("applyIndicator", async (args: { name: string; inputs?: any[] }) => {
      if (!this.widget || !this.ready) return;
      return this.widget.activeChart().createStudy(args.name, false, false, args.inputs || []);
    });

    this.bridge.registerRpc("getChartState", async () => {
      if (!this.widget || !this.ready) return null;
      return new Promise((resolve) => {
        this.widget.save((state: any) => resolve(state));
      });
    });

    this.bridge.registerRpc("loadChartState", async (state: any) => {
      if (!this.widget || !this.ready || !state) return;
      this.widget.load(state);
    });

    this.bridge.registerRpc("setUpstoxToken", async (_token: string | null) => {
      // Backend handles broker auth opaquely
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
    this.datafeed.dispose();
    if (this.widget) {
      try {
        this.widget.remove();
      } catch {}
      this.widget = null;
    }
  }
}
