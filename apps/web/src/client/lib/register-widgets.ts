import { ChartWidget } from "../components/chart/ChartWidget.js";
import { PineStudioWidget } from "../components/widgets/pine-studio-widget.js";
import { ScreenerWidget } from "../components/widgets/screener/screener-widget.js";
import { DomWidget } from "../components/widgets/dom-widget.js";
import { placeholder } from "../components/widgets/placeholder-widget.js";
import { KitePositionsWidget } from "../components/widgets/kite/kite-positions-widget.js";
import { KiteHoldingsWidget } from "../components/widgets/kite/kite-holdings-widget.js";
import { KiteOrdersWidget } from "../components/widgets/kite/kite-orders-widget.js";
import { KiteTradingWidget } from "../components/widgets/kite/kite-trading-widget.js";
import { FeedDebugWidget } from "../components/widgets/feed-debug/feed-debug-widget.js";
import { registerWidget } from "./widget-registry.js";

let registered = false;

export function registerAllWidgets(): void {
  if (registered) return;
  registered = true;

  // Primary TradingView Chart widget
  registerWidget({
    type: "chart",
    title: "Chart",
    icon: "CandlestickChart",
    component: ChartWidget,
    defaultSettings: {
      symbol: "NSE:NIFTY",
      interval: "15",
    },
  });

  // Pine Script Dynamic Indicator Engine Studio
  registerWidget({
    type: "pine-studio",
    title: "Pine Script Studio",
    icon: "FileCode",
    component: PineStudioWidget,
    defaultSettings: {
      symbol: "NSE:NIFTY",
      interval: "15",
    },
  });

  // Watchlist widget (powered by unified screener engine)
  registerWidget({
    type: "watchlist",
    title: "Watchlist",
    icon: "TableProperties",
    component: ScreenerWidget,
    defaultSettings: { listId: null, columnSetId: null },
  });

  // Technical Screener
  registerWidget({
    type: "screener",
    title: "Screener",
    icon: "TableProperties",
    component: ScreenerWidget,
    defaultSettings: { listId: null, columnSetId: null },
  });

  // Depth of Market
  registerWidget({
    type: "dom",
    title: "DOM Ladder",
    icon: "BarChart3",
    component: DomWidget,
    defaultSettings: {},
  });

  // Realtime Alerts
  registerWidget({
    type: "alerts",
    title: "Alerts",
    icon: "Bell",
    component: placeholder(
      "Alerts",
      "Real-time technical price, RSI, and crossover alerts.",
    ),
    defaultSettings: {},
  });

  // Unified Kite Position/Hold/Order widget
  registerWidget({
    type: "kite",
    title: "Kite Position/Hold/Order",
    icon: "Briefcase",
    component: KiteTradingWidget,
    defaultSettings: { accountId: null, activeTab: "positions" },
  });

  // Upstox Feed Diagnostics & Telemetry
  registerWidget({
    type: "feed-debug",
    title: "Feed Diagnostics",
    icon: "Bug",
    component: FeedDebugWidget,
    defaultSettings: {},
  });

  // Backwards-compatibility aliases for existing layouts
  registerWidget({
    type: "positions",
    title: "Kite Position/Hold/Order",
    icon: "Briefcase",
    component: KiteTradingWidget,
    defaultSettings: { accountId: null, activeTab: "positions" },
    hidden: true,
  });

  registerWidget({
    type: "holdings",
    title: "Kite Position/Hold/Order",
    icon: "Landmark",
    component: KiteTradingWidget,
    defaultSettings: { accountId: null, activeTab: "holdings" },
    hidden: true,
  });

  registerWidget({
    type: "orders",
    title: "Kite Position/Hold/Order",
    icon: "ListChecks",
    component: KiteTradingWidget,
    defaultSettings: { accountId: null, activeTab: "orders" },
    hidden: true,
  });
}
