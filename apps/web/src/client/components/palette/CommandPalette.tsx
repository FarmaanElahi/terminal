/**
 * CommandPalette — Cmd+K symbol search dialog.
 * Debounced search against /api/search (TradingView proxy).
 */
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useCommandPaletteStore } from "../../stores/command-palette-store";
import { useLayoutStore } from "../../stores/layout-store";

interface TvSymbol {
  symbol: string;
  full_name: string;
  description: string;
  exchange: string;
  type: string;
}

export function CommandPalette() {
  const { open, query, setOpen, setQuery } = useCommandPaletteStore();
  const setActiveSymbol = useLayoutStore((s) => s.setActiveSymbol);
  const updatePane = useLayoutStore((s) => s.updatePane);

  const [results, setResults] = useState<TvSymbol[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Focus input on open
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
      setResults([]);
      setSelectedIndex(0);
    }
  }, [open]);

  // Global Cmd+K handler
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        useCommandPaletteStore.getState().toggle();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  // Debounced search
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const resp = await fetch(
          `/api/search?q=${encodeURIComponent(query.trim())}`,
        );
        if (resp.ok) {
          const data = (await resp.json()) as { symbols?: TvSymbol[] } | TvSymbol[];
          const symbols = Array.isArray(data) ? data : (data as any).symbols ?? [];
          setResults(symbols.slice(0, 20));
          setSelectedIndex(0);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  function selectSymbol(sym: TvSymbol) {
    const fullSymbol = sym.full_name || `${sym.exchange}:${sym.symbol}`;
    setActiveSymbol(fullSymbol);
    // Update the main pane symbol
    updatePane("main", { symbol: fullSymbol });
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, results.length - 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    }
    if (e.key === "Enter") {
      const selected = results[selectedIndex];
      if (selected) {
        selectSymbol(selected);
      }
    }
  }

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={() => setOpen(false)}
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0,0,0,0.6)",
          zIndex: 100,
        }}
      />

      {/* Dialog */}
      <div
        style={{
          position: "fixed",
          top: "20%",
          left: "50%",
          transform: "translateX(-50%)",
          width: "520px",
          maxWidth: "calc(100vw - 32px)",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "8px",
          zIndex: 101,
          overflow: "hidden",
          boxShadow: "0 20px 60px rgba(0,0,0,0.8)",
        }}
      >
        {/* Search input */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            padding: "12px 16px",
            gap: "10px",
            borderBottom: results.length > 0 ? "1px solid var(--border)" : "none",
          }}
        >
          <Search size={15} color="var(--muted-foreground)" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search symbols... e.g. RELIANCE, NIFTY"
            style={{
              flex: 1,
              background: "transparent",
              border: "none",
              outline: "none",
              color: "var(--foreground)",
              fontSize: "14px",
            }}
          />
          {loading && (
            <span style={{ fontSize: "11px", color: "var(--muted-foreground)" }}>
              Searching…
            </span>
          )}
          <button
            onClick={() => setOpen(false)}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "var(--muted-foreground)",
              display: "flex",
              alignItems: "center",
            }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Results list */}
        {results.length > 0 && (
          <div style={{ maxHeight: "360px", overflowY: "auto" }}>
            {results.map((sym, idx) => (
              <div
                key={`${sym.exchange}:${sym.symbol}`}
                onClick={() => selectSymbol(sym)}
                style={{
                  padding: "9px 16px",
                  cursor: "pointer",
                  background:
                    idx === selectedIndex
                      ? "var(--muted)"
                      : "transparent",
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  borderBottom: "1px solid var(--border)",
                }}
                onMouseEnter={() => setSelectedIndex(idx)}
              >
                {/* Exchange badge */}
                <span
                  style={{
                    fontSize: "10px",
                    padding: "1px 5px",
                    background: "var(--border)",
                    borderRadius: "3px",
                    color: "var(--muted-foreground)",
                    minWidth: "32px",
                    textAlign: "center",
                  }}
                >
                  {sym.exchange}
                </span>

                {/* Symbol + description */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: "13px",
                      fontWeight: 500,
                      color: "var(--foreground)",
                    }}
                    dangerouslySetInnerHTML={{
                      __html: sym.symbol,
                    }}
                  />
                  <div
                    style={{
                      fontSize: "11px",
                      color: "var(--muted-foreground)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {sym.description}
                  </div>
                </div>

                {/* Type */}
                <span
                  style={{
                    fontSize: "10px",
                    color: "var(--muted-foreground)",
                  }}
                >
                  {sym.type}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Empty state */}
        {!loading && query.trim() && results.length === 0 && (
          <div
            style={{
              padding: "24px 16px",
              textAlign: "center",
              color: "var(--muted-foreground)",
              fontSize: "13px",
            }}
          >
            No symbols found for &ldquo;{query}&rdquo;
          </div>
        )}
      </div>
    </>
  );
}
