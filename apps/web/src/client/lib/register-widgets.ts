import { ChartWidget } from "../components/chart/ChartWidget.js";
import { ScreenerWidget } from "../components/widgets/screener/screener-widget.js";
import { DomWidget } from "../components/widgets/dom-widget.js";
import { placeholder } from "../components/widgets/placeholder-widget.js";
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

  // Orders Journal
  registerWidget({
    type: "orders",
    title: "Orders",
    icon: "ListChecks",
    component: placeholder(
      "Orders",
      "Trade order management and live execution status.",
    ),
    defaultSettings: {},
  });

  // Open Positions
  registerWidget({
    type: "positions",
    title: "Positions",
    icon: "Briefcase",
    component: placeholder(
      "Positions",
      "Open positions, mark-to-market P&L, and portfolio risk.",
    ),
    defaultSettings: {},
  });
}
