/**
 * PineChart — Companion Content Script (ISOLATED world)
 *
 * Runs across all frames at document_start.
 * Reads chrome.storage.local and bridges saved Pine scripts to the page and localStorage.
 */

(function () {
  "use strict";

  const PINE_SCRIPTS_KEY = "terminal_pine_user_scripts_v1";
  const RUNTIME_STUDIES_STORAGE_KEY = "terminal_pine_runtime_studies_v1";

  function syncScripts(raw: unknown): void {
    const list = Array.isArray(raw)
      ? raw
          .filter(
            (s: { id?: string; code?: string }) =>
              s && s.id && typeof s.code === "string" && s.code.trim()
          )
          .map((s: { id: string; name?: string; code: string }) => ({
            id: s.id,
            name: s.name ?? "Custom Indicator",
            code: s.code,
          }))
      : [];

    try {
      if (list.length > 0) {
        localStorage.setItem(RUNTIME_STUDIES_STORAGE_KEY, JSON.stringify(list));
      } else {
        localStorage.removeItem(RUNTIME_STUDIES_STORAGE_KEY);
      }
    } catch {}

    window.postMessage(
      {
        source: "pinechart-bridge",
        type: "PINE_SYNC_STUDIES",
        payload: list,
      },
      "*"
    );
  }

  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    chrome.storage.local.get([PINE_SCRIPTS_KEY], (res) => {
      syncScripts(res[PINE_SCRIPTS_KEY]);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      if (changes[PINE_SCRIPTS_KEY]) {
        syncScripts(changes[PINE_SCRIPTS_KEY].newValue);
      }
    });
  }

  // Forward TOGGLE_PINE_STUDIO messages from page or iframe to background/tabs
  window.addEventListener("message", (event) => {
    if (!event.data || typeof event.data !== "object") return;
    if (event.data.type === "TOGGLE_PINE_STUDIO") {
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ type: "TOGGLE_PINE_STUDIO" }).catch(() => {});
      }
    }
  });

  // Shortcut inside this frame (Alt+P or Option+P)
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: "TOGGLE_PINE_STUDIO" }).catch(() => {});
        }
      }
    },
    true
  );
})();
