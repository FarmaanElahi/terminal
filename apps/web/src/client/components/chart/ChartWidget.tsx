/**
 * ChartWidget — Native React TradingView Chart component in apps/web.
 *
 * Fully integrated TradingView Charting Library with:
 * - LocalStorage save_load_adapter (chart layouts, study templates, drawings)
 * - Custom indicators (Smart Candle Classifier, RMV)
 * - SymbolCache with ETag conditional hydration & logo support
 * - ChartBridge for typed RPC & channel events
 * - TvRealtimeDatafeed connecting to tv-realtime worker (TradingView data)
 */
import { useEffect, useRef } from "react";
import { ChartBridge } from "../../chart/bridge/chart-bridge.js";
import { localSaveLoadAdapter } from "../../chart/storage/local-save-load-adapter.js";
import { TerminalDatafeed } from "../../chart/terminal-datafeed.js";
import { getSharedTerminalDataProvider } from "../../chart/terminal-provider.js";
import { getCustomIndicators } from "@terminal/shared";
import { useWidgetChannel } from "../../lib/widget-channel.js";
import { useSymbolStore } from "../../stores/symbol-store.js";
import { useAlertsStore } from "../../stores/alerts-store.js";
import { registerChartContextMenu } from "./chart-context-menu.js";
import { ChartAlertLinesManager } from "./chart-alert-lines-manager.js";

export interface ChartWidgetProps {
  instanceId?: string;
  symbol?: string;
  resolution?: string;
  theme?: "dark" | "light";
  settings?: Record<string, unknown>;
  onSettingsChange?: (patch: Record<string, unknown>) => void;
}

interface TradingViewChart {
  symbol(): string;
  setSymbol(symbol: string): void;
  setResolution(resolution: string): void;
  createStudy(
    name: string,
    forceOverlay?: boolean,
    lock?: boolean,
    inputs?: unknown[],
  ): void;
  onSymbolChanged(): { subscribe(target: unknown, callback: () => void): void };
  onIntervalChanged(): {
    subscribe(target: unknown, callback: (interval: string) => void): void;
  };
}

interface TradingViewWidget {
  activeChart(): TradingViewChart;
  saveChartToServer(options?: { defaultChartName?: string }): Promise<unknown>;
  load(state: unknown): void;
  subscribe(event: string, callback: () => void): void;
  remove(): void;
  chartReady?: () => Promise<void>;
  onChartReady?: (callback: () => void) => void;
}

interface TradingViewGlobal {
  widget: new (options: Record<string, unknown>) => TradingViewWidget;
}

declare global {
  interface Window {
    TradingView?: TradingViewGlobal;
  }
}

const TV_SCRIPT_SRC = "/proxy/tv/cl/charting_library.standalone.js?v=tt-1";

let scriptLoadingPromise: Promise<void> | null = null;
function loadTradingViewScript(): Promise<void> {
  if (typeof window !== "undefined" && window.TradingView) {
    return Promise.resolve();
  }
  if (scriptLoadingPromise) {
    return scriptLoadingPromise;
  }

  scriptLoadingPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${TV_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.TradingView) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () =>
        reject(new Error("Failed to load charting library")),
      );
      return;
    }

    const script = document.createElement("script");
    script.src = TV_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error(`Failed to load ${TV_SCRIPT_SRC}`));
    document.head.appendChild(script);
  });

  return scriptLoadingPromise;
}

