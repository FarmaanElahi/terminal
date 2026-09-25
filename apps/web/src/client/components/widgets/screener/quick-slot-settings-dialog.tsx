/**
 * Quick-slot settings dialog.
 * Allows the user to organize quick-slots into groups (up to 10 slots total across keys 1–9 and 0).
 * Within each group, a symbol can only belong to one slot at a time.
 */

import type { List, QuickSlotGroup, QuickSlotItem, QuickSlotKey } from "@terminal/shared";
import { Check, ChevronDown, Hash, Keyboard, Pencil, Plus, Trash2, X } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { v4 as uuidv4 } from "uuid";

import { usePrefsStore } from "../../../stores/prefs-store";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { ListSelectionDialog } from "./list-selection-dialog";

export const ALL_SLOT_KEYS: ReadonlyArray<QuickSlotKey> = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "0",
];

const MAX_TOTAL_SLOTS = 10;

interface QuickSlotSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function QuickSlotSettingsDialog({
  open,
  onOpenChange,
}: QuickSlotSettingsDialogProps): React.ReactElement {
  const quickSlotGroups = usePrefsStore((s) => s.settings.quickSlotGroups) ?? [
    { id: "group-turnover", name: "Turnover", slots: [] },
  ];
  const updateSettings = usePrefsStore((s) => s.updateSettings);
  const userLists = usePrefsStore((s) => s.lists);

  // Map simple lists for fast display lookup
  const simpleListById = useMemo<Map<string, List>>(() => {
    const m = new Map<string, List>();
    for (const l of userLists) {
      if (l.type === "simple") m.set(l.id, l);
    }
    return m;
  }, [userLists]);

  // Set of all used keys across all groups
  const usedKeysSet = useMemo(() => {
    const set = new Set<QuickSlotKey>();
    for (const g of quickSlotGroups) {
      for (const slot of g.slots) {
        set.add(slot.key);
      }
    }
    return set;
  }, [quickSlotGroups]);

  // Total slots used across all groups
  const totalSlotsCount = usedKeysSet.size;

  // Next available key for adding a new slot
  const nextAvailableKey = useMemo(() => {
    return ALL_SLOT_KEYS.find((k) => !usedKeysSet.has(k)) ?? null;
  }, [usedKeysSet]);

  // State for which slot is currently being assigned via ListSelectionDialog
  const [assigningTarget, setAssigningTarget] = useState<{
    groupId: string;
    slotKey: QuickSlotKey;
  } | null>(null);

  // State for group renaming
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");

  const handleStartRename = (groupId: string, currentName: string): void => {
    setEditingGroupId(groupId);
    setEditingGroupName(currentName);
  };

  const handleCommitRename = (groupId: string): void => {
    const trimmed = editingGroupName.trim();
    if (trimmed.length > 0) {
      const nextGroups = quickSlotGroups.map((g) =>
        g.id === groupId ? { ...g, name: trimmed } : g,
      );
      updateSettings({ quickSlotGroups: nextGroups });
    }
    setEditingGroupId(null);
  };

  const handleAddGroup = (): void => {
    const newGroup: QuickSlotGroup = {
      id: `group-${uuidv4().slice(0, 8)}`,
      name: `Group ${quickSlotGroups.length + 1}`,
      slots: [],
    };
    updateSettings({ quickSlotGroups: [...quickSlotGroups, newGroup] });
    setEditingGroupId(newGroup.id);
    setEditingGroupName(newGroup.name);
  };

  const handleDeleteGroup = (groupId: string): void => {
    const nextGroups = quickSlotGroups.filter((g) => g.id !== groupId);
    // Keep at least one empty Turnover group if all groups deleted
    if (nextGroups.length === 0) {
      updateSettings({
        quickSlotGroups: [{ id: "group-turnover", name: "Turnover", slots: [] }],
      });
    } else {
      updateSettings({ quickSlotGroups: nextGroups });
    }
  };

  const handleAddSlot = (groupId: string): void => {
    if (nextAvailableKey === null || totalSlotsCount >= MAX_TOTAL_SLOTS) return;
    const newSlot: QuickSlotItem = { key: nextAvailableKey };
    const nextGroups = quickSlotGroups.map((g) =>
      g.id === groupId ? { ...g, slots: [...g.slots, newSlot] } : g,
    );
    updateSettings({ quickSlotGroups: nextGroups });
  };

  const handleRemoveSlot = (groupId: string, slotKey: QuickSlotKey): void => {
    const nextGroups = quickSlotGroups.map((g) =>
      g.id === groupId
        ? { ...g, slots: g.slots.filter((s) => s.key !== slotKey) }
        : g,
    );
    updateSettings({ quickSlotGroups: nextGroups });
  };

  const handleAssignList = (groupId: string, slotKey: QuickSlotKey, listId: string): void => {
    const nextGroups = quickSlotGroups.map((g) => {
      if (g.id !== groupId) return g;
      return {
        ...g,
        slots: g.slots.map((s) => (s.key === slotKey ? { ...s, listId } : s)),
      };
    });
    updateSettings({ quickSlotGroups: nextGroups });
    setAssigningTarget(null);
  };

  const handleClearSlotList = (groupId: string, slotKey: QuickSlotKey): void => {
    const nextGroups = quickSlotGroups.map((g) => {
      if (g.id !== groupId) return g;
      return {
        ...g,
        slots: g.slots.map((s) => (s.key === slotKey ? { ...s, listId: undefined } : s)),
      };
    });
    updateSettings({ quickSlotGroups: nextGroups });
  };

  const handleKeyChange = (
    groupId: string,
    currentKey: QuickSlotKey,
    newKey: QuickSlotKey,
  ): void => {
    if (currentKey === newKey) return;
    const nextGroups = quickSlotGroups.map((g) => {
      if (g.id !== groupId) return g;
      return {
        ...g,
        slots: g.slots.map((s) => (s.key === currentKey ? { ...s, key: newKey } : s)),
      };
    });
    updateSettings({ quickSlotGroups: nextGroups });
  };

  // Find currently selected listId for the slot being assigned
  const currentAssignedListId = useMemo(() => {
    if (!assigningTarget) return null;
    const g = quickSlotGroups.find((grp) => grp.id === assigningTarget.groupId);
    const s = g?.slots.find((slot) => slot.key === assigningTarget.slotKey);
    return s?.listId ?? null;
  }, [assigningTarget, quickSlotGroups]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          showCloseButton={false}
          className="flex w-full max-w-[500px] max-h-[85vh] flex-col gap-0 overflow-hidden rounded-sm p-0"
          aria-describedby={undefined}
        >
          {/* Header */}
          <DialogHeader className="shrink-0 border-b border-border px-5 py-3 flex-row items-center justify-between space-y-0">
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-primary" />
              <DialogTitle className="text-sm font-semibold">
                Quick lists (1–0)
              </DialogTitle>
              <span className="rounded-sm bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                {totalSlotsCount} / {MAX_TOTAL_SLOTS} slots
              </span>
            </div>
            <button
              type="button"
              onClick={handleAddGroup}
              className="flex items-center gap-1 rounded-sm border border-border/80 bg-background/80 px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
            >
              <Plus className="h-3 w-3 text-primary" />
              New group
            </button>
          </DialogHeader>

          {/* Description */}
          <p className="border-b border-border bg-muted/20 px-5 py-2.5 text-[11px] text-muted-foreground">
            Within each group, a symbol can only belong to one list at a time — adding
            it to a list automatically removes it from any other list in that group.
          </p>

          {/* Groups list */}
          <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto p-5">
            {quickSlotGroups.map((group) => {
              return (
                <div
                  key={group.id}
                  className="rounded-sm border border-border/70 bg-card/60 p-3.5 space-y-3"
                >
                  {/* Group header */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-1 items-center gap-1.5 min-w-0">
                      {editingGroupId === group.id ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                          <input
                            type="text"
                            value={editingGroupName}
                            onChange={(e) => setEditingGroupName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleCommitRename(group.id);
                              if (e.key === "Escape") setEditingGroupId(null);
                            }}
                            autoFocus
                            placeholder="Group name"
                            className="h-6 w-full max-w-[200px] rounded-sm border border-primary bg-input px-2 text-xs font-semibold text-foreground outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleCommitRename(group.id)}
                            className="cursor-pointer rounded-sm p-1 text-primary hover:bg-muted"
                            title="Save name"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="text-xs font-semibold text-foreground truncate">
                            {group.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStartRename(group.id, group.name)}
                            className="cursor-pointer rounded-sm p-0.5 text-muted-foreground transition-colors hover:text-foreground hover:bg-muted"
                            title="Rename group"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                      <span className="text-[10px] text-muted-foreground">
                        ({group.slots.length} {group.slots.length === 1 ? "slot" : "slots"})
                      </span>
                    </div>

                    {/* Group actions */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAddSlot(group.id)}
                        disabled={totalSlotsCount >= MAX_TOTAL_SLOTS}
                        title={
                          totalSlotsCount >= MAX_TOTAL_SLOTS
                            ? "Maximum 10 slots reached"
                            : "Add slot to this group"
                        }
                        className="flex h-6 items-center gap-1 rounded-sm border border-border/60 bg-background/60 px-2 text-[10px] font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Plus className="h-2.5 w-2.5 text-primary" />
                        Add slot
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGroup(group.id)}
                        title="Delete group"
                        className="cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:text-destructive hover:bg-muted"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Slots in this group */}
                  {group.slots.length === 0 ? (
                    <div className="rounded-sm border border-dashed border-border/50 py-3 text-center text-[11px] text-muted-foreground italic">
                      No slots in this group. Click &quot;Add slot&quot; to assign a key.
                    </div>
                  ) : (
                    <div className="divide-y divide-border/40 rounded-sm border border-border/50 bg-background/40">
                      {group.slots.map((slot) => {
                        const list = slot.listId ? simpleListById.get(slot.listId) : undefined;
                        const isDeleted = slot.listId !== undefined && list === undefined;

                        // Unused keys for this slot dropdown (all currently free keys + this slot's key)
                        const availableKeysForSlot = ALL_SLOT_KEYS.filter(
                          (k) => k === slot.key || !usedKeysSet.has(k),
                        );

                        return (
                          <div
                            key={slot.key}
                            className="flex items-center gap-3 px-3 py-2"
                          >
                            {/* Key selector */}
                            <div className="relative flex items-center shrink-0">
                              <select
                                value={slot.key}
                                onChange={(e) =>
                                  handleKeyChange(
                                    group.id,
                                    slot.key,
                                    e.target.value as QuickSlotKey,
                                  )
                                }
                                className="h-6 cursor-pointer appearance-none rounded-sm border border-border/80 bg-background/80 pl-2 pr-5 font-mono text-xs font-semibold text-foreground hover:bg-muted/50 focus:border-primary focus:outline-none"
                                title="Change shortcut key"
                              >
                                {availableKeysForSlot.map((k) => (
                                  <option key={k} value={k}>
                                    {k}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown className="pointer-events-none absolute right-1 h-3 w-3 text-muted-foreground" />
                            </div>

                            {/* List name & details */}
                            <div className="flex flex-1 flex-col gap-0.5 min-w-0">
                              {list !== undefined ? (
                                <span className="flex items-center gap-1.5 text-xs font-medium text-foreground truncate">
                                  <Hash className="h-3 w-3 shrink-0 text-primary" />
                                  {list.name}
                                  <span className="font-tabular text-[10px] text-muted-foreground">
                                    {list.symbols.length} symbols
                                  </span>
                                </span>
                              ) : isDeleted ? (
                                <span className="text-xs text-destructive truncate">
                                  List deleted — reassign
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
                                onClick={() =>
                                  setAssigningTarget({
                                    groupId: group.id,
                                    slotKey: slot.key,
                                  })
                                }
                                className="h-6 cursor-pointer rounded-sm border border-border/60 bg-background/60 px-2 text-[10px] font-medium text-foreground transition-colors hover:bg-muted"
                              >
                                {list !== undefined || isDeleted ? "Change" : "Assign"}
                              </button>
                              {slot.listId !== undefined ? (
                                <button
                                  type="button"
                                  onClick={() => handleClearSlotList(group.id, slot.key)}
                                  title="Unassign list"
                                  className="cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => handleRemoveSlot(group.id, slot.key)}
                                title="Delete slot"
                                className="cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Footer hint */}
          <div className="border-t border-border bg-muted/20 px-5 py-2.5 text-[10px] text-muted-foreground">
            Pressing a shortcut key adds the selected symbol to that list and removes it from
            other lists in the same group. Pressing twice removes it.
          </div>
        </DialogContent>
      </Dialog>

      {/* List picker sub-dialog — only simple lists */}
      {assigningTarget !== null ? (
        <ListSelectionDialog
          open={true}
          onOpenChange={(o) => {
            if (!o) setAssigningTarget(null);
          }}
          selectedId={currentAssignedListId}
          onSelect={(id) =>
            handleAssignList(assigningTarget.groupId, assigningTarget.slotKey, id)
          }
          allowedTypes={["simple"]}
        />
      ) : null}
    </>
  );
}
