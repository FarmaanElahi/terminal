/**
 * Weighted Average (WAVG) Flat-to-Flat Matching Engine.
 * Matches Zerodha Kite and Upstox visual matching behavior.
 * Pure function with zero side effects.
 * Zero non-null assertions (!).
 */

import type {
  Execution,
  Trade,
  TradeDirection,
  TradeStatus,
  MatchingEngine,
  MatchingOptions,
} from "../types";
import { aggregateExecutionsToLegs } from "./order-aggregator";

interface InternalLot {
  fill: Execution;
  effectiveQty: number;
  customTradeId?: string;
}

/**
 * Expands executions using any split allocations provided.
 */
function expandExecutionLots(
  executions: Execution[],
  options?: MatchingOptions,
): InternalLot[] {
  const splitsByExecId = new Map<string, Array<{ quantity: number; customTradeId?: string }>>();

  if (options?.splits) {
    for (const s of options.splits) {
      const arr = splitsByExecId.get(s.executionId) || [];
      arr.push({ quantity: s.quantity, customTradeId: s.customTradeId });
      splitsByExecId.set(s.executionId, arr);
    }
  }

  const lots: InternalLot[] = [];

  for (const exec of executions) {
    const splits = splitsByExecId.get(exec.brokerTradeId);
    if (splits && splits.length > 0) {
      for (const sp of splits) {
        lots.push({
          fill: {
            ...exec,
            quantity: sp.quantity,
            fee: (exec.fee || 0) * (sp.quantity / exec.quantity),
          },
          effectiveQty: sp.quantity,
          customTradeId: sp.customTradeId,
        });
      }
    } else {
      lots.push({
        fill: exec,
        effectiveQty: exec.quantity,
      });
    }
  }

  return lots;
}

class ActiveTradeState {
  symbol: string;
  exchange: string;
  direction: TradeDirection;
  openedAt: Date;
  customTradeId?: string;
  tradeType: "intraday" | "delivery" = "delivery";

  // Inventory tracking of currently held open position
  openQuantity = 0;
  runningCostBasis = 0;

  // Cumulative trade metrics across the flat-to-flat lifecycle
  totalEntryQty = 0;
  totalEntryCost = 0;
  totalExitQty = 0;
  totalExitValue = 0;
  grossPnl = 0;
  fees = 0;

  fills: Execution[] = [];

  constructor(lot: InternalLot, direction: TradeDirection, tradeType: "intraday" | "delivery" = "delivery") {
    this.symbol = lot.fill.symbol;
    this.exchange = lot.fill.exchange || "NSE";
    this.direction = direction;
    this.openedAt = lot.fill.executedAt;
    this.customTradeId = lot.customTradeId;
    this.tradeType = tradeType;

    this.addEntry(lot);
  }

  addEntry(lot: InternalLot): void {
    const qty = lot.effectiveQty;
    const price = lot.fill.price;
    const fee = lot.fill.fee || 0;

    this.openQuantity += qty;
    this.runningCostBasis += qty * price;

    this.totalEntryQty += qty;
    this.totalEntryCost += qty * price;
    this.fees += fee;
    this.fills.push(lot.fill);
  }

  addExit(lot: InternalLot, closeQty: number): void {
    const price = lot.fill.price;
    const fee = (lot.fill.fee || 0) * (closeQty / lot.effectiveQty);

    // Current moving average price of the open inventory
    const currentAvgPrice = this.openQuantity > 0 ? this.runningCostBasis / this.openQuantity : price;
    const unitPnl = this.direction === "long" ? price - currentAvgPrice : currentAvgPrice - price;
    this.grossPnl += closeQty * unitPnl;

    // Reduce cost basis of the open inventory by the cost of the shares sold
    this.runningCostBasis -= closeQty * currentAvgPrice;
    this.openQuantity -= closeQty;
    if (this.openQuantity <= 0.000001) {
      this.openQuantity = 0;
      this.runningCostBasis = 0;
    }

    this.totalExitQty += closeQty;
    this.totalExitValue += closeQty * price;
    this.fees += fee;

    this.fills.push({
      ...lot.fill,
      quantity: closeQty,
      fee,
    });
  }

