import { defineManifest } from "@crxjs/vite-plugin";

import pkg from "../package.json" with { type: "json" };

/**
 * Terminal Chrome sidepanel extension (MV3).
 *
 * - Click action → opens sidepanel for the current tab.
 * - Background service worker owns the single WebSocket to the ws-proxy and
 *   a chrome.runtime.Port bus with the sidepanel.
 * - Content scripts on `*.tradingview.com` bridge the screener's selected
 *   symbol to TradingView's chart API:
 *     · `tv-isolated.ts` runs in the isolated world and bridges
 *       chrome.runtime ↔ window.postMessage.
 *     · `tv-main.ts` runs in the MAIN world so it can call
 *       `window.TradingViewApi.changeSymbol(...)` and subscribe to
 *       `chart().onSymbolChanged()`.
 *   See `src/content/tradingview/` for the wire protocol.
 */
export default defineManifest({
  manifest_version: 3,
  name: "Terminal",
  description: "Trading workspace sidepanel — watchlist, screener, alerts",
  version: pkg.version,
  action: {
    default_title: "Open Terminal",
  },
  side_panel: {
    default_path: "src/sidepanel/index.html",
  },
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  permissions: [
    "sidePanel",
    "storage",
    "notifications",
    "scripting",
    "tabs",
    "alarms",
    "identity",
  ],
  host_permissions: [
    "wss://tv-realtime.devfarmaan.workers.dev/*",
    "ws://localhost:8787/*",
    "https://tv-realtime.devfarmaan.workers.dev/*",
    "http://localhost:8787/*",
    "https://kite-realtime.devfarmaan.workers.dev/*",
    "http://localhost:8788/*",
    "wss://ws.kite.trade/*",
    "https://api.kite.trade/*",
    "*://*.tradingview.com/*",
  ],
  content_scripts: [
    {
      matches: ["*://*.tradingview.com/*"],
      js: ["src/content/tradingview/tv-isolated.ts"],
      run_at: "document_idle",
    },
    {
      matches: ["*://*.tradingview.com/*"],
      js: ["src/content/tradingview/tv-main.ts"],
      run_at: "document_idle",
      world: "MAIN",
    },
  ],
});