export function ChartWidget({
  instanceId,
  symbol,
  resolution = "15",
  theme = "dark",
  settings,
  onSettingsChange,
}: ChartWidgetProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<TradingViewWidget | null>(null);
  const readyRef = useRef(false);
  const bridgeRef = useRef<ChartBridge | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const datafeedRef = useRef<TerminalDatafeed | null>(null);
  const linesManagerRef = useRef<ChartAlertLinesManager | null>(null);
  const unsubAlertsRef = useRef<(() => void) | null>(null);
  const unsubContextMenuRef = useRef<(() => void) | null>(null);

  const { channel: _channel, selectedSymbol, setSelectedSymbol } = useWidgetChannel(
    instanceId ?? "",
  );

  // Check URL query parameters for fallback when rendered standalone (e.g. /charts)
  const urlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const urlSymbol = urlParams?.get("symbol") || undefined;
  const urlResolution = urlParams?.get("interval") || urlParams?.get("resolution") || undefined;

  const activeSymbol =
    (instanceId && selectedSymbol ? selectedSymbol : undefined) ||
    symbol ||
    (typeof settings?.symbol === "string" ? settings.symbol : undefined) ||
    urlSymbol ||
    "NSE:NIFTY";
  const activeResolution =
    (typeof settings?.interval === "string" ? settings.interval : undefined) ||
    (typeof settings?.resolution === "string" ? settings.resolution : undefined) ||
    resolution ||
    urlResolution ||
    "15";

  const activeSymbolRef = useRef(activeSymbol);
  activeSymbolRef.current = activeSymbol;

  const triggerSave = (reason = "manual"): void => {
    if (!widgetRef.current || !readyRef.current) return;
    if (autoSaveTimerRef.current !== null) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      try {
        void widgetRef.current
          ?.saveChartToServer({ defaultChartName: "Default Layout" })
          ?.catch((err: unknown) => {
            console.warn(`[ChartWidget] saveChartToServer error (${reason}):`, err);
          });
      } catch (err) {
        console.warn(`[ChartWidget] triggerSave error (${reason}):`, err);
      }
    }, 250);
  };

  useEffect(() => {
    let unmounted = false;

    // Initialize RPC Bridge
    const bridge = new ChartBridge();
    bridgeRef.current = bridge;

    bridge.registerRpc("setSymbol", async (newSymbol: string) => {
      if (!widgetRef.current || !readyRef.current) return;
      try {
        widgetRef.current.activeChart().setSymbol(newSymbol);
        triggerSave("bridgeSetSymbol");
        if (instanceId) {
          setSelectedSymbol(newSymbol);
          onSettingsChange?.({ symbol: newSymbol });
        }
      } catch (err) {
        console.warn("[ChartWidget] bridge setSymbol failed:", err);
      }
    });

    bridge.registerRpc("setResolution", async (newRes: string) => {
      if (!widgetRef.current || !readyRef.current) return;
      try {
        widgetRef.current.activeChart().setResolution(newRes);
        triggerSave("bridgeSetResolution");
        if (instanceId && onSettingsChange) {
          onSettingsChange({ interval: newRes });
        }
      } catch (err) {
        console.warn("[ChartWidget] bridge setResolution failed:", err);
      }
    });

    bridge.registerRpc("createStudy", async (name: string, inputs?: unknown[]) => {
      if (!widgetRef.current || !readyRef.current) return;
      try {
        widgetRef.current.activeChart().createStudy(name, false, false, inputs);
        triggerSave("bridgeCreateStudy");
      } catch (err) {
        console.warn("[ChartWidget] bridge createStudy failed:", err);
      }
    });

    bridge.registerRpc("saveChartState", async () => {
      if (!widgetRef.current || !readyRef.current) return null;
      try {
        return await widgetRef.current.saveChartToServer();
      } catch (err) {
        console.warn("[ChartWidget] bridge saveChartState failed:", err);
        return null;
      }
    });

    bridge.registerRpc("loadChartState", async (state: unknown) => {
      if (!widgetRef.current || !readyRef.current || !state) return;
      widgetRef.current.load(state);
    });

    async function initChart(): Promise<void> {
      if (!containerRef.current) return;

      try {
        // Preload symbol catalog and tradingview library in parallel
        await Promise.all([useSymbolStore.getState().fetchSymbols(), loadTradingViewScript()]);
        if (unmounted || !containerRef.current || !window.TradingView) return;

        const datafeed = new TerminalDatafeed(getSharedTerminalDataProvider());
        datafeedRef.current = datafeed;

        const widget = new window.TradingView.widget({
          symbol: activeSymbol,
          interval: activeResolution,
          container: containerRef.current,
          datafeed,
          library_path: "/proxy/tv/cl/",
          locale: "en",
          autosize: true,
          theme,
          timezone: "exchange",
          save_load_adapter: localSaveLoadAdapter,
          load_last_chart: true,
          auto_save_delay: 2,
          workers: {
            enabled: true,
          },
          custom_indicators_getter: getCustomIndicators,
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
            backgroundColor: theme === "dark" ? "#0a0a0a" : "#ffffff",
            foregroundColor: "#1d4ed8",
          },
          overrides: {
            "paneProperties.background":
              theme === "dark" ? "#0a0a0a" : "#ffffff",
            "paneProperties.backgroundType": "solid",
          },
        });

        widgetRef.current = widget;

        const onReady = (): void => {
          if (unmounted) return;
          readyRef.current = true;
          bridge.emit("ready");

          try {
            const chart = widget.activeChart();

            // Notify bridge on symbol change
            chart.onSymbolChanged().subscribe(null, () => {
              const sym = chart.symbol();
              if (sym) {
                bridge.emit("symbolChanged", sym);
                triggerSave("symbolChanged");
                if (instanceId) {
                  setSelectedSymbol(sym);
                  onSettingsChange?.({ symbol: sym });
                }
              }
            });

            // Notify bridge on interval change
            chart.onIntervalChanged().subscribe(null, (newInterval: string) => {
              if (newInterval) {
                bridge.emit("intervalChanged", newInterval);
                triggerSave("intervalChanged");
                if (instanceId && onSettingsChange) {
                  onSettingsChange({ interval: newInterval });
                }
              }
            });

            // Auto-save on indicator / drawing modifications
            widget.subscribe("onAutoSaveNeeded", () => {
              triggerSave("onAutoSaveNeeded");
            });

            // Native chart alert context menu & alert order lines manager
            unsubContextMenuRef.current = registerChartContextMenu(widget, () => activeSymbolRef.current);
            const linesManager = new ChartAlertLinesManager(widget, activeSymbolRef.current);
            linesManagerRef.current = linesManager;
            const unsubAlerts = useAlertsStore.subscribe((state) => {
              linesManager.syncAlerts(state.alerts);
            });
            unsubAlertsRef.current = unsubAlerts;
          } catch (err) {
            console.warn("[ChartWidget] chart event subscription warning:", err);
          }
        };

        if (typeof widget.chartReady === "function") {
          widget.chartReady().then(onReady).catch((err: unknown) => {
            console.warn("[ChartWidget] chartReady rejected:", err);
            onReady();
          });
        } else if (typeof widget.onChartReady === "function") {
          widget.onChartReady(onReady);
        }
      } catch (err) {
        console.error("[ChartWidget] Failed to initialize TradingView chart:", err);
      }
    }

    void initChart();

    return () => {
      unmounted = true;
      readyRef.current = false;
      if (autoSaveTimerRef.current !== null) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      try {
        datafeedRef.current?.dispose();
        datafeedRef.current = null;
      } catch {}
      unsubAlertsRef.current?.();
      unsubAlertsRef.current = null;
      unsubContextMenuRef.current?.();
      unsubContextMenuRef.current = null;
      linesManagerRef.current?.dispose();
      linesManagerRef.current = null;
      try {
        if (widgetRef.current) {
          widgetRef.current.remove();
          widgetRef.current = null;
        }
      } catch {}
    };
  }, []);

  // Update symbol when it changes in state / props / channel
  useEffect(() => {
    if (readyRef.current && widgetRef.current && activeSymbol) {
      try {
        const chart = widgetRef.current.activeChart();
        if (chart && typeof chart.symbol === "function" && chart.symbol() !== activeSymbol) {
          chart.setSymbol(activeSymbol);
        }
      } catch (err) {
        console.warn("[ChartWidget] Error setting symbol:", err);
      }
    }
    linesManagerRef.current?.setSymbol(activeSymbol);
  }, [activeSymbol]);

  return (
    <div
      ref={containerRef}
      style={{
        width: "100%",
        height: "100%",
        background: "#0a0a0a",
        position: "relative",
      }}
    />
  );
}
