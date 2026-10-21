import { ScreenerWidget } from "../components/widgets/screener/screener-widget.js";
import { DomWidget } from "../components/widgets/dom-widget.js";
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

  // Charts are disabled for now (Phase 0). Chart and mini-chart widgets are
  // intentionally not registered, so persisted layouts render a placeholder.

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

  // Alerts are disabled for now (Phase 0). The AlertsDO binding is removed and
  // the transports are not started, so no alert socket can open.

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
