/**
 * ChartWidget — Native React TradingView Chart component in apps/web.
 *
 * Uses the local /proxy/tv/cl/ library and connects to /feed WebSocket
 * via WsDatafeed. No external iframes or market-data /ws connections.
 */
import { useEffect, useRef } from "react";
import { WsDatafeed } from "../../chart/ws-datafeed";

interface ChartWidgetProps {
  symbol: string;
  resolution?: string;
}

declare global {
  interface Window {
    TradingView?: any;
  }
}

// Ensure the standalone charting library script is only injected once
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

export function ChartWidget({ symbol, resolution = "15" }: ChartWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<any>(null);
  const readyRef = useRef(false);

  useEffect(() => {
    let unmounted = false;

    async function initChart() {
      if (!containerRef.current) return;

      try {
        await loadTradingViewScript();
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
          theme: "dark",
          timezone: "Asia/Kolkata",
          loading_screen: {
            backgroundColor: "#0a0a0a",
            foregroundColor: "#1d4ed8",
          },
          overrides: {
            "paneProperties.background": "#0a0a0a",
            "paneProperties.backgroundType": "solid",
          },
        });

        widgetRef.current = widget;

        if (typeof widget.chartReady === "function") {
          widget.chartReady().then(() => {
            if (unmounted) return;
            readyRef.current = true;
          });
        } else if (typeof widget.onChartReady === "function") {
          widget.onChartReady(() => {
            if (unmounted) return;
            readyRef.current = true;
          });
        }
      } catch (err) {
        console.error("[ChartWidget] Failed to initialize TradingView chart:", err);
      }
    }

    void initChart();

    return () => {
      unmounted = true;
      readyRef.current = false;
      try {
        if (widgetRef.current) {
          widgetRef.current.remove();
          widgetRef.current = null;
        }
      } catch {}
    };
  }, []); // Run once on mount

  // Update symbol when it changes in state
  useEffect(() => {
    if (readyRef.current && widgetRef.current) {
      try {
        widgetRef.current.setSymbol(symbol, resolution, () => {});
      } catch (err) {
        console.warn("[ChartWidget] Error setting symbol:", err);
      }
    }
  }, [symbol, resolution]);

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
