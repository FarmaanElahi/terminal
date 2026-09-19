/**
 * AppHeader — top navigation bar.
 * Shows active symbol, Cmd+K shortcut for command palette, and nav links.
 */
import { Search } from "lucide-react";
import { useLayoutStore } from "../../stores/layout-store";
import { useCommandPaletteStore } from "../../stores/command-palette-store";

export function AppHeader() {
  const activeSymbol = useLayoutStore((s) => s.activeSymbol);
  const toggle = useCommandPaletteStore((s) => s.toggle);

  return (
    <header
      style={{
        height: "40px",
        borderBottom: "1px solid var(--border)",
        background: "var(--card)",
        display: "flex",
        alignItems: "center",
        padding: "0 12px",
        gap: "12px",
        flexShrink: 0,
      }}
    >
      {/* Logo / brand */}
      <span style={{ fontWeight: 600, fontSize: "13px", color: "var(--foreground)", letterSpacing: "0.05em" }}>
        TERMINAL
      </span>

      <div style={{ flex: 1 }} />

      {/* Active symbol */}
      <span style={{ fontSize: "12px", color: "var(--muted-foreground)" }}>
        {activeSymbol}
      </span>

      {/* Command palette trigger */}
      <button
        onClick={toggle}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "6px",
          padding: "4px 10px",
          background: "var(--muted)",
          border: "1px solid var(--border)",
          borderRadius: "5px",
          color: "var(--muted-foreground)",
          cursor: "pointer",
          fontSize: "12px",
        }}
      >
        <Search size={12} />
        <span>Search</span>
        <kbd
          style={{
            fontSize: "10px",
            background: "var(--border)",
            padding: "1px 4px",
            borderRadius: "3px",
          }}
        >
          ⌘K
        </kbd>
      </button>
    </header>
  );
}
