/**
 * Canonical Types for the Terminal Trading Journal.
 * All broker adapters, matching engines, and widgets communicate through these contracts.
 * Zero non-null assertions (!).
 */

export type AssetClass =
  | "equity"
  | "option"
  | "futures"
  | "crypto"
  | "forex"
  | "other";

export type OrderSide = "buy" | "sell";

export type TradeDirection = "long" | "short";

export type TradeStatus =
  | "open"
  | "closed_win"
  | "closed_loss"
  | "closed_breakeven";

/**
 * Atomic Execution fill from the broker/exchange.
 * Permanent and immutable audit trail.
 */
export interface Execution {
  /** Internal unique identifier in R2 execution ledger */
  id?: string;
  /** Linked journal account identifier */
  journalAccountId?: string;
  /** Unique exchange/broker trade identifier (e.g. Zerodha trade_id: "203740876") */
  brokerTradeId: string;
  /** Associated broker order identifier (e.g. Zerodha order_id: "1100000033907590") */
  orderId?: string;
  /** Normalized TradingView symbol: e.g. "NSE:FCL", "NSE:RELIANCE", "NASDAQ:AAPL" */
  symbol: string;
  /** Exchange identifier (e.g. "NSE", "BSE", "NASDAQ") */
  exchange?: string;
  /** Asset category */
  assetClass?: AssetClass;
  /** Order side */
  side: OrderSide;
  /** Quantity filled (always positive) */
  quantity: number;
  /** Fill price per share/unit */
  price: number;
  /** Statutory taxes, exchange turnover, and brokerage fees */
  fee?: number;
  /** Currency code (e.g. "INR", "USD") */
  currency?: string;
  /** Execution timestamp */
  executedAt: Date;
  /** Ingestion source */
  source: "csv_import" | "broker_sync" | "manual";
}

/**
 * Execution split allocation lot.
 * Allows a single parent fill (e.g. 500 shares) to be divided into separate trade lots (e.g. 200 + 300).
 */
export interface ExecutionSplit {
  executionId: string;
  splitIndex: number;
  quantity: number;
  customTradeId?: string;
  notes?: string;
}

/**
 * Consolidated Trade Leg (Order-Level Aggregation for Trade Views).
 * Collapses partial exchange fills sharing the same order_id into 1 clean leg.
 */
export interface TradeLeg {
  /** Synthetic leg key or order ID */
  id: string;
  /** Broker order identifier */
  orderId?: string;
  /** Leg action side */
  side: OrderSide;
  /** Consolidated quantity across fills of this order */
  quantity: number;
  /** Volume-weighted average price across fills of this order */
  avgPrice: number;
  /** Total traded value (quantity * avgPrice) */
  totalValue: number;
  /** Total fees across fills of this order */
  fee: number;
  /** Timestamp of execution */
  executedAt: Date;
  /** Number of underlying exchange fills (e.g. 4) */
  fillCount: number;
  /** Underlying broker trade IDs for reconciliation */
  brokerTradeIds: string[];
}

/**
 * High-level round-trip trade derived from executions via flat-to-flat matching.
 */
export interface Trade {
  /** Rebuild-stable key: `${journalAccountId}|${symbol}|${direction}|${openedAt.toISOString()}` */
  id: string;
  tradeKey: string;
  journalId: string;
  journalAccountId: string;
  /** TradingView format: e.g. "NSE:FCL" */
  symbol: string;
  exchange: string;
  direction: TradeDirection;
  status: TradeStatus;
  /** Total gross quantity entered across all entry legs */
  quantity: number;
  /** Quantity still open (0 for closed trades) */
  openQuantity: number;
  /** Volume-weighted average entry price */
  avgEntryPrice: number;
  /** Volume-weighted average exit price (undefined if completely open) */
  avgExitPrice?: number;
  /** Realized P&L before fees */
  grossPnl: number;
  /** Total commission, STT, and fees across all legs */
  fees: number;
  /** Net realized P&L after fees (grossPnl - fees) */
  netPnl: number;
  /** Percentage return: (netPnl / totalEntryCost) * 100 */
  returnPct: number;
  /** Timestamp when position opened from flat */
  openedAt: Date;
  /** Timestamp when position returned to flat (undefined while open) */
  closedAt?: Date;
  /** Duration in milliseconds from open to close */
  durationMs?: number;
  /** Consolidated order-level trade legs (entries, partial trims, pullback adds, exits) */
  legs: TradeLeg[];
  /** Total count of underlying raw broker execution fills */
  executionCount: number;
  /** User-authored custom name (e.g. "Weekly 10 EMA Retest") */
  customName?: string;
  /** User notes */
  notes?: string;
  /** Tags */
  tags?: string[];
  /** Planned stop loss */
  stopLoss?: number;
  /** Planned profit target */
  profitTarget?: number;
}

/**
 * User-authored annotations anchored to a tradeKey.
 */
export interface TradeAnnotation {
  tradeKey: string;
  customName?: string;
  tags?: string[];
  notes?: string;
  stopLoss?: number;
  profitTarget?: number;
}

/**
 * Options passed to the matching engine.
 */
export interface MatchingOptions {
  splits?: ExecutionSplit[];
  mergedTradeKeys?: Map<string, string>;
  timeZone?: string;
  intradayNetting?: boolean;
}

/**
 * Pluggable Matching Engine Contract.
 */
export interface MatchingEngine {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  match(executions: Execution[], options?: MatchingOptions): Trade[];
}

/**
 * Capital Ledger & Risk Engine Types
 */
export type CapitalLedgerEventType =
  | "initial_balance"
  | "deposit"
  | "withdrawal"
  | "charges"
  | "carried_forward_pnl";

export interface CapitalLedgerEntry {
  id: string;
  journalId: string;
  journalAccountId?: string | null;
  eventType: CapitalLedgerEventType;
  amount: number;
  timestamp: Date;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnrichedTradeMetrics {
  tradeKey: string;
  portfolioCapitalAtEntry: number;
  allocationPct: number;
  peakPositionValue?: number;
  peakQuantity?: number;
  realizedRocPct: number;
  plannedRiskPct?: number;
}

export interface JournalPeriodSummary {
  periodKey: string;
  periodLabel: string;
  periodStart: Date;
  periodEnd: Date;
  startingCapital: number;
  endingCapital: number;
  netInflows: number;
  periodNetPnl: number;
  periodCharges: number;
  netRealizedPnl: number;
  carriedForwardPnl: number;
  periodReturnPct: number;
  grossReturnPct: number;
  periodWinRate: number;
  closedTradesCount: number;
  winningTradesCount: number;
  losingTradesCount: number;
  periodDrawdownPct: number;
}

export interface JournalCapitalSummary {
  allTime: {
    startingCapital: number;
    currentCapital: number;
    totalDeposits: number;
    totalWithdrawals: number;
    totalCharges: number;
    totalRealizedPnl: number;
    netRealizedPnl: number;
    carriedForwardPnl: number;
    netInflows: number;
    cumulativeReturnPct: number;
    grossReturnPct: number;
    peakCapital: number;
    currentDrawdownPct: number;
  };
  period: JournalPeriodSummary;
  availableYears: number[];
  hasCapitalConfigured: boolean;
}

