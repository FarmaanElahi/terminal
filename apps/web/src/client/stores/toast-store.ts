/**
 * Lightweight toast notification store.
 * Manages a queue of toasts with auto-dismiss timers.
 * Each toast has an id, message, variant, and optional duration.
 */

import { create } from "zustand";

export type ToastVariant = "default" | "success" | "destructive";

export interface Toast {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastState {
  toasts: Toast[];
}

interface ToastActions {
  show: (message: string, variant?: ToastVariant, durationMs?: number) => void;
  dismiss: (id: string) => void;
}

let _counter = 0;
function nextId(): string {
  return `toast-${++_counter}`;
}

export const useToastStore = create<ToastState & ToastActions>((set) => ({
  toasts: [],

  show: (message, variant = "default", durationMs = 2500) => {
    const id = nextId();
    set((s) => ({ toasts: [...s.toasts, { id, message, variant }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, durationMs);
  },

  dismiss: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

/** Convenience helper — call outside React components. */
export function toast(
  message: string,
  variant: ToastVariant = "default",
  durationMs = 2500,
): void {
  useToastStore.getState().show(message, variant, durationMs);
}
