/**
 * Minimal shadcn-style toast renderer.
 * Mounts via a React portal at document.body.
 * Positioned bottom-right. Animated with CSS transitions.
 * Matches the app's existing dark-theme design tokens.
 */

import { X } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";

import { cn } from "../../lib/utils";
import { useToastStore, type Toast, type ToastVariant } from "../../stores/toast-store";

/* ------------------------------------------------------------------ */
/* Individual toast item                                                */
/* ------------------------------------------------------------------ */

function ToastItem({ toast }: { toast: Toast }): React.ReactElement {
  const dismiss = useToastStore((s) => s.dismiss);
  const [visible, setVisible] = React.useState(false);

  // Trigger enter animation on mount
  React.useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const variantClass: Record<ToastVariant, string> = {
    default:
      "bg-card border-border text-foreground",
    success:
      "bg-card border-emerald-500/40 text-foreground",
    destructive:
      "bg-card border-destructive/40 text-foreground",
  };

  const accentClass: Record<ToastVariant, string> = {
    default: "bg-primary",
    success: "bg-emerald-500",
    destructive: "bg-destructive",
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "pointer-events-auto relative flex w-[300px] items-start gap-3 overflow-hidden rounded-md border shadow-xl transition-all duration-300",
        variantClass[toast.variant],
        visible
          ? "translate-y-0 opacity-100"
          : "translate-y-2 opacity-0",
      )}
    >
      {/* Left accent strip */}
      <span className={cn("absolute left-0 top-0 h-full w-0.5", accentClass[toast.variant])} />

      <div className="flex flex-1 flex-col gap-0.5 px-4 py-3 pl-5">
        <p className="text-xs font-medium leading-snug">{toast.message}</p>
      </div>

      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        className="mr-2 mt-2.5 shrink-0 cursor-pointer rounded-sm p-0.5 text-muted-foreground transition-colors hover:text-foreground"
        aria-label="Dismiss"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toaster — mount once in App.tsx                                     */
/* ------------------------------------------------------------------ */

export function Toaster(): React.ReactElement | null {
  const toasts = useToastStore((s) => s.toasts);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[9999] flex flex-col gap-2"
      aria-label="Notifications"
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>,
    document.body,
  );
}
