/**
 * Command palette — `Cmd/Ctrl+K` opens a search-first modal scoped to the
 * **active screener list** (whichever screener instance the user most
 * recently mounted; tracked in `active-list-store`). All add / remove
 * operations target that list directly — no "pick a list" picker.
 *
 * Two input modes:
 *
 *   - **Search mode** (no separators in input) — debounced `bus.search()`
 *     against the proxy. Each result row carries:
 *       · row body click  → open the symbol in the active chart (sets
 *         the global channel symbol; the TV bridge follows).
 *       · `+` button     → add to the active list.
 *       · 🗑 button       → remove (visible only when the symbol is
 *         currently a member of the active list).
 *     Enter on the highlighted row opens the chart; Cmd+Enter adds
 *     to the list.
 *
 *   - **Bulk mode** (input has comma / semicolon / newline) — parse the
 *     input as `EXCHANGE:TICKER` tokens, dedupe, and offer to add them
 *     all to the active list. Pressing **Enter** while in bulk mode
 *     commits the bulk-add — no need to mouse to a button.
 *
 * Active list semantics:
 *
 *   - Editable lists (simple, color)  — `+` / 🗑 / bulk add are enabled.
 *     Adds to a color list go through `addSymbolsToList`, which enforces
 *     the same single-tag invariant the row ribbon uses (a symbol is in
 *     at most one color list at a time).
 *
 *   - Non-editable lists (system, combo, no list) — list operations are
 *     disabled with a header explaining why; "open in chart" still works.
 */

