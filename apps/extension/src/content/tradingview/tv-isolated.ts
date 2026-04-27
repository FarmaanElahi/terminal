/**
 * Isolated-world content script — injected on every tradingview.com page.
 *
 * Bridges `chrome.runtime` messages and `window.postMessage` events:
 *
 *   - **From SW → page**: any `chrome.runtime.sendMessage` whose
 *     `destination === "page"` is forwarded as a `window.postMessage` so
 *     the MAIN-world script can act on it (e.g. call
 *     `TradingViewApi.changeSymbol(...)`).
 *
 *   - **From page → SW**: any `window.postMessage` whose `destination` is
 *     "side-panel" or "background" is forwarded to the SW via
 *     `chrome.runtime.sendMessage`.
 *
 * No DOM access, no TV API access — that's the MAIN script's job. This
 * script only exists because content scripts in the isolated world can talk
 * to `chrome.runtime` but cannot see page-injected globals like
 * `window.TradingViewApi`, while MAIN-world scripts can see those globals
 * but cannot use `chrome.runtime` directly.
 */

import type { TvBridgeEvent } from "./types.js";

// Idempotency guard. The manifest auto-injects this script on page load,
// but the SW *also* programmatically injects it (via
// `chrome.scripting.executeScript`) into pre-existing tabs that were open
// before the extension was reloaded — otherwise those tabs never receive
// a `chrome.tabs.sendMessage`. The guard ensures the listeners are wired
// at most once even when both injection paths fire.
declare global {
  interface Window {
    __terminalTvIsolatedLoaded?: boolean;
  }
}
if (!window.__terminalTvIsolatedLoaded) {
  window.__terminalTvIsolatedLoaded = true;

  console.log("[terminal:tv-isolated] loaded on", window.location.href);

  // SW → page bridge.
  chrome.runtime.onMessage.addListener((request: TvBridgeEvent) => {
    if (request === null || typeof request !== "object") return;
    if (request.destination === "page") {
      console.log("[terminal:tv-isolated] SW → page:", request);
      window.postMessage(request, "*");
    }
  });

  // Page → SW bridge.
  window.addEventListener("message", (ev: MessageEvent<TvBridgeEvent>) => {
    if (
      ev.source !== window ||
      ev.data === null ||
      typeof ev.data !== "object"
    ) {
      return;
    }
    if (
      ev.data.destination === "side-panel" ||
      ev.data.destination === "background"
    ) {
      void chrome.runtime.sendMessage(ev.data);
    }
  });
}
