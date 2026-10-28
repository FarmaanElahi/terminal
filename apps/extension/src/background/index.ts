/**
 * Background service worker for @terminal/extension.
 *
 * Responsibilities:
 * 1. Open sidepanel on extension icon click.
 * 2. Dispatch symbol changes to registered ChartHosts (TradingView, Zerodha Kite, etc.).
 * 3. Auto-inject the indicator engine into existing supported chart tabs on startup.
 */

import { defaultHostRegistry } from "../hosts/index.js";

/**
 * TradingView charting-library hosts the indicator injector supports.
 * Keep in sync with content_scripts in public/manifest.json.
 */
const CHART_TAB_URL_PATTERNS = [
  "*://kite.zerodha.com/*",
  "*://tv.zerodha.com/*",
  "*://tv.dhan.co/*",
  "*://tv-web.dhan.co/*",
];

// Configure side panel to open on action click
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error("[terminal:extension] setPanelBehavior failed:", err));
}

// Relays messages between extension sidepanel and open chart tabs
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return;

  // Unified symbol change event across all capable hosts
  if (message.type === "change-symbol" && typeof message.symbol === "string") {
    void defaultHostRegistry.dispatchSymbolChange({
      symbol: message.symbol,
      external_kite_symbol:
        typeof message.external_kite_symbol === "string"
          ? message.external_kite_symbol
          : undefined,
    });
    return;
  }

  // Symbol change targeted specifically to TradingView tabs
  if (message.type === "tv-change-symbol" && typeof message.symbol === "string") {
    void defaultHostRegistry.dispatchSymbolChange(
      { symbol: message.symbol },
      "tradingview",
    );
    return;
  }

  // Symbol change targeted specifically to Zerodha Kite tabs
  if (
    message.type === "kite-change-symbol" &&
    typeof message.external_kite_symbol === "string"
  ) {
    void defaultHostRegistry.dispatchSymbolChange(
      {
        symbol: typeof message.symbol === "string" ? message.symbol : "",
        external_kite_symbol: message.external_kite_symbol,
      },
      "zerodha-kite",
    );
    return;
  }
});

async function injectIntoExistingChartTabs(): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ url: CHART_TAB_URL_PATTERNS });
    if (tabs.length === 0) return;
    console.log(
      `[terminal:extension:sw] injecting indicator engine into ${tabs.length} existing chart tab(s)`,
    );
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ["indicator-injector.js"],
          world: "MAIN",
        });
        console.log(
          `[terminal:extension:sw] injected indicator engine into chart tab ${tab.id}`,
        );
      } catch (err) {
        console.warn(
          `[terminal:extension:sw] indicator injection failed for tab ${tab.id}:`,
          err,
        );
      }
    }
  } catch (err) {
    console.warn("[terminal:extension:sw] injectIntoExistingChartTabs failed:", err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void injectIntoExistingChartTabs();
});

void injectIntoExistingChartTabs();

export {};
