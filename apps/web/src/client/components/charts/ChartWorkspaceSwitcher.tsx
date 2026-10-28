/**
 * Chart workspace switcher — the Vela-product equivalent of "Workspaces" in the
 * chart topbar: search, create, rename, duplicate, delete, and switch between
 * saved chart documents without reloading the page.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  PanelsTopLeft,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Dialog, DialogContent } from "../ui/dialog";
import { useChartUiStore } from "../../stores/chart-ui-store";
import { useLayoutStore } from "../../stores/layout-store";
import { chartCountOf } from "../../lib/chart-workspaces";
import { cn } from "../../lib/utils";
import type { ChartWorkspaceEntry } from "../../types/layout";

function relativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

function workspaceMeta(entry: ChartWorkspaceEntry): string {
  const charts = chartCountOf(entry);
  return `${charts} chart${charts === 1 ? "" : "s"} · ${relativeTime(entry.updatedAt)}`;
}

export function ChartWorkspaceSwitcher(): React.ReactElement {
  const collection = useLayoutStore((state) => state.chartWorkspaces);
  const switchChartWorkspace = useLayoutStore((state) => state.switchChartWorkspace);
  const createChartWorkspace = useLayoutStore((state) => state.createChartWorkspace);
  const renameChartWorkspace = useLayoutStore((state) => state.renameChartWorkspace);
  const duplicateChartWorkspace = useLayoutStore((state) => state.duplicateChartWorkspace);
  const deleteChartWorkspace = useLayoutStore((state) => state.deleteChartWorkspace);

  const open = useChartUiStore((state) => state.workspacesOpen);
  const show = useChartUiStore((state) => state.showWorkspaces);
  const hide = useChartUiStore((state) => state.hideWorkspaces);

  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  const workspaces = collection?.workspaces ?? [];
  const activeId = collection?.activeId ?? "";
  const active = workspaces.find((workspace) => workspace.id === activeId) ?? workspaces[0];

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return workspaces;
    return workspaces.filter((workspace) => workspace.name.toLowerCase().includes(needle));
  }, [query, workspaces]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setRenamingId(null);
      setConfirmDeleteId(null);
      setHighlighted(0);
      return;
    }
    setHighlighted(0);
  }, [open]);

  useEffect(() => {
    if (highlighted >= filtered.length) setHighlighted(Math.max(0, filtered.length - 1));
  }, [filtered.length, highlighted]);

  useEffect(() => {
    if (renamingId) renameInputRef.current?.focus();
  }, [renamingId]);

  const beginRename = (entry: ChartWorkspaceEntry): void => {
    setRenamingId(entry.id);
    setRenameValue(entry.name);
    setConfirmDeleteId(null);
  };

  const commitRename = (): void => {
    if (renamingId && renameValue.trim().length > 0) {
      renameChartWorkspace(renamingId, renameValue);
    }
    setRenamingId(null);
  };

  const createFromQuery = (): void => {
    const name = query.trim();
    createChartWorkspace(name.length > 0 ? name : undefined);
    setQuery("");
    hide();
  };

  const choose = (id: string): void => {
    switchChartWorkspace(id);
    hide();
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="group flex h-7 min-w-0 items-center gap-1.5 rounded-none border border-transparent px-1.5 text-[11px] font-medium text-foreground/90 transition-colors hover:border-border/80 hover:bg-muted/40 focus-visible:border-primary/60 focus-visible:outline-none"
        title="Switch workspace (Mod+Alt+O)"
        aria-haspopup="dialog"
      >
        <PanelsTopLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="max-w-[180px] truncate">{active?.name ?? "Workspace"}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
      </button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) hide();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-w-xl gap-0 overflow-hidden border border-border bg-card p-0 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-3">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 grid h-7 w-7 place-items-center rounded-[6px] border border-primary/25 bg-primary/10 text-primary">
                <PanelsTopLeft className="h-3.5 w-3.5" />
              </span>
              <div>
                <h2 className="text-[13px] font-semibold tracking-tight text-foreground">
                  Workspaces
                </h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  Saved chart layouts, drawings, indicators, and panels.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={hide}
              className="rounded-none p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Close workspaces"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 border-b border-border/70 px-4 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setHighlighted((current) => Math.min(current + 1, Math.max(0, filtered.length - 1)));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setHighlighted((current) => Math.max(0, current - 1));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const target = filtered[highlighted];
                  if (target) choose(target.id);
                  else createFromQuery();
                }
              }}
              placeholder="Search workspaces, or type a new name"
              className="h-7 w-full bg-transparent text-[12px] text-foreground outline-none placeholder:text-muted-foreground"
              autoFocus
            />
            <kbd className="rounded-sm border border-border/80 bg-muted/40 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
              {workspaces.length}
            </kbd>
          </div>

          <div className="max-h-[min(56vh,420px)] overflow-y-auto p-1.5">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-1 px-3 py-8 text-center">
                <p className="text-[12px] text-foreground/80">No workspace matches “{query}”.</p>
                <p className="text-[11px] text-muted-foreground">
                  Press Enter to create it.
                </p>
              </div>
            ) : (
              filtered.map((entry, index) => {
                const isActive = entry.id === activeId;
                const isRenaming = renamingId === entry.id;
                const isConfirmingDelete = confirmDeleteId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className={cn(
                      "group relative rounded-none",
                      isActive
                        ? "bg-primary/10"
                        : index === highlighted
                          ? "bg-muted/35"
                          : "",
                    )}
                  >
                    {isRenaming ? (
                      <div className="flex items-center gap-2 px-2.5 py-2">
                        <input
                          ref={renameInputRef}
                          value={renameValue}
                          onChange={(event) => setRenameValue(event.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              commitRename();
                            } else if (event.key === "Escape") {
                              event.preventDefault();
                              setRenamingId(null);
                            }
                          }}
                          className="h-7 w-full rounded border border-primary/60 bg-background px-2 text-[12px] text-foreground outline-none"
                        />
                      </div>
                    ) : isConfirmingDelete ? (
                      <div className="flex items-center justify-between gap-3 px-2.5 py-2">
                        <p className="min-w-0 truncate text-[11px] text-destructive">
                          Delete “{entry.name}”?
                        </p>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              deleteChartWorkspace(entry.id);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded-none border border-destructive/50 bg-destructive/15 px-2 py-1 text-[10px] font-medium text-destructive transition-colors hover:bg-destructive/25"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-none border border-border px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => choose(entry.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            choose(entry.id);
                          }
                        }}
                        onMouseEnter={() => setHighlighted(index)}
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-none px-2.5 py-2 text-left focus-visible:outline-none"
                      >
                        <span
                          className={`grid h-7 w-7 shrink-0 place-items-center rounded-[5px] border ${
                            isActive
                              ? "border-primary/40 bg-primary/15 text-primary"
                              : "border-border/70 bg-muted/30 text-muted-foreground"
                          }`}
                        >
                          {isActive ? <Check className="h-3.5 w-3.5" /> : <PanelsTopLeft className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-medium text-foreground">
                            {entry.name}
                          </span>
                          <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                            {workspaceMeta(entry)}
                          </span>
                        </span>
                        <span className="flex w-[68px] shrink-0 items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(event) => {
                              event.stopPropagation();
                              beginRename(entry);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                event.stopPropagation();
                                beginRename(entry);
                              }
                            }}
                            className="rounded-none p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            title="Rename"
                          >
                            <Pencil className="h-3 w-3" />
                          </span>
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(event) => {
                              event.stopPropagation();
                              duplicateChartWorkspace(entry.id);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                event.stopPropagation();
                                duplicateChartWorkspace(entry.id);
                              }
                            }}
                            className="rounded-none p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            title="Duplicate"
                          >
                            <Copy className="h-3 w-3" />
                          </span>
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (workspaces.length > 1) setConfirmDeleteId(entry.id);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                event.stopPropagation();
                                if (workspaces.length > 1) setConfirmDeleteId(entry.id);
                              }
                            }}
                            className={`rounded-none p-1 transition-colors ${
                              workspaces.length > 1
                                ? "text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                                : "cursor-not-allowed text-muted-foreground/30"
                            }`}
                            title={workspaces.length > 1 ? "Delete" : "Keep at least one workspace"}
                          >
                            <Trash2 className="h-3 w-3" />
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5">
            <p className="min-w-0 truncate text-[10px] text-muted-foreground">
              Changes autosave into the workspace you are in.
            </p>
            <button
              type="button"
              onClick={createFromQuery}
              className="flex shrink-0 items-center gap-1.5 rounded-none border border-primary/40 bg-primary/15 px-2 py-1 text-[10px] font-medium text-primary transition-colors hover:bg-primary/25"
            >
              <Plus className="h-3 w-3" />
              {query.trim().length > 0 ? `Create “${query.trim()}”` : "New workspace"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
