/** Message-template rendering for fired alerts. */

export const DEFAULT_MESSAGE_TEMPLATE = "{{ticker}} — {{name}}";

export interface MessageVars {
  symbol: string;
  name: string;
  close: number | null;
  value: number | null;
  timeIso: string;
}

function fmt(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

export function renderMessage(template: string | undefined, v: MessageVars): string {
  const ticker = v.symbol.includes(":") ? v.symbol.split(":").slice(1).join(":") : v.symbol;
  const map: Record<string, string> = {
    ticker,
    symbol: ticker,
    rawSymbol: v.symbol,
    name: v.name,
    close: fmt(v.close),
    value: fmt(v.value),
    time: v.timeIso,
  };
  return (template && template.trim() ? template : DEFAULT_MESSAGE_TEMPLATE).replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (m, key: string) => map[key] ?? m,
  );
}
