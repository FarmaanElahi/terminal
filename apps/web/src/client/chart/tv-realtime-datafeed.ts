/**
 * TvRealtimeDatafeed — Re-exports TerminalDatafeed for backwards compatibility.
 * Backed by ChartDO via TerminalDataProvider.
 */

export {
  TerminalDatafeed,
  TerminalDatafeed as TvRealtimeDatafeed,
  getSharedTerminalDatafeed,
  type LibrarySymbolInfo,
  type PeriodParams,
  type DatafeedBar,
  type HistoryCallback,
  type ErrorCallback,
} from "./terminal-datafeed.js";
