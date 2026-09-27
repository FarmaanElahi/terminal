/**
 * FIFO (First-In, First-Out) Flat-to-Flat Matching Engine.
 * Matches oldest open entry lots first. Standard for capital gains tax calculations.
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

interface QueueEntry {
  fill: Execution;
  remainingQty: number;
}

interface FifoActiveState {
  symbol: string;
  exchange: string;
  direction: TradeDirection;
  openedAt: Date;
  customTradeId?: string;

  openEntries: QueueEntry[];
  allFills: Execution[];

  totalEntryQty: number;
  totalEntryCost: number;

  totalExitQty: number;
  totalExitValue: number;
  grossPnl: number;
  fees: number;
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

function splitExecutionsByIntraday(
  fills: Execution[],
  timeZone = "Asia/Kolkata",
): {
  intraTradesFills: Execution[][];
  deliveryFills: Execution[];
} {
  const byDate = new Map<string, Execution[]>();
  for (const fill of fills) {
    const dKey = getTradingDateKey(fill.executedAt, timeZone);
    const list = byDate.get(dKey) || [];
    list.push(fill);
    byDate.set(dKey, list);
  }

  const intraTradesFills: Execution[][] = [];
  const deliveryFills: Execution[] = [];

  for (const dayFills of byDate.values()) {
    const buys = dayFills.filter((f) => f.side === "buy");
    const sells = dayFills.filter((f) => f.side === "sell");
    const totalBuy = buys.reduce((s, f) => s + f.quantity, 0);
    const totalSell = sells.reduce((s, f) => s + f.quantity, 0);
    const intraQty = Math.min(totalBuy, totalSell);

    if (intraQty <= 0.000001) {
      for (const f of dayFills) deliveryFills.push(f);
      continue;
    }

    let bNeeded = intraQty;
    const dayIntraFills: Execution[] = [];

    for (const b of buys) {
      if (bNeeded <= 0.000001) {
        deliveryFills.push(b);
      } else if (b.quantity <= bNeeded + 0.000001) {
        dayIntraFills.push(b);
        bNeeded -= b.quantity;
      } else {
        const intraTake = bNeeded;
        const delivRem = b.quantity - intraTake;
        const ratio = b.quantity > 0 ? intraTake / b.quantity : 0;
        dayIntraFills.push({
          ...b,
          quantity: intraTake,
          fee: (b.fee || 0) * ratio,
        });
        deliveryFills.push({
          ...b,
          quantity: delivRem,
          fee: (b.fee || 0) * (1 - ratio),
        });
        bNeeded = 0;
      }
    }

    let sNeeded = intraQty;
    for (const s of sells) {
      if (sNeeded <= 0.000001) {
        deliveryFills.push(s);
      } else if (s.quantity <= sNeeded + 0.000001) {
        dayIntraFills.push(s);
        sNeeded -= s.quantity;
      } else {
        const intraTake = sNeeded;
        const delivRem = s.quantity - intraTake;
        const ratio = s.quantity > 0 ? intraTake / s.quantity : 0;
        dayIntraFills.push({
          ...s,
          quantity: intraTake,
          fee: (s.fee || 0) * ratio,
        });
        deliveryFills.push({
          ...s,
          quantity: delivRem,
          fee: (s.fee || 0) * (1 - ratio),
        });
        sNeeded = 0;
      }
    }

    dayIntraFills.sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());
    intraTradesFills.push(dayIntraFills);
  }

  deliveryFills.sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());
  return { intraTradesFills, deliveryFills };
}

export class FifoMatchingEngine implements MatchingEngine {
  readonly id = "fifo";
  readonly name = "First-In, First-Out";
  readonly description = "Matches exits against the oldest open entry lots first. Industry standard for tax accounting.";

  match(executions: Execution[], options?: MatchingOptions): Trade[] {
    if (executions.length === 0) return [];

    // Group lots by symbol
    const bySymbol = new Map<string, Execution[]>();
    for (const exec of executions) {
      const sym = exec.symbol;
      const list = bySymbol.get(sym) || [];
      list.push(exec);
      bySymbol.set(sym, list);
    }

    const allTrades: Trade[] = [];
    const applyIntradayNetting = options?.intradayNetting === true;
    const timeZone = options?.timeZone || "Asia/Kolkata";

    for (const [_symbol, symbolFills] of bySymbol.entries()) {
      symbolFills.sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());

      if (applyIntradayNetting) {
        const { intraTradesFills, deliveryFills } = splitExecutionsByIntraday(symbolFills, timeZone);

        // 1. Process intraday trades
        for (const dayFills of intraTradesFills) {
          const matched = this.matchFifoSequence(dayFills, "intraday");
          for (const t of matched) allTrades.push(t);
        }

        // 2. Process delivery trades
        const deliveryMatched = this.matchFifoSequence(deliveryFills, "delivery");
        for (const t of deliveryMatched) allTrades.push(t);
      } else {
        const matched = this.matchFifoSequence(symbolFills, "delivery");
        for (const t of matched) allTrades.push(t);
      }
    }

    allTrades.sort((a, b) => {
      if (a.status === "open" && b.status !== "open") return -1;
      if (b.status === "open" && a.status !== "open") return 1;
      const timeA = a.closedAt ? a.closedAt.getTime() : a.openedAt.getTime();
      const timeB = b.closedAt ? b.closedAt.getTime() : b.openedAt.getTime();
      return timeB - timeA;
    });

    return allTrades;
  }

  private matchFifoSequence(fills: Execution[], tradeType: "intraday" | "delivery" = "delivery"): Trade[] {
    const trades: Trade[] = [];
    let active: FifoActiveState | null = null;

    for (const fill of fills) {
      const fillSide = fill.side;
      const targetDirection: TradeDirection = fillSide === "buy" ? "long" : "short";

      if (!active || active.openEntries.length === 0) {
        // New trade
        active = {
          symbol: fill.symbol,
          exchange: fill.exchange || "NSE",
          direction: targetDirection,
          openedAt: fill.executedAt,
          openEntries: [{ fill, remainingQty: fill.quantity }],
          allFills: [fill],
          totalEntryQty: fill.quantity,
          totalEntryCost: fill.quantity * fill.price,
          totalExitQty: 0,
          totalExitValue: 0,
          grossPnl: 0,
          fees: fill.fee || 0,
        };
        continue;
      }

      // Same direction -> Scale in
      if (active.direction === targetDirection) {
        active.openEntries.push({ fill, remainingQty: fill.quantity });
        active.allFills.push(fill);
        active.totalEntryQty += fill.quantity;
        active.totalEntryCost += fill.quantity * fill.price;
        active.fees += fill.fee || 0;
        continue;
      }

      // Opposite direction -> Exit / Trim
      let qtyToMatch = fill.quantity;
      const fillPrice = fill.price;
      const fillFee = fill.fee || 0;
      active.fees += fillFee;
      active.allFills.push(fill);

      while (qtyToMatch > 0 && active.openEntries.length > 0) {
        const oldest = active.openEntries[0];
        if (!oldest) break;
        const matchedQty = Math.min(oldest.remainingQty, qtyToMatch);

        const unitPnl = active.direction === "long" ? fillPrice - oldest.fill.price : oldest.fill.price - fillPrice;
        active.grossPnl += matchedQty * unitPnl;
        active.totalExitQty += matchedQty;
        active.totalExitValue += matchedQty * fillPrice;

        oldest.remainingQty -= matchedQty;
        qtyToMatch -= matchedQty;

        if (oldest.remainingQty <= 0.000001) {
          active.openEntries.shift(); // FIFO pop front
        }
      }

      // Trade closed flat
      if (active.openEntries.length === 0) {
        trades.push(this.buildTrade(active, fill.executedAt, tradeType));
        active = null;

        // If excess shares remain, flip position
        if (qtyToMatch > 0.000001) {
          const flippedFill: Execution = {
            ...fill,
            quantity: qtyToMatch,
            fee: 0,
          };
          active = {
            symbol: fill.symbol,
            exchange: fill.exchange || "NSE",
            direction: targetDirection,
            openedAt: fill.executedAt,
            openEntries: [{ fill: flippedFill, remainingQty: qtyToMatch }],
            allFills: [flippedFill],
            totalEntryQty: qtyToMatch,
            totalEntryCost: qtyToMatch * fillPrice,
            totalExitQty: 0,
            totalExitValue: 0,
            grossPnl: 0,
            fees: 0,
          };
        }
      }
    }

    if (active && active.openEntries.length > 0) {
      trades.push(this.buildTrade(active, undefined, tradeType));
    }

    return trades;
  }

  private buildTrade(state: FifoActiveState, closedAt?: Date, tradeType: "intraday" | "delivery" = "delivery"): Trade {
    const openQty = state.openEntries.reduce((sum, e) => sum + e.remainingQty, 0);
    const isClosed = openQty <= 0.000001;

    let grossPnl = state.grossPnl;
    if (isClosed) {
      grossPnl =
        state.direction === "long"
          ? state.totalExitValue - state.totalEntryCost
          : state.totalEntryCost - state.totalExitValue;
    }

    const netPnl = grossPnl - state.fees;
    const returnPct = state.totalEntryCost > 0 ? (netPnl / state.totalEntryCost) * 100 : 0;
    const avgEntryPrice = isClosed
      ? (state.totalEntryQty > 0 ? state.totalEntryCost / state.totalEntryQty : 0)
      : (openQty > 0
          ? state.openEntries.reduce((acc, e) => acc + e.remainingQty * e.fill.price, 0) / openQty
          : 0);
    const avgExitPrice = state.totalExitQty > 0 ? state.totalExitValue / state.totalExitQty : undefined;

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

    const baseKey = `${state.symbol}|${state.direction}|${state.openedAt.toISOString()}`;
    const tradeKey = tradeType === "intraday" ? `${baseKey}|intra` : baseKey;
    const durationMs = closedAt ? closedAt.getTime() - state.openedAt.getTime() : Date.now() - state.openedAt.getTime();

    return {
      id: tradeKey,
      tradeKey,
      journalId: "",
      journalAccountId: "",
      symbol: state.symbol,
      exchange: state.exchange,
      direction: state.direction,
      status,
      quantity: state.totalEntryQty,
      openQuantity: Math.max(0, openQty),
      avgEntryPrice,
      avgExitPrice,
      grossPnl: state.grossPnl,
      fees: state.fees,
      netPnl,
      returnPct,
      openedAt: state.openedAt,
      closedAt: isClosed ? closedAt : undefined,
      durationMs,
      legs: aggregateExecutionsToLegs(state.allFills),
      executionCount: state.allFills.length,
    };
  }
}