  toTrade(closedAt?: Date): Trade {
    const isClosed = this.openQuantity <= 0.000001;

    // For completely closed flat trades, cashflow equality guarantees exact P&L
    let grossPnl = this.grossPnl;
    if (isClosed) {
      grossPnl =
        this.direction === "long"
          ? this.totalExitValue - this.totalEntryCost
          : this.totalEntryCost - this.totalExitValue;
    }

    const netPnl = grossPnl - this.fees;
    const returnPct = this.totalEntryCost > 0 ? (netPnl / this.totalEntryCost) * 100 : 0;
    const avgEntryPrice = isClosed
      ? (this.totalEntryQty > 0 ? this.totalEntryCost / this.totalEntryQty : 0)
      : (this.openQuantity > 0 ? this.runningCostBasis / this.openQuantity : 0);
    const avgExitPrice = this.totalExitQty > 0 ? this.totalExitValue / this.totalExitQty : undefined;

    let status: TradeStatus = "open";
    if (isClosed) {
      if (Math.abs(netPnl) < 0.01) {
        status = "closed_breakeven";
      } else if (netPnl > 0) {
        status = "closed_win";
      } else {
        status = "closed_loss";
      }
    }

    const baseKey = this.customTradeId
      ? `custom:${this.customTradeId}`
      : `${this.symbol}|${this.direction}|${this.openedAt.toISOString()}`;
    const tradeKey = this.tradeType === "intraday" ? `${baseKey}|intra` : baseKey;

    const durationMs = closedAt
      ? closedAt.getTime() - this.openedAt.getTime()
      : Date.now() - this.openedAt.getTime();

    return {
      id: tradeKey,
      tradeKey,
      journalId: "",
      journalAccountId: "",
      symbol: this.symbol,
      exchange: this.exchange,
      direction: this.direction,
      status,
      quantity: this.totalEntryQty,
      openQuantity: Math.max(0, this.openQuantity),
      avgEntryPrice,
      avgExitPrice,
      grossPnl,
      fees: this.fees,
      netPnl,
      returnPct,
      openedAt: this.openedAt,
      closedAt: isClosed ? closedAt : undefined,
      durationMs,
      legs: aggregateExecutionsToLegs(this.fills),
      executionCount: this.fills.length,
      customName: this.customTradeId ? `Custom Trade ${this.customTradeId}` : undefined,
    };
  }
}

function getTradingDateKey(d: Date, timeZone = "Asia/Kolkata"): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return formatter.format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Splits lots for a single symbol into same-day intraday matches and delivery inventory.
 * Conforms to Indian Broker (Zerodha/Upstox) & Tax Section 43(5) clearing rules:
 * trades executed on the same calendar trading day are netted against each other first.
 */
function splitLotsByIntraday(
  lots: InternalLot[],
  timeZone = "Asia/Kolkata",
): {
  intraTradesLots: InternalLot[][];
  deliveryLots: InternalLot[];
} {
  const byDate = new Map<string, InternalLot[]>();
  for (const lot of lots) {
    const dKey = getTradingDateKey(lot.fill.executedAt, timeZone);
    const list = byDate.get(dKey) || [];
    list.push(lot);
    byDate.set(dKey, list);
  }

  const intraTradesLots: InternalLot[][] = [];
  const deliveryLots: InternalLot[] = [];

  for (const dayLots of byDate.values()) {
    const buys = dayLots.filter((l) => l.fill.side === "buy");
    const sells = dayLots.filter((l) => l.fill.side === "sell");
    const totalBuy = buys.reduce((s, l) => s + l.effectiveQty, 0);
    const totalSell = sells.reduce((s, l) => s + l.effectiveQty, 0);
    const intraQty = Math.min(totalBuy, totalSell);

    if (intraQty <= 0.000001) {
      for (const l of dayLots) deliveryLots.push(l);
      continue;
    }

    let bNeeded = intraQty;
    const dayIntraLots: InternalLot[] = [];

    for (const b of buys) {
      if (bNeeded <= 0.000001) {
        deliveryLots.push(b);
      } else if (b.effectiveQty <= bNeeded + 0.000001) {
        dayIntraLots.push(b);
        bNeeded -= b.effectiveQty;
      } else {
        const intraTake = bNeeded;
        const delivRem = b.effectiveQty - intraTake;
        const ratio = b.effectiveQty > 0 ? intraTake / b.effectiveQty : 0;
        dayIntraLots.push({
          fill: {
            ...b.fill,
            quantity: intraTake,
            fee: (b.fill.fee || 0) * ratio,
          },
          effectiveQty: intraTake,
          customTradeId: b.customTradeId,
        });
        deliveryLots.push({
          fill: {
            ...b.fill,
            quantity: delivRem,
            fee: (b.fill.fee || 0) * (1 - ratio),
          },
          effectiveQty: delivRem,
          customTradeId: b.customTradeId,
        });
        bNeeded = 0;
      }
    }

    let sNeeded = intraQty;
    for (const s of sells) {
      if (sNeeded <= 0.000001) {
        deliveryLots.push(s);
      } else if (s.effectiveQty <= sNeeded + 0.000001) {
        dayIntraLots.push(s);
        sNeeded -= s.effectiveQty;
      } else {
        const intraTake = sNeeded;
        const delivRem = s.effectiveQty - intraTake;
        const ratio = s.effectiveQty > 0 ? intraTake / s.effectiveQty : 0;
        dayIntraLots.push({
          fill: {
            ...s.fill,
            quantity: intraTake,
            fee: (s.fill.fee || 0) * ratio,
          },
          effectiveQty: intraTake,
          customTradeId: s.customTradeId,
        });
        deliveryLots.push({
          fill: {
            ...s.fill,
            quantity: delivRem,
            fee: (s.fill.fee || 0) * (1 - ratio),
          },
          effectiveQty: delivRem,
          customTradeId: s.customTradeId,
        });
        sNeeded = 0;
      }
    }

    dayIntraLots.sort((a, b) => a.fill.executedAt.getTime() - b.fill.executedAt.getTime());
    intraTradesLots.push(dayIntraLots);
  }

  deliveryLots.sort((a, b) => a.fill.executedAt.getTime() - b.fill.executedAt.getTime());
  return { intraTradesLots, deliveryLots };
}

