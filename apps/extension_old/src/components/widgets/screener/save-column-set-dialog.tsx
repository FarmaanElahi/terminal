/**
 * Tiny name-prompt modal for "Save as new set…" and "Rename set…".
 *
 * Backed by Radix `Dialog` so it stacks correctly above the parent
 * `EditColumnsDialog` (also Radix, separate portal). The hand-rolled
 * fixed-div version that lived here previously had a subtle bug:
 * React events bubble up the *React tree*, not the DOM tree, so a
 * click inside the save dialog (e.g. on the name input) propagated
 * through the React-tree ancestor chain back into the
 * EditColumnsDialog's column rows underneath, selecting them. Radix
 * portals each dialog as a body-level sibling and traps the events
 * properly.
 */

import type React from "react";
import { useEffect, useState } from "react";

import { Button } from "../../ui/button.js";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog.js";
import { Input } from "../../ui/input.js";
import { Label } from "../../ui/label.js";

interface SaveColumnSetDialogProps {
  open: boolean;
  /** "save" = create new, "rename" = rename existing. */
  mode: "save" | "rename";
  /** Pre-fill (for rename). */
  initialName?: string;
  onClose: () => void;
  onConfirm: (name: string) => void;
}

export function SaveColumnSetDialog({
  open,
  mode,
  initialName,
  onClose,
  onConfirm,
}: SaveColumnSetDialogProps): React.ReactElement {
  const [name, setName] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(initialName ?? "");
  }, [open, initialName]);

  const canSave = name.trim().length > 0;
  const handleConfirm = (): void => {
    if (!canSave) return;
    onConfirm(name.trim());
  };

  return (
    <Dialog open={open} onOpenChange={(io) => !io && onClose()}>
      <DialogContent className="w-full max-w-[360px] gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle>
            {mode === "save" ? "Save column set" : "Rename column set"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 p-5">
          <Label className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Name
            </span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Momentum scan"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleConfirm();
                }
              }}
            />
          </Label>
        </div>

        <DialogFooter className="gap-2 border-t border-border bg-muted/20 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!canSave} onClick={handleConfirm}>
            {mode === "save" ? "Save" : "Rename"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
