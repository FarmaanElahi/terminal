import type React from "react";

import type { WidgetProps } from "../../types/layout.js";

/**
 * Placeholder scaffold for the five user-facing widget seats registered in
 * Milestone 3. Each one renders a labelled card telling the user which
 * widget is going to land there in M4, plus the instanceId for debugging.
 *
 * Replaced one-by-one in Milestone 4 (watchlist → screener → mini-chart →
 * alerts → formula-editor).
 */
export function placeholder(
  label: string,
  blurb: string,
): React.ComponentType<WidgetProps> {
  return function PlaceholderWidget({
    instanceId,
    settings,
  }: WidgetProps): React.ReactElement {
    return (
      <div className="flex h-full w-full flex-col gap-2 p-3">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </div>
        <p className="text-xs text-foreground/80">{blurb}</p>
        <div className="mt-auto space-y-1 border-t border-border pt-2 font-mono text-[10px] text-muted-foreground">
          <div>instance: {instanceId}</div>
          <div>settings: {JSON.stringify(settings) || "{}"}</div>
        </div>
      </div>
    );
  };
}
