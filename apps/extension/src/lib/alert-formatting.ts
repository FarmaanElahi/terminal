/**
 * Shared formatters for alert UI surfaces (toast, alerts widget,
 * Telegram message). One place so the toast description, the
 * alert-log entry, and the Telegram HTML body all phrase a fire
 * identically.
 *
 * The "raw formula" form (`C >= 1500`) is only used as a fallback
 * for alerts whose trigger isn't a parseable price condition. For
 * chart-originated alerts (`Alert above @ X`) and hline drawing
 * alerts we emit human-readable "crossed above 1500.00" phrasing.
 */

import type { Alert } from "@terminal/shared";

/** Matches `C OP price` where OP is one of `>` / `>=` / `<` / `<=`. */
export const PRICE_LINE_RE = /^\s*C\s*([><]=?)\s*([\d.]+)\s*$/;

/**
 * Concise default name for a freshly-created alert. Used when the
 * user leaves the Name input blank. The chart's right-click flow
 * produces a `C OP X` formula — we collapse that to
 * `NSE:RELIANCE ↑ 1500.00` instead of repeating the formula
 * verbatim.
 *
 * For list-target alerts the caller passes `listName` instead of a
 * symbol: the default becomes `<list> ↑ X` or `<list> · <formula>`.
 */
export function defaultAlertName(args: {
  symbol?: string;
  listName?: string;
  formula?: string;
  /** Drawing-alert summary, if any (e.g. `"↑ 1500.00"`). */
  drawingSummary?: string;
}): string {
  const { symbol, listName, formula, drawingSummary } = args;
  const head = listName ?? symbol ?? "";
  if (drawingSummary !== undefined && drawingSummary !== "") {
    return `${head} ${drawingSummary}`;
  }
  if (formula !== undefined && formula !== "") {
    const m = PRICE_LINE_RE.exec(formula);
    if (m !== null) {
      const op = m[1]!;
      const price = Number(m[2]);
      if (Number.isFinite(price)) {
        const arrow = op === ">" || op === ">=" ? "↑" : "↓";
        return `${head} ${arrow} ${price.toFixed(2)}`;
      }
    }
    return `${head} · ${formula}`;
  }
  return head;
}

/**
 * Toast / log / telegram body for an alert fire. Picks a
 * human-readable phrasing for the trigger and folds in the value
 * that satisfied it.
 */
export function formatAlertBody(
  alert: Alert,
  value: number | undefined,
): string {
  const valueStr =
    typeof value === "number" && Number.isFinite(value)
      ? value.toFixed(2)
      : null;

  // Drawing alerts.
  if (alert.kind === "drawing" && alert.condition !== undefined) {
    const c = alert.condition;
    if (c.shape === "hline") {
      const dir =
        c.trigger === "crosses_above" ? "Crossed above" : "Crossed below";
      return valueStr !== null
        ? `${dir} ${c.price.toFixed(2)} — last ${valueStr}`
        : `${dir} ${c.price.toFixed(2)}`;
    }
    if (c.shape === "trendline") {
      const dir =
        c.trigger === "crosses_above" ? "Crossed above" : "Crossed below";
      return valueStr !== null
        ? `${dir} the trendline — last ${valueStr}`
        : `${dir} the trendline`;
    }
    // Rectangle.
    const verb =
      c.trigger === "enters"
        ? "Entered"
        : c.trigger === "exits"
          ? "Exited"
          : "Crossed";
    return valueStr !== null
      ? `${verb} the box — last ${valueStr}`
      : `${verb} the box`;
  }

  // Formula alert with a price-cross form.
  if (alert.formula !== undefined) {
    const m = PRICE_LINE_RE.exec(alert.formula);
    if (m !== null) {
      const op = m[1]!;
      const price = Number(m[2]);
      if (Number.isFinite(price)) {
        const dir =
          op === ">" || op === ">=" ? "Crossed above" : "Crossed below";
        return valueStr !== null
          ? `${dir} ${price.toFixed(2)} — last ${valueStr}`
          : `${dir} ${price.toFixed(2)}`;
      }
    }
    // Fall back to the raw expression for anything fancier (RSI, EMA, …).
    return valueStr !== null
      ? `${alert.formula} — last ${valueStr}`
      : alert.formula;
  }

  return valueStr !== null ? `Triggered — last ${valueStr}` : "Triggered";
}

