/**
 * Zerodha Console Tradebook CSV/Excel Parser & Adapter.
 * Converts Zerodha tradebook exports into canonical Execution records.
 * Normalizes symbols into TradingView standard format (<EXCHANGE>:<SYMBOL>).
 * Zero non-null assertions (!).
 */

import type { Execution, OrderSide, AssetClass } from "../types";

export interface ParseResult {
  executions: Execution[];
  errors: string[];
  totalRows: number;
}

/**
 * Normalizes stock ticker to TradingView format: `<EXCHANGE>:<SYMBOL>`.
 * Strips exchange series suffixes (e.g. "-EQ", ".EQ", "-BE").
 */
export function normalizeTradingViewSymbol(
  rawSymbol: string,
  rawExchange = "NSE",
): { symbol: string; exchange: string } {
  let exchange = (rawExchange || "NSE").trim().toUpperCase();
  if (!exchange) exchange = "NSE";

  let clean = (rawSymbol || "").trim().toUpperCase();
  // Strip series suffix if present (e.g. "RELIANCE-EQ" -> "RELIANCE")
  clean = clean.replace(/[-.](EQ|BE|SM|ST|BZ)$/i, "");

  return {
    symbol: `${exchange}:${clean}`,
    exchange,
  };
}

/**
 * Parses timestamp from Zerodha tradebook.
 * Handles:
 * - "2026-08-05T11:05:25"
 * - "2026-08-05 11:05:25"
 * - "2026-08-05"
 * - "05-08-2026 11:05:25"
 */
export function parseZerodhaDate(
  dateStr?: string,
  timeStr?: string,
): Date {
  const dStr = (dateStr || "").trim();
  const tStr = (timeStr || "").trim();

  let target = "";
  if (tStr) {
    if (tStr.includes("-") || tStr.includes("/") || tStr.includes("T")) {
      target = tStr;
    } else if (dStr) {
      target = `${dStr} ${tStr}`;
    } else {
      target = tStr;
    }
  } else {
    target = dStr;
  }

  if (!target) return new Date();

  // If already contains explicit timezone (Z or +HH:mm / -HH:mm)
  if (/[Zz]|[+-]\d{2}:?\d{2}$/.test(target)) {
    const d = new Date(target);
    if (!isNaN(d.getTime())) return d;
  }

  // Handle ISO format "YYYY-MM-DDTHH:mm:ss" or "YYYY-MM-DD HH:mm:ss" or "YYYY-MM-DD"
  const isoMatch = target.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (isoMatch && isoMatch[1]) {
    const y = isoMatch[1];
    const m = (isoMatch[2] ?? "01").padStart(2, "0");
    const d = (isoMatch[3] ?? "01").padStart(2, "0");
    const hh = (isoMatch[4] ?? "09").padStart(2, "0");
    const mm = (isoMatch[5] ?? "15").padStart(2, "0");
    const ss = (isoMatch[6] ?? "00").padStart(2, "0");
    const date = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+05:30`);
    if (!isNaN(date.getTime())) return date;
  }

  // Handle Indian format "DD-MM-YYYY HH:mm:ss" or "DD/MM/YYYY HH:mm:ss" or "DD-MM-YYYY"
  const ddmmyyyyMatch = target.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (ddmmyyyyMatch && ddmmyyyyMatch[3]) {
    const d = (ddmmyyyyMatch[1] ?? "01").padStart(2, "0");
    const m = (ddmmyyyyMatch[2] ?? "01").padStart(2, "0");
    const y = ddmmyyyyMatch[3];
    const hh = (ddmmyyyyMatch[4] ?? "09").padStart(2, "0");
    const mm = (ddmmyyyyMatch[5] ?? "15").padStart(2, "0");
    const ss = (ddmmyyyyMatch[6] ?? "00").padStart(2, "0");
    const date = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+05:30`);
    if (!isNaN(date.getTime())) return date;
  }

  const fallback = new Date(target);
  return isNaN(fallback.getTime()) ? new Date() : fallback;
}

/**
 * Splits CSV text handling quotes and newlines safely.
 */
function parseCsvRows(csvText: string): string[][] {
  const lines = csvText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const rows: string[][] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const row: string[] = [];
    let insideQuotes = false;
    let currentCell = "";

    for (let i = 0; i < trimmed.length; i++) {
      const char = trimmed[i];
      if (char === '"') {
        insideQuotes = !insideQuotes;
      } else if (char === "," && !insideQuotes) {
        row.push(currentCell.trim());
        currentCell = "";
      } else {
        currentCell += char;
      }
    }
    row.push(currentCell.trim());
    rows.push(row);
  }

  return rows;
}

/**
 * Parses Zerodha Console Tradebook CSV string into canonical Execution records.
 */
