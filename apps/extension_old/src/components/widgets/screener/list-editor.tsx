import type { List, ListType } from "@terminal/shared";
import { X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { SymbolSearchPanel } from "../../SymbolSearchPanel.js";
import {
  isBuiltInColorListId,
  usePrefsStore,
} from "../../../stores/prefs-store.js";

import { getBuiltInLists } from "./built-in-lists.js";

const SYMBOL_RE = /^[A-Z0-9]+:[A-Z0-9._-]+$/;

/**
 * Selectable list types in the editor. `color` is intentionally excluded —
 * the five color buckets are pre-seeded built-ins (see `DEFAULT_COLOR_LISTS`
 * in `prefs-store`) and tagged via the per-row ribbon, not the editor.
 * `system` lists aren't user-created either.
 */
type EditableType = Extract<ListType, "simple" | "combo">;

interface ListEditorProps {
  open: boolean;
  /** When editing an existing list, pass it in; otherwise creating new. */
  initial: List | null;
  onClose: () => void;
  /** Called with the (created or updated) list id so the picker can switch to it. */
  onSaved: (listId: string) => void;
}

/**
 * Modal for creating or editing user lists.
 *
 * Two flavours:
 *
 *   - **Simple** — a flat array of symbols you maintain by hand.
 *   - **Combo**  — a *union* of other lists (system + user). The combo
 *     stores `sourceListIds`; the screener resolves it at runtime by
 *     unioning each member's universe (with cycle protection in
 *     `use-screener-data.resolveUniverse`).
 *
 * Color lists are **not** editable here — they are five pre-seeded built-in
 * buckets (red/orange/yellow/green/blue) and the only mutation allowed is
 * adding/removing symbols via the per-row ribbon. The editor refuses to
 * open in "color" mode and the editor's persistence path strips any
 * accidentally-selected color type.
 *
 * For simple lists, symbols are entered one per line or comma-separated
 * and validated against the `EXCHANGE:TICKER` format. For combo lists, the
 * symbol field is hidden — membership comes entirely from the checked
 * source lists.
 */
export function ListEditor({
  open,
  initial,
  onClose,
  onSaved,
}: ListEditorProps): React.ReactElement | null {
  const createList = usePrefsStore((s) => s.createList);
  const updateList = usePrefsStore((s) => s.updateList);
  const allUserLists = usePrefsStore((s) => s.lists);
  const builtIns = useMemo(() => getBuiltInLists(), []);

  const [name, setName] = useState("");
  const [symbolsText, setSymbolsText] = useState("");
  const [type, setType] = useState<EditableType>("simple");
  const [sourceListIds, setSourceListIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    if (initial !== null) {
      setName(initial.name);
      setSymbolsText(initial.symbols.join("\n"));
      // Map the persisted type into something the editor can render. The
      // built-in color lists fall through to "simple" — though in practice
      // `screener-widget` only opens this editor for non-color lists.
      const initType: EditableType =
        initial.type === "combo" ? "combo" : "simple";
      setType(initType);
      setSourceListIds(initial.sourceListIds ?? []);
    } else {
      setName("");
      setSymbolsText("");
      setType("simple");
      setSourceListIds([]);
    }
  }, [open, initial]);

  const parsed = useMemo(() => parseSymbols(symbolsText), [symbolsText]);

  // When editing an existing combo, exclude itself from the candidate list to
  // prevent direct self-reference. (Indirect cycles are guarded at resolution
  // time too — see resolveUniverse.)
  const candidateLists = useMemo(() => {
    const userCandidates =
      initial !== null
        ? allUserLists.filter((l) => l.id !== initial.id)
        : allUserLists;
    return [...userCandidates, ...builtIns];
  }, [allUserLists, builtIns, initial]);

  if (!open) return null;

  // Built-in color lists are special: name / type / color are owned by the
  // seed template and the store ignores any patch fields except `symbols`.
  // The editor still opens for them (so the user can manage membership in
  // bulk) — we just hide the type selector and lock the name field.
  const isColorList =
    initial !== null && isBuiltInColorListId(initial.id);

  // For *creating* a list we still require at least one symbol / source —
  // otherwise the user ends up with an empty list they didn't mean to make.
  // For *editing* we let through any change, including an empty result, so
  // the user can clear out the entire list (or whittle a combo down to
  // zero sources) without the save button silently disabling.
  const canSave =
    (isColorList || name.trim().length > 0) &&
    (initial !== null ||
      (type === "combo"
        ? sourceListIds.length > 0
        : parsed.valid.length > 0));

  const handleSave = (): void => {
    if (!canSave) return;
    const comboPatch =
      type === "combo"
        ? { sourceListIds, symbols: [] as string[] }
        : { sourceListIds: undefined };
    if (initial !== null) {
      // Color list path: only `symbols` matters — the store strips
      // everything else for built-in color lists. Send just symbols so
      // we don't carry stale name/type values across the call (cosmetic
      // — the store would discard them anyway).
      if (isColorList) {
        updateList(initial.id, {
          symbols: parsed.valid,
        });
      } else {
        updateList(initial.id, {
          name: name.trim(),
          type,
          symbols: type === "combo" ? [] : parsed.valid,
          ...comboPatch,
        });
      }
      onSaved(initial.id);
    } else {
      const created = createList({
        name: name.trim(),
        type,
        symbols: type === "combo" ? [] : parsed.valid,
        ...comboPatch,
      });
      onSaved(created.id);
    }
    onClose();
  };

  const toggleSourceList = (id: string): void => {
    setSourceListIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="flex w-[460px] max-h-[85vh] flex-col gap-3 overflow-hidden rounded-sm border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between">
          <h2 className="text-sm font-semibold">
            {initial !== null ? "Edit list" : "New list"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="scrollbar-thin flex-1 space-y-3 overflow-y-auto">
          <Field label="Name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. My Watchlist"
              autoFocus={!isColorList}
              disabled={isColorList}
              className="w-full rounded-sm border border-border bg-input px-2 py-1 text-xs text-foreground outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-60"
            />
            {isColorList ? (
              <p className="text-[10px] text-muted-foreground">
                Built-in color list — name and color are fixed; only the
                membership list is editable here.
              </p>
            ) : null}
          </Field>

          {/* Color lists can't change type — they're permanently `color`.
              Hide the selector entirely so the dialog stays focused on
              what the user can actually edit. */}
          {isColorList ? null : (
            <Field label="Type">
              <div className="flex items-center gap-2">
                <TypeButton
                  active={type === "simple"}
                  onClick={() => setType("simple")}
                >
                  Simple
                </TypeButton>
                <TypeButton
                  active={type === "combo"}
                  onClick={() => setType("combo")}
                >
                  Combo
                </TypeButton>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Color lists are five fixed buckets — tag symbols with the row
                ribbon instead of creating new color lists here.
              </p>
            </Field>
          )}

          {type === "combo" ? (
            <Field label="Source lists">
              <div className="max-h-[260px] overflow-y-auto rounded-sm border border-border bg-input">
                {candidateLists.length === 0 ? (
                  <div className="p-3 text-[11px] text-muted-foreground">
                    No lists available — create some first.
                  </div>
                ) : (
                  candidateLists.map((l) => {
                    const checked = sourceListIds.includes(l.id);
                    const tag =
                      l.type === "system"
                        ? "Market"
                        : l.type === "color"
                          ? "Color"
                          : l.type === "combo"
                            ? "Combo"
                            : "Simple";
                    return (
                      <label
                        key={l.id}
                        className="flex cursor-pointer items-center gap-2 border-b border-border/40 px-2 py-1.5 last:border-b-0 hover:bg-muted/30"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSourceList(l.id)}
                          className="h-3.5 w-3.5 accent-primary"
                        />
                        {l.type === "color" &&
                        typeof l.color === "string" &&
                        l.color.length > 0 ? (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full border border-border/60"
                            style={{ backgroundColor: l.color }}
                          />
                        ) : null}
                        <span className="flex-1 truncate text-xs text-foreground">
                          {l.name}
                        </span>
                        <span className="rounded-sm bg-muted/40 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-muted-foreground">
                          {tag}
                        </span>
                        <span className="font-tabular text-[10px] text-muted-foreground">
                          {l.type === "system" ? "—" : l.symbols.length}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
              <p className="text-[10px] text-muted-foreground">
                The combo resolves to the union of all checked lists at
                runtime. Picking system lists works best after a sync — the
                cache hydrates instantly.
              </p>
            </Field>
          ) : (
            <Field label="Symbols">
              <textarea
                value={symbolsText}
                onChange={(e) => setSymbolsText(e.target.value)}
                rows={8}
                spellCheck={false}
                placeholder={"NSE:RELIANCE\nNSE:TCS\nNASDAQ:AAPL"}
                className="w-full resize-none rounded-sm border border-border bg-input px-2 py-1 font-mono text-xs text-foreground outline-none focus:border-primary"
              />
              <p className="text-[10px] text-muted-foreground">
                One per line or comma-separated. Format:{" "}
                <code className="font-mono">EXCHANGE:TICKER</code>.
              </p>
              {parsed.invalid.length > 0 ? (
                <p className="text-[10px] text-destructive">
                  {parsed.invalid.length} entr
                  {parsed.invalid.length === 1 ? "y" : "ies"} not in
                  EXCHANGE:TICKER form:{" "}
                  <span className="font-mono">
                    {parsed.invalid.slice(0, 4).join(", ")}
                  </span>
                  {parsed.invalid.length > 4 ? "…" : ""}
                </p>
              ) : (
                <p className="text-[10px] text-success">
                  {parsed.valid.length} valid symbol
                  {parsed.valid.length === 1 ? "" : "s"}
                </p>
              )}

              {/* Search-and-add: type a name, click a result to append the
                  full EXCHANGE:TICKER to the textarea above. Symbols
                  already in the list are greyed-out + ✓-marked so the user
                  doesn't accidentally re-add. */}
              <div className="mt-2 flex flex-col gap-1 border-t border-border/40 pt-2">
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Search & add
                </span>
                <SymbolSearchPanel
                  currentSymbols={parsed.valid}
                  onPick={(symbol) =>
                    setSymbolsText((prev) => {
                      // Append on a new line — keeps the textarea's
                      // human-paste shape readable.
                      const sep =
                        prev.length === 0 || prev.endsWith("\n") ? "" : "\n";
                      return `${prev}${sep}${symbol}\n`;
                    })
                  }
                  placeholder="Search by name or ticker…"
                />
              </div>
            </Field>
          )}
        </div>

        <div className="mt-1 flex shrink-0 items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="rounded-sm bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {initial !== null ? "Save" : "Create"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TypeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex-1 rounded-sm border px-2 py-1 text-[11px] transition-colors ${
        active
          ? "border-primary bg-primary/10 text-foreground"
          : "border-border/60 bg-input text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function parseSymbols(text: string): { valid: string[]; invalid: string[] } {
  const tokens = text
    .split(/[\s,]+/)
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t.length > 0);
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (SYMBOL_RE.test(t)) {
      if (!seen.has(t)) {
        seen.add(t);
        valid.push(t);
      }
    } else {
      invalid.push(t);
    }
  }
  return { valid, invalid };
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  // `<div>` not `<label>` — the children include controls that have
  // their own click semantics (combo checkboxes wrapped in their own
  // labels, the symbol-search panel result buttons, the symbols
  // textarea). Wrapping in an outer `<label>` made every click on a
  // descendant also dispatch a synthetic click on the *first* form
  // control inside, which (a) raced focus with whatever the user
  // actually clicked and (b) produced nested-label DOM, which has
  // undefined behaviour across browsers — checkbox toggles and search
  // result clicks both stopped working reliably.
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}

