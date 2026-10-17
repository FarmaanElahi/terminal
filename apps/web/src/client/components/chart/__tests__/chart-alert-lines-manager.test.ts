import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Alert } from "../../../../server/alerts/types.js";
import { alertTransport } from "../../../lib/alert-transport.js";
import { useAlertDialog } from "../../../stores/alert-dialog-store.js";
import { useAlertsStore } from "../../../stores/alerts-store.js";
import { useAlertToastStore } from "../../../stores/alert-toast-store.js";
import {
  ALERT_BADGE_BG,
  ALERT_BADGE_BG_DRAG,
  ALERT_BADGE_BORDER,
  ALERT_BADGE_BORDER_DRAG,
  ALERT_BADGE_TEXT,
  ALERT_LINE_COLOR,
  ALERT_LINE_COLOR_DRAG,
  ChartAlertLinesManager,
  isSymbolMatch,
} from "../chart-alert-lines-manager.js";

function createMockOrderLine(initialPrice = 0) {
  let price = initialPrice;
  let text = "";
  let lineColor = "";
  let bodyBorderColor = "";
  let bodyTextColor = "";
  let bodyBackgroundColor = "";
  let lineStyle = 0;
  let lineWidth = 0;
  let modifyTooltip = "";
  let cancelTooltip = "";
  let quantity = "";
  let quantityBorderColor = "";
  let quantityBackgroundColor = "";
  let quantityTextColor = "";
  let lineLength = 0;
  let lineLengthType = "";
  let movingCb: (() => void) | null = null;
  let moveCb: (() => Promise<void> | void) | null = null;
  let cancelCb: (() => Promise<void> | void) | null = null;
  let removed = false;

  const line = {
    setPrice: vi.fn((p: number) => {
      price = p;
      return line;
    }),
    setText: vi.fn((t: string) => {
      text = t;
      return line;
    }),
    setLineColor: vi.fn((c: string) => {
      lineColor = c;
      return line;
    }),
    setBodyBorderColor: vi.fn((c: string) => {
      bodyBorderColor = c;
      return line;
    }),
    setBodyTextColor: vi.fn((c: string) => {
      bodyTextColor = c;
      return line;
    }),
    setBodyBackgroundColor: vi.fn((c: string) => {
      bodyBackgroundColor = c;
      return line;
    }),
    setLineStyle: vi.fn((s: number) => {
      lineStyle = s;
      return line;
    }),
    setLineWidth: vi.fn((w: number) => {
      lineWidth = w;
      return line;
    }),
    setModifyTooltip: vi.fn((t: string) => {
      modifyTooltip = t;
      return line;
    }),
    setCancelTooltip: vi.fn((t: string) => {
      cancelTooltip = t;
      return line;
    }),
    setQuantity: vi.fn((q: string) => {
      quantity = q;
      return line;
    }),
    setQuantityBorderColor: vi.fn((c: string) => {
      quantityBorderColor = c;
      return line;
    }),
    setQuantityBackgroundColor: vi.fn((c: string) => {
      quantityBackgroundColor = c;
      return line;
    }),
    setQuantityTextColor: vi.fn((c: string) => {
      quantityTextColor = c;
      return line;
    }),
    setLineLength: vi.fn((len: number, type: string) => {
      lineLength = len;
      lineLengthType = type;
      return line;
    }),
    getQuantity: vi.fn(() => quantity),
    getQuantityBorderColor: vi.fn(() => quantityBorderColor),
    getQuantityBackgroundColor: vi.fn(() => quantityBackgroundColor),
    getQuantityTextColor: vi.fn(() => quantityTextColor),
    getLineLength: vi.fn(() => ({ length: lineLength, type: lineLengthType })),
    getPrice: vi.fn(() => price),
    getText: vi.fn(() => text),
    getLineColor: vi.fn(() => lineColor),
    getBodyBorderColor: vi.fn(() => bodyBorderColor),
    getBodyTextColor: vi.fn(() => bodyTextColor),
    getBodyBackgroundColor: vi.fn(() => bodyBackgroundColor),
    getLineStyle: vi.fn(() => lineStyle),
    getLineWidth: vi.fn(() => lineWidth),
    getModifyTooltip: vi.fn(() => modifyTooltip),
    getCancelTooltip: vi.fn(() => cancelTooltip),
    onMoving: vi.fn((cb: () => void) => {
      movingCb = cb;
      return line;
    }),
    onMove: vi.fn((cb: () => Promise<void> | void) => {
      moveCb = cb;
      return line;
    }),
    onCancel: vi.fn((cb: () => Promise<void> | void) => {
      cancelCb = cb;
      return line;
    }),
    remove: vi.fn(() => {
      removed = true;
    }),
    triggerMoving: (newP?: number) => {
      if (newP !== undefined) price = newP;
      movingCb?.();
    },
    triggerMove: async (newP?: number) => {
      if (newP !== undefined) price = newP;
      await moveCb?.();
    },
    triggerCancel: async () => {
      await cancelCb?.();
    },
    isRemoved: () => removed,
  };
  return line;
}