/**
 * Toast / log / telegram title for an alert fire. Uses the user's
 * chosen name when present, otherwise falls back to the firing symbol
 * (or `alert.symbol` for legacy symbol-target alerts).
 */
export function formatAlertTitle(
  alert: Alert,
  firingSymbol?: string,
): string {
  if (alert.name !== undefined && alert.name !== "") return alert.name;
  return firingSymbol ?? alert.symbol ?? "Alert";
}

/**
 * Context available to a user-authored `messageTemplate` when an alert
 * fires. `displayName` is only resolved on the Telegram path (toast /
 * log fall back to the ticker for `{name}`).
 */
export interface AlertMessageContext {
  /** Firing symbol, e.g. `NSE:RELIANCE`. For list alerts this is the
   *  specific member that fired. */
  symbol: string;
  /** Last close that satisfied the trigger. */
  value: number | undefined;
  /** Human-readable name (e.g. "Reliance Industries Ltd"), if known. */
  displayName?: string | null;
  /** Evaluated timeframe; falls back to `alert.timeframe`. */
  timeframe?: string;
  /** The firing alert — supplies `{alert}`, `{formula}`, `{condition}`. */
  alert: Alert;
}

/**
 * The placeholders a user can put in a `messageTemplate`. Kept as a
 * single list so the dialog hint and the renderer can't drift.
 */
export const ALERT_PLACEHOLDERS = [
  "symbol",
  "ticker",
  "exchange",
  "name",
  "price",
  "ltp",
  "value",
  "alert",
  "timeframe",
  "formula",
  "condition",
  "time",
] as const;

/**
 * Substitute `{placeholder}` tokens in a user-authored template.
 * Case-insensitive; unknown tokens are left verbatim so a typo is
 * visible rather than silently dropped.
 */
export function renderAlertMessage(
  template: string,
  ctx: AlertMessageContext,
): string {
  const { symbol, value, displayName, timeframe, alert } = ctx;
  const colon = symbol.indexOf(":");
  const ticker = colon >= 0 ? symbol.slice(colon + 1) : symbol;
  const exchange = colon >= 0 ? symbol.slice(0, colon) : "";
  const priceStr =
    typeof value === "number" && Number.isFinite(value) ? value.toFixed(2) : "";
  const name =
    displayName !== undefined && displayName !== null && displayName !== ""
      ? displayName
      : ticker;
  const vars: Record<string, string> = {
    symbol,
    ticker,
    exchange,
    name,
    price: priceStr,
    ltp: priceStr,
    value: priceStr,
    alert: alert.name ?? "",
    timeframe: timeframe ?? alert.timeframe ?? "",
    formula: alert.formula ?? "",
    condition: formatAlertBody(alert, value),
    time: formatIst(new Date()),
  };
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const v = vars[key.toLowerCase()];
    return v !== undefined ? v : whole;
  });
}

/**
 * Single switch point for the alert body across toast / log / Telegram:
 * render the user's `messageTemplate` when set, else the auto body.
 */
export function formatAlertBodyOrTemplate(
  alert: Alert,
  ctx: AlertMessageContext,
): string {
  if (
    typeof alert.messageTemplate === "string" &&
    alert.messageTemplate.trim() !== ""
  ) {
    return renderAlertMessage(alert.messageTemplate, ctx);
  }
  return formatAlertBody(alert, ctx.value);
}

/** Format a Date as `20 May 2026, 10:42 IST`. Stable across locales
 *  (uses `en-IN` for the day-month-year ordering). */
export function formatIst(d: Date): string {
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  try {
    const parts = new Intl.DateTimeFormat("en-IN", opts).formatToParts(d);
    const get = (t: string): string =>
      parts.find((p) => p.type === t)?.value ?? "";
    return `${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")} IST`;
  } catch {
    return d.toISOString();
  }
}
