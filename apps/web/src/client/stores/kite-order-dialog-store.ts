/**
 * Zustand store driving the global Kite order dialog in @terminal/web.
 * Any widget can call `useKiteOrderDialog.getState().show({ symbol, ... })`
 * to open the order modal.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";

export type OrderDialogMode = "regular" | "gtt";

export interface OrderDialogPrefill {
  /** Optional starting account; falls back to default. */
  accountId?: string | null;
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
  /**
   * When set, the dialog opens in GTT-edit mode for an existing trigger.
   * On submit it issues `gtt.modify` against `triggerId` instead of
   * `gtt.place`. All other fields are still editable.
   */
  gttEdit?: {
    triggerId: number;
    type: "single" | "two-leg";
    lastPrice: number;
    triggerValues: number[];
    legs: Array<{
      transactionType: "BUY" | "SELL";
      quantity: number;
      product: "CNC" | "NRML" | "MIS";
      price: number;
    }>;
  };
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
