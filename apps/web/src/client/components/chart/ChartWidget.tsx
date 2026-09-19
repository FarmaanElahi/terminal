/**
 * ChartWidget — Native React TradingView Chart component in apps/web.
 *
 * Fully ported from apps/charts:
 * - LocalStorage save_load_adapter (chart layouts, templates, drawings)
 * - Custom indicators (Smart Candle Classifier, RMV)
 * - SymbolCache with ETag conditional hydration & logo support
 * - ChartBridge for typed RPC & events
 * - Native WsDatafeed connecting to /feed WebSocket
 */
import { useEffect, useRef } from "react";
import { WsDatafeed } from "../../chart/ws-datafeed";
import { symbolCache } from "../../chart/storage/symbol-cache";
import { localSaveLoadAdapter } from "../../chart/storage/local-save-load-adapter";
import { getCustomIndicators } from "../../chart/indicators/custom-indicators";
import { ChartBridge } from "../../chart/bridge/chart-bridge";

interface ChartWidgetProps {
  symbol: string;
  resolution?: string;
  theme?: "dark" | "light";
}

declare global {
  interface Window {
    TradingView?: any;
  }
}

let scriptLoadingPromise: Promise<void> | null = null;
function loadTradingViewScript(): Promise<void> {
  if (typeof window !== "undefined" && window.TradingView) {
    return Promise.resolve();
  }
  if (scriptLoadingPromise) {
    return scriptLoadingPromise;
  }

  scriptLoadingPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(
      'script[src="/proxy/tv/cl/charting_library.standalone.js"]',
    );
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
    script.src = "/proxy/tv/cl/charting_library.standalone.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error("Failed to load /proxy/tv/cl/charting_library.standalone.js"));
    document.head.appendChild(script);
  });

  return scriptLoadingPromise;
}

export function ChartWidget({
  symbol,
  resolution = "15",
  theme = "dark",
}: ChartWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<any>(null);
  const readyRef = useRef(false);
  const bridgeRef = useRef<ChartBridge | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerSave = (reason = "manual") => {
    if (!widgetRef.current || !readyRef.current) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      try {
        if (typeof widgetRef.current?.saveChartToServer === "function") {
          const res = widgetRef.current.saveChartToServer({
            defaultChartName: "Default Layout",
          });
          if (res && typeof res.catch === "function") {
            res.catch((err: any) => {
              console.warn(`[ChartWidget] saveChartToServer error (${reason}):`, err);
            });
          }
        }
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
      } catch (err) {
        console.warn("[ChartWidget] bridge setSymbol failed:", err);
      }
    });

    bridge.registerRpc("setResolution", async (newRes: string) => {
      if (!widgetRef.current || !readyRef.current) return;
      try {
        widgetRef.current.activeChart().setResolution(newRes);
        triggerSave("bridgeSetResolution");
      } catch (err) {
        console.warn("[ChartWidget] bridge setResolution failed:", err);
      }
    });

    bridge.registerRpc("setTheme", async (newTheme: "dark" | "light") => {
      if (!widgetRef.current) return;
      try {
        widgetRef.current.changeTheme(newTheme);
      } catch (err) {
        console.warn("[ChartWidget] bridge setTheme failed:", err);
      }
    });

    bridge.registerRpc(
      "applyIndicator",
      async (args: { name: string; inputs?: Record<string, any> }) => {
        if (!widgetRef.current || !readyRef.current) return;
        const inputs = Array.isArray(args.inputs) ? {} : (args.inputs ?? {});
        try {
          const res = await widgetRef.current
            .activeChart()
            .createStudy(args.name, false, false, inputs);
          triggerSave("applyIndicator");
          return res;
        } catch (err) {
          console.error("[ChartWidget] createStudy failed:", err);
        }
      },
    );

    bridge.registerRpc("getChartState", async () => {
      if (!widgetRef.current || !readyRef.current) return null;
      return new Promise<any>((resolve) => {
        if (typeof widgetRef.current.save === "function") {
          try {
            const result = widgetRef.current.save((state: any) => resolve(state));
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

    bridge.registerRpc("loadChartState", async (state: any) => {
      if (!widgetRef.current || !readyRef.current || !state) return;
      widgetRef.current.load(state);
    });

    async function initChart() {
      if (!containerRef.current) return;

      try {
        // Preload symbol catalog and tradingview library in parallel
        await Promise.all([symbolCache.load(), loadTradingViewScript()]);
        if (unmounted || !containerRef.current) return;

        const datafeed = new WsDatafeed();

        const widget = new window.TradingView.widget({
          symbol,
          interval: resolution,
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
          disabled_features: ["header_saveload_to_the_cloud"],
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

        const onReady = () => {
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
              }
            });

            // Notify bridge on interval change
            chart.onIntervalChanged().subscribe(null, (interval: string) => {
              if (interval) {
                bridge.emit("intervalChanged", interval);
                triggerSave("intervalChanged");
              }
            });

            // Auto-save on indicator / drawing modifications
            widget.subscribe("onAutoSaveNeeded", () => {
              triggerSave("onAutoSaveNeeded");
            });
          } catch (err) {
            console.warn("[ChartWidget] chart event subscription warning:", err);
          }
        };

        if (typeof widget.chartReady === "function") {
          widget.chartReady().then(onReady).catch((err: any) => {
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
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      try {
        if (widgetRef.current) {
          widgetRef.current.remove();
          widgetRef.current = null;
        }
      } catch {}
    };
  }, []);

  // Update symbol when it changes in state / props
  useEffect(() => {
    if (readyRef.current && widgetRef.current) {
      try {
        const chart = widgetRef.current.activeChart?.();
        if (chart && typeof chart.symbol === "function" && chart.symbol() !== symbol) {
          chart.setSymbol(symbol);
        }
      } catch (err) {
        console.warn("[ChartWidget] Error setting symbol:", err);
      }
    }
  }, [symbol]);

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
