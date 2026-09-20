/**
 * Column registries for the Kite Positions and Holdings widgets.
 *
 * Each column declares:
 *   - `id`            — stable key, written to widget settings
 *   - `label`         — header text shown to the user
 *   - `align`         — table-cell alignment
 *   - `format`        — value formatter (chosen from the canonical set in
 *                       `kite-formatting.ts`)
 *   - `pnlSign`       — true for fields where positive should be green and
 *                       negative red (pnl / m2m / change variants)
 *   - `pick(row)`     — pluck the raw value from the API row
 *
 * Settings shape (per widget):
 *   {
 *     accountId: string | null,
 *     columns: string[]         // ordered list of column ids to render
 *   }
 *
 * The "always-on" symbol/exchange + transaction-side cells are rendered
 * outside this registry so the user can never accidentally hide what
 * identifies the row.
 */

import type {
  KiteHolding,
  KitePosition,
} from "./use-kite-data.js";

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
    id: "value",
    label: "Value",
    align: "right",
    format: "price",
    pick: (r) => (r as KitePosition & { value?: number }).value,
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
  // Buy / sell aggregates
  { id: "buy_quantity", label: "Buy qty", align: "right", format: "int", pick: (r) => r.buy_quantity },
  { id: "buy_price", label: "Buy avg", align: "right", format: "price", pick: (r) => r.buy_price ?? 0 },
  { id: "buy_value", label: "Buy value", align: "right", format: "price", pick: (r) => r.buy_value ?? 0 },
  {
    id: "buy_m2m",
    label: "Buy M2M",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => (r as KitePosition & { buy_m2m?: number }).buy_m2m ?? 0,
  },
  { id: "sell_quantity", label: "Sell qty", align: "right", format: "int", pick: (r) => r.sell_quantity },
  { id: "sell_price", label: "Sell avg", align: "right", format: "price", pick: (r) => r.sell_price ?? 0 },
  { id: "sell_value", label: "Sell value", align: "right", format: "price", pick: (r) => r.sell_value ?? 0 },
  {
    id: "sell_m2m",
    label: "Sell M2M",
    align: "right",
    format: "pnl",
    pnlSign: true,
    pick: (r) => (r as KitePosition & { sell_m2m?: number }).sell_m2m ?? 0,
  },
  // Day breakdown
  { id: "day_buy_quantity", label: "Day buy qty", align: "right", format: "int", pick: (r) => r.day_buy_quantity ?? 0 },
  { id: "day_buy_price", label: "Day buy avg", align: "right", format: "price", pick: (r) => (r as KitePosition & { day_buy_price?: number }).day_buy_price ?? 0 },
  { id: "day_buy_value", label: "Day buy value", align: "right", format: "price", pick: (r) => (r as KitePosition & { day_buy_value?: number }).day_buy_value ?? 0 },
  { id: "day_sell_quantity", label: "Day sell qty", align: "right", format: "int", pick: (r) => r.day_sell_quantity ?? 0 },
  { id: "day_sell_price", label: "Day sell avg", align: "right", format: "price", pick: (r) => (r as KitePosition & { day_sell_price?: number }).day_sell_price ?? 0 },
  { id: "day_sell_value", label: "Day sell value", align: "right", format: "price", pick: (r) => (r as KitePosition & { day_sell_value?: number }).day_sell_value ?? 0 },
  { id: "overnight_quantity", label: "Overnight", align: "right", format: "int", pick: (r) => r.overnight_quantity ?? 0 },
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
  { id: "collateral_quantity", label: "Coll qty", align: "right", format: "int", pick: (r) => r.collateral_quantity ?? 0 },
  { id: "collateral_type", label: "Coll type", align: "left", format: "raw", pick: (r) => r.collateral_type ?? "" },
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

/**
 * Resolve `columns` from widget settings — fall back to defaults if the
 * setting is missing or contains only ids that no longer exist.
 */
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
