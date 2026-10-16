/**
 * DynamicPineChart — TradingView Charting Library with Dynamic Pine Script Indicator Engine
 *
 * Implements the State-Preserving Re-initialization Pattern:
 * 1. transpileToPineJS compiles Pine Script to PineJS
 * 2. Registry stores the compiled indicator factory
 * 3. widget.save() captures drawings, timeframe, zoom, and studies snapshot
 * 4. widget.remove() destroys existing DOM instance cleanly
 * 5. new TradingView.widget() re-instantiates with updated custom_indicators_getter and saved_data
 * 6. widget.onChartReady() auto-applies createStudy(indicatorName, false, false)
 */
import React, { useEffect, useRef, useImperativeHandle, forwardRef } from "react";
import { datafeed } from "./datafeed";
import { indicatorRegistry } from "./indicator-registry";
import {
  compilePineScript,
  type CompilationError,
  type CompilationResult,
} from "./pine-transpiler-service";

export interface DynamicPineChartProps {
  symbol?: string;
  interval?: string;
  theme?: "dark" | "light";
  libraryPath?: string;
  onIndicatorApplied?: (name: string) => void;
  onError?: (error: CompilationError) => void;
}

export interface DynamicPineChartHandle {
  applyPineScript: (
    source: string,
    name?: string,
    id?: string
  ) => Promise<{ success: boolean; compilation: CompilationResult }>;
  reloadChart: (studyToApply?: string) => Promise<void>;
  getWidget: () => any;
}

const TV_SCRIPT_SRC = "/proxy/tv/cl/charting_library.standalone.js?v=tt-1";

let scriptLoadingPromise: Promise<void> | null = null;
export function loadTradingViewScript(): Promise<void> {
  if (typeof window !== "undefined" && (window as any).TradingView) {
    return Promise.resolve();
  }
  if (scriptLoadingPromise) {
    return scriptLoadingPromise;
  }

  scriptLoadingPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src*="charting_library.standalone.js"]`);
    if (existing) {
      if ((window as any).TradingView) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () =>
        reject(new Error("Failed to load TradingView charting library"))
      );
      return;
    }

    const script = document.createElement("script");
    script.src = TV_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${TV_SCRIPT_SRC}`));
    document.head.appendChild(script);
  });

  return scriptLoadingPromise;
}

