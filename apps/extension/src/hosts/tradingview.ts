import type { ChartHost, SymbolChangePayload } from "./types.js";

export interface SymbolInterval {
  symbol: string;
  interval: string;
}

export interface TradingViewApi {
  getSymbolInterval?: () => SymbolInterval;
  changeSymbol: (symbol: string, interval?: string) => void;
}

declare global {
  interface Window {
    TradingViewApi?: TradingViewApi;
  }
}

/**
 * ChartHost implementation for TradingView (*.tradingview.com).
 * Changes the chart symbol via window.TradingViewApi.changeSymbol.
 */
export const tradingViewHost: ChartHost = {
  id: "tradingview",
  name: "TradingView",
  urlPatterns: ["*://*.tradingview.com/*", "*://tradingview.com/*"],

  canHandle(payload: SymbolChangePayload): boolean {
    return Boolean(payload.symbol?.trim());
  },

  async changeSymbol(tabId: number, payload: SymbolChangePayload): Promise<void> {
    const symbol = payload.symbol.trim();
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [symbol],
      func: (sym) => {
        function applySymbol(attempt = 0) {
          const api = window.TradingViewApi;
          if (api?.changeSymbol) {
            const interval = api.getSymbolInterval?.()?.interval || "D";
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
