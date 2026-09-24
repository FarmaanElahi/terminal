/**
 * Datafeed Provider for TradingView Charting Library
 *
 * Conforms to TradingView IBasicDataFeed interface.
 */
import { WsDatafeed } from "../apps/web/src/client/chart/ws-datafeed";

export const datafeed = new WsDatafeed();
export default datafeed;
