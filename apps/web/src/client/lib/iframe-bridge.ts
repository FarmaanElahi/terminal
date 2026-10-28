/**
 * Iframe bridge for @terminal/web.
 *
 * Handles bidirectional postMessage communication between @terminal/web (when
 * running inside an iframe) and its host container (e.g. @terminal/extension sidepanel).
 *
 * Surfaces:
 * 1. Outgoing symbol changes: screener/watchlist/chart selection -> host -> TradingView tabs.
 * 2. Incoming symbol changes: TradingView tabs -> host -> @terminal/web active layout.
 * 3. Backup & restore: host forwards imported Preferences backup -> @terminal/web rehydrates stores.
 * 4. Export preferences: host requests current Preferences snapshot -> @terminal/web responds.
 */

import type { Preferences } from "@terminal/shared";
import { useLayoutStore, type WorkspaceState } from "../stores/layout-store.js";
import { usePrefsStore } from "../stores/prefs-store.js";
import { useSymbolStore } from "../stores/symbol-store.js";
import { loadPreferences, savePreferences } from "./storage/prefs.js";

let isApplyingRemoteSymbol = false;
let bridgeInitialized = false;
let lastEmittedSymbol: string | null = null;
let lastEmittedTime = 0;
let pendingDeferredUnsub: (() => void) | null = null;

export function emitSymbolToParent(symbol: string): void {
  if (typeof window === "undefined" || !window.parent || window.parent === window) {
    return;
  }
  if (isApplyingRemoteSymbol) {
    return;
  }

  // Cancel any pending deferred subscription for a previous symbol
  if (pendingDeferredUnsub) {
    try {
      pendingDeferredUnsub();
    } catch {}
    pendingDeferredUnsub = null;
  }

  // Deduplicate identical emits within 300ms to avoid double-dispatching to parent
  const now = Date.now();
  if (lastEmittedSymbol === symbol && now - lastEmittedTime < 300) {
    return;
  }
  lastEmittedSymbol = symbol;
  lastEmittedTime = now;

  const symbolItem = useSymbolStore.getState().getSymbol(symbol);
  const external_kite_symbol = symbolItem?.external_kite_symbol;

  console.log(
    "[terminal-web:iframe-bridge] postMessage symbolChanged to parent:",
    symbol,
    "external_kite_symbol:",
    external_kite_symbol,
  );
  window.parent.postMessage(
    {
      type: "symbolChanged",
      source: "terminal-web",
      destination: "extension",
      payload: {
        symbol,
        external_kite_symbol,
      },
    },
    "*",
  );

  // If external_kite_symbol was not ready yet (e.g. catalog still fetching), retry once catalog loads
  if (!external_kite_symbol && (symbol.startsWith("NSE:") || symbol.startsWith("BSE:"))) {
    const unsub = useSymbolStore.subscribe((state) => {
      const item = state.getSymbol(symbol);
      if (item?.external_kite_symbol) {
        unsub();
        if (pendingDeferredUnsub === unsub) {
          pendingDeferredUnsub = null;
        }
        console.log(
          "[terminal-web:iframe-bridge] deferred postMessage symbolChanged to parent with external_kite_symbol:",
          symbol,
          item.external_kite_symbol,
        );
        if (typeof window !== "undefined" && window.parent && window.parent !== window) {
          window.parent.postMessage(
            {
              type: "symbolChanged",
              source: "terminal-web",
              destination: "extension",
              payload: {
                symbol,
                external_kite_symbol: item.external_kite_symbol,
              },
            },
            "*",
          );
        }
      }
    });
    pendingDeferredUnsub = unsub;
    setTimeout(() => {
      try {
        unsub();
      } catch {}
      if (pendingDeferredUnsub === unsub) {
        pendingDeferredUnsub = null;
      }
    }, 5000);
  }
}

