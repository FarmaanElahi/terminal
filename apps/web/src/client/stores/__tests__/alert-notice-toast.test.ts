import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { useAlertToastStore } from "../alert-toast-store.js";
import {
  NoticeCard,
  ToastCard,
} from "../../components/widgets/alerts/alert-toast-stack.js";

describe("Alert Notice Toast System", () => {
  beforeEach(() => {
    useAlertToastStore.getState().clearNotices();
    useAlertToastStore.getState().clear();
  });

  it("pushNotice adds a notice with correct properties and returns its ID", () => {
    const store = useAlertToastStore.getState();
    const id = store.pushNotice({
      kind: "update",
      title: "Alert Updated",
      message: "TCL target moved from 120.00 to 125.50",
      symbol: "NSE:TCL",
    });

    expect(typeof id).toBe("string");
    expect(id).toMatch(/^notice_\d+_[a-z0-9]+$/);

    const { notices } = useAlertToastStore.getState();
    expect(notices).toHaveLength(1);
    const notice = notices[0];
    expect(notice?.id).toBe(id);
    expect(notice?.kind).toBe("update");
    expect(notice?.title).toBe("Alert Updated");
    expect(notice?.message).toBe("TCL target moved from 120.00 to 125.50");
    expect(notice?.symbol).toBe("NSE:TCL");
    expect(typeof notice?.timestamp).toBe("number");
    expect(notice?.timestamp).toBeLessThanOrEqual(Date.now());
  });

  it("dismissNotice removes the notice", () => {
    const store = useAlertToastStore.getState();
    const id1 = store.pushNotice({
      kind: "info",
      title: "Notice 1",
      message: "First notice message",
    });
    const id2 = store.pushNotice({
      kind: "cancel",
      title: "Notice 2",
      message: "Second notice message",
    });

    expect(useAlertToastStore.getState().notices).toHaveLength(2);

    useAlertToastStore.getState().dismissNotice(id1);

    const remaining = useAlertToastStore.getState().notices;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe(id2);

    useAlertToastStore.getState().dismissNotice(id2);
    expect(useAlertToastStore.getState().notices).toHaveLength(0);
  });

  it("enforces max visible limit of 5 notices (newest first)", () => {
    const store = useAlertToastStore.getState();
    const ids: string[] = [];
    for (let i = 1; i <= 6; i++) {
      const id = store.pushNotice({
        kind: "info",
        title: `Notice ${i}`,
        message: `Message ${i}`,
      });
      ids.push(id);
    }

    const { notices } = useAlertToastStore.getState();
    expect(notices).toHaveLength(5);

    // Newest notice (6) should be first
    expect(notices[0]?.id).toBe(ids[5]);
    expect(notices[0]?.title).toBe("Notice 6");

    // Oldest visible should be notice 2
    expect(notices[4]?.id).toBe(ids[1]);
    expect(notices[4]?.title).toBe("Notice 2");

    // Notice 1 was evicted
    expect(notices.some((n) => n.id === ids[0])).toBe(false);
  });

  it("calls undo callback when executed", async () => {
    const undoMock = vi.fn().mockResolvedValue(undefined);
    const store = useAlertToastStore.getState();
    store.pushNotice({
      kind: "cancel",
      title: "Alert Cancelled",
      message: "RELIANCE alert cancelled",
      undo: undoMock,
    });

    const notice = useAlertToastStore.getState().notices[0];
    expect(notice?.undo).toBeDefined();

    await notice?.undo?.();
    expect(undoMock).toHaveBeenCalledTimes(1);
  });

  it("calls edit callback when executed", () => {
    const editMock = vi.fn();
    const store = useAlertToastStore.getState();
    store.pushNotice({
      kind: "update",
      title: "Alert Updated",
      message: "TCS alert updated",
      edit: editMock,
    });

    const notice = useAlertToastStore.getState().notices[0];
    expect(notice?.edit).toBeDefined();

    notice?.edit?.();
    expect(editMock).toHaveBeenCalledTimes(1);
  });

  it("clearNotices removes all notices", () => {
    const store = useAlertToastStore.getState();
    store.pushNotice({ kind: "info", title: "N1", message: "M1" });
    store.pushNotice({ kind: "info", title: "N2", message: "M2" });
    expect(useAlertToastStore.getState().notices).toHaveLength(2);

    useAlertToastStore.getState().clearNotices();
    expect(useAlertToastStore.getState().notices).toEqual([]);
  });

  it("coexists with alert firing toasts without interference", () => {
    const store = useAlertToastStore.getState();
    store.pushNotice({ kind: "info", title: "N1", message: "M1" });
    store.push({
      type: "alert_fired",
      logId: "log-1",
      alertId: "alert-1",
      symbol: "NSE:NIFTY",
      name: "Nifty Cross",
      message: "Nifty Crossed 24000",
      price: 24000,
      sound: "bell",
      timeframe: "1m",
      timestamp: new Date().toISOString(),
    });

    expect(useAlertToastStore.getState().notices).toHaveLength(1);
    expect(useAlertToastStore.getState().toasts).toHaveLength(1);

    useAlertToastStore.getState().clearNotices();
    expect(useAlertToastStore.getState().notices).toHaveLength(0);
    expect(useAlertToastStore.getState().toasts).toHaveLength(1);

    useAlertToastStore.getState().clear();
    expect(useAlertToastStore.getState().toasts).toHaveLength(0);
  });

  it("renders NoticeCard correctly with update accent, symbol badge, and action buttons", () => {
    const notice = {
      id: "notice-test-1",
      kind: "update" as const,
      title: "Alert Updated",
      message: "TCL target moved from 120.00 to 125.50",
      symbol: "NSE:TCL",
      undo: vi.fn(),
      edit: vi.fn(),
      timestamp: Date.now(),
    };

    const html = renderToString(React.createElement(NoticeCard, { notice }));
    expect(html).toContain("Alert Updated");
    expect(html).toContain("TCL target moved from 120.00 to 125.50");
    expect(html).toContain("TCL");
    expect(html).toContain("bg-blue-500");
    expect(html).toContain("Undo");
    expect(html).toContain("Edit");
  });

  it("renders NoticeCard with cancel kind accent and no action buttons when callbacks are omitted", () => {
    const notice = {
      id: "notice-test-2",
      kind: "cancel" as const,
      title: "Alert Cancelled",
      message: "Target cancelled",
      timestamp: Date.now(),
    };

    const html = renderToString(React.createElement(NoticeCard, { notice }));
    expect(html).toContain("Alert Cancelled");
    expect(html).toContain("bg-muted-foreground");
    expect(html).not.toContain("Undo");
    expect(html).not.toContain("Edit");
  });

  it("renders NoticeCard with error kind accent", () => {
    const notice = {
      id: "notice-test-3",
      kind: "error" as const,
      title: "Alert Failed",
      message: "Broker connection dropped",
      timestamp: Date.now(),
    };

    const html = renderToString(React.createElement(NoticeCard, { notice }));
    expect(html).toContain("Alert Failed");
    expect(html).toContain("bg-destructive");
  });

  it("renders NoticeCard with info kind accent", () => {
    const notice = {
      id: "notice-test-4",
      kind: "info" as const,
      title: "Alert Info",
      message: "Market opened",
      timestamp: Date.now(),
    };

    const html = renderToString(React.createElement(NoticeCard, { notice }));
    expect(html).toContain("Alert Info");
    expect(html).toContain("bg-primary");
  });

  it("bypasses deduplication window when event has test: true", () => {
    const store = useAlertToastStore.getState();
    const event = {
      type: "alert_fired" as const,
      alertId: "alert-test-dedup",
      logId: "log-test-1",
      name: "Test Alert",
      symbol: "NSE:INFY",
      price: 1500,
      message: "Test Alert Triggered",
      sound: "bell" as const,
      timeframe: "1m",
      timestamp: new Date().toISOString(),
      test: true,
    };

    store.push(event);
    expect(useAlertToastStore.getState().toasts).toHaveLength(1);

    // Immediate second fire with test: true and different logId (as generated on each click)
    const secondEvent = {
      ...event,
      logId: "log-test-2",
    };
    store.push(secondEvent);
    expect(useAlertToastStore.getState().toasts).toHaveLength(2);
  });

  it("renders price alert ToastCard without company name and without two-line footer block", () => {
    const toast = {
      id: "toast-price-1",
      logId: "log-price-1",
      alertType: "price" as const,
      alertId: "alert-price-1",
      symbol: "NSE:PCJEWELLER",
      name: "PCJEWELLER Crossing Above 158.00",
      message: "PCJEWELLER crossed above 158.00 at 158.20",
      price: 158.20,
      sound: "bell" as const,
      timeframe: "1m",
      timestamp: new Date().toISOString(),
    };

    const html = renderToString(React.createElement(ToastCard, { toast }));
    expect(html).toContain("PCJEWELLER");
    expect(html).toContain("PCJEWELLER crossed above 158.00 at 158.20");
    expect(html).toContain("View Chart");
    // No company name
    expect(html).not.toContain("PC Jeweller Ltd");
    // No two-line footer with timeframe "1m"
    expect(html).not.toContain("· 1m");
  });

  it("renders other flow (script/plot alert) ToastCard with price and timeframe", () => {
    const toast = {
      id: "toast-script-1",
      logId: "log-script-1",
      alertType: "script" as const,
      alertId: "alert-script-1",
      symbol: "NSE:RELIANCE",
      name: "TTM Squeeze Fired",
      message: "TTM Squeeze Fired on 15m",
      price: 2850.50,
      sound: "bell" as const,
      timeframe: "15m",
      timestamp: new Date().toISOString(),
    };

    const html = renderToString(React.createElement(ToastCard, { toast }));
    expect(html).toContain("RELIANCE");
    expect(html).toContain("TTM Squeeze Fired on 15m");
    expect(html).toContain("15m");
    expect(html).toContain("2,850.5");
    expect(html).toContain("View Chart");
    // No company name
    expect(html).not.toContain("Reliance Industries Limited");
  });
});
