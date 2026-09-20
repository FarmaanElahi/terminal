import type React from "react";

export interface EmptyStateProps {
  title: string;
  body?: string;
  tone?: "default" | "destructive";
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

/**
 * Reusable placeholder and empty-state presentation component.
 */
export function EmptyState({
  title,
  body,
  tone = "default",
  icon,
  action,
  className = "",
}: EmptyStateProps): React.ReactElement {
  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center p-4 text-center select-none ${className}`}
    >
      <div className="flex flex-col items-center max-w-[260px]">
        {icon ? <div className="mb-2.5 text-muted-foreground">{icon}</div> : null}
        <div
          className={`text-xs font-medium ${
            tone === "destructive" ? "text-destructive" : "text-foreground"
          }`}
        >
          {title}
        </div>
        {body ? (
          <div className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            {body}
          </div>
        ) : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
}
