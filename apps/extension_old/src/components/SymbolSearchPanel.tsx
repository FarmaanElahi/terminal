/**
 * Reusable "search a symbol and pick it" panel — input + debounced
 * `bus.search()` + clickable result list. Used inline by the list-editor
 * to add symbols interactively (rather than pasting), and reused by
 * anything else that needs a search-pick affordance.
 *
 * The component is intentionally stateless about *what happens on pick* —
 * the parent gets a `(symbol) => void` callback. It does carry the set
 * of "currently selected" symbols though, so each result row can
 * indicate whether it's already in the list (greyed-out + ✓).
 */

import { Check, Search } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { getBusClient } from "../lib/bus-client.js";
import type { SymbolHit } from "../lib/protocol.js";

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
  const [results, setResults] = useState<SymbolHit[]>([]);
  const [searching, setSearching] = useState(false);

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
    const timer = window.setTimeout(async () => {
      try {
        const hits = await getBusClient().search(q, RESULT_LIMIT);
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
  }, [query]);

  const handlePick = (hit: SymbolHit): void => {
    if (currentSet.has(hit.symbol.toUpperCase())) return;
    onPick(hit.symbol);
    // Keep the input — typical UX is "search → tap → search → tap" while
    // the user assembles a list. They can clear with Esc or the X.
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
                const already = currentSet.has(hit.symbol.toUpperCase());
                return (
                  <li
                    key={`${hit.symbol}#${i}`}
                    onClick={() => handlePick(hit)}
                    className={`flex cursor-pointer items-center gap-2 px-2 py-1 text-[11px] ${
                      already
                        ? "cursor-default opacity-50"
                        : "hover:bg-muted/40"
                    }`}
                  >
                    <SymbolHitLogo hit={hit} />
                    <span className="font-mono text-foreground">
                      {hit.symbol}
                    </span>
                    <span className="flex-1 truncate text-muted-foreground">
                      {typeof hit.description === "string"
                        ? hit.description
                        : ""}
                    </span>
                    {already ? (
                      <Check className="h-3 w-3 text-success" />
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

function SymbolHitLogo({ hit }: { hit: SymbolHit }): React.ReactElement {
  const logoid = typeof hit.logoid === "string" ? hit.logoid : null;
  if (logoid === null) {
    const ticker = hit.symbol.slice(hit.symbol.indexOf(":") + 1);
    return (
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[8px] font-semibold uppercase text-primary">
        {ticker.charAt(0)}
      </span>
    );
  }
  return (
    <img
      src={`https://s3-symbol-logo.tradingview.com/${logoid}.svg`}
      alt=""
      loading="lazy"
      className="h-3.5 w-3.5 shrink-0 rounded-full bg-muted/60 object-cover"
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.display = "none";
      }}
    />
  );
}
