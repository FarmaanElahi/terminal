/** Construction options and their documented defaults. */

import { isChartType } from "../core/chart-types.js";
import type { ChartFeed } from "../core/feed.js";
import type { MarketDataProvider } from "../core/provider.js";
import type { ChartType, Timeframe } from "../core/types.js";
import type { WorkspaceScriptResolver } from "./script-registry.js";
import { createDefaultStorage } from "./storage.js";
import type { AtlasStorage } from "./storage.js";
import type { WorkspaceLayout } from "./state.js";
import { isThemeName } from "./theme.js";
import type { ThemeName } from "./theme.js";
import type { WorkspaceCellSeed } from "./types.js";

export interface AtlasWorkspaceOptions {
  workspaceId?: string;
  storage?: AtlasStorage;
  /** true -> default key; string -> custom key. */
  persist?: boolean | string;
  theme?: ThemeName;
  header?: boolean;
  layout?: { rows: number; cols: number } | false;
  symbol?: string;
  timeframe?: Timeframe;
  chartType?: ChartType;
  providers?: Record<string, () => MarketDataProvider>;
  feed?: ChartFeed;
  cells?: readonly WorkspaceCellSeed[];
  autofocus?: boolean;
  /** Host-owned resolver for persisted custom script indicators. */
  scriptResolver?: WorkspaceScriptResolver;
}

/** Normalized construction options used by the workspace foundation. */
export interface ResolvedWorkspaceOptions {
  workspaceId: string | null;
  storage: AtlasStorage;
  persist: boolean;
  persistKey: string | null;
  theme: ThemeName;
  header: boolean;
  layout: WorkspaceLayout | false;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  providers: Record<string, () => MarketDataProvider>;
  feed: ChartFeed | undefined;
  cells: readonly WorkspaceCellSeed[];
  autofocus: boolean;
  scriptResolver: WorkspaceScriptResolver | undefined;
}

const DEFAULT_LAYOUT: WorkspaceLayout = { rows: 1, cols: 1 };
const DEFAULT_SYMBOL = "NVDA";
const DEFAULT_TIMEFRAME: Timeframe = "1D";

export function resolveWorkspaceOptions(
  options: AtlasWorkspaceOptions = {},
): ResolvedWorkspaceOptions {
  const theme = options.theme ?? "dark";
  if (!isThemeName(theme)) {
    throw new TypeError(
      `Unsupported workspace theme "${String(theme)}"; expected "dark" or "light".`,
    );
  }

  const layout = options.layout ?? DEFAULT_LAYOUT;
  if (layout !== false) validateLayout(layout);

  const chartType = options.chartType ?? "candle";
  if (!isChartType(chartType)) {
    throw new TypeError(`Unsupported workspace chart type "${String(chartType)}".`);
  }

  return {
    workspaceId: options.workspaceId ?? null,
    storage: options.storage ?? createDefaultStorage(),
    persist: options.persist !== false,
    persistKey: typeof options.persist === "string" ? options.persist : null,
    theme,
    header: options.header ?? true,
    layout: layout === false ? false : { rows: layout.rows, cols: layout.cols },
    symbol: options.symbol ?? DEFAULT_SYMBOL,
    timeframe: options.timeframe ?? DEFAULT_TIMEFRAME,
    chartType,
    providers: { ...(options.providers ?? {}) },
    feed: options.feed,
    cells: options.cells ? [...options.cells] : [],
    autofocus: options.autofocus ?? true,
    scriptResolver: options.scriptResolver,
  };
}

function validateLayout(layout: WorkspaceLayout): void {
  const { rows, cols } = layout;
  if (!isGridSize(rows) || !isGridSize(cols)) {
    throw new TypeError("Workspace layout rows and cols must be integers from 1 to 4.");
  }
}

function isGridSize(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 4;
}
