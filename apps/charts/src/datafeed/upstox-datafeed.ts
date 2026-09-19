/**
 * Upstox Datafeed for TradingView Charting Library / Trading Terminal.
 *
 * Implements TradingView's IBasicDataFeed:
 *   - resolveSymbol: reads synchronously from SymbolCache.
 *   - getBars: fetches free public Upstox V3 historical + intraday candles (no token required).
 *   - subscribeBars / unsubscribeBars: sets up a resolution-aware CandleBuilder,
 *     seeds from trailing bar, and hooks into Upstox Market Data Feed (when token is supplied).
 *   - Lifecycle: cleanly disposes CandleBuilder on unsubscribeBars.
 */

import {
  CandleBuilder,
  type BuiltCandle,
} from "@terminal/shared";
import { symbolCache } from "../storage/symbol-cache.js";

export interface PeriodParams {
  from: number; // seconds
  to: number; // seconds
  firstDataRequest: boolean;
  countBack?: number;
}

export interface LibrarySymbolInfo {
  name: string;
  ticker: string;
  description: string;
  type: string;
  session: string;
  timezone: string;
  exchange: string;
  minmov: number;
  pricescale: number;
  has_intraday: boolean;
  supported_resolutions: string[];
  intraday_multipliers: string[];
  has_daily: boolean;
  has_weekly_and_monthly: boolean;
  logo_urls?: string[];
  exchange_logo?: string;
  format?: "price";
  data_status?: "streaming" | "endofday" | "pulsed" | "delayed_streaming";
}

export interface DatafeedBar {
  time: number; // ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface HistoryCallback {
  (bars: DatafeedBar[], meta: { noData: boolean }): void;
}

export interface ErrorCallback {
  (error: string): void;
}

const UPSTOX_REST_BASE =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1")
    ? "/upstox"
    : "https://terminal-market-data.devfarmaan.workers.dev/upstox";

const SUPPORTED_RESOLUTIONS = [
  "1",
  "2",
  "3",
  "5",
  "10",
  "15",
  "30",
  "45",
  "60",
  "120",
  "240",
  "1D",
  "1W",
  "1M",
];

const INTRADAY_MULTIPLIERS = [
  "1",
  "2",
  "3",
  "5",
  "10",
  "15",
  "30",
  "45",
  "60",
  "120",
  "240",
];

export function normalizeUpstoxCandleTime(
  rawTimeStr: string,
  isDailyOrAbove: boolean,
): number {
  if (isDailyOrAbove) {
    // Anchor to 00:00:00 UTC of that calendar day
    const match = rawTimeStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match && match[1] && match[2] && match[3]) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10) - 1;
      const day = parseInt(match[3], 10);
      return Date.UTC(year, month, day);
    }
  }
  // Intraday: parse exact start of candle
  return Date.parse(rawTimeStr);
}

interface ActiveSubscription {
  uid: string;
  symbol: string;
  instrumentKey: string;
  resolution: string;
  builder: CandleBuilder;
  onRealtimeCallback: (bar: DatafeedBar) => void;
  unsubFeed?: () => void;
}

