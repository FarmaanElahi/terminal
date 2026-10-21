import React, { useEffect } from "react";
import { useInRouterContext, BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { Loader2 } from "lucide-react";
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
import { Toaster } from "./components/ui/toast.js";
import { useSession } from "./lib/auth-client.js";
import { AuthView } from "./components/auth/AuthView.js";

// Ensure all widgets are registered before render
registerAllWidgets();

function DashboardView(): React.ReactElement {
  return (
    <DndProvider backend={HTML5Backend}>
      <WidgetPortalProvider>
        <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground select-none">
          <AppHeader />
          <div className="flex-1 min-h-0 relative">
            <LayoutEngine />
          </div>
          <KiteOrderDialog />
          <Toaster />
        </div>
      </WidgetPortalProvider>
    </DndProvider>
  );
}

export function AppRoutes(): React.ReactElement {
  return (
    <Routes>
      <Route path="/" element={<DashboardView />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App(): React.ReactElement {
  const inRouter = useInRouterContext();
  const theme = useLayoutStore((s) => s.theme);
  const { data: session, isPending } = useSession();

  useEffect(() => {
    if (!session?.user) return;

    const teardownBridge = setupIframeBridge();
    void useSymbolStore.getState().fetchSymbols();
    void loadPreferences().then((p) => {
      usePrefsStore.getState().initialize(p);
    });

    // Listen for service worker push notification clicks
    const handleSwMessage = (event: MessageEvent): void => {
      if (event.data?.type === "SELECT_SYMBOL" && typeof event.data.symbol === "string") {
        useLayoutStore.getState().updateGlobalContext({ symbol: event.data.symbol });
      }
    };
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
      void navigator.serviceWorker.register("/sw.js").then((reg) => {
        void reg.update();
      });
    }

    return () => {
      teardownBridge();
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, [session?.user]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(theme);
    }
  }, [theme]);

  // While validating session
  if (isPending) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background text-foreground select-none">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <span className="text-xs text-muted-foreground font-mono">Verifying terminal credentials...</span>
        </div>
      </div>
    );
  }

  // If not authenticated, render Passkey login / registration view
  if (!session?.user) {
    return <AuthView />;
  }

  if (inRouter) {
    return <AppRoutes />;
  }

  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

