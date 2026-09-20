import * as React from "react";

import { cn } from "../../lib/utils.js";

type Variant = "primary" | "secondary" | "ghost" | "outline" | "destructive";
type Size = "sm" | "md" | "icon";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40",
  secondary:
    "bg-secondary text-secondary-foreground hover:opacity-90 disabled:opacity-40",
  ghost:
    "bg-transparent text-foreground hover:bg-muted disabled:opacity-40",
  outline:
    "border border-border bg-input text-foreground hover:border-primary/50 disabled:opacity-40",
  destructive:
    "bg-destructive/80 text-destructive-foreground hover:opacity-90 disabled:opacity-40",
};

const SIZES: Record<Size, string> = {
  sm: "h-7 px-2.5 text-xs gap-1.5",
  md: "h-8 px-3 text-xs gap-2",
  icon: "h-7 w-7 p-0",
};

interface ButtonProps extends React.ComponentProps<"button"> {
  variant?: Variant;
  size?: Size;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "primary", size = "md", type = "button", ...props },
  ref,
): React.ReactElement {
  return (
    <button
      ref={ref}
      type={type}
      data-slot="button"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-sm font-medium transition-colors focus:outline-none disabled:cursor-not-allowed",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
});

export { Button };
