/**
 * Global state for the Create / Edit Alert dialog.
 *
 * Several surfaces want to pop the same dialog — the alerts widget's "+"
 * button, the chart's right-click "Alert above @ X" entry, the
 * "Add alert on this drawing" entry from the chart's items_processor.
 * Routing through one store keeps a single `<CreateAlertDialog />`
 * mounted at app root and lets every caller pre-fill the fields they
 * have (symbol, formula, drawing geometry, …).
 */

import type {
  Alert,
  DrawingCondition,
  DrawingShape,
} from "@terminal/shared";
import { create } from "zustand";

export interface FormulaPrefill {
  symbol?: string;
  formula?: string;
  timeframe?: string;
  /**
   * Initial target for the dialog's Symbol/List toggle. Defaults to
   * `"symbol"` when omitted. The screener's "Create alert on this
   * list…" entry passes `"list"` together with `listId` to land the
   * user directly on the watchlist-alert form.
   */
  target?: "symbol" | "list";
  /** Pre-selected list id for `target === "list"`. */
  listId?: string;
  /**
   * Widget instance id of the chart that initiated this dialog (via
   * its right-click → "Alert above/below" entry). When set, the
   * created formula alert carries the same `chartInstanceId`, which
   * the chart widget watches for to auto-draw a dashed horizontal
   * line at the alert's price. Alerts created from the alerts widget
   * / screener / mini-chart paths leave this undefined and don't get
   * a visual line.
   */
  chartInstanceId?: string;
}

export interface DrawingPrefill {
  symbol: string;
  timeframe: string;
  drawingId: string;
  drawingType: DrawingShape;
  geometry: DrawingCondition;
  chartInstanceId: string;
}

export type DialogState =
  | { open: false }
  | {
      open: true;
      mode: "formula";
      prefill: FormulaPrefill;
      editAlert?: Alert | null;
    }
  | {
      open: true;
      mode: "drawing";
      prefill: DrawingPrefill;
      editAlert?: Alert | null;
    };

interface AlertsDialogActions {
  showFormula: (args: { prefill?: FormulaPrefill; editAlert?: Alert | null }) => void;
  showDrawing: (args: { prefill: DrawingPrefill; editAlert?: Alert | null }) => void;
  close: () => void;
}

export type AlertsDialogStore = { state: DialogState } & AlertsDialogActions;

export const useAlertsDialogStore = create<AlertsDialogStore>((set) => ({
  state: { open: false },
  showFormula: ({ prefill, editAlert }) =>
    set({
      state: {
        open: true,
        mode: "formula",
        prefill: prefill ?? {},
        editAlert: editAlert ?? null,
      },
    }),
  showDrawing: ({ prefill, editAlert }) =>
    set({
      state: {
        open: true,
        mode: "drawing",
        prefill,
        editAlert: editAlert ?? null,
      },
    }),
  close: () => set({ state: { open: false } }),
}));
