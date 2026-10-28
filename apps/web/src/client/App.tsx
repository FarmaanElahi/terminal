import React, { Suspense, lazy, useEffect } from "react";
import { useInRouterContext, BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useLayoutStore } from "./stores/layout-store.js";
import { useSymbolStore } from "./stores/symbol-store.js";
import { usePrefsStore } from "./stores/prefs-store.js";
import { loadPreferences } from "./lib/storage/prefs.js";
import { setupIframeBridge } from "./lib/iframe-bridge.js";
import { useSession } from "./lib/auth-client.js";
import { AuthView } from "./components/auth/AuthView.js";
import { DashboardPage } from "./pages/dashboard/page.js";

// The chart workspace pulls in the full native charting engine. Keep it out of
// the dashboard/auth entry chunk and load it only when /charts is visited.
const ChartsPage = lazy(() =>
  import("./pages/charts/page.js").then((module) => ({ default: module.ChartsPage })),
);

function RouteFallback(): React.ReactElement {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
        <span className="text-xs text-muted-foreground font-mono">Loading chart workspace...</span>
      </div>
    </div>
  );
}

function AuthGate({ children }: { children: React.ReactNode }): React.ReactElement {
  const { data: session, isPending } = useSession();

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

  if (!session?.user) {
    return <AuthView />;
  }

  return <>{children}</>;
}

export function AppRoutes(): React.ReactElement {
  return (
    <AuthGate>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route
          path="/charts"
          element={
            <Suspense fallback={<RouteFallback />}>
              <ChartsPage />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthGate>
  );
}

export function App(): React.ReactElement {
  const inRouter = useInRouterContext();
  const theme = useLayoutStore((s) => s.theme);
  const { data: session } = useSession();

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

  if (inRouter) {
    return <AppRoutes />;
  }

  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