export const DynamicPineChart = forwardRef<DynamicPineChartHandle, DynamicPineChartProps>(
  function DynamicPineChart(
    {
      symbol = "NSE:NIFTY",
      interval = "15",
      theme = "dark",
      libraryPath = "/proxy/tv/cl/",
      onIndicatorApplied,
      onError,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const widgetRef = useRef<any>(null);
    const chartReadyRef = useRef<boolean>(false);
    const activeSymbolRef = useRef<string>(symbol);
    const activeIntervalRef = useRef<string>(interval);
    const isReinitializingRef = useRef<boolean>(false);

    // Capture chart state snapshot via widget.save()
    const captureState = (): Promise<any> => {
      return new Promise((resolve) => {
        const widget = widgetRef.current;
        if (!widget || !chartReadyRef.current) {
          resolve(null);
          return;
        }

        let resolved = false;
        const handleState = (state: any) => {
          if (!resolved) {
            resolved = true;
            resolve(state);
          }
        };

        try {
          const res = widget.save((savedState: any) => handleState(savedState));
          if (res && typeof res.then === "function") {
            res.then(handleState).catch(() => handleState(null));
          }
          // Timeout guard in case the widget save callback doesn't respond
          setTimeout(() => handleState(null), 1000);
        } catch (err) {
          console.warn("[DynamicPineChart] Error capturing chart state:", err);
          handleState(null);
        }
      });
    };

    // Cleanly destroy existing widget instance
    const destroyWidget = (): void => {
      chartReadyRef.current = false;
      if (widgetRef.current) {
        try {
          widgetRef.current.remove();
        } catch (err) {
          console.warn("[DynamicPineChart] widget.remove() warning:", err);
        }
        widgetRef.current = null;
      }
      if (containerRef.current) {
        containerRef.current.innerHTML = "";
      }
    };

    // Instantiate TradingView widget with current indicator factories
    const instantiateWidget = async (
      savedState?: any,
      studyNameToApply?: string
    ): Promise<void> => {
      if (!containerRef.current) return;

      await loadTradingViewScript();

      const TV = (window as any).TradingView;
      if (!TV || !TV.widget) {
        throw new Error("TradingView.widget is not available on window.");
      }

      // Collect active custom indicator factories
      const customIndicatorsGetter = (PineJS: any) => {
        const activeRecords = indicatorRegistry.getActive();
        const indicators: any[] = [];

        for (const record of activeRecords) {
          if (typeof record.factory === "function") {
            try {
              const indicator = record.factory(PineJS);
              if (indicator) {
                // Ensure name and description match record name for TradingView createStudy lookup
                indicator.name = record.name;
                if (indicator.metainfo) {
                  indicator.metainfo.description = record.name;
                  if (!indicator.metainfo.shortDescription) {
                    indicator.metainfo.shortDescription = record.name;
                  }
                }
                indicators.push(indicator);
              }
            } catch (err) {
              console.error("[DynamicPineChart] Error invoking indicator factory:", record.name, err);
            }
          }
        }

        return Promise.resolve(indicators);
      };

      const widgetOptions: any = {
        container: containerRef.current,
        datafeed,
        library_path: libraryPath,
        symbol: activeSymbolRef.current,
        interval: activeIntervalRef.current,
        locale: "en",
        autosize: true,
        theme,
        timezone: "exchange",
        workers: {
          enabled: true,
        },
        custom_indicators_getter: customIndicatorsGetter,
        enabled_features: [
          "study_templates",
          "saveload_separate_drawings_storage",
          "show_symbol_logos",
        ],
        disabled_features: [
          "header_saveload_to_the_cloud",
          "open_account_manager",
          "trading_account_manager",
        ],
        loading_screen: {
          backgroundColor: theme === "dark" ? "#0a0a0a" : "#ffffff",
          foregroundColor: "#3b82f6",
        },
        overrides: {
          "paneProperties.background": theme === "dark" ? "#0a0a0a" : "#ffffff",
          "paneProperties.backgroundType": "solid",
        },
      };

      // Restore complete snapshot of drawings, studies, and zoom
      if (savedState) {
        widgetOptions.saved_data = savedState;
      }

      const widget = new TV.widget(widgetOptions);
      widgetRef.current = widget;

      const handleReady = () => {
        chartReadyRef.current = true;
        isReinitializingRef.current = false;

        try {
          const chart = widget.activeChart();

          // Sync current symbol and timeframe
          chart.onSymbolChanged().subscribe(null, () => {
            const sym = chart.symbol();
            if (sym) activeSymbolRef.current = sym;
          });

          chart.onIntervalChanged().subscribe(null, (newRes: string) => {
            if (newRes) activeIntervalRef.current = newRes;
          });

          // Auto-apply newly added/updated indicator
          if (studyNameToApply) {
            chart.createStudy(studyNameToApply, false, false);
            onIndicatorApplied?.(studyNameToApply);
          }
        } catch (err) {
          console.warn("[DynamicPineChart] onChartReady subscription warning:", err);
        }
      };

      if (typeof widget.chartReady === "function") {
        widget.chartReady().then(handleReady).catch(handleReady);
      } else if (typeof widget.onChartReady === "function") {
        widget.onChartReady(handleReady);
      }
    };

    /**
     * State-Preserving Re-initialization:
     * 1. Compile script
     * 2. Insert/update factory in registry
     * 3. widget.save()
     * 4. widget.remove()
     * 5. new TradingView.widget() with custom_indicators_getter & saved_data
     * 6. widget.activeChart().createStudy(indicatorName)
     */
    const applyPineScript = async (
      source: string,
      name?: string,
      id?: string
    ): Promise<{ success: boolean; compilation: CompilationResult }> => {
      // 1. Compile the script with transpileToPineJS
      const compilation = compilePineScript(source, id, name);

      if (!compilation.success || !compilation.indicatorFactory) {
        if (compilation.error) {
          onError?.(compilation.error);
        }
        return { success: false, compilation };
      }

      // 2. Update or insert the factory into the Indicator Registry
      indicatorRegistry.save({
        id: compilation.id,
        name: compilation.name,
        source,
        isActive: true,
      });

      // 3. Call widget.save() to take snapshot of drawings, zoom, and active studies
      isReinitializingRef.current = true;
      const savedState = await captureState();

      // 4. Call widget.remove() to destroy the existing DOM instance cleanly
      destroyWidget();

      // 5 & 6 & 7. Re-instantiate widget with factories, savedState, and createStudy on ready
      await instantiateWidget(savedState, compilation.name);

      return { success: true, compilation };
    };

    /**
     * Reinitialize chart state with current registry factories
     */
    const reloadChart = async (studyToApply?: string): Promise<void> => {
      isReinitializingRef.current = true;
      const savedState = await captureState();
      destroyWidget();
      await instantiateWidget(savedState, studyToApply);
    };

    useImperativeHandle(
      ref,
      () => ({
        applyPineScript,
        reloadChart,
        getWidget: () => widgetRef.current,
      }),
      []
    );

    // Initial mount
    useEffect(() => {
      let isCancelled = false;

      const init = async () => {
        try {
          await loadTradingViewScript();
          if (isCancelled || !containerRef.current) return;
          await instantiateWidget();
        } catch (err) {
          console.error("[DynamicPineChart] Initialization error:", err);
        }
      };

      void init();

      return () => {
        isCancelled = true;
        destroyWidget();
      };
    }, []);

    return (
      <div
        ref={containerRef}
        style={{
          width: "100%",
          height: "100%",
          backgroundColor: theme === "dark" ? "#0a0a0a" : "#ffffff",
          position: "relative",
        }}
      />
    );
  }
);
