import type { ChartHost, SymbolChangePayload } from "./types.js";

/**
 * ChartHost implementation for TradingView (*.tradingview.com).
 * Changes the chart symbol via window.TradingViewApi.changeSymbol.
 */
export const tradingViewHost: ChartHost = {
  id: "tradingview",
  name: "TradingView",
  urlPatterns: ["*://*.tradingview.com/*", "*://tradingview.com/*"],

  canHandle(payload: SymbolChangePayload): boolean {
    return typeof payload.symbol === "string" && payload.symbol.trim().length > 0;
  },

  async changeSymbol(tabId: number, payload: SymbolChangePayload): Promise<void> {
    const symbol = payload.symbol.trim();
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [symbol],
      func: (sym) => {
        function applySymbol(attempt = 0) {
          const api = (window as any).TradingViewApi;
          if (api && typeof api.changeSymbol === "function") {
            let interval = "D";
            try {
              const intervalInfo = api.getSymbolInterval?.();
              if (intervalInfo && typeof intervalInfo.interval === "string" && intervalInfo.interval.length > 0) {
                interval = intervalInfo.interval;
              }
            } catch {}
            console.log(`[terminal:tradingview] Calling TradingViewApi.changeSymbol("${sym}", "${interval}")`);
            api.changeSymbol(sym, interval);
          } else if (attempt < 10) {
            setTimeout(() => applySymbol(attempt + 1), 250);
          } else {
            console.warn(`[terminal:tradingview] TradingViewApi not available for "${sym}"`);
          }
        }
        applySymbol();
      },
    });
  },
};
