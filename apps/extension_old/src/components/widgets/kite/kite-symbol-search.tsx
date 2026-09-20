/**
 * Symbol picker for the order dialog.
 *
 * Uses the existing tv-realtime `/search` endpoint (TradingView's symbol
 * search). The combobox debounces input → fires `bus.search()` →
 * renders a dropdown the user picks from. For NSE/BSE equities the TV
 * format is identical to Kite's (`EXCHANGE:TRADINGSYMBOL`); for F&O
 * symbols the user should fall back to manual entry, which the
 * "Edit manually" affordance enables.
 */

import { Check, Pencil, Search, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type { SymbolHit } from "../../../lib/protocol.js";

const EXCHANGES = ["NSE", "BSE", "NFO", "BFO", "CDS", "BCD", "MCX"] as const;
type Exchange = (typeof EXCHANGES)[number];

interface Props {
  exchange: Exchange;
  tradingsymbol: string;
  onChange: (next: { exchange: Exchange; tradingsymbol: string }) => void;
  /**
   * Manual-mode flag: when true, just renders the exchange + tradingsymbol
   * fields (used when the dialog opens with a prefilled symbol from a
   * positions/holdings row). The user can hit "Search instead" to switch
   * back to the search picker.
   */
  manual: boolean;
  onModeChange: (next: { manual: boolean }) => void;
  /** Tailwind class for number/text inputs — keeps styling consistent. */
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
          <Field label="Exchange">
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
          </Field>
          <Field label="Symbol" className="col-span-2">
            <input
              value={tradingsymbol}
              onChange={(e) =>
                onChange({
                  exchange,
                  tradingsymbol: e.target.value.toUpperCase(),
                })
              }
              placeholder="INFY"
              className={`${inputClass} font-mono`}
            />
          </Field>
        </div>
        <button
          type="button"
          onClick={() => onModeChange({ manual: false })}
          className="self-start text-[10px] text-muted-foreground hover:text-foreground"
        >
          <Search className="-mt-0.5 mr-1 inline h-3 w-3" />
          Search instead
        </button>
      </div>
    );
  }

  return (
    <SearchCombobox
      exchange={exchange}
      tradingsymbol={tradingsymbol}
      onPick={(next) => onChange(next)}
      onManual={() => onModeChange({ manual: true })}
      inputClass={inputClass}
    />
  );
}

