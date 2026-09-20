/**
 * Single mini-chart tile — one symbol, one timeframe.
 * Draws candles, volume, and moving-average overlays using lightweight-charts.
 * Fetches initial bars and streams live bar updates via WsChartTransport.
 * Zero non-null assertions (!).
 */

import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  LineSeries,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import React, { useEffect, useMemo, useRef, useState } from "react";

import type { CompactBar } from "../../../chart/ws-chart-transport.js";
import { WsChartTransport } from "../../../chart/ws-chart-transport.js";
import { computeMA, type MAConfig } from "./moving-averages.js";

interface MiniChartTileProps {
  symbol: string;
  /** Resolution string — "1", "5", "15", "60", "240", "1D", "1W", "1M". */
  timeframe: string;
  /** Lookback in bars (initial fetch). Default 500. */
  lookback: number;
  maConfigs: ReadonlyArray<MAConfig>;
  /** "linear" (default) or "log" price scale. */
  scaleMode?: "linear" | "log";
  /** Click on the tile body sets the active chart symbol. */
  onSelect?: (symbol: string) => void;
  /** Optional callback to create alert */
  onCreateAlert?: (
    symbol: string,
    suggestedPrice: number | undefined,
    timeframe: string,
  ) => void;
}

const HEADER_HEIGHT = 28;
const DEFAULT_VISIBLE_BARS = 100;

function toSec(timeVal: number): UTCTimestamp {
  return (timeVal > 1e11 ? Math.floor(timeVal / 1000) : timeVal) as UTCTimestamp;
}

