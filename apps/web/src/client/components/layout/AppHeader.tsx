import React, { useState } from "react";
import {
  LayoutGrid,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  Moon,
} from "lucide-react";
import { useLayoutStore } from "../../stores/layout-store";
import { useCommandPaletteStore } from "../../stores/command-palette-store";
import { LayoutTabsList } from "../dashboard/layout-tabs-bar";
import { AddWidgetDialog } from "../dashboard/add-widget-dialog";

export function AppHeader(): React.ReactElement {
  const [addWidgetOpen, setAddWidgetOpen] = useState(false);
  const globalSymbol = useLayoutStore((s) => s.globalContext.symbol ?? "NSE:NIFTY");
  const theme = useLayoutStore((s) => s.theme);
  const setTheme = useLayoutStore((s) => s.setTheme);
  const resetLayout = useLayoutStore((s) => s.resetToDefaultLayout);
  const toggleCommandPalette = useCommandPaletteStore((s) => s.toggle);

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <>
      <header className="h-9 shrink-0 flex items-center justify-between px-3 border-b border-border bg-card select-none text-xs gap-3">
        {/* Left Section: Brand & Workspace Tabs */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 font-semibold tracking-wider text-foreground">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" title="Feed Connected" />
            <span className="font-mono text-[13px] text-primary">TERMINAL</span>
          </div>

          <div className="h-4 w-px bg-border/60" />

          {/* Multi-layout switcher */}
          <LayoutTabsList />
        </div>

        {/* Right Section: Add Widget, Reset, Search, Theme */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Add Widget Button */}
          <button
            type="button"
            onClick={() => setAddWidgetOpen(true)}
            className="flex items-center gap-1 h-6 px-2 rounded bg-primary/10 hover:bg-primary/20 text-primary transition-colors text-[11px] font-medium"
            title="Add Widget to Workspace"
          >
            <Plus className="h-3 w-3" />
            <span>Widget</span>
          </button>

          {/* Reset Layout */}
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Reset workspace to default single-chart layout?")) {
                resetLayout();
              }
            }}
            className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            title="Reset Workspace Layout"
          >
            <RotateCcw className="h-3 w-3" />
          </button>

          <div className="h-3.5 w-px bg-border/60 mx-1" />

          {/* Active Symbol Display & Command Palette Trigger */}
          <button
            type="button"
            onClick={toggleCommandPalette}
            className="flex items-center gap-2 h-6 px-2 rounded bg-muted/40 hover:bg-muted/70 border border-border/60 text-muted-foreground hover:text-foreground transition-colors text-[11px]"
            title="Search Symbol or Command (⌘K)"
          >
            <Search className="h-3 w-3 text-muted-foreground" />
            <span className="font-mono font-medium text-foreground">{globalSymbol}</span>
            <kbd className="text-[9px] bg-background/80 border border-border/70 rounded px-1 text-muted-foreground">
              ⌘K
            </kbd>
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors ml-1"
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            {theme === "dark" ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
          </button>
        </div>
      </header>

      {/* Add Widget Modal */}
      <AddWidgetDialog
        open={addWidgetOpen}
        onClose={() => setAddWidgetOpen(false)}
      />
    </>
  );
}
