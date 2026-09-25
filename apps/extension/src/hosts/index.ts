export * from "./types.js";
export * from "./registry.js";
export * from "./tradingview.js";
export * from "./zerodha-kite.js";

import { ChartHostRegistry } from "./registry.js";
import { tradingViewHost } from "./tradingview.js";
import { zerodhaKiteHost } from "./zerodha-kite.js";

/**
 * Default global ChartHostRegistry instance pre-populated with standard hosts.
 */
export const defaultHostRegistry = new ChartHostRegistry();
defaultHostRegistry.register(tradingViewHost);
defaultHostRegistry.register(zerodhaKiteHost);