export function MiniChartTile({
  symbol,
  timeframe,
  lookback,
  maConfigs,
  scaleMode = "linear",
  onSelect,
  onCreateAlert,
}: MiniChartTileProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const maSeriesRef = useRef<Map<string, ISeriesApi<"Line">>>(new Map());

  const [bars, setBars] = useState<CompactBar[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const initialZoomAppliedRef = useRef(false);

  // Mount lightweight-chart once per tile
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#9ca3af",
        fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(120,120,120,0.06)" },
        horzLines: { color: "rgba(120,120,120,0.06)" },
      },
      crosshair: {
        vertLine: { color: "rgba(150,150,150,0.4)" },
        horzLine: { color: "rgba(150,150,150,0.4)" },
      },
      rightPriceScale: {
        borderColor: "rgba(120,120,120,0.15)",
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "rgba(120,120,120,0.15)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
      },
      handleScroll: { vertTouchDrag: false },
    });

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#22c55e",
      wickDownColor: "#ef4444",
      priceLineVisible: false,
      lastValueVisible: true,
    });

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleRef.current = candle;
    volumeRef.current = volume;

    return () => {
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      maSeriesRef.current.clear();
    };
  }, []);

  // Fetch initial bars and subscribe to live bar updates
  useEffect(() => {
    let isSubscribed = true;
    setIsLoading(true);
    setBars([]);
    initialZoomAppliedRef.current = false;

    const transport = WsChartTransport.getInstance();

    // 1. Initial historical fetch
    transport
      .getBars(symbol, timeframe, Math.floor(Date.now() / 1000), lookback)
      .then((res) => {
        if (!isSubscribed) return;
        setIsLoading(false);
        if (res.bars && res.bars.length > 0) {
          setBars(res.bars);
        }
      })
      .catch((err) => {
        if (!isSubscribed) return;
        setIsLoading(false);
        console.warn(`[MiniChartTile] error loading bars for ${symbol}:`, err);
      });

    // 2. Realtime bar updates
    const unsubscribe = transport.subscribeBars(symbol, timeframe, (newBar) => {
      if (!isSubscribed) return;
      setBars((prev) => mergeBars(prev, [newBar]));
    });

    return () => {
      isSubscribed = false;
      unsubscribe();
    };
  }, [symbol, timeframe, lookback]);

  // Sync candles and volume to chart
  useEffect(() => {
    const candle = candleRef.current;
    const volume = volumeRef.current;
    if (!candle || !volume) return;

    if (bars.length === 0) {
      candle.setData([]);
      volume.setData([]);
      return;
    }

    const candleData: Array<{
      time: UTCTimestamp;
      open: number;
      high: number;
      low: number;
      close: number;
    }> = [];
    const volumeData: Array<{
      time: UTCTimestamp;
      value: number;
      color: string;
    }> = [];

    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      if (!b) continue;
      const t = toSec(b[0]);
      candleData.push({
        time: t,
        open: b[1],
        high: b[2],
        low: b[3],
        close: b[4],
      });
      volumeData.push({
        time: t,
        value: b[5],
        color: b[4] >= b[1] ? "rgba(34,197,94,0.45)" : "rgba(239,68,68,0.45)",
      });
    }

    candle.setData(candleData);
    volume.setData(volumeData);

    if (!initialZoomAppliedRef.current && bars.length > 0) {
      applyDefaultZoom(chartRef.current, bars.length);
      initialZoomAppliedRef.current = true;
    }
  }, [bars]);

  // Scale mode changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.priceScale("right").applyOptions({
      mode: scaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
  }, [scaleMode]);

  // Sync Moving Averages
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const enabledIds = new Set(
      maConfigs.filter((m) => m.enabled).map((m) => m.id),
    );
    const map = maSeriesRef.current;

    for (const [id, series] of map) {
      if (!enabledIds.has(id)) {
        try {
          chart.removeSeries(series);
        } catch {}
        map.delete(id);
      }
    }

    if (bars.length === 0) return;

    for (const ma of maConfigs) {
      if (!ma.enabled) continue;
      let series = map.get(ma.id);
      if (!series) {
        series = chart.addSeries(LineSeries, {
          color: ma.color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        map.set(ma.id, series);
      } else {
        series.applyOptions({ color: ma.color });
      }
      series.setData(computeMA(bars, ma.length, ma.maType));
    }
  }, [bars, maConfigs]);

  const handleResetView = (): void => {
    applyDefaultZoom(chartRef.current, bars.length);
  };

  // Header values: ticker, latest price, change %
  const { ticker, lastPrice, chgPct } = useMemo(() => {
    const i = symbol.indexOf(":");
    const tick = i === -1 ? symbol : symbol.slice(i + 1);

    if (bars.length === 0) {
      return { ticker: tick, lastPrice: null, chgPct: null };
    }

    const latestBar = bars[bars.length - 1];
    if (!latestBar) {
      return { ticker: tick, lastPrice: null, chgPct: null };
    }

    const lp = latestBar[4];
    // Baseline: compare against previous candle close, or current candle open
    const prevBar = bars.length > 1 ? bars[bars.length - 2] : null;
    const baseline = prevBar ? prevBar[4] : latestBar[1];
    const pct = baseline > 0 ? ((lp - baseline) / baseline) * 100 : 0;

    return {
      ticker: tick,
      lastPrice: lp,
      chgPct: pct,
    };
  }, [symbol, bars]);

  const chgClass =
    chgPct === null
      ? "text-muted-foreground"
      : chgPct > 0
        ? "text-emerald-500"
        : chgPct < 0
          ? "text-rose-500"
          : "text-muted-foreground";

  return (
    <div
      onClick={() => onSelect?.(symbol)}
      className="group relative h-full w-full cursor-pointer overflow-hidden rounded-sm border border-border/60 bg-card hover:border-primary/40 transition-colors"
    >
      {/* Header — symbol, last, change */}
      <div
        className="absolute left-0 right-0 top-0 z-10 flex items-center gap-2 border-b border-border/60 bg-card/90 px-2 backdrop-blur-xs"
        style={{ height: HEADER_HEIGHT }}
      >
        <span className="truncate font-mono text-xs font-semibold text-foreground">
          {ticker}
        </span>
        <span className="flex-1" />
        <span className="font-tabular text-[11px] tabular-nums text-foreground">
          {lastPrice !== null ? lastPrice.toFixed(2) : isLoading ? "…" : "—"}
        </span>
        <span className={`font-tabular text-[11px] tabular-nums ${chgClass}`}>
          {chgPct !== null
            ? `${chgPct > 0 ? "+" : ""}${chgPct.toFixed(2)}%`
            : ""}
        </span>
        <button
          type="button"
          title="Reset view (last 100 bars)"
          onClick={(e) => {
            e.stopPropagation();
            handleResetView();
          }}
          className="ml-1 rounded-sm p-0.5 text-muted-foreground/0 opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:text-muted-foreground group-hover:opacity-100"
        >
          <ResetIcon />
        </button>
        {onCreateAlert && (
          <button
            type="button"
            title="Create alert"
            onClick={(e) => {
              e.stopPropagation();
              onCreateAlert(symbol, lastPrice ?? undefined, timeframe);
            }}
            className="ml-0.5 rounded-sm p-0.5 text-muted-foreground/0 opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:text-muted-foreground group-hover:opacity-100"
          >
            <BellIcon />
          </button>
        )}
      </div>

      {/* Chart canvas */}
      <div
        ref={containerRef}
        className="absolute inset-0"
        style={{ paddingTop: HEADER_HEIGHT }}
      />
    </div>
  );
}

function BellIcon(): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width={12}
      height={12}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

function ResetIcon(): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width={12}
      height={12}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <polyline points="3 4 3 9 8 9" />
    </svg>
  );
}

function applyDefaultZoom(chart: IChartApi | null, barCount: number): void {
  if (!chart || barCount === 0) return;
  const to = barCount - 1;
  const from = Math.max(0, barCount - DEFAULT_VISIBLE_BARS);
  try {
    chart.timeScale().setVisibleLogicalRange({ from, to });
  } catch {}
}

function mergeBars(existing: CompactBar[], updates: ReadonlyArray<CompactBar>): CompactBar[] {
  if (updates.length === 0) return existing;
  if (existing.length === 0) return [...updates];
  const out = existing.slice();
  for (const u of updates) {
    const last = out[out.length - 1];
    if (!last) {
      out.push(u);
      continue;
    }
    const uSec = u[0] > 1e11 ? Math.floor(u[0] / 1000) : u[0];
    const lastSec = last[0] > 1e11 ? Math.floor(last[0] / 1000) : last[0];
    if (uSec === lastSec) {
      out[out.length - 1] = u;
    } else if (uSec > lastSec) {
      out.push(u);
    } else {
      const idx = out.findIndex((b) => {
        const bSec = b[0] > 1e11 ? Math.floor(b[0] / 1000) : b[0];
        return bSec === uSec;
      });
      if (idx !== -1) {
        out[idx] = u;
      } else {
        out.push(u);
      }
    }
  }
  return out;
}