function SearchCombobox({
  exchange,
  tradingsymbol,
  onPick,
  onManual,
  inputClass,
}: {
  exchange: Exchange;
  tradingsymbol: string;
  onPick: (next: { exchange: Exchange; tradingsymbol: string }) => void;
  onManual: () => void;
  inputClass: string;
}): React.ReactElement {
  const [query, setQuery] = useState(
    tradingsymbol === "" ? "" : `${exchange}:${tradingsymbol}`,
  );
  const [results, setResults] = useState<SymbolHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reqIdRef = useRef(0);
  /**
   * Suppress the next debounced-search cycle. Set to true the moment the
   * user picks a result (we update `query` to the selected symbol for
   * display, but we don't want that programmatic change to re-fire a
   * search and re-open the dropdown).
   */
  const skipNextSearchRef = useRef(false);

  const selected = tradingsymbol !== "";

  // Debounced search.
  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }
    if (query.trim().length < 1) {
      setResults([]);
      setError(null);
      return;
    }
    const handle = window.setTimeout(() => {
      const seq = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      getBusClient()
        .search(query.trim(), 24)
        .then((hits) => {
          if (seq !== reqIdRef.current) return;
          // Restrict to NSE / BSE — the order dialog drives Kite's
          // `regular` variety on those exchanges. Be defensive about
          // shape: TV sometimes returns the symbol pre-joined as
          // `EXCHANGE:TRADINGSYMBOL`, sometimes as a bare ticker with
          // exchange in a separate field. Match either.
          const filtered = hits.filter((h) => {
            const sym = typeof h.symbol === "string" ? h.symbol : "";
            const ex = typeof h.exchange === "string" ? h.exchange : "";
            return (
              sym.startsWith("NSE:") ||
              sym.startsWith("BSE:") ||
              ex === "NSE" ||
              ex === "BSE"
            );
          });
          setResults(filtered);
          setLoading(false);
          setOpen(true);
        })
        .catch((err: unknown) => {
          if (seq !== reqIdRef.current) return;
          setError(err instanceof Error ? err.message : "search failed");
          setLoading(false);
        });
    }, 200);
    return () => window.clearTimeout(handle);
  }, [query]);

  const commit = (
    nextExchange: Exchange,
    nextTradingsymbol: string,
  ): void => {
    skipNextSearchRef.current = true;
    setOpen(false);
    setResults([]);
    onPick({ exchange: nextExchange, tradingsymbol: nextTradingsymbol });
    setQuery(`${nextExchange}:${nextTradingsymbol}`);
  };

  const pick = (hit: SymbolHit): void => {
    if (typeof hit.symbol !== "string") return;
    const idx = hit.symbol.indexOf(":");
    if (idx > 0) {
      const ex = hit.symbol.slice(0, idx);
      const ts = hit.symbol.slice(idx + 1);
      const matched = (EXCHANGES as readonly string[]).includes(ex)
        ? (ex as Exchange)
        : exchange;
      commit(matched, ts);
    } else if (
      typeof hit.exchange === "string" &&
      (EXCHANGES as readonly string[]).includes(hit.exchange)
    ) {
      commit(hit.exchange as Exchange, hit.symbol);
    } else {
      commit(exchange, hit.symbol);
    }
  };

  /**
   * Try to commit whatever's currently in the input — used on Enter.
   * Accepts `NSE:RELIANCE` directly, or just `RELIANCE` (uses the
   * current exchange).
   */
  const commitTyped = (): void => {
    const raw = query.trim().toUpperCase();
    if (raw === "") return;
    const idx = raw.indexOf(":");
    if (idx > 0) {
      const ex = raw.slice(0, idx);
      const ts = raw.slice(idx + 1);
      if ((EXCHANGES as readonly string[]).includes(ex) && ts !== "") {
        commit(ex as Exchange, ts);
      }
    } else {
      commit(exchange, raw);
    }
  };

  const clear = (): void => {
    setQuery("");
    setResults([]);
    setError(null);
    onPick({ exchange, tradingsymbol: "" });
    inputRef.current?.focus();
  };

  return (
    <div className="relative">
      <Field label="Symbol">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              if (results.length > 0) setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                // If the dropdown has a top result and the user hasn't
                // typed an explicit `EX:SYMBOL`, prefer the top hit;
                // otherwise commit whatever's in the input directly.
                const raw = query.trim().toUpperCase();
                const looksExplicit = raw.includes(":");
                if (!looksExplicit && results.length > 0 && results[0] !== undefined) {
                  pick(results[0]);
                } else {
                  commitTyped();
                }
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            placeholder="Search NSE / BSE (e.g. RELIANCE)"
            className={`${inputClass} pl-7 pr-7 font-mono`}
          />
          {selected ? (
            <button
              type="button"
              onClick={clear}
              title="Clear"
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </Field>

      {open && (results.length > 0 || loading || error !== null) ? (
        <div className="absolute z-[210] mt-1 max-h-60 w-full overflow-y-auto rounded-sm border border-border bg-popover shadow-lg">
          {loading ? (
            <div className="px-2 py-1.5 text-[11px] text-muted-foreground">
              Searching…
            </div>
          ) : null}
          {error !== null ? (
            <div className="px-2 py-1.5 text-[11px] text-destructive">
              {error}
            </div>
          ) : null}
          {results.map((r) => {
            const sym = typeof r.symbol === "string" ? r.symbol : "";
            const isCurrent = sym === `${exchange}:${tradingsymbol}`;
            return (
              <button
                key={`${sym}-${r.exchange ?? ""}-${r.type ?? ""}`}
                type="button"
                onClick={() => pick(r)}
                className="flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-muted/60"
              >
                <span className="flex-1 truncate">
                  <span className="font-medium font-mono">{sym}</span>
                  {r.description !== undefined ? (
                    <span className="ml-2 text-[10px] text-muted-foreground">
                      {r.description}
                    </span>
                  ) : null}
                </span>
                {r.type !== undefined ? (
                  <span className="rounded-sm bg-muted px-1 py-0.5 text-[10px] uppercase text-muted-foreground">
                    {String(r.type)}
                  </span>
                ) : null}
                {isCurrent ? (
                  <Check className="h-3 w-3 text-primary" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <button
        type="button"
        onClick={onManual}
        className="mt-1 text-[10px] text-muted-foreground hover:text-foreground"
      >
        <Pencil className="-mt-0.5 mr-1 inline h-3 w-3" />
        Enter manually (F&amp;O / commodities)
      </button>
    </div>
  );
}

function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <label className={`flex flex-col gap-1 ${className ?? ""}`}>
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}
