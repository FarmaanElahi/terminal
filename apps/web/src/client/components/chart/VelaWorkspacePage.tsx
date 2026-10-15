import React, { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { VelaWorkspace } from "@luxalgo/vela/workspace";
import { TerminalDataProvider } from "../../chart/terminal-provider.js";
import { useLayoutStore } from "../../stores/layout-store.js";
import { useSymbolStore } from "../../stores/symbol-store.js";

const DEFAULT_SYMBOL = "NSE:NIFTY";
const DEFAULT_TIMEFRAME = "1D";

function sanitizePersistedWorkspace(key: string): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    if (/(?:NSE|BSE):(?=(?:NSE|BSE):)/i.test(raw)) {
      const cleaned = raw.replace(/(?:NSE|BSE):(?=(?:NSE|BSE):)/gi, "");
      localStorage.setItem(key, cleaned);
    }
  } catch (err) {
    console.warn("[VelaWorkspacePage] Error sanitizing persisted state:", err);
  }
}

export function VelaWorkspacePage(): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<VelaWorkspace | null>(null);
  const [searchParams] = useSearchParams();
  const theme = useLayoutStore((s) => s.theme);

  // Symbol is read from ?symbol=... query param with fallback to NSE:NIFTY.
  // Clean any duplicate prefixes like NSE:NSE:INFY -> NSE:INFY
  const rawSymbol = searchParams.get("symbol") || DEFAULT_SYMBOL;
  const symbol = rawSymbol.replace(/(?:NSE|BSE):(?=(?:NSE|BSE):)/gi, "");

  // Eagerly prefetch symbols catalog so logo IDs and metadata are immediately available
  useEffect(() => {
    void useSymbolStore.getState().fetchSymbols();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Sanitize any corrupt duplicate-prefixed symbols from previous session storage
    sanitizePersistedWorkspace("terminal-vela-workspace");
    sanitizePersistedWorkspace("vela-workspace");

    const provider = new TerminalDataProvider();

    const workspace = new VelaWorkspace(container, {
      providers: {
        terminal: () => provider,
      },
      symbol,
      timeframe: DEFAULT_TIMEFRAME,
      timeframes: ["1", "3", "5", "15", "30", "60", "D", "W", "M"],
      timezone: "exchange",
      theme,
      layout: "1",
      persist: "terminal-vela-workspace",
    });

    if (searchParams.has("symbol")) {
      try {
        workspace.active.setSymbol(symbol);
      } catch (err) {
        console.warn("[VelaWorkspacePage] Could not apply explicit URL symbol:", err);
      }
    }

    workspaceRef.current = workspace;

    return () => {
      workspaceRef.current = null;
      try {
        workspace.destroy();
      } catch (err) {
        console.warn("[VelaWorkspacePage] Error during workspace destruction:", err);
      }
      provider.dispose();
    };
  }, [symbol]);

  // Synchronize theme changes with the active Vela workspace
  useEffect(() => {
    if (workspaceRef.current) {
      try {
        workspaceRef.current.setTheme(theme);
      } catch (err) {
        console.warn("[VelaWorkspacePage] Error updating theme:", err);
      }
    }
  }, [theme]);

  return (
    <div
      ref={containerRef}
      data-testid="vela-workspace-container"
      className="w-screen h-screen overflow-hidden bg-background select-none"
      style={{ width: "100vw", height: "100vh" }}
    />
  );
}
