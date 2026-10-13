import { Play } from "lucide-react";
import type React from "react";
import type { AlertSound } from "../../../../server/alerts/types";
import { previewAlertSound } from "../../../lib/audio";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";

const LABELS: Record<AlertSound, string> = {
  glass: "Glass",
  bell: "Bell",
  chord: "Chord",
  pulse: "Pulse",
  none: "None (silent)",
};

export function SoundPicker({
  value,
  onChange,
}: {
  value: AlertSound;
  onChange: (v: AlertSound) => void;
}): React.ReactElement {
  return (
    <div className="flex items-center gap-1.5">
      <Select value={value} onValueChange={(v) => onChange(v as AlertSound)}>
        <SelectTrigger className="flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(LABELS) as AlertSound[]).map((s) => (
            <SelectItem key={s} value={s}>
              {LABELS[s]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <button
        type="button"
        aria-label="Preview sound"
        disabled={value === "none"}
        onClick={() => previewAlertSound(value)}
        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-border bg-input text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Play className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
