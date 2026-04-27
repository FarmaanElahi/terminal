import { X } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";

interface SaveColumnSetDialogProps {
  open: boolean;
  /** "save" = create new, "rename" = rename existing. */
  mode: "save" | "rename";
  /** Pre-fill (for rename). */
  initialName?: string;
  onClose: () => void;
  onConfirm: (name: string) => void;
}

/** Tiny name-prompt modal for "Save as new set…" and "Rename set…". */
export function SaveColumnSetDialog({
  open,
  mode,
  initialName,
  onClose,
  onConfirm,
}: SaveColumnSetDialogProps): React.ReactElement | null {
  const [name, setName] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(initialName ?? "");
  }, [open, initialName]);

  if (!open) return null;

  const canSave = name.trim().length > 0;

  const handleConfirm = (): void => {
    if (!canSave) return;
    onConfirm(name.trim());
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="flex w-[360px] flex-col gap-3 rounded-sm border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {mode === "save" ? "Save column set" : "Rename column set"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Name
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Momentum scan"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") handleConfirm();
              if (e.key === "Escape") onClose();
            }}
            className="w-full rounded-sm border border-border bg-input px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
          />
        </label>

        <div className="mt-1 flex items-center justify-end gap-2">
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
            onClick={handleConfirm}
            className="rounded-sm bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {mode === "save" ? "Save" : "Rename"}
          </button>
        </div>
      </div>
    </div>
  );
}