import type { List } from "@terminal/shared";
import { Plus, Search, Trash2, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { getBusClient } from "../lib/bus-client.js";
import { addSymbolsToList } from "../lib/list-actions.js";
import { looksLikeBulkInput, parseBulkSymbols } from "../lib/parse-symbols.js";
import type { SymbolHit } from "../lib/protocol.js";
import { useActiveListStore } from "../stores/active-list-store.js";
import { useCommandPaletteStore } from "../stores/command-palette-store.js";
import { useLayoutStore } from "../stores/layout-store.js";
import { usePrefsStore } from "../stores/prefs-store.js";

import { Dialog, DialogContent } from "./ui/dialog.js";

const SEARCH_DEBOUNCE_MS = 180;
const RESULT_LIMIT = 20;

export function CommandPalette(): React.ReactElement | null {
  const { isOpen, initialQuery, setOpen } = useCommandPaletteStore();
  const userLists = usePrefsStore((s) => s.lists);
  const updateList = usePrefsStore((s) => s.updateList);
  const activeListId = useActiveListStore((s) => s.listId);

  // Resolve the active list to a concrete object. `null` means the user
  // has no editable screener mounted — palette still searches but the
  // add/remove affordances disable themselves.
  const activeList = useMemo<List | null>(() => {
    if (activeListId === null) return null;
    return userLists.find((l) => l.id === activeListId) ?? null;
  }, [activeListId, userLists]);

  // Edit-eligible lists are simple + color. System / combo / null aren't.
  const editable =
    activeList !== null &&
    (activeList.type === "simple" || activeList.type === "color");

  const memberSet = useMemo(
    () => new Set(activeList?.symbols ?? []),
    [activeList],
  );

  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SymbolHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [searching, setSearching] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery(initialQuery);
    setActiveIdx(0);
    setResults([]);
    setFeedback(null);
    queueMicrotask(() => inputRef.current?.focus());
  }, [isOpen, initialQuery]);

  // Bulk vs search mode flips on the presence of a separator in the input.
  const isBulk = looksLikeBulkInput(query);
  const parsedBulk = useMemo(
    () => (isBulk ? parseBulkSymbols(query) : null),
    [query, isBulk],
  );

  // ─── Debounced search (single-symbol mode) ──────────────────────────
  useEffect(() => {
    if (!isOpen || isBulk) {
      setResults([]);
      setSearching(false);
      return;
    }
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
        setActiveIdx(0);
      } catch (err) {
        if (cancelled) return;
        console.warn("[command-palette] search failed:", err);
        setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, isOpen, isBulk]);

  // ─── Actions ────────────────────────────────────────────────────────

  const close = (): void => setOpen(false);

  const openInChart = (symbol: string): void => {
    useLayoutStore.getState().updateGlobalContext({ symbol });
    try {
      getBusClient().publishTvSymbol(symbol);
    } catch (err) {
      console.warn("[command-palette] tv publish failed:", err);
    }
    close();
  };

  /**
   * Add `symbols` to the active list. Surfaces a count in `feedback` so
   * the user can confirm the operation took. Auto-closes on bulk add;
   * stays open on single add so the user can keep tagging.
   */
  const addToActive = (symbols: ReadonlyArray<string>): void => {
    if (activeList === null || !editable) {
      setFeedback("No editable list active — open a Simple or Color list.");
      return;
    }
    const { added, skipped } = addSymbolsToList(
      activeList,
      symbols,
      userLists,
      updateList,
    );
    if (added === 0) {
      setFeedback(`All ${symbols.length} already in "${activeList.name}"`);
      return;
    }
    setFeedback(
      skipped > 0
        ? `Added ${added} to "${activeList.name}" (${skipped} duplicate${skipped === 1 ? "" : "s"} skipped)`
        : `Added ${added} to "${activeList.name}"`,
    );
    if (symbols.length > 1) {
      window.setTimeout(close, 700);
    }
  };

  /** Remove a single symbol from the active list. */
  const removeFromActive = (symbol: string): void => {
    if (activeList === null || !editable) return;
    if (!activeList.symbols.includes(symbol)) return;
    updateList(activeList.id, {
      symbols: activeList.symbols.filter((s) => s !== symbol),
    });
    setFeedback(`Removed ${symbol} from "${activeList.name}"`);
  };

  // ─── Keyboard handler ────────────────────────────────────────────────

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (isBulk) {
      // In bulk mode, Enter is the primary commit action.
      if (e.key === "Enter") {
        e.preventDefault();
        if ((parsedBulk?.valid.length ?? 0) > 0) {
          addToActive(parsedBulk!.valid);
        }
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[activeIdx];
      if (hit === undefined) return;
      if (e.metaKey || e.ctrlKey) {
        // Cmd/Ctrl+Enter on a result toggles its membership in the
        // active list — adding if absent, removing if present.
        if (memberSet.has(hit.symbol)) removeFromActive(hit.symbol);
        else addToActive([hit.symbol]);
      } else {
        openInChart(hit.symbol);
      }
    }
  };

  if (!isOpen) return null;

  const headerLabel =
    activeList !== null
      ? activeList.type === "system" || activeList.type === "combo"
        ? `Open in chart only — "${activeList.name}" can't be edited directly`
        : `Adding to: ${activeList.name}`
      : "No active list — open a Simple or Color list to add symbols";

  return (
    <Dialog open={isOpen} onOpenChange={(io) => !io && close()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[70vh] w-full max-w-[560px] flex-col gap-0 overflow-hidden p-0"
      >
        {/* ─── Search input ────────────────────────────────────────── */}
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search symbol, or paste NSE:RELIANCE,NSE:TCS,…"
            className="flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
          />
          <kbd className="hidden font-mono text-[10px] text-muted-foreground/60 sm:inline">
            ⌘K
          </kbd>
          <button
            type="button"
            onClick={close}
            className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* ─── Active-list header ─────────────────────────────────── */}
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 bg-muted/15 px-3 py-1.5 text-[11px] text-muted-foreground">
          {activeList !== null &&
          activeList.type === "color" &&
          typeof activeList.color === "string" &&
          activeList.color.length > 0 ? (
            <span
              className="h-2 w-2 shrink-0 rounded-full border border-border/40"
              style={{ backgroundColor: activeList.color }}
            />
          ) : null}
          <span className="truncate">{headerLabel}</span>
        </div>

        {/* ─── Body ───────────────────────────────────────────────── */}
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
          {isBulk ? (
            <BulkBody parsed={parsedBulk!} memberSet={memberSet} />
          ) : query.trim().length === 0 ? (
            <PaletteHint editable={editable} />
          ) : searching && results.length === 0 ? (
            <div className="px-3 py-4 text-xs text-muted-foreground">
              Searching…
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-4 text-xs text-muted-foreground">
              No matches.
            </div>
          ) : (
            <ul className="py-1">
              {results.map((hit, i) => (
                <ResultRow
                  key={hit.symbol + i}
                  hit={hit}
                  active={i === activeIdx}
                  inList={memberSet.has(hit.symbol)}
                  editable={editable}
                  onMouseEnter={() => setActiveIdx(i)}
                  onOpenChart={() => openInChart(hit.symbol)}
                  onAdd={() => addToActive([hit.symbol])}
                  onRemove={() => removeFromActive(hit.symbol)}
                />
              ))}
            </ul>
          )}
        </div>

        {/* ─── Footer ─────────────────────────────────────────────── */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/20 px-3 py-2 text-[11px]">
          <div className="truncate text-muted-foreground">
            {feedback !== null ? (
              <span className="text-success">{feedback}</span>
            ) : isBulk && parsedBulk !== null ? (
              <>
                {parsedBulk.valid.length} symbol
                {parsedBulk.valid.length === 1 ? "" : "s"} parsed
                {parsedBulk.invalid.length > 0
                  ? `, ${parsedBulk.invalid.length} invalid`
                  : ""}
                {editable ? (
                  <>
                    {" · "}
                    <kbd className="rounded-sm bg-muted px-1 font-mono">↵</kbd>{" "}
                    Add to "{activeList!.name}"
                  </>
                ) : null}
              </>
            ) : results.length > 0 ? (
              <>
                <kbd className="rounded-sm bg-muted px-1 font-mono">↵</kbd>{" "}
                Open chart
                {editable ? (
                  <>
                    {" · "}
                    <kbd className="rounded-sm bg-muted px-1 font-mono">⌘↵</kbd>{" "}
                    {memberSet.has(results[activeIdx]?.symbol ?? "")
                      ? "Remove"
                      : "Add"}
                  </>
                ) : null}
              </>
            ) : (
              <>Type to search, or paste a comma-separated list.</>
            )}
          </div>

          {isBulk && editable ? (
            <button
              type="button"
              disabled={(parsedBulk?.valid.length ?? 0) === 0}
              onClick={() => addToActive(parsedBulk?.valid ?? [])}
              className="flex items-center gap-1 rounded-sm border border-border/60 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
              Add {parsedBulk?.valid.length ?? 0}
            </button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────

function PaletteHint({
  editable,
}: {
  editable: boolean;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-2 px-4 py-5 text-[11px] text-muted-foreground">
      <div className="text-foreground/80">
        Type a ticker name to search TradingView's catalog.
      </div>
      {editable ? (
        <div>
          Or paste a comma-separated list (e.g.{" "}
          <code className="font-mono">NSE:RELIANCE,NSE:TCS</code>) and press{" "}
          <kbd className="rounded-sm bg-muted px-1 font-mono">↵</kbd> to add
          them all.
        </div>
      ) : (
        <div>
          Selecting a result opens it in the chart. To add to a watchlist,
          first switch the screener to a Simple or Color list.
        </div>
      )}
    </div>
  );
}

function ResultRow({
  hit,
  active,
  inList,
  editable,
  onMouseEnter,
  onOpenChart,
  onAdd,
  onRemove,
}: {
  hit: SymbolHit;
  active: boolean;
  inList: boolean;
  editable: boolean;
  onMouseEnter: () => void;
  onOpenChart: () => void;
  onAdd: () => void;
  onRemove: () => void;
}): React.ReactElement {
  const description =
    typeof hit.description === "string" ? hit.description : "";
  const exchange =
    typeof hit.exchange === "string" && hit.exchange.length > 0
      ? hit.exchange
      : "";
  const logoid = typeof hit.logoid === "string" ? hit.logoid : null;
  return (
    <li
      onMouseEnter={onMouseEnter}
      className={`flex items-center gap-2 px-3 py-1.5 text-xs ${
        active ? "bg-primary/10" : "hover:bg-muted/30"
      }`}
    >
      {/* The body of the row is the "open chart" target. */}
      <button
        type="button"
        onClick={onOpenChart}
        className="flex flex-1 items-center gap-2 truncate text-left"
      >
        {logoid !== null ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`https://s3-symbol-logo.tradingview.com/${logoid}.svg`}
            alt=""
            loading="lazy"
            className="h-4 w-4 shrink-0 rounded-full bg-muted/60 object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        ) : (
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[8px] font-semibold uppercase text-primary">
            {hit.symbol.charAt(hit.symbol.indexOf(":") + 1)}
          </span>
        )}
        <span className="font-mono text-foreground">{hit.symbol}</span>
        <span className="flex-1 truncate text-muted-foreground">
          {description}
        </span>
        {exchange !== "" ? (
          <span className="rounded-sm bg-muted/40 px-1.5 py-0.5 font-mono text-[9px] uppercase text-muted-foreground">
            {exchange}
          </span>
        ) : null}
      </button>

      {/* Right-side action: + when not in list, 🗑 when already there. */}
      {editable ? (
        inList ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            title="Remove from this list"
            className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAdd();
            }}
            title="Add to this list"
            className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary"
          >
            <Plus className="h-3 w-3" />
          </button>
        )
      ) : null}
    </li>
  );
}

