import { ChartWidget } from "../components/chart/ChartWidget.js";
import { MiniChartWidget } from "../components/widgets/mini-chart/mini-chart-widget.js";
import { ScreenerWidget } from "../components/widgets/screener/screener-widget.js";
import { DomWidget } from "../components/widgets/dom-widget.js";
import { AlertsWidget } from "../components/widgets/alerts/alerts-widget.js";
import { KitePositionsWidget } from "../components/widgets/kite/kite-positions-widget.js";
import { KiteHoldingsWidget } from "../components/widgets/kite/kite-holdings-widget.js";
import { KiteOrdersWidget } from "../components/widgets/kite/kite-orders-widget.js";
import { KiteTradingWidget } from "../components/widgets/kite/kite-trading-widget.js";
import { JournalExecutionsWidget } from "../components/widgets/journal/journal-executions-widget.js";
import { JournalTradesWidget } from "../components/widgets/journal/journal-trades-widget.js";
import { EarningsWidget } from "../components/widgets/earnings/earnings-widget.js";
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

  // Mini Charts widget — grid of lightweight-charts candlestick tiles
  registerWidget({
    type: "mini-charts",
    title: "Mini Charts",
    icon: "LayoutGrid",
    component: MiniChartWidget,
    defaultSettings: {
      symbols: ["NSE:NIFTY", "NSE:BANKNIFTY", "NSE:FINNIFTY", "NSE:RELIANCE"],
      resolution: "15",
      columns: 2,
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
    component: AlertsWidget,
    defaultSettings: {},
  });

  // Dedicated Alert Logs
  registerWidget({
    type: "alert-logs",
    title: "Alert Logs",
    icon: "History",
    component: AlertsWidget,
    defaultSettings: { defaultTab: "logs" },
  });

  // Earnings Calendar — exchange-filed board-meeting results dates
  registerWidget({
    type: "earnings_calendar",
    title: "Earnings Calendar",
    icon: "CalendarClock",
    component: EarningsWidget,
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


  // Trading Journal — Raw Executions Ledger
  registerWidget({
    type: "journal-executions",
    title: "Journal Executions",
    icon: "FileSpreadsheet",
    component: JournalExecutionsWidget,
    defaultSettings: {},
  });

  // Trading Journal — Trades & Analytics
  registerWidget({
    type: "journal-trades",
    title: "Journal Trades",
    icon: "BookOpen",
    component: JournalTradesWidget,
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
