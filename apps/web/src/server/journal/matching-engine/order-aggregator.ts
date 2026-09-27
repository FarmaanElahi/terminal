/**
 * Order-Level Trade Leg Aggregator.
 * Consolidates partial exchange fills belonging to the same order into a single clean TradeLeg.
 * Zero non-null assertions (!).
 */

import type { Execution, TradeLeg, OrderSide } from "../types";

/**
 * Aggregates a list of raw execution fills into consolidated order-level TradeLegs.
 * Fills sharing the same orderId are combined. If orderId is missing, fills
 * sharing the exact same minute and price are aggregated.
 */
export function aggregateExecutionsToLegs(executions: Execution[]): TradeLeg[] {
  if (executions.length === 0) return [];

  // Group by orderId or fallback key
  const groups = new Map<string, Execution[]>();

  for (const fill of executions) {
    let key = "";
    if (fill.orderId && fill.orderId.trim()) {
      key = `order:${fill.orderId.trim()}`;
    } else {
      // Group by symbol + side + price + minute
      const minute = new Date(fill.executedAt);
      minute.setSeconds(0, 0);
      key = `anon:${fill.symbol}:${fill.side}:${fill.price}:${minute.getTime()}`;
    }

    const existing = groups.get(key);
    if (existing) {
      existing.push(fill);
    } else {
      groups.set(key, [fill]);
    }
  }

  const legs: TradeLeg[] = [];

  for (const [key, fills] of groups.entries()) {
    // Sort fills chronologically
    fills.sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());

    const first = fills[0];
    if (!first) continue;
    let totalQty = 0;
    let totalCost = 0;
    let totalFee = 0;
    const tradeIds: string[] = [];

    for (const f of fills) {
      totalQty += f.quantity;
      totalCost += f.quantity * f.price;
      totalFee += f.fee || 0;
      tradeIds.push(f.brokerTradeId);
    }

    const avgPrice = totalQty > 0 ? Math.round((totalCost / totalQty) * 10000) / 10000 : first.price;

    legs.push({
      id: key,
      orderId: first.orderId,
      side: first.side,
      quantity: totalQty,
      avgPrice,
      totalValue: totalCost,
      fee: totalFee,
      executedAt: first.executedAt,
      fillCount: fills.length,
      brokerTradeIds: tradeIds,
    });
  }

  // Sort legs chronologically
  legs.sort((a, b) => a.executedAt.getTime() - b.executedAt.getTime());
  return legs;
}
