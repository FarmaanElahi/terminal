import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "../package.json" with { type: "json" };

export default defineManifest({
  manifest_version: 3,
  name: "Terminal",
  description: "Modern trading terminal sidepanel with TV chart synchronization",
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
  ],
  host_permissions: [
    "*://*.tradingview.com/*",
    "*://tradingview.com/*",
    "*://kite.zerodha.com/*",
    "*://tv.zerodha.com/*",
    "http://localhost:*/*",
    "https://*.workers.dev/*",
    "<all_urls>",
  ],
  content_scripts: [
    {
      matches: ["*://*.tradingview.com/*", "*://tradingview.com/*"],
      js: ["src/content/tv-isolated.ts"],
      run_at: "document_idle",
    },
    {
      matches: ["*://*.tradingview.com/*", "*://tradingview.com/*"],
      js: ["src/content/tv-main.ts"],
      run_at: "document_idle",
      world: "MAIN",
    },
    {
      matches: ["*://kite.zerodha.com/*", "*://tv.zerodha.com/*"],
      js: ["src/pine/content/zerodha-main.ts"],
      run_at: "document_start",
      all_frames: true,
      world: "MAIN",
    },
    {
      matches: ["*://kite.zerodha.com/*"],
      js: ["src/pine/content/broker-overlay.ts"],
      run_at: "document_idle",
    },
  ],
  web_accessible_resources: [
    {
      resources: ["src/tab/index.html", "src/pine/studio/index.html"],
      matches: ["<all_urls>"],
    },
  ],
});
