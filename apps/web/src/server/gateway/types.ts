/**
 * Contracts for the ScreenerGateway — the market-agnostic façade over the
 * per-market ScannerDO instances.
 */

export type GatewayTimeframe = "1D" | "1W" | "1M";

export interface FormulaEvalItem {
  /** Correlation id (e.g. alert id). Echoed back in the result. */
  id: string;
  /** Fully-qualified symbol, e.g. "NSE:RELIANCE". */
  symbol: string;
  /** Formula DSL expression. */
  formula: string;
  /** Defaults to "1D". */
  timeframe?: GatewayTimeframe;
}

export interface FormulaEvalResult {
  id: string;
  symbol: string;
  /** Last-bar value; boolean for comparisons, number for series, null if unavailable. */
  result: number | boolean | null;
  /** Last traded price (latest close) or null. */
  ltp: number | null;
  /** Parse / evaluation / lookup failure. Never throws for a single item. */
  error?: string;
}
