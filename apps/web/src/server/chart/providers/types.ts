/**
 * Core types for unified, multi-asset upstream chart data providers.
 * Designed to handle Equities, Indices, Crypto, Futures, and Forex simultaneously.
 * Zero non-null assertions (!).
 */

export type AssetClass =
  | "equity"
  | "index"
  | "crypto"
  | "futures"
  | "forex"
  | "commodity"
  | "other";

export interface ParsedSymbol {
  /** Exchange identifier in uppercase, e.g. "NSE", "BSE", "BINANCE", "CRYPTO", "NASDAQ" */
  readonly exchange: string;
  /** Ticker symbol without exchange prefix, e.g. "RELIANCE", "BTCUSDT", "AAPL" */
  readonly ticker: string;
  /** Full raw ticker string formatted as `<EXCHANGE>:<TICKER>`, e.g. "NSE:RELIANCE" */
  readonly raw: string;
  /** Inferred or explicit asset class */
  readonly assetClass?: AssetClass;
}

export interface BarRange {
  readonly from?: number;  // Epoch ms
  readonly to?: number;    // Epoch ms
  readonly limit?: number; // Maximum number of bars requested
  readonly session?: string;
  readonly firstDataRequest?: boolean; // TradingView initial viewport request vs pagination
}

export interface OHLCV {
  time: number;   // Bar open epoch timestamp in ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface UpstreamTick {
  /** Full standard symbol, e.g. "NSE:RELIANCE" or "BINANCE:BTCUSDT" */
  readonly symbol: string;
  readonly price: number;
  readonly time: number;   // Tick timestamp in epoch ms
  readonly volume?: number;// Cumulative volume or trade volume if available
  readonly bid?: number;
  readonly ask?: number;
}

export interface SymbolDescriptor {
  readonly ticker: string;     // e.g. "NSE:RELIANCE" or "BINANCE:BTCUSDT"
  readonly name: string;       // e.g. "RELIANCE" or "BTCUSDT"
  readonly description: string;// e.g. "Reliance Industries Limited"
  readonly exchange: string;   // e.g. "NSE"
  readonly type: AssetClass;
  readonly pricescale?: number;// e.g. 100 for 2 decimal places, 100000000 for satoshis
  readonly minmov?: number;    // Minimum price movement (e.g. 5 for 0.05 on NSE)
  readonly currency?: string;  // e.g. "INR", "USD", "USDT"
  readonly prefix?: string;    // Listing venue prefix for Vela (e.g. "NSE", "BSE")
  readonly logoid?: string;    // Logo ID for TradingView/Vela asset logo icons
}

export interface SessionTiming {
  readonly openHour: number;
  readonly openMinute: number;
  readonly closeHour: number;
  readonly closeMinute: number;
}

export interface HolidayEntry {
  readonly date: string;       // "YYYY-MM-DD"
  readonly description: string;
  readonly holidayType: "TRADING_HOLIDAY" | "SETTLEMENT_HOLIDAY" | "SPECIAL_TIMING" | string;
}

export interface ExchangeCalendarInfo {
  readonly exchange: string;
  readonly timezone: string;   // e.g. "Asia/Kolkata", "UTC", "America/New_York"
  readonly isOpen: boolean;
  readonly session: SessionTiming;
  readonly holidays: ReadonlyArray<HolidayEntry>;
  /** Optional pre-calculated trading session windows [openMs, closeMs] for chart date grids */
  readonly tradingWindows?: ReadonlyArray<readonly [number, number]>;
}

/**
 * Universal upstream provider contract.
 * Any data source (Upstox, Binance, Fyers, IBKR, etc.) implements this interface.
 * All broker-specific logic, token translation, and API dialects are strictly
 * encapsulated within the respective provider implementation.
 */
export interface IUpstreamDataProvider {
  /** Unique provider ID, e.g. "upstox", "binance", "ibkr" */
  readonly id: string;

  /** List of exchange codes this provider handles, e.g. ["NSE", "BSE"] */
  readonly supportedExchanges: readonly string[];

  /** Optional asset classes this provider handles */
  readonly supportedAssetClasses?: readonly AssetClass[];

  /** Returns true if this provider can handle the given parsed symbol */
  supports(symbol: ParsedSymbol): boolean;

  /** Initialize provider with environment bindings (e.g. Cloudflare env / R2 buckets / API secrets) */
  init?(env: unknown): Promise<void>;

  /**
   * Return symbol catalog supported by this provider.
   * Queried by the unified GET /api/chart/symbols endpoint.
   */
  listSymbols(): Promise<SymbolDescriptor[]>;

  /**
   * Return exchange calendar and trading session timing for supported exchanges.
   * Queried by the unified GET /api/chart/calendar endpoint.
   */
  getCalendar(range?: { from?: number; to?: number }): Promise<ExchangeCalendarInfo[]>;

  /**
   * Fetch historical OHLCV bars for the symbol and timeframe.
   */
  getBars(symbol: ParsedSymbol, timeframe: string, range: BarRange): Promise<OHLCV[]>;

  /**
   * Subscribe to live real-time ticks for the symbol.
   * Returns an unsubscribe cleanup function.
   */
  subscribe(symbol: ParsedSymbol, onTick: (tick: UpstreamTick) => void): () => void;

  /** Clean up any open WebSocket feeds, timers, or background resources */
  dispose?(): Promise<void> | void;
}