/**
 * Matches a chronological sequence of lots into flat-to-flat Trade objects.
 */
function matchLotsSequence(lots: InternalLot[], tradeType: "intraday" | "delivery" = "delivery"): Trade[] {
  const trades: Trade[] = [];
  let activeTrade: ActiveTradeState | null = null;

  for (const lot of lots) {
    const lotSide = lot.fill.side;
    const targetDirection: TradeDirection = lotSide === "buy" ? "long" : "short";

    if (!activeTrade || activeTrade.openQuantity <= 0.000001) {
      activeTrade = new ActiveTradeState(lot, targetDirection, tradeType);
      continue;
    }

    if (activeTrade.direction === targetDirection) {
      activeTrade.addEntry(lot);
    } else {
      const availableToClose = activeTrade.openQuantity;
      const closingQty = Math.min(availableToClose, lot.effectiveQty);

      activeTrade.addExit(lot, closingQty);

      if (activeTrade.openQuantity <= 0.000001) {
        trades.push(activeTrade.toTrade(lot.fill.executedAt));
        activeTrade = null;
      }

      const remainingInLot = lot.effectiveQty - closingQty;
      if (remainingInLot > 0.000001) {
        const flippedLot: InternalLot = {
          fill: {
            ...lot.fill,
            quantity: remainingInLot,
            fee: (lot.fill.fee || 0) * (remainingInLot / lot.effectiveQty),
          },
          effectiveQty: remainingInLot,
          customTradeId: lot.customTradeId,
        };
        activeTrade = new ActiveTradeState(flippedLot, targetDirection, tradeType);
      }
    }
  }

  if (activeTrade && activeTrade.openQuantity > 0.000001) {
    trades.push(activeTrade.toTrade(undefined));
  }

  return trades;
}

export class WavgMatchingEngine implements MatchingEngine {
  readonly id = "wavg";
  readonly name = "Weighted Average";
  readonly description =
    "Quantity-weighted average entry price matching. Matches Zerodha Kite and Upstox portfolio P&L calculation with Indian same-day intraday netting.";

  match(executions: Execution[], options?: MatchingOptions): Trade[] {
    if (executions.length === 0) return [];

    const lots = expandExecutionLots(executions, options);

    // Group lots by symbol
    const bySymbol = new Map<string, InternalLot[]>();
    for (const lot of lots) {
      const sym = lot.fill.symbol;
      const list = bySymbol.get(sym) || [];
      list.push(lot);
      bySymbol.set(sym, list);
    }

    const allTrades: Trade[] = [];
    const applyIntradayNetting = options?.intradayNetting === true;
    const timeZone = options?.timeZone || "Asia/Kolkata";

    for (const [_symbol, symbolLots] of bySymbol.entries()) {
      // Sort chronologically ascending
      symbolLots.sort((a, b) => a.fill.executedAt.getTime() - b.fill.executedAt.getTime());

      if (applyIntradayNetting) {
        const { intraTradesLots, deliveryLots } = splitLotsByIntraday(symbolLots, timeZone);

        // 1. Process intraday closed trades
        for (const dayIntraLots of intraTradesLots) {
          const matched = matchLotsSequence(dayIntraLots, "intraday");
          for (const t of matched) {
            allTrades.push(t);
          }
        }

        // 2. Process delivery trades
        const deliveryMatched = matchLotsSequence(deliveryLots, "delivery");
        for (const t of deliveryMatched) {
          allTrades.push(t);
        }
      } else {
        const matched = matchLotsSequence(symbolLots, "delivery");
        for (const t of matched) {
          allTrades.push(t);
        }
      }
    }

    // Sort trades: open trades first, then closed by closedAt descending
    allTrades.sort((a, b) => {
      if (a.status === "open" && b.status !== "open") return -1;
      if (b.status === "open" && a.status !== "open") return 1;
      const timeA = a.closedAt ? a.closedAt.getTime() : a.openedAt.getTime();
      const timeB = b.closedAt ? b.closedAt.getTime() : b.openedAt.getTime();
      return timeB - timeA;
    });

    return allTrades;
  }
}

