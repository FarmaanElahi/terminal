import React, { useEffect } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { registerAllWidgets } from "./lib/register-widgets.js";
import { WidgetPortalProvider } from "./components/dashboard/widget-portal.js";
import { AppHeader } from "./components/layout/AppHeader.js";
import { LayoutEngine } from "./components/dashboard/LayoutEngine.js";
import { useLayoutStore } from "./stores/layout-store.js";
import { useSymbolStore } from "./stores/symbol-store.js";
import { usePrefsStore } from "./stores/prefs-store.js";
import { loadPreferences } from "./lib/storage/prefs.js";
import { setupIframeBridge } from "./lib/iframe-bridge.js";
import { KiteOrderDialog } from "./components/widgets/kite/kite-order-dialog.js";

// Ensure all widgets are registered before render
registerAllWidgets();

export function App(): React.ReactElement {
  const theme = useLayoutStore((s) => s.theme);

  useEffect(() => {
    const teardownBridge = setupIframeBridge();
    void useSymbolStore.getState().fetchSymbols();
    void loadPreferences().then((p) => {
      usePrefsStore.getState().initialize(p);
    });

    return () => {
      teardownBridge();
    };
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(theme);
    }
  }, [theme]);

  return (
    <DndProvider backend={HTML5Backend}>
      <WidgetPortalProvider>
        <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground select-none">
          <AppHeader />
          <div className="flex-1 min-h-0 relative">
            <LayoutEngine />
          </div>
          <KiteOrderDialog />
        </div>
      </WidgetPortalProvider>
    </DndProvider>
  );
}
