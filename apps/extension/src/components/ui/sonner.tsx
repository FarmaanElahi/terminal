/**
 * shadcn-style wrapper around `sonner`'s `<Toaster />`. Pulls the
 * current theme from `useLayoutStore` so toast surfaces line up with
 * the rest of the sidepanel, and pins the stack to the bottom-right
 * inside the sidepanel viewport.
 */

import type React from "react";
import { Toaster as SonnerToaster } from "sonner";

import { useLayoutStore } from "../../stores/layout-store.js";

export function Toaster(): React.ReactElement {
  const theme = useLayoutStore((s) => s.theme);
  return (
    <SonnerToaster
      theme={theme === "dark" ? "dark" : "light"}
      position="bottom-right"
      richColors
      closeButton
      // Inherit sidepanel typography so toasts don't look out of
      // place next to the rest of the UI.
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
    />
  );
}
