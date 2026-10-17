/**
 * Zustand store driving the global alert creation / edit modal in @terminal/web.
 * Any widget (Screener, Watchlist, Chart, Alerts) can call:
 * `useAlertDialog.getState().openCreate({ symbol: "NSE:RELIANCE" })`
 * or `useAlertDialog.getState().openEdit(alert)`
 */

import { create } from "zustand";
import type {
  Alert,
  AlertPlotConfig,
  AlertTarget,
  AlertTimeframe,
  AlertType,
} from "../../server/alerts/types.js";
import type { PriceOperator } from "../components/widgets/alerts/create-alert-dialog.js";

export interface AlertDialogPrefill {
  symbol?: string;
  target?: AlertTarget;
  listId?: string;
  formula?: string;
  name?: string;
  alertType?: AlertType;
  targetPrice?: number;
  priceOperator?: PriceOperator;
  plotConfig?: AlertPlotConfig;
  timeframe?: AlertTimeframe;
}

interface AlertDialogStore {
  open: boolean;
  editing?: Alert;
  prefill?: AlertDialogPrefill;
  openCreate: (prefill?: AlertDialogPrefill) => void;
  openEdit: (alert: Alert) => void;
  close: () => void;
}

export const useAlertDialog = create<AlertDialogStore>((set) => ({
  open: false,
  editing: undefined,
  prefill: undefined,
  openCreate: (prefill) => set({ open: true, editing: undefined, prefill }),
  openEdit: (alert) => set({ open: true, editing: alert, prefill: undefined }),
  close: () => set({ open: false, editing: undefined, prefill: undefined }),
}));
