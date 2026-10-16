import { validateAlertFormula } from "@terminal/shared";
import { describe, expect, it } from "vitest";
import type { Alert } from "../../../../../server/alerts/types.js";
import {
  formatAlertFrequency,
  getAlertBadgeDetails,
} from "../alert-list-tab.js";
import {
  determineLockedAlertType,
  formatFormulaError,
  formatPriceAlertPreview,
  formatValidationSuccess,
  generatePriceAlertFormula,
  parseEventFormula,
  validateScript,
} from "../create-alert-dialog.js";
import {
  FIELD_COMPLETIONS,
  SNIPPET_COMPLETIONS,
  TA_FUNCTION_COMPLETIONS,
} from "../formula-editor.js";
import { useAlertDialog, type AlertDialogPrefill } from "../../../../stores/alert-dialog-store.js";

describe("parseEventFormula", () => {
  it("parses simple CROSSOVER", () => {
    const res = parseEventFormula("CROSSOVER(C, 100)");
    expect(res).toEqual({
      operator: "crossover",
      lhs: "C",
      rhs: "100",
    });
  });

  it("parses CROSSOVER with nested functions and commas", () => {
    const res = parseEventFormula("CROSSOVER(EMA(C, 20), EMA(C, 50))");
    expect(res).toEqual({
      operator: "crossover",
      lhs: "EMA(C, 20)",
      rhs: "EMA(C, 50)",
    });
  });

  it("parses CROSSUNDER with complex RHS", () => {
    const res = parseEventFormula("CROSSUNDER(C, SMA(C, 200))");
    expect(res).toEqual({
      operator: "crossunder",
      lhs: "C",
      rhs: "SMA(C, 200)",
    });
  });

  it("parses CROSS", () => {
    const res = parseEventFormula("CROSS(RSI(14), 50)");
    expect(res).toEqual({
      operator: "cross",
      lhs: "RSI(14)",
      rhs: "50",
    });
  });

  it("unwraps alertcondition calls", () => {
    const res = parseEventFormula(
      'alertcondition(CROSSOVER(C, 2850), "Price Crossed Above 2850", "RELIANCE crossed above 2850", freq="once_per_bar")',
    );
    expect(res).toEqual({
      operator: "crossover",
      lhs: "C",
      rhs: "2850",
    });
  });

  it("returns null for non-event expressions", () => {
    expect(parseEventFormula("C > 100")).toBeNull();
    expect(parseEventFormula("RSI(14) < 30")).toBeNull();
    expect(parseEventFormula("")).toBeNull();
    expect(parseEventFormula("MALFORMED(((")).toBeNull();
  });
});

describe("Price Alert Auto-Formula Generation", () => {
  it("generates Crossing Above (crossover) formula with correct alertcondition structure", () => {
    const formula = generatePriceAlertFormula({
      symbol: "NSE:RELIANCE",
      operator: "crossover",
      targetPrice: 2850,
      frequency: "once_per_bar",
    });

    expect(formula).toBe(
      'alertcondition(CROSSOVER(C, 2850), "Price Crossed Above 2850", "NSE:RELIANCE crossed above 2850 at {{close}}", freq="once_per_bar")',
    );

    const validation = validateAlertFormula(formula);
    expect(validation.events.length).toBe(1);
    expect(validation.events[0]?.title).toBe("Price Crossed Above 2850");
    expect(validation.events[0]?.freq).toBe("once_per_bar");
  });

  it("generates Crossing Below (crossunder) formula with correct alertcondition structure", () => {
    const formula = generatePriceAlertFormula({
      symbol: "NSE:TCS",
      operator: "crossunder",
      targetPrice: 2500,
      frequency: "once_per_minute",
    });

    expect(formula).toBe(
      'alertcondition(CROSSUNDER(C, 2500), "Price Crossed Below 2500", "NSE:TCS crossed below 2500 at {{close}}", freq="once_per_minute")',
    );

    const validation = validateAlertFormula(formula);
    expect(validation.events.length).toBe(1);
    expect(validation.events[0]?.title).toBe("Price Crossed Below 2500");
    expect(validation.events[0]?.freq).toBe("once_per_minute");
  });

  it("generates Crossing (cross) formula with correct alertcondition structure", () => {
    const formula = generatePriceAlertFormula({
      symbol: "INFY",
      operator: "cross",
      targetPrice: 1500.5,
      frequency: "once",
    });

    expect(formula).toBe(
      'alertcondition(CROSS(C, 1500.5), "Price Crossed 1500.5", "INFY crossed 1500.5 at {{close}}", freq="once")',
    );

    const validation = validateAlertFormula(formula);
    expect(validation.events.length).toBe(1);
    expect(validation.events[0]?.title).toBe("Price Crossed 1500.5");
    expect(validation.events[0]?.freq).toBe("once");
  });

  it("formats live preview card matching English spec", () => {
    const preview1 = formatPriceAlertPreview({
      symbol: "NSE:RELIANCE",
      operator: "crossover",
      targetPrice: 2850,
      timeframe: "5m",
    });
    expect(preview1).toBe("Trigger when RELIANCE crosses above 2,850.00");

    const preview2 = formatPriceAlertPreview({
      symbol: "TCS",
      operator: "crossunder",
      targetPrice: 3400.5,
      timeframe: "1D",
    });
    expect(preview2).toBe("Trigger when TCS crosses below 3,400.50");

    const preview3 = formatPriceAlertPreview({
      symbol: "NSE:INFY",
      operator: "cross",
      targetPrice: 1900,
      timeframe: "1h",
    });
    expect(preview3).toBe("Trigger when INFY crosses 1,900.00");
  });

  it("produces preview text without timeframe and without currency icon", () => {
    const preview = formatPriceAlertPreview({
      symbol: "NSE:TATAMOTORS",
      operator: "crossover",
      targetPrice: 950.25,
    });
    expect(preview).toBe("Trigger when TATAMOTORS crosses above 950.25");
    expect(preview).not.toContain("chart");
    expect(preview).not.toContain("1m");
    expect(preview).not.toContain("5m");
  });
});

