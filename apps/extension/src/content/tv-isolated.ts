/**
 * Isolated-world content script for TradingView (*.tradingview.com).
 *
 * Bridges chrome.runtime messages with window.postMessage events:
 * 1. SW -> page: Forward changeSymbol to MAIN world.
 * 2. Page -> SW: Forward symbolChanged from MAIN world to extension.
 */

declare global {
  interface Window {
    __terminalExtension2TvIsolatedLoaded?: boolean;
  }
}

if (!window.__terminalExtension2TvIsolatedLoaded) {
  window.__terminalExtension2TvIsolatedLoaded = true;

  console.log("[terminal:extension2:tv-isolated] loaded on", window.location.href);

  // SW -> page bridge (forward changeSymbol to MAIN world)
  chrome.runtime.onMessage.addListener((request) => {
    if (!request || typeof request !== "object") return;
    if (request.destination === "page") {
      console.log("[terminal:extension2:tv-isolated] SW -> page forwarding:", request);
      window.postMessage(request, "*");
    }
  });
}

export {};
