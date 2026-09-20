/**
 * Reusable "search a symbol and pick it" panel — input + debounced
 * symbol search + clickable result list. Used inline by the list-editor
 * to add symbols interactively (rather than pasting), and reused by
 * anything else that needs a search-pick affordance.
 *
 * Zero non-null assertions (!).
 */

import { Check, Search } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { useSymbolStore, type SymbolItem } from "../../stores/symbol-store";
import { SymbolLogo } from "./symbol-logo";

const SEARCH_DEBOUNCE_MS = 180;
const RESULT_LIMIT = 12;

interface SymbolSearchPanelProps {
  /** Symbols already selected — drives the "already added" indicator. */
  currentSymbols: ReadonlyArray<string>;
  /** Called with the full `EXCHANGE:TICKER` when a result is clicked. */
  onPick: (symbol: string) => void;
  placeholder?: string;
  /** Optional: emit when the user explicitly clears (Esc / X). */
  onClear?: () => void;
}

export function SymbolSearchPanel({
  currentSymbols,
  onPick,
  placeholder = "Search symbol…",
  onClear,
}: SymbolSearchPanelProps): React.ReactElement {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SymbolItem[]>([]);
  const [searching, setSearching] = useState(false);
  const search = useSymbolStore((s) => s.search);

  const currentSet = useMemo(
    () => new Set(currentSymbols.map((s) => s.toUpperCase())),
    [currentSymbols],
  );

  useEffect(() => {
    const q = query.trim();
    if (q.length === 0) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      try {
        const hits = search(q, undefined, undefined, RESULT_LIMIT);
        if (cancelled) return;
        setResults(hits);
      } catch (err) {
        if (cancelled) return;
        console.warn("[symbol-search-panel] search failed:", err);
        setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, search]);

  const handlePick = (hit: SymbolItem): void => {
    if (currentSet.has(hit.s.toUpperCase())) return;
    onPick(hit.s);
  };

  const handleClear = (): void => {
    setQuery("");
    setResults([]);
    onClear?.();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") handleClear();
          }}
          placeholder={placeholder}
          className="h-7 w-full rounded-sm border border-border bg-input pl-7 pr-2 text-xs text-foreground outline-none focus:border-primary"
        />
      </div>
      {query.trim().length === 0 ? null : (
        <div className="max-h-[180px] overflow-y-auto rounded-sm border border-border/60 bg-background/40">
          {searching && results.length === 0 ? (
            <div className="px-2 py-2 text-[11px] text-muted-foreground">
              Searching…
            </div>
          ) : results.length === 0 ? (
            <div className="px-2 py-2 text-[11px] text-muted-foreground">
              No matches.
            </div>
          ) : (
            <ul className="divide-y divide-border/30">
              {results.map((hit, i) => {
                const already = currentSet.has(hit.s.toUpperCase());
                return (
                  <li
                    key={`${hit.s}#${i}`}
                    onClick={() => handlePick(hit)}
                    className={`flex cursor-pointer items-center gap-2 px-2 py-1 text-[11px] ${
                      already
                        ? "cursor-default opacity-50"
                        : "hover:bg-muted/40"
                    }`}
                  >
                    <SymbolLogo
                      symbol={hit.s}
                      logoid={hit.logoid}
                      className="h-3.5 w-3.5"
                    />
                    <span className="font-mono text-foreground">{hit.s}</span>
                    <span className="flex-1 truncate text-muted-foreground">
                      {hit.d}
                    </span>
                    {already ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
