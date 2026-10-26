export const DEFAULT_COLOR = "#2962ff";
export const INVISIBLE_COLOR = "#00000000";

/** Pine `na` / transparent colors mean "draw nothing". */
export function isVisibleColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text) return false;
  const lower = text.toLowerCase();
  if (lower === "na" || lower === "nan") return false;
  const hex8 = /^#[0-9a-f]{6}([0-9a-f]{2})$/i.exec(text);
  if (hex8 && parseInt(hex8[1] ?? "ff", 16) === 0) return false;
  if (/^rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/i.test(text)) return false;
  return true;
}

export function normColor(value: unknown, fallback?: string): string | undefined {
  return isVisibleColor(value) ? value.trim() : fallback;
}
