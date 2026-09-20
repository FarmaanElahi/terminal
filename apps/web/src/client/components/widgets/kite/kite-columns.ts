/**
 * Column registries for Kite Positions and Holdings widgets.
 * Zero non-null assertions (!).
 */

import type { KiteHolding, KitePosition } from "../../../lib/kite/kite-client.js";

export type ColAlign = "left" | "right";
export type ColFormat = "price" | "int" | "pct" | "pnl" | "raw";

export interface KiteColumn<R> {
  id: string;
  label: string;
  align: ColAlign;
  format: ColFormat;
  /** True if positive should be green and negative red. */
  pnlSign?: boolean;
  pick: (row: R) => number | string | null | undefined;
}

// ─── Positions ──────────────────────────────────────────────────────

export const POSITION_COLUMNS: ReadonlyArray<KiteColumn<KitePosition>> = [
  {
    id: "quantity",
    label: "Qty",
    align: "right",
    format: "int",
    pick: (r) => r.quantity,
  },
  {
    id: "multiplier",
    label: "Mult",
    align: "right",
    format: "int",
    pick: (r) => r.multiplier ?? 1,
  },
  {
    id: "average_price",
    label: "Avg",
    align: "right",
    format: "price",
    pick: (r) => r.average_price,
  },
  {
    id: "last_price",
    label: "LTP",
    align: "right",
    format: "price",
    pick: (r) => r.last_price,
  },
  {
    id: "close_price",
    label: "Prev close",
    align: "right",
    format: "price",
    pick: (r) => r.close_price,
  },
  {
    id: "pnl",
    label: "P&L",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => r.pnl,
  },
  {
    id: "m2m",
    label: "M2M",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => r.m2m,
  },
  {
    id: "unrealised",
    label: "Unrealised",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => r.unrealised,
  },
  {
    id: "realised",
    label: "Realised",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => r.realised,
  },
  { id: "buy_quantity", label: "Buy qty", align: "right", format: "int", pick: (r) => r.buy_quantity },
  { id: "buy_price", label: "Buy avg", align: "right", format: "price", pick: (r) => r.buy_price ?? 0 },
  { id: "sell_quantity", label: "Sell qty", align: "right", format: "int", pick: (r) => r.sell_quantity },
  { id: "sell_price", label: "Sell avg", align: "right", format: "price", pick: (r) => r.sell_price ?? 0 },
  { id: "product", label: "Product", align: "left", format: "raw", pick: (r) => r.product },
];

export const DEFAULT_POSITION_COLUMNS: ReadonlyArray<string> = [
  "product",
  "quantity",
  "average_price",
  "last_price",
  "pnl",
  "m2m",
];

// ─── Holdings ───────────────────────────────────────────────────────

export const HOLDING_COLUMNS: ReadonlyArray<KiteColumn<KiteHolding>> = [
  { id: "quantity", label: "Qty", align: "right", format: "int", pick: (r) => r.quantity },
  { id: "t1_quantity", label: "T1 qty", align: "right", format: "int", pick: (r) => r.t1_quantity ?? 0 },
  { id: "average_price", label: "Avg", align: "right", format: "price", pick: (r) => r.average_price },
  { id: "last_price", label: "LTP", align: "right", format: "price", pick: (r) => r.last_price },
  { id: "close_price", label: "Prev close", align: "right", format: "price", pick: (r) => r.close_price },
  {
    id: "pnl",
    label: "P&L",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => r.pnl,
  },
  {
    id: "day_change",
    label: "Day chg",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => r.day_change,
  },
  {
    id: "day_change_percentage",
    label: "Day %",
    align: "right",
    format: "pct",
    pnlSign: true,
    pick: (r) => r.day_change_percentage,
  },
  { id: "product", label: "Product", align: "left", format: "raw", pick: (r) => r.product },
  { id: "isin", label: "ISIN", align: "left", format: "raw", pick: (r) => r.isin ?? "" },
];

export const DEFAULT_HOLDING_COLUMNS: ReadonlyArray<string> = [
  "quantity",
  "t1_quantity",
  "average_price",
  "last_price",
  "pnl",
  "day_change_percentage",
];

// ─── Helpers ────────────────────────────────────────────────────────

export function resolveColumns<R>(
  registry: ReadonlyArray<KiteColumn<R>>,
  ids: ReadonlyArray<string> | undefined,
  defaults: ReadonlyArray<string>,
): KiteColumn<R>[] {
  const byId = new Map(registry.map((c) => [c.id, c]));
  const source = ids !== undefined && ids.length > 0 ? ids : defaults;
  const out: KiteColumn<R>[] = [];
  for (const id of source) {
    const c = byId.get(id);
    if (c !== undefined) out.push(c);
  }
  if (out.length === 0) {
    for (const id of defaults) {
      const c = byId.get(id);
      if (c !== undefined) out.push(c);
    }
  }
  return out;
}
