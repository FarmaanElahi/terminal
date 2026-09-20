import { ChartWidget } from "../components/chart/ChartWidget.js";
import { WatchlistWidget } from "../components/widgets/watchlist-widget.js";
import { DomWidget } from "../components/widgets/dom-widget.js";
import { MiniChartWidget } from "../components/widgets/mini-chart/mini-chart-widget.js";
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

  // Watchlist widget
  registerWidget({
    type: "watchlist",
    title: "Watchlist",
    icon: "TableProperties",
    component: WatchlistWidget,
    defaultSettings: {},
  });

  // Technical Screener
  registerWidget({
    type: "screener",
    title: "Screener",
    icon: "TableProperties",
    component: placeholder(
      "Screener",
      "Multi-asset screener with custom technical filters.",
    ),
    defaultSettings: {},
  });

  // Depth of Market
  registerWidget({
    type: "dom",
    title: "DOM Ladder",
    icon: "BarChart3",
    component: DomWidget,
    defaultSettings: {},
  });

  // Mini Chart Grid
  registerWidget({
    type: "mini_chart",
    title: "Mini Charts",
    icon: "Grid2x2",
    component: MiniChartWidget,
    defaultSettings: {
      timeframe: "1D",
      gridColumns: 3,
    },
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