export function parseZerodhaTradebook(csvContent: string): ParseResult {
  const rows = parseCsvRows(csvContent);
  if (rows.length < 2) {
    return { executions: [], errors: ["File is empty or contains only header"], totalRows: 0 };
  }

  const firstRow = rows[0];
  if (!firstRow) {
    return { executions: [], errors: ["File is empty"], totalRows: 0 };
  }

  const header = firstRow.map((h) => h.toLowerCase().trim().replace(/^["']|["']$/g, ""));
  const colIndex = {
    symbol: header.indexOf("symbol"),
    trade_date: header.indexOf("trade_date"),
    exchange: header.indexOf("exchange"),
    segment: header.indexOf("segment"),
    series: header.indexOf("series"),
    trade_type: header.indexOf("trade_type"),
    quantity: header.indexOf("quantity"),
    price: header.indexOf("price"),
    trade_id: header.indexOf("trade_id"),
    order_id: header.indexOf("order_id"),
    order_execution_time: header.indexOf("order_execution_time"),
  };

  if (colIndex.symbol === -1 || colIndex.trade_type === -1 || colIndex.quantity === -1 || colIndex.price === -1) {
    return {
      executions: [],
      errors: [
        `Missing required columns in Zerodha tradebook. Found headers: ${header.join(", ")}. Required: symbol, trade_type, quantity, price.`,
      ],
      totalRows: rows.length - 1,
    };
  }

  const executions: Execution[] = [];
  const errors: string[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0 || (row.length === 1 && !row[0])) continue;

    try {
      const rawSymbol = row[colIndex.symbol] ?? "";
      const rawExchange = colIndex.exchange !== -1 ? (row[colIndex.exchange] ?? "NSE") : "NSE";
      const rawTradeType = (row[colIndex.trade_type] ?? "").toLowerCase().trim();
      const rawQty = row[colIndex.quantity] ?? "0";
      const rawPrice = row[colIndex.price] ?? "0";
      const rawTradeId = colIndex.trade_id !== -1 ? (row[colIndex.trade_id] ?? "") : "";
      const rawOrderId = colIndex.order_id !== -1 ? row[colIndex.order_id] : undefined;
      const rawDate = colIndex.trade_date !== -1 ? row[colIndex.trade_date] : undefined;
      const rawExecTime = colIndex.order_execution_time !== -1 ? row[colIndex.order_execution_time] : undefined;
      const rawSegment = colIndex.segment !== -1 ? (row[colIndex.segment] || "").toUpperCase() : "EQ";

      if (!rawSymbol) {
        errors.push(`Row ${i + 1}: Missing symbol`);
        continue;
      }

      const side: OrderSide = rawTradeType.includes("buy") ? "buy" : "sell";
      const quantity = Math.abs(parseFloat(rawQty));
      const price = parseFloat(rawPrice);

      if (isNaN(quantity) || quantity <= 0) {
        errors.push(`Row ${i + 1}: Invalid quantity "${rawQty}"`);
        continue;
      }
      if (isNaN(price) || price < 0) {
        errors.push(`Row ${i + 1}: Invalid price "${rawPrice}"`);
        continue;
      }

      const { symbol, exchange } = normalizeTradingViewSymbol(rawSymbol, rawExchange);
      const executedAt = parseZerodhaDate(rawDate, rawExecTime);

      // If trade_id is missing, generate deterministic fallback key from row contents
      const brokerTradeId = rawTradeId && rawTradeId.trim()
        ? rawTradeId.trim()
        : `${symbol}-${executedAt.getTime()}-${rawOrderId ?? "0"}-${quantity}-${price}`;

      const rawPayloadObj: Record<string, unknown> = {};
      for (let c = 0; c < header.length; c++) {
        const headerKey = header[c];
        const cellValue = row[c];
        if (headerKey && cellValue !== undefined) {
          rawPayloadObj[headerKey] = cellValue;
        }
      }

      executions.push({
        brokerTradeId,
        orderId: rawOrderId && rawOrderId.trim() ? rawOrderId.trim() : undefined,
        symbol,
        exchange,
        assetClass: "equity",
        side,
        quantity,
        price,
        fee: 0,
        currency: "INR",
        executedAt,
        source: "csv_import",
        rawPayload: JSON.stringify(rawPayloadObj),
      });
    } catch (err) {
      errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    executions,
    errors,
    totalRows: rows.length - 1,
  };
}

/**
 * Raw trade object structure returned by Kite Connect API:
 * GET https://api.kite.trade/trades
 */
export interface KiteApiTrade {
  trade_id: string | number;
  order_id: string | number;
  exchange: string;
  tradingsymbol: string;
  transaction_type: "BUY" | "SELL" | string;
  product?: string;
  average_price?: number;
  price?: number;
  quantity: number;
  fill_timestamp?: string;
  exchange_timestamp?: string;
  [key: string]: unknown;
}

/**
 * Converts live Kite Connect API `GET /trades` array into canonical Execution records.
 * Uses the same TradingView symbol normalization, IST timestamp parsing, and idempotency keying as CSV.
 */
export function parseKiteApiTrades(trades: KiteApiTrade[]): Execution[] {
  if (!Array.isArray(trades)) return [];

  const executions: Execution[] = [];

  for (const t of trades) {
    const rawSymbol = String(t.tradingsymbol || "").trim();
    if (!rawSymbol) continue;

    const rawExchange = String(t.exchange || "NSE").trim().toUpperCase();
    const { symbol, exchange } = normalizeTradingViewSymbol(rawSymbol, rawExchange);

    const side: OrderSide = String(t.transaction_type || "").toLowerCase().includes("buy") ? "buy" : "sell";
    const quantity = Math.abs(Number(t.quantity) || 0);
    const price = Number(t.average_price ?? t.price ?? 0);

    if (quantity <= 0 || price < 0 || isNaN(quantity) || isNaN(price)) {
      continue;
    }

    const rawTime = t.fill_timestamp || t.exchange_timestamp || "";
    const executedAt = parseZerodhaDate("", rawTime);

    const brokerTradeId = String(t.trade_id || "").trim();
    const orderId = t.order_id ? String(t.order_id).trim() : undefined;

    executions.push({
      brokerTradeId: brokerTradeId || `${symbol}-${executedAt.getTime()}-${orderId ?? "0"}-${quantity}-${price}`,
      orderId,
      symbol,
      exchange,
      assetClass: "equity",
      side,
      quantity,
      price,
      fee: 0,
      currency: "INR",
      executedAt,
      source: "broker_sync",
      rawPayload: JSON.stringify(t),
    });
  }

  return executions;
}