describe("Script Alert Validation Banner", () => {
  it("formats valid multi-condition script banner with condition names and per-condition frequencies", () => {
    const script = `
      cond1 = CROSSOVER(C, SMA(C, 20))
      cond2 = CROSSUNDER(C, SMA(C, 50))
      alertcondition(cond1, "TTM Squeeze Active", "Squeeze Active", freq="once_per_bar")
      alertcondition(cond2, "TTM Squeeze Fired", "Squeeze Fired", freq="once_per_minute")
    `;

    const result = validateScript(script);
    expect(result.isValid).toBe(true);
    expect(result.message).toBe(
      "Valid script (2 conditions detected: 'TTM Squeeze Active' [once_per_bar], 'TTM Squeeze Fired' [once_per_minute])",
    );
  });

  it("formats valid single condition script banner", () => {
    const script = `
      buy = CROSSOVER(C, EMA(C, 21))
      alertcondition(buy, "Bullish EMA Cross", "Buy signal triggered")
    `;

    const result = validateScript(script, "once_per_bar");
    expect(result.isValid).toBe(true);
    expect(result.message).toBe(
      "Valid script (1 condition detected: 'Bullish EMA Cross' [once_per_bar])",
    );
  });

  it("displays line number and exact message when script has no condition to evaluate", () => {
    const script = "x = 10\ny = 20\nz = 30\na = 40";
    const result = validateScript(script);
    expect(result.isValid).toBe(false);
    expect(result.message).toBe(
      "Line 4: Alert script has no condition to evaluate. Either add alertcondition() or end with a condition.",
    );
  });

  it("displays exact line number and error message on syntax error", () => {
    const script = "CROSSOVER(((";
    const result = validateScript(script);
    expect(result.isValid).toBe(false);
    expect(result.message).toMatch(/^Line 1:/);
  });

  it("reports empty script error", () => {
    const result = validateScript("   ");
    expect(result.isValid).toBe(false);
    expect(result.message).toBe("Script is empty. Enter an alert formula or script.");
  });

  it("formatValidationSuccess utility handles custom frequencies", () => {
    const msg = formatValidationSuccess(
      [
        { title: "Breakout", freq: "once_per_bar", message: "Breakout" },
        { title: "Pullback", freq: "once_per_day", message: "Pullback" },
      ],
      "once",
    );
    expect(msg).toBe(
      "Valid script (2 conditions detected: 'Breakout' [once_per_bar], 'Pullback' [once_per_day])",
    );
  });

  it("formatFormulaError formats errors with line numbers accurately", () => {
    const err = new Error("Unexpected token");
    const formatted = formatFormulaError(err, "line 1\nline 2\nline 3");
    expect(formatted).toBe("Line 3: Unexpected token");
  });
});