export class UpstoxDatafeed {
  private accessToken: string | null = null;
  private readonly subscriptions = new Map<string, ActiveSubscription>();
  private readonly lastBars = new Map<string, DatafeedBar>();
  private readonly symbolStores = new Map<
    string,
    {
      bars: Map<number, DatafeedBar>;
      earliestTime: number;
      noMoreOlderData: boolean;
    }
  >();

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  onReady(callback: (config: any) => void): void {
    setTimeout(() => {
      callback({
        supported_resolutions: SUPPORTED_RESOLUTIONS,
        supports_marks: false,
        supports_timescale_marks: false,
        supports_time: true,
        exchanges: [
          { value: "", name: "All Exchanges", desc: "" },
          { value: "NSE", name: "NSE", desc: "National Stock Exchange" },
          { value: "BSE", name: "BSE", desc: "Bombay Stock Exchange" },
        ],
        symbols_types: [
          { name: "All Types", value: "" },
          { name: "Stock", value: "stock" },
          { name: "Index", value: "index" },
        ],
      });
    }, 0);
  }

  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResultReadyCallback: (symbols: any[]) => void,
  ): void {
    const all = symbolCache.getAllSymbols();
    const query = (userInput || "").toUpperCase().trim();
    const exchFilter = (exchange || "").toUpperCase().trim();
    const typeFilter = (symbolType || "").toLowerCase().trim();

    const matches = all.filter((item) => {
      if (exchFilter && item.exch.toUpperCase() !== exchFilter) return false;
      if (typeFilter && item.type.toLowerCase() !== typeFilter) return false;
      if (!query) return true;
      return (
        item.s.toUpperCase().includes(query) ||
        item.n.toUpperCase().includes(query) ||
        item.d.toUpperCase().includes(query)
      );
    });

    const results = matches.map((item) => ({
      symbol: item.n,
      full_name: item.s,
      description: item.d,
      exchange: item.exch,
      ticker: item.s,
      type: item.type,
      logo_urls: item.logoid
        ? [`https://s3-symbol-logo.tradingview.com/${item.logoid}.svg`]
        : undefined,
    }));

    onResultReadyCallback(results);
  }

  resolveSymbol(
    symbolName: string,
    onSymbolResolvedCallback: (symbolInfo: LibrarySymbolInfo) => void,
    onResolveErrorCallback: (reason: string) => void,
  ): void {
    const item = symbolCache.getSymbol(symbolName);
    if (!item) {
      onResolveErrorCallback(`Symbol not found in catalog: ${symbolName}`);
      return;
    }

    const exchange = symbolCache.getExchange(item.exch);
    const timezone = exchange?.timezone || "Asia/Kolkata";

    const symbolInfo: LibrarySymbolInfo = {
      name: item.n,
      ticker: item.s,
      description: item.d,
      type: item.type,
      session: item.session || "0915-1530",
      timezone,
      exchange: item.exch,
      minmov: item.minmov || 1,
      pricescale: item.pricescale || 100,
      has_intraday: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      intraday_multipliers: INTRADAY_MULTIPLIERS,
      has_daily: true,
      has_weekly_and_monthly: true,
      format: "price",
      data_status: "streaming",
      logo_urls: item.logoid
        ? [`https://s3-symbol-logo.tradingview.com/${item.logoid}.svg`]
        : undefined,
    };

    setTimeout(() => onSymbolResolvedCallback(symbolInfo), 0);
  }

  async getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: string,
    periodParams: PeriodParams,
    onHistoryCallback: HistoryCallback,
    onErrorCallback: ErrorCallback,
  ): Promise<void> {
    try {
      const item = symbolCache.getSymbol(symbolInfo.ticker);
      const instrumentKey = item?.providers?.upstox;
      if (!instrumentKey) {
        onHistoryCallback([], { noData: true });
        return;
      }

      const resUpper = resolution.toUpperCase().trim();
      const isDailyOrAbove =
        resUpper === "D" ||
        resUpper === "1D" ||
        resUpper === "W" ||
        resUpper === "1W" ||
        resUpper === "M" ||
        resUpper === "1M";

      let unit = "minutes";
      let num = parseInt(resolution, 10);
      if (isNaN(num) || num <= 0) num = 1;

      if (resUpper === "D" || resUpper === "1D") {
        unit = "days";
        num = 1;
      } else if (resUpper === "W" || resUpper === "1W") {
        unit = "weeks";
        num = 1;
      } else if (resUpper === "M" || resUpper === "1M") {
        unit = "months";
        num = 1;
      }

      const toMs = periodParams.to * 1000;
      const countBack = periodParams.countBack || 300;
      const maxAllowedTime = periodParams.firstDataRequest ? toMs : toMs - 1;

      const storeKey = `${symbolInfo.ticker}:${resolution}`;
      let store = this.symbolStores.get(storeKey);
      if (!store) {
        store = {
          bars: new Map(),
          earliestTime: Infinity,
          noMoreOlderData: false,
        };
        this.symbolStores.set(storeKey, store);
      }

      // Collect currently cached bars that fall strictly within TradingView's upper bound
      const getAvailableBars = (): DatafeedBar[] => {
        const out: DatafeedBar[] = [];
        for (const bar of store!.bars.values()) {
          if (bar.time <= maxAllowedTime) {
            out.push(bar);
          }
        }
        return out.sort((a, b) => a.time - b.time);
      };

      let availableBars = getAvailableBars();

      // We only hit the network if:
      // 1. We have zero bars in memory (first load), OR
      // 2. We have run out of bars before toMs (availableBars is empty) and there may be older data
      const needsNetworkFetch =
        store.bars.size === 0 ||
        (availableBars.length === 0 && !store.noMoreOlderData);

      if (needsNetworkFetch) {
        // Query target toDate:
        // If store has bars, query from the day before our earliest stored candle.
        // If store is empty, query from periodParams.to.
        let targetToDateStr: string;
        if (store.bars.size > 0 && store.earliestTime < Infinity) {
          const prevDate = new Date(store.earliestTime - 86400 * 1000);
          targetToDateStr = prevDate.toISOString().slice(0, 10);
        } else {
          targetToDateStr = new Date(toMs).toISOString().slice(0, 10);
        }

        // Upstox V3 API: omitting from_date returns the maximum allowed record limit:
        // - minutes (1-15): 1 full month of candles (~575 for 15m, ~8,625 for 1m)
        // - minutes (>15) & hours: 1 full quarter (3 months)
        // - days: 1 full decade (10 years / ~2,480 bars)
        // - weeks & months: no limit (entire history back to 2000)
        const histUrl = `${UPSTOX_REST_BASE}/historical-candle/${encodeURIComponent(
          instrumentKey,
        )}/${unit}/${num}/${targetToDateStr}`;

        try {
          const resp = await fetch(histUrl);
          if (resp.ok) {
            const histData = await resp.json();
            const rawCandles = histData?.data?.candles;

            if (Array.isArray(rawCandles) && rawCandles.length > 0) {
              for (const c of rawCandles) {
                if (!Array.isArray(c) || c.length < 6) continue;
                const time = normalizeUpstoxCandleTime(String(c[0]), isDailyOrAbove);
                if (isNaN(time)) continue;

                store.bars.set(time, {
                  time,
                  open: Number(c[1]),
                  high: Number(c[2]),
                  low: Number(c[3]),
                  close: Number(c[4]),
                  volume: Number(c[5]) || 0,
                });

                if (time < store.earliestTime) {
                  store.earliestTime = time;
                }
              }
            } else {
              store.noMoreOlderData = true;
            }
          } else {
            console.warn(`[UpstoxDatafeed] fetch failed HTTP ${resp.status} for ${histUrl}`);
            store.noMoreOlderData = true;
          }
        } catch (fetchErr) {
          console.warn(`[UpstoxDatafeed] network error for ${histUrl}:`, fetchErr);
        }

        // On first request for minute resolutions, also ingest intraday completed candles
        if (periodParams.firstDataRequest && unit === "minutes") {
          const intradayUrl = `${UPSTOX_REST_BASE}/historical-candle/intraday/${encodeURIComponent(
            instrumentKey,
          )}/${unit}/${num}`;
          try {
            const resp = await fetch(intradayUrl);
            if (resp.ok) {
              const intradayData = await resp.json();
              const intradayCandles = intradayData?.data?.candles;
              if (Array.isArray(intradayCandles)) {
                for (const c of intradayCandles) {
                  if (!Array.isArray(c) || c.length < 6) continue;
                  const time = normalizeUpstoxCandleTime(String(c[0]), isDailyOrAbove);
                  if (isNaN(time)) continue;

                  store.bars.set(time, {
                    time,
                    open: Number(c[1]),
                    high: Number(c[2]),
                    low: Number(c[3]),
                    close: Number(c[4]),
                    volume: Number(c[5]) || 0,
                  });
                }
              }
            }
          } catch {}
        }
      }

      // Re-evaluate bars from in-memory store
      availableBars = getAvailableBars();

      // Only update lastBars on firstDataRequest
      if (periodParams.firstDataRequest && availableBars.length > 0) {
        const lastBar = availableBars[availableBars.length - 1];
        if (lastBar) {
          this.lastBars.set(storeKey, lastBar);
        }
      }

      if (availableBars.length === 0) {
        onHistoryCallback([], { noData: store.noMoreOlderData });
        return;
      }

      const returnBars =
        countBack && availableBars.length > countBack
          ? availableBars.slice(-countBack)
          : availableBars;

      onHistoryCallback(returnBars, { noData: false });
    } catch (err) {
      console.error("[UpstoxDatafeed] getBars error:", err);
      onErrorCallback(err instanceof Error ? err.message : String(err));
    }
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: string,
    onRealtimeCallback: (bar: DatafeedBar) => void,
    subscriberUID: string,
  ): void {
    const item = symbolCache.getSymbol(symbolInfo.ticker);
    const instrumentKey = item?.providers?.upstox || "";

    const builder = new CandleBuilder({
      resolution,
      sessionOpenMinute: 555, // 09:15 IST
      timezoneOffsetMinutes: 330, // UTC+5:30
      onBarUpdate: (bar: BuiltCandle) => onRealtimeCallback(bar),
      onBarClose: (bar: BuiltCandle) => onRealtimeCallback(bar),
    });

    // Seed builder with trailing bar if available
    const lastBar = this.lastBars.get(`${symbolInfo.ticker}:${resolution}`);
    if (lastBar) {
      builder.seed([lastBar as BuiltCandle]);
    }

    const sub: ActiveSubscription = {
      uid: subscriberUID,
      symbol: symbolInfo.ticker,
      instrumentKey,
      resolution,
      builder,
      onRealtimeCallback,
    };

    this.subscriptions.set(subscriberUID, sub);
  }

  unsubscribeBars(subscriberUID: string): void {
    const sub = this.subscriptions.get(subscriberUID);
    if (!sub) return;

    // Explicit lifecycle disposal
    sub.unsubFeed?.();
    sub.builder.dispose();
    this.subscriptions.delete(subscriberUID);
  }

  /**
   * Ingest a live tick from WebSocket (when token is active).
   */
  handleLiveTick(instrumentKey: string, price: number, timestampMs: number, volume?: number): void {
    for (const sub of this.subscriptions.values()) {
      if (sub.instrumentKey === instrumentKey) {
        sub.builder.addTick({
          timestamp: timestampMs,
          price,
          volume,
        });
      }
    }
  }
}

export const upstoxDatafeed = new UpstoxDatafeed();
