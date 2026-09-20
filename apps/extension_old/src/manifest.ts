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
    "scripting",
    "tabs",
    "alarms",
    "identity",
  ],
  host_permissions: [
    "wss://terminal-market-data.devfarmaan.workers.dev/*",
    "https://terminal-market-data.devfarmaan.workers.dev/*",
    "wss://tv-realtime.devfarmaan.workers.dev/*",
    "https://tv-realtime.devfarmaan.workers.dev/*",
    "ws://localhost:8787/*",
    "http://localhost:8787/*",
    "ws://localhost:5174/*",
    "http://localhost:5174/*",
    "https://api.kite.trade/*",
    "https://kite.zerodha.com/*",
    "https://api.upstox.com/*",
    "wss://api.upstox.com/*",
    "*://*.tradingview.com/*",
    "https://api.telegram.org/*",
    // NSE's public event-calendar API — filed board-meeting dates for the
    // earnings widget. Fetched by the SW; the host permission is what lets
    // it read the response cross-origin.
    "https://www.nseindia.com/*",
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
  // The same React app also renders as a full browser tab. Marking the HTML
  // as web-accessible lets us open it via chrome.tabs.create + getURL, and
  // tells CRXJS to bundle it as a Vite entry point.
  web_accessible_resources: [
    {
      resources: ["src/tab/index.html"],
      matches: ["<all_urls>"],
    },
  ],
  // No `sandbox` block / `content_security_policy.sandbox`: the chart
  // widget iframes the worker's `GET /widget` route directly. The worker
  // hosts the TradingView Charting Library at a real HTTPS origin so
  // none of MV3's extension-page CSP restrictions apply. The default
  // extension page CSP (`script-src 'self' 'wasm-unsafe-eval'`) doesn't
  // restrict `frame-src`, so the sidepanel can iframe the worker URL
  // without further plumbing — `host_permissions` already covers
  // network access to the worker.
});