describe("Edit Mode Locking alertType", () => {
  it("locks alertType to 'price' when editing a price alert with priceConfig", () => {
    const editingAlert = {
      alertType: "price" as const,
      priceConfig: {
        operator: "crossover" as const,
        targetPrice: 2850,
      },
      formula: 'alertcondition(CROSSOVER(C, 2850), "Price Crossed Above 2850", "")',
    };

    const lockedType = determineLockedAlertType(editingAlert);
    expect(lockedType).toBe("price");
  });

  it("locks alertType to 'script' when editing a script alert", () => {
    const editingAlert = {
      alertType: "script" as const,
      formula: 'alertcondition(CROSSOVER(C, SMA(C, 20)), "TTM Squeeze Active", "")',
    };

    const lockedType = determineLockedAlertType(editingAlert);
    expect(lockedType).toBe("script");
  });

  it("infers 'price' alert type when formula contains simple CROSSOVER and priceConfig is absent", () => {
    const editingAlert = {
      formula: "CROSSOVER(C, 2850)",
    };

    const lockedType = determineLockedAlertType(editingAlert);
    expect(lockedType).toBe("price");
  });

  it("falls back to default alertType when not editing (create mode)", () => {
    expect(determineLockedAlertType(undefined, "price")).toBe("price");
    expect(determineLockedAlertType(undefined, "script")).toBe("script");
  });
});

describe("Formula Editor Autocomplete Completions", () => {
  it("contains all 47 required TA functions with signatures and documentation", () => {
    const requiredFunctions = [
      "SMA", "EMA", "RMA", "WMA", "VWMA", "HMA", "DEMA", "STDEV", "VARIANCE",
      "TR", "ATR", "BB_UPPER", "BB_LOWER", "BBW", "KC_UPPER", "KC_LOWER", "KCW",
      "PIVOTHIGH", "PIVOTLOW", "VALUEWHEN", "BARSSINCE", "HIGHEST", "LOWEST",
      "HIGHESTBARS", "LOWESTBARS", "CROSSOVER", "CROSSUNDER", "CROSS", "CHANGE",
      "ROC", "RSI", "STOCH", "CCI", "MOM", "CMO", "MACD_LINE", "MACD_SIGNAL",
      "MACD_HIST", "ABS", "SQRT", "ROUND", "NZ", "NA", "FIXNAN", "IFF",
      "alertcondition", "alert",
    ];

    expect(TA_FUNCTION_COMPLETIONS.length).toBe(requiredFunctions.length);

    for (const fn of requiredFunctions) {
      const match = TA_FUNCTION_COMPLETIONS.find((c) => c.label === fn);
      expect(match).toBeDefined();
      expect(match?.type).toBe("function");
      expect(match?.detail?.length).toBeGreaterThan(0);
      expect(match?.info?.length).toBeGreaterThan(0);
    }
  });

  it("contains all 15 required fields", () => {
    const requiredFields = [
      "C", "O", "H", "L", "V",
      "close", "open", "high", "low", "volume",
      "C1", "O1", "H1", "L1", "V1",
    ];

    expect(FIELD_COMPLETIONS.length).toBe(requiredFields.length);

    for (const field of requiredFields) {
      const match = FIELD_COMPLETIONS.find((c) => c.label === field);
      expect(match).toBeDefined();
      expect(match?.type).toBe("variable");
    }
  });

  it("contains the 3 required snippets", () => {
    expect(SNIPPET_COMPLETIONS.length).toBe(3);

    const labels = SNIPPET_COMPLETIONS.map((s) => s.label);
    expect(labels).toContain("alertcondition");
    expect(labels).toContain("CROSSOVER");
    expect(labels).toContain("PIVOTHIGH");
  });
});

