/**
 * PineChart — Background Service Worker
 *
 * Toggles the floating Pine Studio overlay on Zerodha Kite tabs.
 * If not on Kite, opens Pine Studio in a browser tab.
 */

chrome.action.onClicked.addListener(async (tab) => {
  // If user is currently on Zerodha Kite, toggle the floating studio directly
  if (tab.id && tab.url && (tab.url.includes("kite.zerodha.com") || tab.url.includes("tv.zerodha.com"))) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_PINE_STUDIO" });
      return;
    } catch (e) {
      // Tab might have just opened or content script not ready
    }
  }

  // Look for any open Kite tab
  const kiteTabs = await chrome.tabs.query({ url: "*://kite.zerodha.com/*" });
  if (kiteTabs.length > 0 && kiteTabs[0]?.id) {
    await chrome.tabs.update(kiteTabs[0].id, { active: true });
    if (kiteTabs[0].windowId) {
      await chrome.windows.update(kiteTabs[0].windowId, { focused: true });
    }
    await chrome.tabs.sendMessage(kiteTabs[0].id, { type: "TOGGLE_PINE_STUDIO" });
    return;
  }

  // Fallback: open Pine Studio in a tab
  const url = chrome.runtime.getURL("index.html");
  const studioTabs = await chrome.tabs.query({ url: `${url}*` });
  if (studioTabs.length > 0 && studioTabs[0]?.id) {
    await chrome.tabs.update(studioTabs[0].id, { active: true });
    if (studioTabs[0].windowId) {
      await chrome.windows.update(studioTabs[0].windowId, { focused: true });
    }
  } else {
    await chrome.tabs.create({ url });
  }
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "TOGGLE_PINE_STUDIO") {
    const tabId = sender.tab?.id;
    if (tabId) {
      chrome.tabs.sendMessage(tabId, { type: "TOGGLE_PINE_STUDIO" }).catch(() => {});
    }
  }
});