function createMockChart(initialSymbol = "NSE:RELIANCE") {
  let symbol = initialSymbol;
  let dataLoadedCb: (() => void) | null = null;
  let symbolChangedCb: (() => void) | null = null;
  const createdLines: Array<ReturnType<typeof createMockOrderLine>> = [];

  const chart = {
    symbol: vi.fn(() => symbol),
    setSymbol: vi.fn((s: string) => {
      symbol = s;
    }),
    createOrderLine: vi.fn(async () => {
      const line = createMockOrderLine();
      createdLines.push(line);
      return line;
    }),
    onDataLoaded: vi.fn(() => ({
      subscribe: vi.fn((_target, cb) => {
        dataLoadedCb = cb;
      }),
      unsubscribe: vi.fn(() => {
        dataLoadedCb = null;
      }),
    })),
    onSymbolChanged: vi.fn(() => ({
      subscribe: vi.fn((_target, cb) => {
        symbolChangedCb = cb;
      }),
      unsubscribe: vi.fn(() => {
        symbolChangedCb = null;
      }),
    })),
    triggerDataLoaded: () => {
      dataLoadedCb?.();
    },
    triggerSymbolChanged: (newSym: string) => {
      symbol = newSym;
      symbolChangedCb?.();
    },
    getCreatedLines: () => createdLines,
  };

  return chart;
}

function createMockWidget(chart: ReturnType<typeof createMockChart>) {
  return {
    activeChart: vi.fn(() => chart),
  };
}

