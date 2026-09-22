/**
 * Quick-slot settings dialog.
 * Allows the user to assign simple watchlists to number keys 1–9
 * for rapid add/remove operations in the screener.
 */

import type { List } from "@terminal/shared";
import { Hash, Keyboard, X } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";

import { usePrefsStore } from "../../../stores/prefs-store";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { ListSelectionDialog } from "./list-selection-dialog";

type SlotKey = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";
const SLOT_KEYS: SlotKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

interface QuickSlotSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Dialog showing a 9-row grid of number slots (1–9). Each row displays
 * the assigned simple list (or "Unassigned") and buttons to change or
 * clear the assignment. Changes persist immediately to global Settings.
 */
export function QuickSlotSettingsDialog({
  open,
  onOpenChange,
}: QuickSlotSettingsDialogProps): React.ReactElement {
  const quickSlots = usePrefsStore((s) => s.settings.quickSlots) ?? {};
  const updateSettings = usePrefsStore((s) => s.updateSettings);
  const userLists = usePrefsStore((s) => s.lists);

  // Build a lookup of simple lists for display
  const simpleListById = useMemo<Map<string, List>>(() => {
    const m = new Map<string, List>();
    for (const l of userLists) {
      if (l.type === "simple") m.set(l.id, l);
    }
    return m;
  }, [userLists]);

  // Which slot is currently being re-assigned
  const [assigningSlot, setAssigningSlot] = useState<SlotKey | null>(null);

  const handleAssign = (slot: SlotKey, listId: string): void => {
    updateSettings({
      quickSlots: { ...quickSlots, [slot]: listId },
    });
    setAssigningSlot(null);
  };

  const handleClear = (slot: SlotKey): void => {
    const next = { ...quickSlots };
    delete next[slot];
    updateSettings({ quickSlots: next });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          showCloseButton={false}
          className="flex w-full max-w-[460px] flex-col gap-0 overflow-hidden p-0"
          aria-describedby={undefined}
        >
          <DialogHeader className="shrink-0 border-b border-border px-5 py-3">
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Keyboard className="h-4 w-4 text-primary" />
              Quick-slot settings (1–9)
            </DialogTitle>
          </DialogHeader>

          {/* Description */}
          <p className="border-b border-border bg-muted/20 px-5 py-2.5 text-[11px] text-muted-foreground">
            Assign a{" "}
            <span className="font-semibold text-foreground">simple</span>{" "}
            watchlist to each number key. While focused on the screener, press
            the key to add or remove the selected symbol from that list.
          </p>

          {/* Slot rows */}
          <div className="flex flex-col divide-y divide-border/50">
            {SLOT_KEYS.map((slot) => {
              const listId = quickSlots[slot];
              const list = listId !== undefined ? simpleListById.get(listId) : undefined;
              const isDeleted = listId !== undefined && list === undefined;

              return (
                <div
                  key={slot}
                  className="flex items-center gap-3 px-5 py-2.5"
                >
                  {/* Slot number badge */}
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-border/70 bg-background/60 font-mono text-xs font-semibold text-foreground">
                    {slot}
                  </div>

                  {/* List name */}
                  <div className="flex flex-1 flex-col gap-0.5 min-w-0">
                    {list !== undefined ? (
                      <span className="flex items-center gap-1.5 text-xs font-medium text-foreground truncate">
                        <Hash className="h-3 w-3 shrink-0 text-primary" />
                        {list.name}
                        <span className="ml-1 font-tabular text-[10px] text-muted-foreground">
                          {list.symbols.length} symbols
                        </span>
                      </span>
                    ) : isDeleted ? (
                      <span className="text-xs text-destructive">
                        List deleted — reassign or clear
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">
                        Unassigned
                      </span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setAssigningSlot(slot)}
                      className="h-6 cursor-pointer rounded-sm border border-border/60 bg-background/40 px-2 text-[10px] font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      {list !== undefined || isDeleted ? "Change" : "Assign"}
                    </button>
                    {listId !== undefined ? (
                      <button
                        type="button"
                        onClick={() => handleClear(slot)}
                        title="Clear slot"
                        className="cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer hint */}
          <div className="border-t border-border bg-muted/20 px-5 py-2.5 text-[10px] text-muted-foreground">
            Pressing the same key twice removes the symbol if it is already in the list.
          </div>
        </DialogContent>
      </Dialog>

      {/* List picker sub-dialog — only simple lists */}
      {assigningSlot !== null ? (
        <ListSelectionDialog
          open={true}
          onOpenChange={(o) => {
            if (!o) setAssigningSlot(null);
          }}
          selectedId={quickSlots[assigningSlot] ?? null}
          onSelect={(id) => handleAssign(assigningSlot, id)}
          allowedTypes={["simple"]}
        />
      ) : null}
    </>
  );
}
