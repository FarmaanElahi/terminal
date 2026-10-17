import { describe, expect, it } from "vitest";
import { AlertStore } from "../alert-store.js";
import type { Alert } from "../types.js";

describe("AlertStore serialization & recovery", () => {
  it("recovers priceConfig from formula for legacy rows where alertType='price' and priceConfig column is null", () => {
    const store = new AlertStore({} as any);

    // A legacy row where alertType was already 'price' but priceConfig JSON was not yet stored
    const rawRow = {
      id: "alt_legacy_1",
      userId: "u1",
      name: "SUVEN Crossing Above 345.11",
      description: null,
      status: "active",
      target: "symbol",
      symbol: "NSE:SUVEN",
      listId: null,
      timeframe: "1D",
      formula: 'alertcondition(CROSSOVER(C, 345.11), "Price Crossed Above 345.11", "NSE:SUVEN crossed above 345.11 at {{close}}", freq="once_per_minute")',
      alertType: "price", // legacy row already has alertType='price' in DB
      priceConfig: null,
      guardConditions: null,
      frequency: "once_per_minute",
      sound: "glass",
      notifyInApp: 1,
      notifyPush: 1,
      messageTemplate: null,
      expiresAt: null,
      lastTriggeredAt: null,
      lastTriggerValue: null,
      lastSessionDate: null,
      errorReason: null,
      triggerCount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    const alert = (store as any).rowToAlert(rawRow) as Alert;

    expect(alert.alertType).toBe("price");
    expect(alert.priceConfig).toBeDefined();
    expect(alert.priceConfig?.operator).toBe("crossover");
    expect(alert.priceConfig?.targetPrice).toBe(345.11);
  });

  it("recovers crossunder and cross operators from formula for legacy price rows", () => {
    const store = new AlertStore({} as any);

    const crossunderRow = {
      id: "alt_legacy_2",
      userId: "u1",
      name: "TCL Crossing Below 120.00",
      description: null,
      status: "active",
      target: "symbol",
      symbol: "NSE:TCL",
      listId: null,
      timeframe: "1D",
      formula: 'alertcondition(CROSSUNDER(C, 120.00), "Crossing Below", "", freq="once")',
      alertType: "price", // DB column says price — heuristic runs
      priceConfig: null,
      guardConditions: null,
      frequency: "once",
      sound: "glass",
      notifyInApp: 1,
      notifyPush: 1,
      messageTemplate: null,
      expiresAt: null,
      lastTriggeredAt: null,
      lastTriggerValue: null,
      lastSessionDate: null,
      errorReason: null,
      triggerCount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    const alert = (store as any).rowToAlert(crossunderRow) as Alert;

    expect(alert.alertType).toBe("price");
    expect(alert.priceConfig?.operator).toBe("crossunder");
    expect(alert.priceConfig?.targetPrice).toBe(120);
  });

  it("does not misclassify a script alert as price even if formula contains CROSSOVER()", () => {
    // This was the root bug: a script alert with CROSSOVER in the formula was being
    // reclassified as 'price' by the heuristic, skipping EMAC and other conditions.
    const store = new AlertStore({} as any);

    const scriptWithCrossoverRow = {
      id: "alt_script_x",
      userId: "u1",
      name: "FCL Script Alert",
      description: null,
      status: "active",
      target: "symbol",
      symbol: "NSE:FCL",
      listId: null,
      timeframe: "1m",
      formula: 'buy = CROSSOVER(C, 62.33) and EMAC10 > EMAC20\nalert(buy, "Price Crossed Above 62.33", freq="once_per_bar")',
      alertType: "script", // DB says script — must stay script
      priceConfig: null,
      plotConfig: null,
      guardConditions: null,
      frequency: "once_per_bar",
      sound: "glass",
      notifyInApp: 1,
      notifyPush: 1,
      messageTemplate: null,
      expiresAt: null,
      lastTriggeredAt: null,
      lastTriggerValue: null,
      lastSessionDate: null,
      errorReason: null,
      triggerCount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    const alert = (store as any).rowToAlert(scriptWithCrossoverRow) as Alert;

    // Must stay as script — heuristic must NOT run for script rows
    expect(alert.alertType).toBe("script");
    expect(alert.priceConfig).toBeUndefined();
  });


  it("parses explicitly stored priceConfig JSON", () => {
    const store = new AlertStore({} as any);

    const storedRow = {
      id: "alt_price_3",
      userId: "u1",
      name: "INFY Cross 1500.50",
      description: null,
      status: "active",
      target: "symbol",
      symbol: "NSE:INFY",
      listId: null,
      timeframe: "5m",
      formula: 'alertcondition(CROSS(C, 1500.5), "Cross", "", freq="once")',
      alertType: "price",
      priceConfig: JSON.stringify({ operator: "cross", targetPrice: 1500.50 }),
      guardConditions: null,
      frequency: "once",
      sound: "bell",
      notifyInApp: 1,
      notifyPush: 1,
      messageTemplate: null,
      expiresAt: null,
      lastTriggeredAt: null,
      lastTriggerValue: null,
      lastSessionDate: null,
      errorReason: null,
      triggerCount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    const alert = (store as any).rowToAlert(storedRow) as Alert;

    expect(alert.alertType).toBe("price");
    expect(alert.priceConfig?.operator).toBe("cross");
    expect(alert.priceConfig?.targetPrice).toBe(1500.50);
  });

  it("preserves pure script alerts without priceConfig", () => {
    const store = new AlertStore({} as any);

    const scriptRow = {
      id: "alt_script_4",
      userId: "u1",
      name: "RSI Oversold",
      description: null,
      status: "active",
      target: "symbol",
      symbol: "NSE:NIFTY",
      listId: null,
      timeframe: "15m",
      formula: "RSI(14) < 30",
      alertType: "script",
      priceConfig: null,
      plotConfig: null,
      guardConditions: null,
      frequency: "once_per_bar",
      sound: "pulse",
      notifyInApp: 1,
      notifyPush: 1,
      messageTemplate: null,
      expiresAt: null,
      lastTriggeredAt: null,
      lastTriggerValue: null,
      lastSessionDate: null,
      errorReason: null,
      triggerCount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    const alert = (store as any).rowToAlert(scriptRow) as Alert;

    expect(alert.alertType).toBe("script");
    expect(alert.priceConfig).toBeUndefined();
    expect((alert as any).plotConfig).toBeUndefined();
  });

  it("deserializes plotConfig and sets alertType: 'plot'", () => {
    const store = new AlertStore({} as any);

    const plotRow = {
      id: "alt_plot_5",
      userId: "u1",
      name: "RSI Crossing Above 70.00",
      description: null,
      status: "active",
      target: "symbol",
      symbol: "NSE:RELIANCE",
      listId: null,
      timeframe: "5m",
      formula: "RSI(14)",
      alertType: "plot",
      priceConfig: null,
      plotConfig: JSON.stringify({
        formula: "RSI(14)",
        operator: "crossover",
        targetValue: 70,
      }),
      guardConditions: null,
      frequency: "once_per_bar",
      sound: "glass",
      notifyInApp: 1,
      notifyPush: 1,
      messageTemplate: null,
      expiresAt: null,
      lastTriggeredAt: null,
      lastTriggerValue: null,
      lastSessionDate: null,
      errorReason: null,
      triggerCount: 0,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    const alert = (store as any).rowToAlert(plotRow) as Alert;

    expect(alert.alertType).toBe("plot");
    if (alert.alertType === "plot") {
      expect(alert.plotConfig).toBeDefined();
      expect(alert.plotConfig.formula).toBe("RSI(14)");
      expect(alert.plotConfig.operator).toBe("crossover");
      expect(alert.plotConfig.targetValue).toBe(70);
    }
  });
});
