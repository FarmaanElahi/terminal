/**
 * Symbol picker for Kite Order Dialog in @terminal/web.
 * Searches symbols via useSymbolStore or allows manual entry for F&O / commodities.
 * Zero non-null assertions (!).
 */

import React, { useState, useEffect, useRef } from "react";
import { Check, Pencil, Search, X } from "lucide-react";
import { useSymbolStore, type SymbolItem } from "../../../stores/symbol-store.js";

export const EXCHANGES = ["NSE", "BSE", "NFO", "BFO", "CDS", "BCD", "MCX"] as const;
export type Exchange = (typeof EXCHANGES)[number];

interface Props {
  exchange: Exchange;
  tradingsymbol: string;
  onChange: (next: { exchange: Exchange; tradingsymbol: string }) => void;
  manual: boolean;
  onModeChange: (next: { manual: boolean }) => void;
  inputClass: string;
}

export function KiteSymbolSearch({
  exchange,
  tradingsymbol,
  onChange,
  manual,
  onModeChange,
  inputClass,
}: Props): React.ReactElement {
  if (manual) {
    return (
      <div className="flex flex-col gap-1">
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] text-muted-foreground block mb-0.5">Exchange</label>
            <select
              value={exchange}
              onChange={(e) =>
                onChange({
                  exchange: e.target.value as Exchange,
                  tradingsymbol,
                })
              }
              className={inputClass}
            >
              {EXCHANGES.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label className="text-[10px] text-muted-foreground block mb-0.5">Symbol</label>
            <input
              value={tradingsymbol}
              onChange={(e) =>
                onChange({
                  exchange,
                  tradingsymbol: e.target.value.toUpperCase(),
                })
              }
              placeholder="e.g. INFY or NIFTY24SEPFUT"
              className={`${inputClass} font-mono uppercase`}
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onModeChange({ manual: false })}
            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <Search className="h-3 w-3" />
            <span>Search instead</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <SearchCombobox
      exchange={exchange}
      tradingsymbol={tradingsymbol}
      onChange={onChange}
      onSwitchToManual={() => onModeChange({ manual: true })}
      inputClass={inputClass}
    />
  );
}

function SearchCombobox({
  exchange,
  tradingsymbol,
  onChange,
  onSwitchToManual,
  inputClass,
}: {
  exchange: Exchange;
  tradingsymbol: string;
  onChange: (next: { exchange: Exchange; tradingsymbol: string }) => void;
  onSwitchToManual: () => void;
  inputClass: string;
}): React.ReactElement {
  const [query, setQuery] = useState(tradingsymbol);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<SymbolItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(tradingsymbol);
  }, [tradingsymbol]);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }

    const items = useSymbolStore.getState().search(query.trim(), undefined, undefined, 8);
    setResults(items);
    setActiveIndex(0);
  }, [query]);

  // Click outside to close
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const selectItem = (item: SymbolItem) => {
    const ex = (item.exch?.toUpperCase() ?? "NSE") as Exchange;
    const cleanEx = (EXCHANGES as readonly string[]).includes(ex) ? ex : "NSE";
    onChange({
      exchange: cleanEx,
      tradingsymbol: item.n || item.s.split(":")[1] || item.s,
    });
    setQuery(item.n || item.s.split(":")[1] || item.s);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = results[activeIndex];
      if (chosen) selectItem(chosen);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const hasSelected = tradingsymbol !== "";

  return (
    <div ref={containerRef} className="relative flex flex-col gap-1">
      <div className="relative">
        <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (query.trim().length > 0) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search stocks, indices... (e.g. INFY, RELIANCE)"
          className={`${inputClass} pl-7 font-mono uppercase`}
        />
        {hasSelected && (
          <div className="absolute right-2 top-1.5 flex items-center gap-1">
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground">
              {exchange}:{tradingsymbol}
            </span>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                onChange({ exchange: "NSE", tradingsymbol: "" });
              }}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Type ticker name or symbol</span>
        <button
          type="button"
          onClick={onSwitchToManual}
          className="flex items-center gap-1 text-primary hover:underline"
        >
          <Pencil className="h-2.5 w-2.5" />
          <span>Manual / F&O</span>
        </button>
      </div>

      {open && results.length > 0 && (
        <div className="absolute left-0 right-0 top-8 z-50 mt-1 max-h-56 overflow-y-auto rounded border border-border bg-popover shadow-xl">
          {results.map((item, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={item.s}
                type="button"
                onClick={() => selectItem(item)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs transition-colors ${
                  isSelected ? "bg-accent text-accent-foreground" : "text-popover-foreground hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono font-bold">{item.n || item.s}</span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {item.d}
                  </span>
                </div>
                <span className="rounded bg-muted px-1 py-0.5 text-[10px] font-medium shrink-0 ml-2">
                  {item.exch || "NSE"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