describe("AlertListTab Badges & Frequency Formatting", () => {
  it("formats Price Alert badge with event and target price without currency symbol", () => {
    const alert: Alert = {
      id: "alert-1",
      userId: "user-1",
      name: "Auto-generated",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      alertType: "price",
      priceConfig: {
        operator: "crossover",
        targetPrice: 2850,
      },
      target: "symbol",
      symbol: "NSE:RELIANCE",
      timeframe: "5m",
      formula: 'alertcondition(CROSSOVER(C, 2850), "Price Crossed Above 2850", "")',
      frequency: "once_per_bar",
      triggerCount: 0,
      sound: "glass",
    };

    const details = getAlertBadgeDetails(alert);
    expect(details.type).toBe("price");
    expect(details.badgeText).toBe("Crossing Above 2,850.00");
    expect(details.badgeText).not.toContain("₹");
    expect(details.badgeText).not.toContain("$");
  });

  it("formats Price Alert badge for crossunder and cross without currency symbol", () => {
    const alertCrossunder: Alert = {
      id: "alert-cu",
      userId: "user-1",
      name: "Auto-generated",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      alertType: "price",
      priceConfig: {
        operator: "crossunder",
        targetPrice: 120,
      },
      target: "symbol",
      symbol: "NSE:TCL",
      timeframe: "1m",
      formula: "CROSSUNDER(C, 120)",
      frequency: "once",
      triggerCount: 0,
      sound: "glass",
    };
    const cuDetails = getAlertBadgeDetails(alertCrossunder);
    expect(cuDetails.type).toBe("price");
    expect(cuDetails.badgeText).toBe("Crossing Below 120.00");

    const alertCross: Alert = {
      id: "alert-cr",
      userId: "user-1",
      name: "Auto-generated",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      alertType: "price",
      priceConfig: {
        operator: "cross",
        targetPrice: 500.5,
      },
      target: "symbol",
      symbol: "NSE:INFY",
      timeframe: "1m",
      formula: "CROSS(C, 500.5)",
      frequency: "once",
      triggerCount: 0,
      sound: "glass",
    };
    const crDetails = getAlertBadgeDetails(alertCross);
    expect(crDetails.type).toBe("price");
    expect(crDetails.badgeText).toBe("Crossing 500.50");
  });

  it("formats Script Alert badge with condition name", () => {
    const alert: Alert = {
      id: "alert-2",
      userId: "user-1",
      name: "TTM Squeeze Alert",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      alertType: "script",
      target: "symbol",
      symbol: "NSE:NIFTY",
      timeframe: "1D",
      formula: 'alertcondition(fire, "TTM Squeeze Fired", "Squeeze Fired", freq="once_per_minute")',
      frequency: "once_per_minute",
      triggerCount: 2,
      sound: "bell",
    };

    const details = getAlertBadgeDetails(alert);
    expect(details.type).toBe("script");
    expect(details.badgeText).toBe("TTM Squeeze Fired");
  });

  it("formats alert frequencies correctly", () => {
    expect(formatAlertFrequency("once")).toBe("once");
    expect(formatAlertFrequency("once_per_minute")).toBe("1m");
    expect(formatAlertFrequency("once_per_hour")).toBe("1h");
    expect(formatAlertFrequency("once_per_bar")).toBe("1 bar");
    expect(formatAlertFrequency("once_per_day")).toBe("1 day");
    expect(formatAlertFrequency("end_of_day")).toBe("EOD");
  });
});

describe("Prefill configuration", () => {
  it("stores and delivers prefill with alertType, targetPrice, priceOperator, and timeframe", () => {
    const prefill: AlertDialogPrefill = {
      symbol: "NSE:RELIANCE",
      alertType: "price",
      targetPrice: 2850,
      priceOperator: "crossover",
      timeframe: "1m",
    };

    useAlertDialog.getState().openCreate(prefill);
    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.prefill?.alertType).toBe("price");
    expect(state.prefill?.targetPrice).toBe(2850);
    expect(state.prefill?.priceOperator).toBe("crossover");
    expect(state.prefill?.timeframe).toBe("1m");
    useAlertDialog.getState().close();
  });

  it("stores and delivers script alert prefill with targetPrice for automatic script opening", () => {
    const prefill: AlertDialogPrefill = {
      symbol: "NSE:FCL",
      alertType: "script",
      targetPrice: 1394,
    };

    useAlertDialog.getState().openCreate(prefill);
    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.prefill?.alertType).toBe("script");
    expect(state.prefill?.targetPrice).toBe(1394);
    expect(state.prefill?.symbol).toBe("NSE:FCL");

    // Test the generated script formula format for script prefill with targetPrice
    const bareTicker = "FCL";
    const generatedScript = `buy = CROSSOVER(C, ${prefill.targetPrice})\nalertcondition(buy, "Price Crossed Above ${prefill.targetPrice}", "${bareTicker} crossed above ${prefill.targetPrice} at {{close}}", freq="once_per_bar")`;

    const validation = validateAlertFormula(generatedScript);
    expect(validation.events.length).toBe(1);
    expect(validation.events[0]?.title).toBe("Price Crossed Above 1394");
    expect(validation.events[0]?.freq).toBe("once_per_bar");

    useAlertDialog.getState().close();
  });
});

