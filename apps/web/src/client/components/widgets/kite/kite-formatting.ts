/**
 * Formatting utilities shared across Kite widgets.
 * Zero non-null assertions (!).
 */

const fmt2 = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const fmtInt = new Intl.NumberFormat("en-IN");

const fmtPct = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPrice(n: number | undefined | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  return fmt2.format(n);
}

export function formatInt(n: number | undefined | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  return fmtInt.format(n);
}

export function formatPct(n: number | undefined | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${fmtPct.format(n)}%`;
}

/** "+₹1,234.56" / "-₹789.00" / "—" */
export function formatPnl(n: number | undefined | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : "-"}₹${fmt2.format(Math.abs(n))}`;
}

/** Tailwind class for P&L color. */
export function pnlClass(n: number | undefined | null): string {
  if (n === undefined || n === null || !Number.isFinite(n) || n === 0) {
    return "text-foreground";
  }
  return n > 0 ? "text-emerald-500" : "text-rose-500";
}
