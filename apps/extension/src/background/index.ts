/**
 * Background service worker for @terminal/extension2.
 *
 * Responsibilities:
 * 1. Open sidepanel on extension icon click.
 * 2. Bridge symbol changes between the webapp iframe and open TradingView tabs.
 * 3. Auto-inject content scripts into pre-existing TradingView tabs on install/startup.
 */

// Configure side panel to open on action click
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error("[terminal:extension2] setPanelBehavior failed:", err));
}

// Relays messages between TradingView tabs and the extension sidepanel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return;

  // Symbol change from sidepanel / iframe -> broadcast to TradingView tabs
  if (message.type === "tv-change-symbol" && typeof message.symbol === "string") {
    void broadcastToTvTabs({
      type: "changeSymbol",
      payload: { symbol: message.symbol },
      destination: "page",
    });
    return;
  }
});

async function broadcastToTvTabs(msg: unknown): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({
      url: ["*://*.tradingview.com/*", "*://tradingview.com/*"],
    });
    console.log(
      `[terminal:extension2:sw] broadcasting to ${tabs.length} TV tab(s):`,
      tabs.map((t) => `${t.id}@${t.url}`),
      msg,
    );
    let delivered = 0;
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      try {
        await chrome.tabs.sendMessage(tab.id, msg);
        delivered++;
      } catch (err) {
        console.warn(
          `[terminal:extension2:sw] sendMessage to tab ${tab.id} failed:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    console.log(`[terminal:extension2:sw] delivered to ${delivered}/${tabs.length} tabs`);
  } catch (err) {
    console.warn("[terminal:extension2:sw] broadcastToTvTabs failed:", err);
  }
}

async function injectIntoExistingTvTabs(): Promise<void> {
  try {
    const manifest = chrome.runtime.getManifest();
    const cs = (manifest.content_scripts ?? []) as ReadonlyArray<{
      js?: string[];
      world?: "ISOLATED" | "MAIN";
    }>;
    const isolatedFile = cs.find((entry) => entry.world !== "MAIN")?.js?.[0];
    const mainFile = cs.find((entry) => entry.world === "MAIN")?.js?.[0];

    if (!isolatedFile || !mainFile) {
      console.warn("[terminal:extension2:sw] content scripts missing from manifest");
      return;
    }

    const tabs = await chrome.tabs.query({
      url: ["*://*.tradingview.com/*", "*://tradingview.com/*"],
    });
    if (tabs.length === 0) return;
    console.log(`[terminal:extension2:sw] injecting scripts into ${tabs.length} existing TV tabs`);
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: false },
          files: [isolatedFile],
        });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: false },
          files: [mainFile],
          world: "MAIN",
        });
        console.log(`[terminal:extension2:sw] injected into tab ${tab.id}`);
      } catch (err) {
        console.warn(`[terminal:extension2:sw] injection failed for tab ${tab.id}:`, err);
      }
    }
  } catch (err) {
    console.warn("[terminal:extension2:sw] injectIntoExistingTvTabs failed:", err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void injectIntoExistingTvTabs();
});

void injectIntoExistingTvTabs();

export {};
