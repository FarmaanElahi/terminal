import { Copy, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import type React from "react";
import { useState } from "react";

import { useLayoutStore } from "../../stores/layout-store";
import { cn } from "../../lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

/**
 * Dashboard layout tabs.
 *
 * The row actions live in an absolutely positioned menu button, so hovering a
 * tab reveals controls WITHOUT changing the tab's width or shifting the strip
 * (the old `group-hover:flex` cluster collapsed the tab under the pointer).
 */
export function LayoutTabsList(): React.ReactElement {
  const layouts = useLayoutStore((s) => s.layouts);
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const switchLayout = useLayoutStore((s) => s.switchLayout);
  const createLayout = useLayoutStore((s) => s.createLayout);
  const renameLayout = useLayoutStore((s) => s.renameLayout);
  const duplicateLayout = useLayoutStore((s) => s.duplicateLayout);
  const deleteLayout = useLayoutStore((s) => s.deleteLayout);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const startEditing = (id: string, name: string): void => {
    setEditingId(id);
    setEditValue(name);
  };

  const commitEdit = (): void => {
    if (editingId !== null && editValue.trim().length > 0) {
      renameLayout(editingId, editValue.trim());
    }
    setEditingId(null);
  };

  return (
    <div className="flex items-center gap-0.5">
      {layouts.map((layout) => {
        const isActive = layout.id === activeLayoutId;
        return (
          <div
            key={layout.id}
            className={cn(
              "group relative flex h-6 items-center rounded-none transition-colors",
              isActive
                ? "border border-primary/30 bg-primary/12 text-primary"
                : "border border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground",
            )}
          >
            {editingId === layout.id ? (
              <input
                className="h-5 w-28 rounded-[3px] border border-primary/60 bg-background px-2 font-mono text-[11px] text-foreground outline-none"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onBlur={commitEdit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit();
                  if (e.key === "Escape") setEditingId(null);
                }}
                autoFocus
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => switchLayout(layout.id)}
                  onDoubleClick={() => startEditing(layout.id, layout.name)}
                  className="flex h-full max-w-[180px] items-center truncate pl-2.5 pr-6 text-[11px] font-medium focus-visible:outline-none"
                  title={`${layout.name} — double-click to rename`}
                >
                  <span className="truncate">{layout.name}</span>
                </button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        "absolute right-0.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-none text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100",
                        isActive
                          ? "opacity-70 group-hover:opacity-100"
                          : "opacity-0 group-hover:opacity-100",
                      )}
                      aria-label={`Manage ${layout.name}`}
                      title="Rename, duplicate, delete"
                    >
                      <MoreHorizontal className="h-3 w-3" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-[150px]">
                    <DropdownMenuItem className="rounded-none" onSelect={() => startEditing(layout.id, layout.name)}>
                      <Pencil className="h-3 w-3" />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem className="rounded-none" onSelect={() => duplicateLayout(layout.id)}>
                      <Copy className="h-3 w-3" />
                      Duplicate
                    </DropdownMenuItem>
                    {layouts.length > 1 ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => deleteLayout(layout.id)}
                          className="rounded-none text-destructive focus:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={createLayout}
        className="flex h-6 w-6 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
        title="New layout"
        aria-label="New layout"
      >
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}
