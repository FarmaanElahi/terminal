/**
 * Datafeed for TradingView Charting Library (Pine Studio).
 * Backed by the tv-realtime worker.
 */
import { TvRealtimeDatafeed } from "../../chart/tv-realtime-datafeed";

export const datafeed = new TvRealtimeDatafeed();
export default datafeed;
