/**
 * Datafeed for TradingView Charting Library (Pine Studio).
 * Backed by ChartDO via TerminalDataProvider.
 */
import { TerminalDatafeed } from "../../chart/terminal-datafeed.js";
import { getSharedTerminalDataProvider } from "../../chart/terminal-provider.js";

export const datafeed = new TerminalDatafeed(getSharedTerminalDataProvider());
export default datafeed;