describe("ChartAlertLinesManager", () => {
  const sampleRelianceAlert: Alert = {
    id: "alert-reliance-1",
    userId: "user-1",
    name: "RELIANCE Crossing Above 120.50",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    status: "active",
    alertType: "price",
    priceConfig: {
      operator: "crossover",
      targetPrice: 120.50,
    },
    target: "symbol",
    symbol: "NSE:RELIANCE",
    timeframe: "1m",
    formula: 'alertcondition(CROSSOVER(C, 120.5), "Price Crossed Above 120.5", "NSE:RELIANCE crossed above 120.5 at {{close}}", freq="once")',
    frequency: "once",
    triggerCount: 0,
    sound: "bell",
  };

  const sampleIncompleteAlert: Alert = {
    id: "alert-paused-1",
    userId: "user-1",
    name: "RELIANCE Paused Alert",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    status: "paused",
    alertType: "price",
    priceConfig: {
      operator: "crossunder",
      targetPrice: 100.00,
    },
    target: "symbol",
    symbol: "NSE:RELIANCE",
    timeframe: "1m",
    formula: "",
    frequency: "once",
    triggerCount: 0,
    sound: "none",
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    useAlertToastStore.getState().clearNotices();
    useAlertsStore.setState({ alerts: [sampleRelianceAlert], status: "open" });
    useAlertDialog.setState({ open: false, editing: undefined, prefill: undefined });
  });

  it("waits for onDataLoaded before creating order lines", async () => {
    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    expect(manager.getIsDataLoaded()).toBe(false);

    // Call syncAlerts before onDataLoaded
    manager.syncAlerts([sampleRelianceAlert]);
    expect(chart.createOrderLine).not.toHaveBeenCalled();
    expect(manager.getActiveLines().size).toBe(0);

    // Trigger onDataLoaded
    chart.triggerDataLoaded();
    expect(manager.getIsDataLoaded()).toBe(true);
    expect(chart.createOrderLine).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    expect(manager.getActiveLines().size).toBe(1);

    manager.dispose();
  });

  it("configures created order lines with theme colors, dashed style, and text", async () => {
    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    const createdLines = chart.getCreatedLines();
    expect(createdLines).toHaveLength(1);
    const line = createdLines[0];

    expect(line?.setPrice).toHaveBeenCalledWith(120.50);
    expect(line?.setText).toHaveBeenCalledWith("Alert: Crossing Above 120.50");
    expect(line?.setLineColor).toHaveBeenCalledWith(ALERT_LINE_COLOR);
    expect(line?.setBodyBorderColor).toHaveBeenCalledWith(ALERT_BADGE_BORDER);
    expect(line?.setBodyTextColor).toHaveBeenCalledWith(ALERT_BADGE_TEXT);
    expect(line?.setBodyBackgroundColor).toHaveBeenCalledWith(ALERT_BADGE_BG);
    expect(line?.setLineStyle).toHaveBeenCalledWith(2);
    expect(line?.setLineWidth).toHaveBeenCalledWith(1);
    expect(line?.setModifyTooltip).toHaveBeenCalledWith("Drag to adjust alert price");
    expect(line?.setCancelTooltip).toHaveBeenCalledWith("Cancel alert");
    expect(line?.setQuantity).toHaveBeenCalledWith("");
    expect(line?.setQuantityBorderColor).toHaveBeenCalledWith("transparent");
    expect(line?.setQuantityBackgroundColor).toHaveBeenCalledWith("transparent");
    expect(line?.setQuantityTextColor).toHaveBeenCalledWith("transparent");
    expect(line?.setLineLength).toHaveBeenCalledWith(50, "percentage");

    manager.dispose();
  });

  it("sets line color to dragging style and updates text during onMoving", async () => {
    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    const line = chart.getCreatedLines()[0];
    line?.triggerMoving(130.00);

    expect(line?.setLineColor).toHaveBeenLastCalledWith(ALERT_LINE_COLOR_DRAG);
    expect(line?.setBodyBorderColor).toHaveBeenLastCalledWith(ALERT_BADGE_BORDER_DRAG);
    expect(line?.setBodyTextColor).toHaveBeenLastCalledWith(ALERT_BADGE_TEXT);
    expect(line?.setBodyBackgroundColor).toHaveBeenLastCalledWith(ALERT_BADGE_BG_DRAG);
    expect(line?.setText).toHaveBeenLastCalledWith("Alert: Crossing Above 130.00");

    manager.dispose();
  });

  it("onMove calls alertTransport.updateAlert, restores theme color, and pushes update notice toast", async () => {
    const updateSpy = vi.spyOn(alertTransport, "updateAlert").mockResolvedValue(undefined);

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    const line = chart.getCreatedLines()[0];

    // Trigger onMove with a new dragged price
    await line?.triggerMove(135.00);

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith(
      "alert-reliance-1",
      expect.objectContaining({
        priceConfig: {
          operator: "crossover",
          targetPrice: 135.00,
        },
        formula: expect.stringContaining("CROSSOVER(C, 135)"),
        name: "RELIANCE Crossing Above 135.00",
      }),
    );

    expect(line?.setLineColor).toHaveBeenLastCalledWith(ALERT_LINE_COLOR);
    expect(line?.setBodyBorderColor).toHaveBeenLastCalledWith(ALERT_BADGE_BORDER);
    expect(line?.setBodyTextColor).toHaveBeenLastCalledWith(ALERT_BADGE_TEXT);
    expect(line?.setText).toHaveBeenLastCalledWith("Alert: Crossing Above 135.00");

    const notices = useAlertToastStore.getState().notices;
    expect(notices).toHaveLength(1);
    const notice = notices[0];
    expect(notice?.kind).toBe("update");
    expect(notice?.title).toBe("Alert Updated");
    expect(notice?.message).toBe("RELIANCE target moved from 120.50 to 135.00");
    expect(notice?.symbol).toBe("NSE:RELIANCE");

    // Test undo callback
    await notice?.undo?.();
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(updateSpy).toHaveBeenLastCalledWith(
      "alert-reliance-1",
      expect.objectContaining({
        priceConfig: {
          operator: "crossover",
          targetPrice: 120.50,
        },
        name: "RELIANCE Crossing Above 120.50",
      }),
    );
    expect(line?.setPrice).toHaveBeenLastCalledWith(120.50);

    // Test edit callback
    notice?.edit?.();
    expect(useAlertDialog.getState().open).toBe(true);
    expect(useAlertDialog.getState().editing?.id).toBe("alert-reliance-1");

    manager.dispose();
  });

  it("onMove with unchanged price restores theme color without calling updateAlert", async () => {
    const updateSpy = vi.spyOn(alertTransport, "updateAlert").mockResolvedValue(undefined);

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    const line = chart.getCreatedLines()[0];

    // Trigger onMove with the exact same price
    await line?.triggerMove(120.50);

    expect(updateSpy).not.toHaveBeenCalled();
    expect(line?.setLineColor).toHaveBeenLastCalledWith(ALERT_LINE_COLOR);
    expect(useAlertToastStore.getState().notices).toHaveLength(0);

    manager.dispose();
  });

  it("onMove error reverts line price to oldPrice and pushes error notice toast", async () => {
    vi.spyOn(alertTransport, "updateAlert").mockRejectedValue(new Error("Network timeout"));

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    const line = chart.getCreatedLines()[0];

    await line?.triggerMove(150.00);

    expect(line?.setPrice).toHaveBeenLastCalledWith(120.50);
    expect(line?.setLineColor).toHaveBeenLastCalledWith(ALERT_LINE_COLOR);
    expect(line?.setBodyTextColor).toHaveBeenLastCalledWith(ALERT_BADGE_TEXT);

    const notices = useAlertToastStore.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]?.kind).toBe("error");
    expect(notices[0]?.title).toBe("Alert Update Failed");
    expect(notices[0]?.message).toBe("Network timeout");

    manager.dispose();
  });

  it("onCancel calls line.remove, deletes alert via alertTransport, and pushes cancel notice toast", async () => {
    const deleteSpy = vi.spyOn(alertTransport, "deleteAlert").mockResolvedValue(undefined);

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    expect(manager.getActiveLines().size).toBe(1);
    const line = chart.getCreatedLines()[0];

    await line?.triggerCancel();

    expect(line?.remove).toHaveBeenCalled();
    expect(manager.getActiveLines().size).toBe(0);
    expect(deleteSpy).toHaveBeenCalledWith("alert-reliance-1");

    const notices = useAlertToastStore.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]?.kind).toBe("cancel");
    expect(notices[0]?.title).toBe("Alert Cancelled");
    expect(notices[0]?.message).toBe("Alert cancelled for RELIANCE");

    manager.dispose();
  });

  it("symbol switch removes previous lines and re-syncs upon new symbol onDataLoaded", async () => {
    const infyAlert: Alert = {
      id: "alert-infy-1",
      userId: "user-1",
      name: "INFY Crossing Below 1500.00",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      status: "active",
      alertType: "price",
      priceConfig: {
        operator: "crossunder",
        targetPrice: 1500.00,
      },
      target: "symbol",
      symbol: "NSE:INFY",
      timeframe: "1m",
      formula: 'alertcondition(CROSSUNDER(C, 1500), "Price Crossed Below 1500", "NSE:INFY crossed below 1500 at {{close}}", freq="once")',
      frequency: "once",
      triggerCount: 0,
      sound: "bell",
    };

    useAlertsStore.setState({ alerts: [sampleRelianceAlert, infyAlert], status: "open" });

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    expect(manager.getActiveLines().size).toBe(1);
    expect(manager.getActiveLines().has("alert-reliance-1")).toBe(true);

    const relianceLine = chart.getCreatedLines()[0];

    // Switch symbol to INFY via symbol change event
    chart.triggerSymbolChanged("NSE:INFY");

    expect(relianceLine?.remove).toHaveBeenCalled();
    expect(manager.getActiveLines().size).toBe(0);
    expect(manager.getIsDataLoaded()).toBe(false);

    // New symbol data loaded
    chart.triggerDataLoaded();
    await Promise.resolve();

    expect(manager.getIsDataLoaded()).toBe(true);
    expect(manager.getActiveLines().size).toBe(1);
    expect(manager.getActiveLines().has("alert-infy-1")).toBe(true);

    manager.dispose();
  });

  it("filters out inactive alerts and scripts without priceConfig", async () => {
    const scriptAlert: Alert = {
      id: "alert-script-1",
      userId: "user-1",
      name: "RSI Oversold",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      status: "active",
      alertType: "script",
      target: "symbol",
      symbol: "NSE:RELIANCE",
      timeframe: "1m",
      formula: "RSI(14) < 30",
      frequency: "once",
      triggerCount: 0,
      sound: "glass",
    };

    useAlertsStore.setState({
      alerts: [sampleRelianceAlert, sampleIncompleteAlert, scriptAlert],
      status: "open",
    });

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    // Only active price alerts for this symbol should be created
    expect(manager.getActiveLines().size).toBe(1);
    expect(manager.getActiveLines().has("alert-reliance-1")).toBe(true);

    manager.dispose();
  });

  it("reconciles removed alerts by removing their order line", async () => {
    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    expect(manager.getActiveLines().size).toBe(1);
    const line = chart.getCreatedLines()[0];

    // Sync with empty alerts list
    manager.syncAlerts([]);

    expect(line?.remove).toHaveBeenCalled();
    expect(manager.getActiveLines().size).toBe(0);

    manager.dispose();
  });

  it("reconciles external price updates when line is not being dragged", async () => {
    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    const line = chart.getCreatedLines()[0];

    // External change: price updated to 125.00
    const updatedAlert: Alert = {
      ...sampleRelianceAlert,
      priceConfig: {
        operator: "crossover",
        targetPrice: 125.00,
      },
    };

    manager.syncAlerts([updatedAlert]);

    expect(line?.setPrice).toHaveBeenCalledWith(125.00);
    expect(line?.setText).toHaveBeenCalledWith("Alert: Crossing Above 125.00");

    manager.dispose();
  });

  it("ensures zero currency symbols exist in line text and notices", async () => {
    vi.spyOn(alertTransport, "updateAlert").mockResolvedValue(undefined);

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    const line = chart.getCreatedLines()[0];
    await line?.triggerMove(140.00);

    const lineText = line?.getText() ?? "";
    expect(lineText).not.toContain("$");
    expect(lineText).not.toContain("\u20B9");

    const notices = useAlertToastStore.getState().notices;
    for (const n of notices) {
      expect(n.title).not.toContain("$");
      expect(n.title).not.toContain("\u20B9");
      expect(n.message).not.toContain("$");
      expect(n.message).not.toContain("\u20B9");
    }

    manager.dispose();
  });

  it("onCancel restores order line if deleteAlert fails", async () => {
    vi.spyOn(alertTransport, "deleteAlert").mockRejectedValue(new Error("RPC failed"));

    const chart = createMockChart("NSE:RELIANCE");
    const widget = createMockWidget(chart);
    const manager = new ChartAlertLinesManager(widget, "NSE:RELIANCE");

    chart.triggerDataLoaded();
    await Promise.resolve();

    expect(manager.getActiveLines().size).toBe(1);
    const line = chart.getCreatedLines()[0];

    await line?.triggerCancel();

    expect(line?.remove).toHaveBeenCalled();
    // Line was recreated due to rollback
    expect(chart.createOrderLine).toHaveBeenCalledTimes(2);

    const notices = useAlertToastStore.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]?.kind).toBe("error");
    expect(notices[0]?.title).toBe("Cancel Failed");

    manager.dispose();
  });

  it("isolates alerts across exchanges (NSE vs BSE)", () => {
    expect(isSymbolMatch("NSE:TCS", "NSE:TCS")).toBe(true);
    expect(isSymbolMatch("NSE:TCS", "BSE:TCS")).toBe(false);
    expect(isSymbolMatch("TCS", "NSE:TCS")).toBe(true);
    expect(isSymbolMatch("NSE:TCS", "TCS")).toBe(true);
    expect(isSymbolMatch("NSE:TCS", "NSE:INFY")).toBe(false);
  });
});
