/**
 * Tiny zustand store driving the global Kite order dialog. Any widget can
 * call `useKiteOrderDialog().open({ symbol, exchange, ... })` and the
 * `<KiteOrderDialog />` mounted at the app root listens.
 */

import { create } from "zustand";

export type OrderDialogMode = "regular" | "gtt";

export interface OrderDialogPrefill {
  /** Optional starting account; falls back to default. */
  accountId?: string;
  /** "EXCHANGE:TRADINGSYMBOL" — split into the form's two fields. */
  symbol?: string;
  /** Defaults to BUY. */
  transactionType?: "BUY" | "SELL";
  /** Locks the side (e.g. "Square off" → SELL only). */
  lockTransactionType?: boolean;
  /** Pre-fill quantity (used by Square off / quick-cover flows). */
  quantity?: number;
  /** Initial last price (for GTT validation + LIMIT default). */
  lastPrice?: number;
  /** Initial mode — "regular" (default) or "gtt". */
  mode?: OrderDialogMode;
  /** Initial variety (regular | amo | co). Ignored when mode === "gtt". */
  variety?: "regular" | "amo" | "co";
}

interface KiteOrderDialogStore {
  open: boolean;
  prefill: OrderDialogPrefill;
  show: (prefill?: OrderDialogPrefill) => void;
  hide: () => void;
}

export const useKiteOrderDialog = create<KiteOrderDialogStore>((set) => ({
  open: false,
  prefill: {},
  show: (prefill = {}) => set({ open: true, prefill }),
  hide: () => set({ open: false, prefill: {} }),
}));
