/**
 * Widget registry bootstrap — call `registerAllWidgets()` exactly once during
 * app boot (before the layout engine mounts) to populate the global widget
 * registry.
 *
 * Status:
 *   - `screener`        — full implementation (M4 ✓)
 *   - `mini_chart`      — full implementation, list-driven grid (M4 ✓)
 *   - `alerts`          — full implementation, direct TV streaming (M4 ✓)
 *   - `formula_editor`  — placeholder; Monaco-backed editor pending
 */

import { AlertsWidget } from "../components/widgets/alerts/alerts-widget.js";
import { EarningsWidget } from "../components/widgets/earnings/earnings-widget.js";
import { KiteHoldingsWidget } from "../components/widgets/kite/kite-holdings-widget.js";
import { KiteOrdersWidget } from "../components/widgets/kite/kite-orders-widget.js";
import { KitePositionsWidget } from "../components/widgets/kite/kite-positions-widget.js";
import { MiniChartWidget } from "../components/widgets/mini-chart/mini-chart-widget.js";
import { placeholder } from "../components/widgets/placeholder-widget.js";
import { ScreenerWidget } from "../components/widgets/screener/screener-widget.js";
import { UnifiedChartWidget } from "../components/widgets/unified-chart/unified-chart-widget.js";
import { UpstoxChartWidget } from "../components/widgets/upstox-chart/upstox-chart-widget.js";
import { UpstoxDomWidget } from "../components/widgets/upstox-dom/upstox-dom-widget.js";
import { registerWidget } from "./widget-registry.js";

let registered = false;

export function registerAllWidgets(): void {
  if (registered) return;
  registered = true;

  // The screener IS the watchlist. A "watchlist view" is just a screener with
  // a basic column set (price + change %); a "real screener" is the same
  // widget with formula columns and a condition set. Lists feeding the
  // screener can be user-defined (simple / color / combo) or system-defined
  // (e.g. "NSE stocks", "F&O") — see `ListType` in @terminal/shared.
  registerWidget({
    type: "screener",
    title: "Screener",
    icon: "TableProperties",
    component: ScreenerWidget,
    defaultSettings: { listId: null, columnSetId: null, conditionSetId: null },
  });

  registerWidget({
    type: "mini_chart",
    title: "Mini-Chart",
    icon: "LineChart",
    component: MiniChartWidget,
    defaultSettings: { timeframe: "1D", lookback: 500 },
  });

  // Full chart — TradingView Charting Library inside a sandboxed
  // iframe; bars stream from TradingView via the tv-realtime worker
  // (initial + scrollback + realtime forming bar). No Upstox / token.
  registerWidget({
    type: "upstox_chart",
    title: "Chart",
    icon: "CandlestickChart",
    component: UpstoxChartWidget,
    defaultSettings: {
      symbol: null,
      interval: "1D",
    },
  });

  // Unified Standalone Chart — hosted by terminal-market-data with
  // gapless pagination, multi-provider routing (Upstox + TV), and direct DO websockets.
  registerWidget({
    type: "unified_chart",
    title: "Unified Chart",
    icon: "CandlestickChart",
    component: UnifiedChartWidget,
    defaultSettings: {
      symbol: null,
      interval: "15",
    },
  });

  // Upstox depth-of-market — top-down bid/ask ladder driven by the
  // same `mode: "full"` WS feed that the chart uses for realtime
  // ticks. Channel-linked: follows the active symbol from the
  // screener / chart / Kite widgets on the same channel. Requires
  // a logged-in Upstox account (token).
  registerWidget({
    type: "upstox_dom",
    title: "DOM",
    icon: "BarChart3",
    component: UpstoxDomWidget,
    defaultSettings: { symbol: null },
  });

  registerWidget({
    type: "alerts",
    title: "Alerts",
    icon: "Bell",
    component: AlertsWidget,
    defaultSettings: {},
  });

  // Earnings calendar — results dates companies have filed with NSE, grouped
  // by day and sourced straight from nseindia.com by the SW (not the proxy).
  // Channel-linked: clicking a row publishes the symbol, and the banner
  // tracks whatever the channel currently has selected.
  registerWidget({
    type: "earnings_calendar",
    title: "Earnings Calendar",
    icon: "CalendarClock",
    component: EarningsWidget,
    defaultSettings: {},
  });

  registerWidget({
    type: "formula_editor",
    title: "Formula Editor",
    icon: "LayoutGrid",
    component: placeholder(
      "formula editor",
      "Monaco-backed editor for user-defined functions. Lazy-loaded. Milestone 4.",
    ),
    defaultSettings: {},
  });

  // ── Kite (Zerodha) ─────────────────────────────────────────────────
  registerWidget({
    type: "kite_positions",
    title: "Kite Positions",
    icon: "Briefcase",
    component: KitePositionsWidget,
    defaultSettings: { accountId: null },
  });
  registerWidget({
    type: "kite_holdings",
    title: "Kite Holdings",
    icon: "Wallet",
    component: KiteHoldingsWidget,
    defaultSettings: { accountId: null },
  });
  registerWidget({
    type: "kite_orders",
    title: "Kite Orders",
    icon: "ListChecks",
    component: KiteOrdersWidget,
    defaultSettings: { accountId: null, tab: "orders" },
  });
}
