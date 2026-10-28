/**
 * Keyboard shortcuts dialog.
 *
 * Lists Vela's bindings plus the terminal's workflow chords, and lets the user
 * record a new chord. Rebinds go through `ws.keymap.rebind`, so Vela's own `?`
 * panel and the matcher stay in sync; overrides are persisted by `keymap.ts`.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Keyboard, Pencil, RotateCcw, Search, X } from "lucide-react";
import type { VelaWorkspace } from "@luxalgo/vela/workspace";
import { Dialog, DialogContent } from "../ui/dialog";
import { useChartUiStore } from "../../stores/chart-ui-store";
import {
  normalizeChordFromEvent,
  readKeymapOverrides,
  resetAllKeymapOverrides,
  setKeymapOverride,
} from "./keymap";

type KeyBinding = ReturnType<VelaWorkspace["keymap"]["bindings"]>[number];

export interface KeyboardShortcutsDialogProps {
  workspace: VelaWorkspace | null;
}

export function KeyboardShortcutsDialog({
  workspace,
}: KeyboardShortcutsDialogProps): React.ReactElement {
  const open = useChartUiStore((state) => state.keymapOpen);
  const hide = useChartUiStore((state) => state.hideKeymap);
  const [query, setQuery] = useState("");
  const [capturing, setCapturing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bindings, setBindings] = useState<KeyBinding[]>([]);
  const [overrides, setOverrides] = useState(() => readKeymapOverrides());

  const refresh = useCallback((): void => {
    if (!workspace) {
      setBindings([]);
      setOverrides({});
      return;
    }
    setBindings(workspace.keymap.bindings());
    setOverrides(readKeymapOverrides());
  }, [workspace]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCapturing(null);
    setError(null);
    refresh();
  }, [open, refresh]);

  useEffect(() => {
    if (!capturing) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setCapturing(null);
        setError(null);
        return;
      }
      const chord = normalizeChordFromEvent(event);
      if (!chord) return;

      const conflict = bindings.find(
        (binding) => binding.id !== capturing && binding.keys.includes(chord),
      );
      if (conflict) {
        setError(`"${chord}" is already used by ${conflict.label}.`);
        return;
      }
      if (workspace) {
        setKeymapOverride(workspace, capturing, chord);
        setBindings(workspace.keymap.bindings());
        setOverrides(readKeymapOverrides());
      }
      setCapturing(null);
      setError(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [capturing, bindings, workspace]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return bindings;
    return bindings.filter((binding) => {
      const haystack = [
        binding.label,
        binding.category,
        ...binding.keys,
        ...binding.display,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [bindings, query]);

  const groups = useMemo(() => {
    const byCategory = new Map<string, KeyBinding[]>();
    for (const binding of filtered) {
      const list = byCategory.get(binding.category);
      if (list) list.push(binding);
      else byCategory.set(binding.category, [binding]);
    }
    const priority = new Map([
      ["Chart", 0],
      ["Timeframe", 1],
      ["Workspace", 2],
      ["Edit", 3],
      ["Drawings", 4],
      ["Indicators", 5],
      ["Help", 6],
    ]);
    return [...byCategory.entries()]
      .map(([category, list]) => [
        category,
        [...list].sort((a, b) => a.label.localeCompare(b.label)),
      ] as const)
      .sort(
        ([a], [b]) =>
          (priority.get(a) ?? 99) - (priority.get(b) ?? 99) || a.localeCompare(b),
      );
  }, [filtered]);

  const resetOne = (id: string): void => {
    if (!workspace) return;
    setKeymapOverride(workspace, id, null);
    setBindings(workspace.keymap.bindings());
    setOverrides(readKeymapOverrides());
    setError(null);
  };

  const resetAll = (): void => {
    if (!workspace) return;
    resetAllKeymapOverrides(workspace);
    setBindings(workspace.keymap.bindings());
    setOverrides(readKeymapOverrides());
    setCapturing(null);
    setError(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setCapturing(null);
          hide();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-w-2xl gap-0 overflow-hidden border border-border bg-card p-0 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 grid h-7 w-7 place-items-center rounded-[6px] border border-primary/25 bg-primary/10 text-primary">
              <Keyboard className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-[13px] font-semibold tracking-tight text-foreground">
                Keyboard shortcuts
              </h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                Click a chord to record a new one. Rebinds are saved in this browser.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={hide}
            className="rounded-none p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Close keyboard shortcuts"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-border/70 px-4 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search shortcuts"
            className="h-7 w-full bg-transparent text-[12px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          <kbd className="rounded-sm border border-border/80 bg-muted/40 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
            {bindings.length} bindings
          </kbd>
        </div>

        {error ? (
          <div className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-[11px] text-destructive">
            {error}
          </div>
        ) : null}

        <div className="max-h-[min(58vh,460px)] overflow-y-auto px-2 py-2">
          {workspace === null ? (
            <p className="px-2 py-6 text-center text-[12px] text-muted-foreground">
              The chart is still loading.
            </p>
          ) : groups.length === 0 ? (
            <p className="px-2 py-6 text-center text-[12px] text-muted-foreground">
              No shortcut matches “{query}”.
            </p>
          ) : (
            groups.map(([category, list]) => (
              <section key={category} className="mb-2 last:mb-0">
                <h3 className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/80">
                  {category}
                </h3>
                <div className="overflow-hidden rounded-[5px] border border-border/60">
                  {list.map((binding, index) => {
                    const isCapturing = capturing === binding.id;
                    const isOverridden = overrides[binding.id] !== undefined;
                    return (
                      <div
                        key={binding.id}
                        data-binding-id={binding.id}
                        className={`flex items-center gap-3 px-3 py-2 ${
                          index > 0 ? "border-t border-border/50" : ""
                        } ${isCapturing ? "bg-primary/10" : "hover:bg-muted/30"}`}
                      >
                        <span className="min-w-0 flex-1 truncate text-[12px] text-foreground/90">
                          {binding.label}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {isCapturing ? (
                            <span className="animate-pulse rounded-sm border border-primary/50 bg-primary/10 px-2 py-1 font-mono text-[10px] text-primary">
                              Press keys… (Esc to cancel)
                            </span>
                          ) : (
                            binding.display.map((chord) => (
                              <kbd
                                key={`${binding.id}-${chord}`}
                                className="rounded-sm border border-border/80 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-foreground/80"
                              >
                                {chord}
                              </kbd>
                            ))
                          )}
                        </div>
                        <div className="flex w-[52px] shrink-0 items-center justify-end gap-0.5">
                          {isOverridden ? (
                            <button
                              type="button"
                              onClick={() => resetOne(binding.id)}
                              className="rounded-none p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                              title="Reset to default"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setCapturing(binding.id);
                              setError(null);
                            }}
                            className="rounded-none p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            title="Rebind"
                            aria-label={`Rebind ${binding.label}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5">
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            `mod` is ⌘ on macOS and Ctrl elsewhere. Typing a letter or digit on the chart is
            handled by Vela and is not rebindable here.
          </p>
          <button
            type="button"
            onClick={resetAll}
            className="shrink-0 rounded-none border border-border px-2 py-1 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            Reset all
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