export function setupIframeBridge(): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (bridgeInitialized) return () => undefined;
  bridgeInitialized = true;

  // 1. Subscribe to layout store symbol changes with anti-echo guard
  const unsubStore = useLayoutStore.subscribe((state, prevState) => {
    const currentSymbol = state.globalContext.symbol;
    const prevSymbol = prevState.globalContext.symbol;
    if (currentSymbol && currentSymbol !== prevSymbol && !isApplyingRemoteSymbol) {
      emitSymbolToParent(currentSymbol);
    }
  });

  // 2. Inbound messages from parent window
  const handleMessage = (event: MessageEvent): void => {
    // Only accept object messages
    if (!event.data || typeof event.data !== "object") return;
    const data = event.data as {
      type?: string;
      source?: string;
      payload?: unknown;
    };

    switch (data.type) {
      case "changeSymbol":
      case "symbolChanged": {
        const payload = data.payload as { symbol?: string } | undefined;
        const symbol = payload?.symbol ?? (typeof data.payload === "string" ? data.payload : undefined);
        if (typeof symbol === "string" && symbol.length > 0) {
          const current = useLayoutStore.getState().globalContext.symbol;
          if (current === symbol) return;

          console.log("[terminal-web:iframe-bridge] applying symbol from parent:", symbol);
          isApplyingRemoteSymbol = true;
          try {
            useLayoutStore.getState().updateGlobalContext({ symbol });
          } finally {
            // Clear flag on next microtask so state sync completes cleanly
            queueMicrotask(() => {
              isApplyingRemoteSymbol = false;
            });
          }
        }
        break;
      }

      case "restorePreferences": {
        const payload = data.payload as { prefs?: Preferences } | Preferences | undefined;
        const prefs = (payload && "prefs" in payload ? payload.prefs : payload) as Preferences | undefined;
        if (prefs && typeof prefs === "object") {
          void (async () => {
            try {
              await savePreferences(prefs);
              usePrefsStore.getState().initialize(prefs);
              if (prefs.layout && typeof prefs.layout === "object") {
                useLayoutStore.getState().initializeLayout(prefs.layout as any, {
                  replaceChartWorkspaces: true,
                });
                try {
                  if (typeof localStorage !== "undefined") {
                    localStorage.setItem("@terminal/layout-state", JSON.stringify(prefs.layout));
                  }
                } catch (e) {
                  console.warn("[terminal:iframe-bridge] failed to persist layout to localStorage:", e);
                }
              }
              if (window.parent && window.parent !== window) {
                window.parent.postMessage(
                  {
                    type: "restorePreferencesSuccess",
                    source: "terminal-web",
                    destination: "extension",
                  },
                  "*",
                );
              }
            } catch (err) {
              console.error("[terminal:iframe-bridge] failed to restore preferences:", err);
              if (window.parent && window.parent !== window) {
                window.parent.postMessage(
                  {
                    type: "restorePreferencesError",
                    source: "terminal-web",
                    destination: "extension",
                    error: err instanceof Error ? err.message : String(err),
                  },
                  "*",
                );
              }
            }
          })();
        }
        break;
      }

      case "requestPreferences": {
        void (async () => {
          try {
            const prefs = await loadPreferences();
            const layoutState = useLayoutStore.getState();
            const prefsState = usePrefsStore.getState();

            const fullPrefs: Preferences = {
              version: 1,
              lists: prefsState.lists,
              columnSets: prefsState.columnSets,
              conditionSets: prefsState.conditionSets,
              formulas: prefsState.formulas,
              alerts: prefsState.alerts,
              settings: prefsState.settings,
              chartStorage: prefsState.chartStorage,
              layout: {
                layouts: layoutState.layouts,
                activeLayoutId: layoutState.activeLayoutId,
                maximizedPaneId: null,
                channelContexts: layoutState.channelContexts,
                globalContext: layoutState.globalContext,
                theme: layoutState.theme,
              },
            };

            if (window.parent && window.parent !== window) {
              window.parent.postMessage(
                {
                  type: "preferencesResponse",
                  source: "terminal-web",
                  destination: "extension",
                  payload: { prefs: fullPrefs },
                },
                "*",
              );
            }
          } catch (err) {
            console.error("[terminal:iframe-bridge] failed to fetch preferences:", err);
          }
        })();
        break;
      }
    }
  };

  window.addEventListener("message", handleMessage);

  // Notify host that terminal-web is mounted and ready
  if (window.parent && window.parent !== window) {
    window.parent.postMessage(
      {
        type: "terminalWebReady",
        source: "terminal-web",
        destination: "extension",
      },
      "*",
    );
  }

  return () => {
    unsubStore();
    window.removeEventListener("message", handleMessage);
    bridgeInitialized = false;
  };
}
