/**
 * Zerodha Kite — Companion Content Script (ISOLATED world)
 *
 * Runs in the extension's isolated world. Bridges chrome.storage and
 * runtime messages from the extension popup to injector.js (MAIN world).
 */

(function () {
  "use strict";

  // Forward extension popup messages to the MAIN world injector
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== "object") return;

    if (message.type === "APPLY_STUDY") {
      window.postMessage(
        {
          source: "kite-indicator-bridge",
          type: "APPLY_STUDY",
          payload: message.payload,
        },
        "*"
      );
      sendResponse({ success: true });
    }
  });

  // Sync chrome.storage.local changes into page's localStorage
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;

    for (const [key, { newValue }] of Object.entries(changes)) {
      if (newValue !== undefined) {
        window.postMessage(
          {
            source: "kite-indicator-bridge",
            type: "STORAGE_SYNC",
            key,
            value: newValue,
          },
          "*"
        );
      }
    }
  });
})();
