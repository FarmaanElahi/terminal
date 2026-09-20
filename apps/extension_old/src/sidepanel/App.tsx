import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";

import type { Preferences } from "@terminal/shared";

import { useAlertRunner } from "../lib/alert-runner.js";
import { CommandPalette } from "../components/CommandPalette.js";
import { LayoutEngine } from "../components/dashboard/layout-engine.js";
import { WidgetPortalProvider } from "../components/dashboard/widget-portal.js";
import { AppHeader } from "../components/layout/header.js";
import { CreateAlertDialogRoot } from "../components/widgets/alerts/create-alert-dialog.js";
import { KiteAccountsDialog } from "../components/KiteAccountsDialog.js";
import { KiteOrderDialog } from "../components/widgets/kite/kite-order-dialog.js";
import { Toaster } from "../components/ui/sonner.js";
import { getBusClient } from "../lib/bus-client.js";
import {
  hydrateStores,
  subscribeStoresToPrefs,
  subscribeToRemotePrefs,
} from "../lib/prefs-sync.js";
import { registerAllWidgets } from "../lib/register-widgets.js";
import { hydrateKiteStore } from "../stores/kite-store.js";
import { startTelegramConfigSync } from "../stores/telegram-config-store.js";
import { hydrateUpstoxStore } from "../stores/upstox-store.js";
import {
  createDebouncedSaver,
  defaultPreferences,
  loadPreferences,
} from "../lib/storage/prefs.js";
import { useCommandPaletteStore } from "../stores/command-palette-store.js";
import { useLayoutStore } from "../stores/layout-store.js";

// Register widgets once, synchronously, at module load time so the layout
// engine has them ready before its first render.
registerAllWidgets();

/**
 * App root.
 *
 * Boot sequence (all chrome.storage.local-driven, no permission flow):
 *   1. Load `prefs.json` from chrome.storage.local — instant, always
 *      available.
 *   2. `hydrateStores(prefs)` — populate layout-store + prefs-store.
 *   3. `subscribeStoresToPrefs(saver)` — every store mutation
 *      debounce-saves back to chrome.storage.
 *   4. Render AppHeader + LayoutEngine.
 *
 * Cross-machine prefs sharing is handled by Settings → Export / Import,
 * not by a permanent FSA mount. Bulk artifacts (candles, symbols
 * universe) live in IndexedDB — readable from both sidepanel and SW so
 * background work can use them.
 */
export function App(): React.ReactElement {
  return <Workspace />;
}

function Workspace(): React.ReactElement {
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  // Mount the alert runner once. It walks the prefs.alerts list, opens
  // bars + quote subs for each active alert, evaluates on every cache
  // notification, and dispatches notifications/sounds on rising-edge
  // fires. Idempotent — safe to call before prefsLoaded; the runner is
  // a no-op until the alerts array is non-empty.
  useAlertRunner();
  const saver = useMemo(() => createDebouncedSaver(500), []);

  useEffect(() => {
    let cancelled = false;

    const boot = async (): Promise<void> => {
      let prefs: Preferences;
      try {
        prefs = await loadPreferences();
      } catch (err) {
        console.error("[terminal] failed to load prefs:", err);
        prefs = defaultPreferences();
      }
      if (cancelled) return;

      hydrateStores(prefs);
      void hydrateKiteStore();
      void hydrateUpstoxStore();
      setPrefsLoaded(true);
    };
    void boot();
    // Telegram bot config lives outside prefs.json (so the token
    // doesn't leak into Export/Import). Hydrate + subscribe to
    // cross-window changes once at boot.
    const stopTelegramSync = startTelegramConfigSync();

    return () => {
      cancelled = true;
      stopTelegramSync();
    };
  }, []);

  // Wire both stores → prefs.json saver once initial hydration is done.
  // Also subscribe to remote prefs so edits made in another window
  // (sidepanel + full-tab popout running side by side) live-mirror into
  // this realm's stores.
  useEffect(() => {
    if (!prefsLoaded) return;
    const unsubSaver = subscribeStoresToPrefs({ save: saver.save });
    const unsubRemote = subscribeToRemotePrefs();
    return () => {
      unsubSaver();
      unsubRemote();
    };
  }, [prefsLoaded, saver]);

  // Inbound TradingView bridge: when the user changes the symbol on
  // tradingview.com (clicked a different ticker in TV's own watchlist /
  // search), the MAIN-world content script publishes via window.postMessage
  // → ISOLATED script → SW → here. Update the global channel context so
  // every widget in the active layout follows along.
  useEffect(() => {
    if (!prefsLoaded) return;
    const bus = getBusClient();
    return bus.onTvSymbolChanged((symbol) => {
      // Strip exchange prefix if present so simple/color lists match against
      // bare tickers; otherwise keep the symbol verbatim.
      useLayoutStore.getState().updateGlobalContext({ symbol });
    });
  }, [prefsLoaded]);

  // Cmd/Ctrl+K opens the command palette from anywhere in the sidepanel.
  // Captured at the document level so it works even when focus is inside
  // an input field (the palette intentionally pre-empts the host control).
  // Mounted lazily — bind only after prefs hydrate so widgets that the
  // palette can target (lists, layout) actually exist.
  useEffect(() => {
    if (!prefsLoaded) return;
    const handler = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        const { isOpen, setOpen } = useCommandPaletteStore.getState();
        setOpen(!isOpen);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [prefsLoaded]);

  if (!prefsLoaded) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  return (
    // DndProvider sits at the very top so both the layout's tab/pane
    // drag and any widget-internal drag (screener column reorder, etc.)
    // share the same context. WidgetPortalProvider mounts widgets as
    // tree-level siblings (portaled into the panes), so anything below
    // DndProvider — including the portaled widgets — gets the context.
    <DndProvider backend={HTML5Backend}>
      <div className="flex h-dvh flex-col bg-background text-foreground">
        <AppHeader />
        <WidgetPortalProvider>
          <div className="flex-1 overflow-hidden">
            <LayoutEngine />
          </div>
        </WidgetPortalProvider>
        <CommandPalette />
        <KiteOrderDialog />
        <KiteAccountsDialog />
        <CreateAlertDialogRoot />
        <Toaster />
      </div>
    </DndProvider>
  );
}
