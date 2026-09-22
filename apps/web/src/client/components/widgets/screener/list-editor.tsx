import type { List, ListType } from "@terminal/shared";
import { X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import {
  isBuiltInColorListId,
  usePrefsStore,
} from "../../../stores/prefs-store";
import { SymbolSearchPanel } from "../symbol-search-panel";
import { getBuiltInLists } from "./built-in-lists";

const SYMBOL_RE = /^[A-Z0-9]+:[A-Z0-9._-]+$/;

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
 * Modal for creating or editing user lists (simple / combo).
 * Color lists are fixed built-in buckets (membership managed via row ribbon).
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

  const candidateLists = useMemo(() => {
    const userCandidates =
      initial !== null
        ? allUserLists.filter((l) => l.id !== initial.id)
        : allUserLists;
    return [...userCandidates, ...builtIns];
  }, [allUserLists, builtIns, initial]);

  if (!open) return null;

  const isColorList =
    initial !== null && isBuiltInColorListId(initial.id);

  const canSave =
    (isColorList || name.trim().length > 0) &&
    (initial !== null ||
      (type === "combo" ? sourceListIds.length > 0 : true));

  const handleSave = (): void => {
    if (!canSave) return;
    const comboPatch =
      type === "combo"
        ? { sourceListIds, symbols: [] as string[] }
        : { sourceListIds: undefined };
    if (initial !== null) {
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
        className="flex w-[460px] max-h-[85vh] flex-col gap-3 overflow-hidden rounded-md border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">
            {initial !== null ? "Edit list" : "New list"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-muted-foreground hover:text-foreground"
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
                <p className="text-[10px] text-rose-500">
                  {parsed.invalid.length} entr
                  {parsed.invalid.length === 1 ? "y" : "ies"} not in
                  EXCHANGE:TICKER form:{" "}
                  <span className="font-mono">
                    {parsed.invalid.slice(0, 4).join(", ")}
                  </span>
                  {parsed.invalid.length > 4 ? "…" : ""}
                </p>
              ) : (
                <p className={`text-[10px] ${parsed.valid.length === 0 ? "text-muted-foreground" : "text-emerald-500"}`}>
                  {parsed.valid.length} valid symbol
                  {parsed.valid.length === 1 ? "" : "s"}
                </p>
              )}

              <div className="mt-2 flex flex-col gap-1 border-t border-border/40 pt-2">
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Search & add
                </span>
                <SymbolSearchPanel
                  currentSymbols={parsed.valid}
                  onPick={(symbol) =>
                    setSymbolsText((prev) => {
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
            className="cursor-pointer rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="cursor-pointer rounded-sm bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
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
      className={`flex-1 cursor-pointer rounded-sm border px-2 py-1 text-[11px] transition-colors ${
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
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}
