/**
 * MiniChartWidget — a grid of candlestick chart tiles, one per symbol.
 *
 * Configured via widget settings:
 *   symbols   — space or newline separated list e.g. "NSE:NIFTY NSE:BANKNIFTY"
 *   resolution — bar interval e.g. "5", "15", "60", "1D"
 *   columns   — tiles per row (1–4)
 *
 * Each tile is an independent lightweight-charts candlestick chart backed by
 * the tv-realtime worker. Clicking a tile broadcasts the symbol to the channel.
 */
import type React from "react";
import { useMemo, useState } from "react";
import { Grid2x2, LayoutGrid } from "lucide-react";

import { useLayoutStore } from "../../../stores/layout-store.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import type { WidgetProps } from "../../../types/layout.js";
import { MiniChartTile } from "./mini-chart-tile.js";
import { DEFAULT_MA_CONFIGS, type MAConfig } from "./moving-averages.js";

const RESOLUTIONS = ["1", "3", "5", "15", "30", "60", "1D"] as const;
const COLUMN_OPTIONS = [1, 2, 3, 4] as const;
const TILE_HEIGHT = 180; // px per row

const DEFAULT_SYMBOLS = ["NSE:NIFTY", "NSE:BANKNIFTY", "NSE:FINNIFTY", "NSE:RELIANCE"];
const DEFAULT_RESOLUTION = "15";
const DEFAULT_COLUMNS = 2;

interface MiniChartSettings {
  symbols?: string | string[];
  resolution?: string;
  columns?: number;
  maConfigs?: MAConfig[];
}

function parseSymbols(raw: unknown): string[] {
  if (Array.isArray(raw)) return (raw as string[]).filter(Boolean);
  if (typeof raw === "string") {
    return raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return DEFAULT_SYMBOLS;
}

export function MiniChartWidget({
  instanceId,
  settings,
  onSettingsChange,
}: WidgetProps): React.ReactElement {
  const s = (settings ?? {}) as MiniChartSettings;
  const theme = useLayoutStore((st) => st.theme);
  const { setSelectedSymbol } = useWidgetChannel(instanceId);

  const symbols = useMemo(() => parseSymbols(s.symbols), [s.symbols]);
  const resolution = typeof s.resolution === "string" ? s.resolution : DEFAULT_RESOLUTION;
  const columns = typeof s.columns === "number" ? Math.min(4, Math.max(1, s.columns)) : DEFAULT_COLUMNS;
  const maConfigs: MAConfig[] = Array.isArray(s.maConfigs) ? s.maConfigs : [...DEFAULT_MA_CONFIGS];

  const [symbolInput, setSymbolInput] = useState(symbols.join(", "));

  const handleSymbolBlur = () => {
    const parsed = symbolInput
      .split(/[\s,]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (parsed.length > 0) {
      onSettingsChange({ symbols: parsed });
    }
  };

  const handleTileSelect = (symbol: string) => {
    setSelectedSymbol(symbol);
  };

  // Row count for the virtualised grid
  const rowCount = Math.ceil(symbols.length / columns);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* ── Toolbar ──────────────────────────────────────────────── */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-2 py-1.5">
        {/* Symbol input */}
        <input
          type="text"
          value={symbolInput}
          onChange={(e) => setSymbolInput(e.target.value)}
          onBlur={handleSymbolBlur}
          onKeyDown={(e) => { if (e.key === "Enter") handleSymbolBlur(); }}
          placeholder="NSE:NIFTY, NSE:BANKNIFTY …"
          className="h-7 flex-1 rounded-sm border border-border/50 bg-background/50 px-2 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
        />

        {/* Resolution picker */}
        <select
          value={resolution}
          onChange={(e) => onSettingsChange({ resolution: e.target.value })}
          className="h-7 rounded-sm border border-border/50 bg-background/50 px-1 text-[11px] text-foreground focus:outline-none"
        >
          {RESOLUTIONS.map((r) => (
            <option key={r} value={r}>
              {r === "1D" ? "1D" : `${r}m`}
            </option>
          ))}
        </select>

        {/* Columns picker */}
        <div className="flex items-center gap-1">
          <LayoutGrid className="h-3 w-3 text-muted-foreground" />
          <select
            value={String(columns)}
            onChange={(e) => onSettingsChange({ columns: Number(e.target.value) })}
            className="h-7 w-14 rounded-sm border border-border/50 bg-background/50 px-1 text-[11px] text-foreground focus:outline-none"
          >
            {COLUMN_OPTIONS.map((n) => (
              <option key={n} value={String(n)}>
                {n} col{n > 1 ? "s" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ── Chart grid ───────────────────────────────────────────── */}
      {symbols.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-[11px] text-muted-foreground">
          Enter symbols above to display charts
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-2 py-2">
          {Array.from({ length: rowCount }, (_, rowIdx) => {
            const start = rowIdx * columns;
            const rowSymbols = symbols.slice(start, start + columns);
            return (
              <div
                key={rowIdx}
                className="mb-2 grid gap-2"
                style={{
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  height: TILE_HEIGHT,
                }}
              >
                {rowSymbols.map((sym) => (
                  <MiniChartTile
                    key={sym}
                    symbol={sym}
                    resolution={resolution}
                    maConfigs={maConfigs}
                    theme={theme}
                    onSelect={handleTileSelect}
                  />
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
