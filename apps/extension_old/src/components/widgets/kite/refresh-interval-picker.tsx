import { Clock } from "lucide-react";
import type React from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";

const PRESETS: ReadonlyArray<{ label: string; seconds: number }> = [
  { label: "Off", seconds: 0 },
  { label: "5s", seconds: 5 },
  { label: "10s", seconds: 10 },
  { label: "30s", seconds: 30 },
  { label: "1m", seconds: 60 },
  { label: "5m", seconds: 300 },
];

interface Props {
  value: number;
  onChange: (seconds: number) => void;
}

/**
 * Toolbar dropdown for picking an auto-refresh interval. Selection
 * persists in widget settings (and so round-trips through prefs.json).
 */
export function RefreshIntervalPicker({ value, onChange }: Props): React.ReactElement {
  const current = PRESETS.find((p) => p.seconds === value);
  const label = current?.label ?? `${value}s`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-7 items-center gap-1 rounded-sm border border-border bg-input px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="Auto-refresh interval"
        >
          <Clock className="h-3.5 w-3.5" />
          <span>{label}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-32">
        {PRESETS.map((p) => (
          <DropdownMenuItem
            key={p.seconds}
            onClick={() => onChange(p.seconds)}
            className="text-xs"
          >
            <span className="flex-1">{p.label}</span>
            {p.seconds === value ? (
              <span className="text-[10px] text-primary">●</span>
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
