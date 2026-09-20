/**
 * KiteColumnPicker — Toolbar dropdown for selecting and reordering table columns.
 * Zero non-null assertions (!).
 */

import React, { useMemo, useState } from "react";
import { Columns3 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";
import type { KiteColumn } from "./kite-columns.js";

interface Props<R> {
  registry: ReadonlyArray<KiteColumn<R>>;
  defaults: ReadonlyArray<string>;
  value: ReadonlyArray<string>;
  onChange: (ids: string[]) => void;
}

export function KiteColumnPicker<R>({
  registry,
  defaults,
  value,
  onChange,
}: Props<R>): React.ReactElement {
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => new Set(value), [value]);
  const available = useMemo(
    () => registry.filter((c) => !selected.has(c.id)),
    [registry, selected],
  );

  const toggle = (id: string): void => {
    if (selected.has(id)) {
      onChange(value.filter((x) => x !== id));
    } else {
      onChange([...value, id]);
    }
  };

  const move = (id: string, delta: -1 | 1): void => {
    const idx = value.indexOf(id);
    if (idx === -1) return;
    const j = idx + delta;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    const tmp = next[idx];
    if (tmp === undefined) return;
    const nextJ = next[j];
    if (nextJ === undefined) return;
    next[idx] = nextJ;
    next[j] = tmp;
    onChange(next);
  };

  const reset = (): void => onChange([...defaults]);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-6.5 items-center gap-1 rounded-sm border border-border bg-input px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="Configure columns"
        >
          <Columns3 className="h-3 w-3" />
          <span>Columns</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="flex w-60 flex-col p-0 max-h-80 overflow-hidden"
      >
        <div className="flex-1 overflow-y-auto p-1 text-xs">
          <div className="px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            Visible Columns
          </div>
          {value.length === 0 ? (
            <div className="px-2 py-1 text-[11px] text-muted-foreground">
              No columns selected.
            </div>
          ) : null}
          {value.map((id, i) => {
            const col = registry.find((c) => c.id === id);
            if (!col) return null;
            return (
              <div
                key={id}
                className="flex items-center gap-1.5 rounded-sm px-2 py-1 hover:bg-muted/40"
              >
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked
                  onChange={() => toggle(id)}
                />
                <span className="flex-1 truncate text-xs">{col.label}</span>
                <button
                  type="button"
                  disabled={i === 0}
                  onClick={() => move(id, -1)}
                  className="px-1 text-muted-foreground hover:text-foreground disabled:opacity-20"
                  title="Move up"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={i === value.length - 1}
                  onClick={() => move(id, 1)}
                  className="px-1 text-muted-foreground hover:text-foreground disabled:opacity-20"
                  title="Move down"
                >
                  ↓
                </button>
              </div>
            );
          })}

          {available.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <div className="px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                Available
              </div>
              {available.map((col) => (
                <div
                  key={col.id}
                  className="flex items-center gap-1.5 rounded-sm px-2 py-1 hover:bg-muted/40"
                >
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={false}
                    onChange={() => toggle(col.id)}
                  />
                  <span className="flex-1 truncate text-xs">{col.label}</span>
                </div>
              ))}
            </>
          )}
        </div>

        <div className="shrink-0 border-t border-border bg-popover p-1">
          <DropdownMenuItem
            onClick={reset}
            className="text-[11px] text-muted-foreground hover:text-foreground"
          >
            Reset to defaults
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
