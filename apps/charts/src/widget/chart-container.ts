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
  private autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private captureUnlockAt = 0;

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
      // 1.5-second grace period so TradingView's initial mount doesn't overwrite a loaded layout
      this.captureUnlockAt = Date.now() + 1500;
      document.getElementById("chart_loading")?.classList.add("hidden");
      this.bridge.emit("ready");

      try {
        const chart = this.widget.activeChart();

        // If a specific initialSymbol was passed and differs from the loaded layout's symbol, update it
        if (opts?.initialSymbol && typeof chart.symbol === "function" && chart.symbol() !== opts.initialSymbol) {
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
            this.scheduleAutoSave("symbolChanged");
          }
        });

        chart.onIntervalChanged().subscribe(null, (interval: string) => {
          if (interval !== this.currentResolution) {
            this.currentResolution = interval;
            this.bridge.emit("intervalChanged", interval);
            this.scheduleAutoSave("intervalChanged");
          }
        });

        // Auto-save on study, drawing, or layout changes
        this.widget.subscribe("onAutoSaveNeeded", () => {
          this.scheduleAutoSave("onAutoSaveNeeded");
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

  private scheduleAutoSave(reason: string, delayMs = 1000): void {
    if (!this.widget || !this.ready) return;
    if (Date.now() < this.captureUnlockAt) {
      return;
    }
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
    }
    this.autoSaveTimer = setTimeout(async () => {
      this.autoSaveTimer = null;
      try {
        // widget.save() returns a Promise in newer TV builds (callback form is deprecated).
        const state = await (this.widget.save() as Promise<any>);
        if (!state) return;
        const chart = this.widget.activeChart?.();
        const sym = (typeof chart?.symbol === "function" ? chart.symbol() : null) || this.currentSymbol;
        const res = (typeof chart?.resolution === "function" ? chart.resolution() : null) || this.currentResolution;
        const activeId = localSaveLoadAdapter.getActiveChartId() || "default";
        const activeName = localSaveLoadAdapter.getActiveChartName() || "Default Layout";
        void localSaveLoadAdapter.saveChart({
          id: activeId,
          name: activeName,
          symbol: sym,
          resolution: res,
          content: JSON.stringify(state),
        });
      } catch (err) {
        console.warn(`[ChartContainer] auto-save failed (${reason}):`, err);
      }
    }, delayMs);
  }

  private registerBridgeHandlers(): void {
    this.bridge.registerRpc("setSymbol", async (symbol: string) => {
      if (!this.widget || !this.ready) {
        this.currentSymbol = symbol;
        return;
      }
      this.widget.activeChart().setSymbol(symbol);
      this.currentSymbol = symbol;
      this.scheduleAutoSave("bridgeSetSymbol");
    });

    this.bridge.registerRpc("setResolution", async (resolution: string) => {
      if (!this.widget || !this.ready) {
        this.currentResolution = resolution;
        return;
      }
      this.widget.activeChart().setResolution(resolution);
      this.currentResolution = resolution;
      this.scheduleAutoSave("bridgeSetResolution");
    });

    this.bridge.registerRpc("setTheme", async (theme: "dark" | "light") => {
      if (!this.widget) return;
      this.widget.changeTheme(theme);
    });

    this.bridge.registerRpc("applyIndicator", async (args: { name: string; inputs?: Record<string, any> | any[] }) => {
      if (!this.widget || !this.ready) return;
      // TV requires inputs as a named-key object, not a positional array.
      // If caller passes an array (legacy), pass it through but let TV warn;
      // callers should already migrate to { key: value } shape.
      const inputs = Array.isArray(args.inputs) ? {} : (args.inputs ?? {});
      const res = await this.widget.activeChart().createStudy(args.name, false, false, inputs);
      this.scheduleAutoSave("applyIndicator", 500);
      return res;
    });

    this.bridge.registerRpc("getChartState", async () => {
      if (!this.widget || !this.ready) return null;
      // widget.save(callback) is deprecated — save() now returns a Promise.
      return (this.widget.save() as Promise<any>);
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
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
    this.datafeed.dispose();
    if (this.widget) {
      try {
        this.widget.remove();
      } catch {}
      this.widget = null;
    }
  }
}
