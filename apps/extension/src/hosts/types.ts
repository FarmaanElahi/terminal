/**
 * Types and interfaces for broker/platform-agnostic ChartHost abstraction.
 */

export interface SymbolChangePayload {
  symbol: string;
  external_kite_symbol?: string;
}

export interface ChartHost {
  /** Unique identifier for the host (e.g. "tradingview", "zerodha-kite") */
  readonly id: string;

  /** Human-readable display name */
  readonly name: string;

  /** Chrome tab URL match patterns (e.g. ["*://*.tradingview.com/*"]) */
  readonly urlPatterns: string[];

  /** Returns true if this host can handle the incoming payload */
  canHandle(payload: SymbolChangePayload): boolean;

  /** Executes the symbol change directly on the specified tab in MAIN world */
  changeSymbol(tabId: number, payload: SymbolChangePayload): Promise<void>;
}
