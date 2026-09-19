import type React from "react";
import type { WidgetProps } from "../../types/layout.js";

export function placeholder(
  label: string,
  blurb: string,
): React.ComponentType<WidgetProps> {
  return function PlaceholderWidget({
    instanceId,
    settings,
  }: WidgetProps): React.ReactElement {
    return (
      <div className="flex h-full w-full flex-col gap-2 p-4 bg-background text-foreground select-none">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </div>
        <p className="text-xs text-muted-foreground">{blurb}</p>
        <div className="mt-auto space-y-1 border-t border-border/50 pt-2 font-mono text-[10px] text-muted-foreground/70">
          <div>Instance ID: {instanceId}</div>
          <div>Settings: {JSON.stringify(settings ?? {})}</div>
        </div>
      </div>
    );
  };
}
