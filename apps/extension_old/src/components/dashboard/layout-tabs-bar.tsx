import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import type React from "react";
import { useState } from "react";

import { useLayoutStore } from "../../stores/layout-store.js";

/**
 * Layout-tabs list — one button per saved layout, inline rename, duplicate
 * and delete. Designed to fit in the app header.
 *
 * Port of terminal-data/src/web/src/components/dashboard/layout-tabs-bar.tsx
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
      {layouts.map((layout) => (
        <div key={layout.id} className="group flex items-center">
          {editingId === layout.id ? (
            <input
              className="h-5 w-24 rounded-sm border border-primary bg-card px-2 font-mono text-xs outline-none"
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
            <button
              type="button"
              onClick={() => switchLayout(layout.id)}
              onDoubleClick={() => startEditing(layout.id, layout.name)}
              className={`
                h-5 rounded-sm px-3 text-xs transition-colors
                ${
                  layout.id === activeLayoutId
                    ? "border border-primary/30 bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                }
              `}
            >
              {layout.name}
            </button>
          )}

          {layout.id === activeLayoutId ? (
            <div className="ml-0.5 hidden items-center gap-0.5 group-hover:flex">
              <button
                type="button"
                onClick={() => startEditing(layout.id, layout.name)}
                className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                title="Rename"
              >
                <Pencil className="h-2.5 w-2.5" />
              </button>
              <button
                type="button"
                onClick={() => duplicateLayout(layout.id)}
                className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                title="Duplicate"
              >
                <Copy className="h-2.5 w-2.5" />
              </button>
              {layouts.length > 1 ? (
                <button
                  type="button"
                  onClick={() => deleteLayout(layout.id)}
                  className="rounded-sm p-0.5 text-muted-foreground hover:text-destructive"
                  title="Delete"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}

      <button
        type="button"
        onClick={createLayout}
        className="h-5 rounded-sm px-1.5 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        title="New Layout"
      >
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}
