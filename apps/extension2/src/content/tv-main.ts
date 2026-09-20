/**
 * MAIN-world content script for TradingView (*.tradingview.com).
 * Runs in the main execution context with direct access to window.TradingViewApi.
 *
 * Flow: Strictly UNIDIRECTIONAL (iframe/extension -> TradingView chart).
 * Listens for "changeSymbol" events from the extension and changes the chart's symbol.
 * Does NOT emit any events back to the extension.
 */

interface TradingViewApiMin {
  getSymbolInterval?: () => { symbol: string; interval: string };
  changeSymbol: (symbol: string, interval: string) => void;
}

declare const TradingViewApi: TradingViewApiMin | undefined;

declare global {
  interface Window {
    TradingViewApi?: TradingViewApiMin;
    __terminalExtension2TvMainLoaded?: boolean;
  }
}

function getTradingViewApi(): TradingViewApiMin | undefined {
  if (typeof window !== "undefined" && window.TradingViewApi && typeof window.TradingViewApi.changeSymbol === "function") {
    return window.TradingViewApi;
  }
  try {
    if (typeof TradingViewApi !== "undefined" && TradingViewApi && typeof TradingViewApi.changeSymbol === "function") {
      return TradingViewApi;
    }
  } catch {
    // ReferenceError if not defined
  }
  return undefined;
}

let retryChangeTimeout: number | undefined = undefined;

function applyChangeSymbol(symbol: string, attempt = 0): void {
  const api = getTradingViewApi();
  if (!api || typeof api.changeSymbol !== "function") {
    if (attempt < 20) {
      console.warn(
        `[terminal:extension2:tv-main] TradingViewApi not ready yet, retrying for "${symbol}" (attempt ${attempt + 1})...`,
      );
      if (typeof window !== "undefined") {
        window.clearTimeout(retryChangeTimeout);
        retryChangeTimeout = window.setTimeout(() => applyChangeSymbol(symbol, attempt + 1), 250);
      }
      return;
    }
    console.error(`[terminal:extension2:tv-main] TradingViewApi not available after 5s for symbol "${symbol}"`);
    return;
  }

  try {
    let interval = "D";
    try {
      const intervalInfo = api.getSymbolInterval?.();
      if (intervalInfo && typeof intervalInfo.interval === "string" && intervalInfo.interval.length > 0) {
        interval = intervalInfo.interval;
      }
    } catch (e) {
      console.warn("[terminal:extension2:tv-main] getSymbolInterval failed, falling back to 'D':", e);
    }

    console.log(`[terminal:extension2:tv-main] calling TradingViewApi.changeSymbol("${symbol}", "${interval}")`);
    api.changeSymbol(symbol, interval);
  } catch (err) {
    console.error("[terminal:extension2:tv-main] changeSymbol failed:", err);
  }
}

function subscribeToBridge(): () => void {
  const cb = (event: MessageEvent): void => {
    if (
      event.source !== window ||
      !event.data ||
      typeof event.data !== "object" ||
      event.data.destination !== "page"
    ) {
      return;
    }

    if (event.data.type === "changeSymbol") {
      const payload = event.data.payload as { symbol?: string } | string | undefined;
      const symbol =
        (payload && typeof payload === "object" ? payload.symbol : undefined) ??
        (typeof payload === "string" ? payload : undefined) ??
        (event.data as { symbol?: string }).symbol;

      if (typeof symbol === "string" && symbol.length > 0) {
        console.log("[terminal:extension2:tv-main] bridge received changeSymbol:", symbol);
        applyChangeSymbol(symbol);
      }
    }
  };

  window.addEventListener("message", cb);
  return () => window.removeEventListener("message", cb);
}

function initTvMain(): void {
  console.log("[terminal:extension2:tv-main] initializing unidirectional bridge listener (iframe -> TV only)");
  const unsubBridge = subscribeToBridge();

  window.addEventListener("beforeunload", () => {
    unsubBridge();
  });
}

if (typeof window !== "undefined") {
  if (!window.__terminalExtension2TvMainLoaded) {
    window.__terminalExtension2TvMainLoaded = true;
    initTvMain();
  }
}

export {};
