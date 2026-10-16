import { describe, it, expect, beforeEach } from "vitest";
import { useAlertDialog } from "../alert-dialog-store.js";
import type { Alert } from "../../../server/alerts/types.js";

describe("AlertDialogStore", () => {
  beforeEach(() => {
    useAlertDialog.getState().close();
  });

  it("initializes with closed dialog", () => {
    const state = useAlertDialog.getState();
    expect(state.open).toBe(false);
    expect(state.editing).toBeUndefined();
    expect(state.prefill).toBeUndefined();
  });

  it("opens create dialog without prefill", () => {
    useAlertDialog.getState().openCreate();
    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.editing).toBeUndefined();
    expect(state.prefill).toBeUndefined();
  });

  it("opens create dialog with symbol prefill", () => {
    useAlertDialog.getState().openCreate({
      symbol: "NSE:RELIANCE",
      formula: "C > EMA(C, 20)",
    });
    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.editing).toBeUndefined();
    expect(state.prefill).toEqual({
      symbol: "NSE:RELIANCE",
      formula: "C > EMA(C, 20)",
    });
  });

  it("opens create dialog with price alert prefill", () => {
    useAlertDialog.getState().openCreate({
      symbol: "NSE:TCS",
      alertType: "price",
      targetPrice: 3500.5,
      priceOperator: "crossunder",
      timeframe: "1m",
    });
    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.editing).toBeUndefined();
    expect(state.prefill).toEqual({
      symbol: "NSE:TCS",
      alertType: "price",
      targetPrice: 3500.5,
      priceOperator: "crossunder",
      timeframe: "1m",
    });
  });

  it("opens edit dialog with existing alert", () => {
    const mockAlert: Alert = {
      id: "alert-123",
      userId: "user-1",
      name: "Reliance breakout",
      status: "active",
      alertType: "script",
      target: "symbol",
      symbol: "NSE:RELIANCE",
      timeframe: "1D",
      formula: "C > 3000",
      frequency: "once",
      triggerCount: 0,
      sound: "bell",
      notifyInApp: true,
      notifyPush: true,
      createdAt: "2026-10-13T00:00:00Z",
      updatedAt: "2026-10-13T00:00:00Z",
    };

    useAlertDialog.getState().openEdit(mockAlert);
    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.editing).toBe(mockAlert);
    expect(state.prefill).toBeUndefined();
  });

  it("closes dialog and resets editing and prefill", () => {
    useAlertDialog.getState().openCreate({ symbol: "NSE:TCS" });
    expect(useAlertDialog.getState().open).toBe(true);

    useAlertDialog.getState().close();
    const state = useAlertDialog.getState();
    expect(state.open).toBe(false);
    expect(state.editing).toBeUndefined();
    expect(state.prefill).toBeUndefined();
  });
});
