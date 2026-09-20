/**
 * Unified Trading Terminal Chart Widget.
 *
 * Embeds the standalone Unified Chart (/chart.html) hosted by terminal-market-data.
 * Communicates via typed postMessage bridge to support two-way symbol synchronization
 * with the screener and other widgets on the same channel.
 */

import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useLayoutStore } from "../../../stores/layout-store.js";
import type { WidgetProps } from "../../../types/layout.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import { httpOriginFromWs } from "../../../lib/protocol.js";
import { ChartBridgeClient } from "./chart-bridge-client.js";

const DEFAULT_MARKET_DATA_URL = "https://terminal-market-data.devfarmaan.workers.dev";
const WS_STORAGE_KEY = "terminal:ws-url";
const CHART_STORAGE_KEY = "terminal:chart-url";

interface UnifiedChartSettings {
  symbol?: string | null;
  interval?: string;
}

/**
 * Resolve the iframe base origin from local storage or defaults.
 */
async function resolveBaseUrl(): Promise<string> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const stored = await chrome.storage.local.get([CHART_STORAGE_KEY, WS_STORAGE_KEY]);
      if (typeof stored[CHART_STORAGE_KEY] === "string" && stored[CHART_STORAGE_KEY].trim().length > 0) {
        return stored[CHART_STORAGE_KEY].trim().replace(/\/$/, "");
      }
      if (typeof stored[WS_STORAGE_KEY] === "string" && stored[WS_STORAGE_KEY].trim().length > 0) {
        const origin = httpOriginFromWs(stored[WS_STORAGE_KEY].trim());
        if (origin) return origin;
      }
    }
  } catch {}

  // In local development environments, prefer localhost:8787 or 5174
  if (typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
    return "http://localhost:8787";
  }

  return DEFAULT_MARKET_DATA_URL;
}

export function UnifiedChartWidget({
  instanceId,
  settings,
}: WidgetProps): React.ReactElement {
  const s = (settings ?? {}) as UnifiedChartSettings;
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(instanceId);
  const theme = useLayoutStore((st) => st.theme);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const bridgeRef = useRef<ChartBridgeClient | null>(null);
  const isReadyRef = useRef<boolean>(false);
  const currentSymbolRef = useRef<string>("NSE:NIFTY");

  const [baseUrl, setBaseUrl] = useState<string | null>(null);

  // Initial symbol to mount with
  const initialSymbol = useMemo(() => {
    return selectedSymbol ?? s.symbol ?? "NSE:NIFTY";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    currentSymbolRef.current = initialSymbol;
    void resolveBaseUrl().then((url) => setBaseUrl(url));
  }, [initialSymbol]);

  // Construct complete iframe URL
  const iframeSrc = useMemo(() => {
    if (!baseUrl) return null;
    const params = new URLSearchParams({
      symbol: initialSymbol,
      interval: s.interval ?? "15",
      theme: theme === "light" ? "light" : "dark",
    });
    return `${baseUrl}/chart.html?${params.toString()}`;
  }, [baseUrl, initialSymbol, s.interval, theme]);

  // Initialize bridge when iframe loads
  const handleIframeLoad = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe?.contentWindow) return;

    if (bridgeRef.current) {
      bridgeRef.current.dispose();
    }

    const bridge = new ChartBridgeClient({
      target: iframe.contentWindow,
      onReady: () => {
        isReadyRef.current = true;
        // Sync symbol if changed while loading
        if (selectedSymbol && selectedSymbol !== currentSymbolRef.current) {
          currentSymbolRef.current = selectedSymbol;
          void bridge.setSymbol(selectedSymbol);
        }
      },
      onSymbolChanged: (newSymbol: string) => {
        if (newSymbol && newSymbol !== currentSymbolRef.current) {
          currentSymbolRef.current = newSymbol;
          setSelectedSymbol(newSymbol);
        }
      },
    });

    bridgeRef.current = bridge;
  }, [selectedSymbol, setSelectedSymbol]);

  // Sync symbol changes from channel (screener, DOM, watchlist)
  useEffect(() => {
    if (!selectedSymbol) return;
    if (selectedSymbol === currentSymbolRef.current) return;

    currentSymbolRef.current = selectedSymbol;
    if (bridgeRef.current && isReadyRef.current) {
      void bridgeRef.current.setSymbol(selectedSymbol);
    }
  }, [selectedSymbol]);

  // Sync theme changes
  useEffect(() => {
    if (bridgeRef.current && isReadyRef.current) {
      void bridgeRef.current.setTheme(theme === "light" ? "light" : "dark");
    }
  }, [theme]);

  // Cleanup bridge on unmount
  useEffect(() => {
    return () => {
      bridgeRef.current?.dispose();
      bridgeRef.current = null;
    };
  }, []);

  return (
    <div className="relative flex h-full w-full flex-col bg-background">
      <div className="relative flex-1 min-h-0">
        {iframeSrc ? (
          <iframe
            ref={iframeRef}
            src={iframeSrc}
            title="Unified Chart"
            onLoad={handleIframeLoad}
            className="h-full w-full border-0"
            allow="fullscreen"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[11px] text-muted-foreground">
            Loading chart…
          </div>
        )}
      </div>
    </div>
  );
}