function BulkBody({
  parsed,
  memberSet,
}: {
  parsed: ReturnType<typeof parseBulkSymbols>;
  memberSet: ReadonlySet<string>;
}): React.ReactElement {
  const newCount = parsed.valid.filter((s) => !memberSet.has(s)).length;
  return (
    <div className="flex flex-col gap-3 px-3 py-3">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
        {parsed.valid.length} symbol{parsed.valid.length === 1 ? "" : "s"}
        {parsed.valid.length > 0 && memberSet.size > 0 ? (
          <span className="ml-1 normal-case tracking-normal text-muted-foreground/60">
            · {newCount} new, {parsed.valid.length - newCount} already in list
          </span>
        ) : null}
      </div>
      {parsed.valid.length === 0 ? (
        <div className="text-xs text-muted-foreground">
          No valid symbols detected — paste in
          <code className="ml-1 font-mono">EXCHANGE:TICKER</code> form.
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]">
          {parsed.valid.map((s) => (
            <li
              key={s}
              className={`flex items-center gap-1 truncate ${
                memberSet.has(s)
                  ? "text-muted-foreground/50"
                  : "text-foreground"
              }`}
            >
              <span className="truncate">{s}</span>
              {memberSet.has(s) ? (
                <span className="text-[9px] uppercase text-muted-foreground/40">
                  in list
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {parsed.invalid.length > 0 ? (
        <div className="rounded-sm border border-destructive/30 bg-destructive/5 p-2 text-[10px] text-destructive">
          <span className="font-semibold">
            {parsed.invalid.length} unparseable token
            {parsed.invalid.length === 1 ? "" : "s"}:
          </span>{" "}
          <span className="font-mono">
            {parsed.invalid.slice(0, 6).join(", ")}
          </span>
          {parsed.invalid.length > 6 ? "…" : ""}
        </div>
      ) : null}
    </div>
  );
}
