/**
 * Upstox REST market quote snapshot fetcher.
 * Performs a one-time pull of full market quote & depth when subscribing.
 * Essential for rendering DOM and quote data when the market is closed or quiet.
 * Zero non-null assertions (!).
 */
import type { DomDepthLevel } from "../feed-protocol";

interface UpstoxDepthLevelRaw {
  price?: number | string;
  quantity?: number | string;
}

interface UpstoxQuoteRowRaw {
  last_price?: number;
  volume?: number;
  ohlc?: { close?: number; open?: number; high?: number; low?: number };
  upper_circuit_limit?: number;
  lower_circuit_limit?: number;
  total_buy_quantity?: number;
  total_sell_quantity?: number;
  depth?: {
    buy?: UpstoxDepthLevelRaw[];
    sell?: UpstoxDepthLevelRaw[];
  };
}

export interface QuoteSnapshotResult {
  bids: DomDepthLevel[];
  asks: DomDepthLevel[];
  ltp: number;
  cp: number;
  ucl?: number;
  lcl?: number;
  totalBidQty: number;
  totalAskQty: number;
  volume: number;
  open?: number;
  high?: number;
  low?: number;
}

/**
 * Fetch market quote and depth snapshot from Upstox REST API.
 */
export async function fetchQuoteSnapshot(
  instrumentKey: string,
  token: string,
): Promise<QuoteSnapshotResult | null> {
  try {
    const url = `https://api.upstox.com/v2/market-quote/quotes?instrument_key=${encodeURIComponent(
      instrumentKey,
    )}`;
    const resp = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    if (!resp.ok) return null;

    const body = (await resp.json().catch(() => null)) as {
      status?: string;
      data?: Record<string, UpstoxQuoteRowRaw>;
    } | null;

    if (body?.status !== "success" || !body?.data) return null;

    const firstKey = Object.keys(body.data)[0];
    if (!firstKey) return null;
    const row = body.data[firstKey];
    if (!row) return null;

    const buyDepth = Array.isArray(row.depth?.buy) ? row.depth.buy : [];
    const sellDepth = Array.isArray(row.depth?.sell) ? row.depth.sell : [];

    const bids: DomDepthLevel[] = buyDepth
      .filter((b): b is UpstoxDepthLevelRaw & { price: number | string; quantity: number | string } =>
        Boolean(b && Number(b.price) > 0 && Number(b.quantity) > 0),
      )
      .map((b) => ({ price: Number(b.price), quantity: Number(b.quantity) }));

    const asks: DomDepthLevel[] = sellDepth
      .filter((a): a is UpstoxDepthLevelRaw & { price: number | string; quantity: number | string } =>
        Boolean(a && Number(a.price) > 0 && Number(a.quantity) > 0),
      )
      .map((a) => ({ price: Number(a.price), quantity: Number(a.quantity) }));

    const ltp = Number(row.last_price) || 0;
    const cp = Number(row.ohlc?.close) || 0;
    const ucl = Number(row.upper_circuit_limit) || 0;
    const lcl = Number(row.lower_circuit_limit) || 0;
    const totalBidQty = Number(row.total_buy_quantity) || 0;
    const totalAskQty = Number(row.total_sell_quantity) || 0;
    const volume = Number(row.volume) || 0;
    const open = row.ohlc?.open != null ? Number(row.ohlc.open) : undefined;
    const high = row.ohlc?.high != null ? Number(row.ohlc.high) : undefined;
    const low = row.ohlc?.low != null ? Number(row.ohlc.low) : undefined;

    return {
      bids,
      asks,
      ltp,
      cp,
      ucl,
      lcl,
      totalBidQty,
      totalAskQty,
      volume,
      open,
      high,
      low,
    };
  } catch (err) {
    console.warn(`[QuoteSnapshot] fetch error for ${instrumentKey}:`, err);
    return null;
  }
}
