/**
 * Domain types — trimmed ports of terminal-data/src/types/*.ts, adapted for
 * a local-only extension (no user_id, no server-side ids, all timestamps are
 * optional ISO strings).
 */

// ---------- Symbol + watchlists ----------

export interface Symbol {
  /** Canonical "EXCHANGE:TICKER" — matches the ws-proxy format. */
  readonly ticker: string;
  readonly name?: string;
  readonly market?: string;
  readonly exchange?: string;
  readonly type?: string;
  readonly currency?: string;
  readonly logoUrl?: string;
}

/**
 * - `simple` — user-defined static set of symbols.
 * - `color`  — symbols partitioned by colour (membership is mutually exclusive
 *              across colours of the same colour-list).
 * - `combo`  — union of other lists' membership.
 * - `system` — TradingView scanner query (e.g. "NSE Large Cap"). Membership is
 *              materialised by `POST /scan` at runtime and is NOT stored in
 *              prefs.json. The query body lives in `scanQuery`.
 */
export type ListType = "simple" | "color" | "combo" | "system";

/**
 * TradingView scanner query — mirrored from the proxy's `POST /scan` body.
 * Lives in `@terminal/shared` so prefs.json can roundtrip system-list
 * definitions cleanly.
 *
 * Useful columns (non-exhaustive — see TV's field reference):
 *   - `name`, `description`, `type`, `currency`
 *   - `close`, `volume`, `change`, `change_abs`, `market_cap_basic`
 *   - `sector`, `industry`
 *   - `indexes` — array of `{ name, proname }` for every TV index the stock
 *     is a member of. Useful for filtering NIFTY 50 / NIFTY 500 / S&P 500
 *     subsets without a per-index scan.
 *
 * Field reference:
 *   https://shner-elmo.github.io/TradingView-Screener/fields/stocks.html
 */
export interface ScanQuery {
  /** TV market scopes — e.g. "india", "america", "crypto". */
  markets?: string[];
  /** Optional exchange filter — e.g. "NSE", "BSE", "NASDAQ", "NYSE". */
  exchanges?: string[];
  /**
   * Explicit ticker filter — TradingView-native. Takes precedence over
   * `markets`/`exchanges` when present and lets us target an arbitrary
   * symbol set in a single `/scan` call.
   */
  symbols?: { tickers?: string[]; query?: { types?: string[] } };
  /** TV column field names (e.g. "name", "close", "market_cap_basic"). */
  columns?: string[];
  sort_by?: string;
  sort_order?: "asc" | "desc";
  range?: [number, number];
  filter?: Array<{ left: string; operation: string; right: string | number | boolean }>;
  lang?: string;
}

export interface List {
  readonly id: string;
  name: string;
  type: ListType;
  /** Empty (and ignored) for `system` lists — populated from the proxy. */
  symbols: string[];
  /** Only for color lists. */
  color?: string;
  /** Only for combo lists. */
  sourceListIds?: string[];
  /** Only for system lists — the TV scanner query that defines membership. */
  scanQuery?: ScanQuery;
  /**
   * For index-flavoured system lists (e.g. NIFTY 50): name of the index
   * to filter against TV's `indexes` field, plus the symbol-cache key
   * whose contents to filter. The screener resolves this against the
   * local FSA cache, populated by SyncDialog. Falls through to "empty +
   * needs sync" when the cache is missing.
   */
  indexFilter?: string;
  indexCacheKey?: string;
  createdAt?: string;
  updatedAt?: string;
}

// ---------- Screener ----------

export type ColumnType = "value" | "condition";

export interface ColumnDef {
  readonly id: string;
  name: string;
  type: ColumnType;
  formula?: string;
  timeframe?: string;
  /** Evaluate N bars in the past (0 = current bar). */
  barAgo?: number;
  /** Filter state. */
  filter?: "active" | "inactive" | "off";
  /** Display formatting. */
  format?: ColumnFormat;
  color?: string;
  width?: number;
}

export interface ColumnFormat {
  decimals?: number;
  prefix?: string;
  suffix?: string;
  numberFormat?: "india" | "us" | "plain";
  positiveColor?: string;
  negativeColor?: string;
}

export interface ColumnSet {
  readonly id: string;
  name: string;
  /**
   * Widget-internal column descriptors. The shape is owned by the consuming
   * widget (the screener defines its own `ScreenerColumn` discriminated
   * union). Validated at read time by the widget's resolver.
   */
  columns: unknown[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ConditionDef {
  readonly id: string;
  formula: string;
  trueWhen?: "now" | "x_bar_ago" | "within_last";
  trueWhenParam?: number;
  timeframe?: string;
}

export interface ConditionSet {
  readonly id: string;
  name: string;
  conditions: ConditionDef[];
  conditionalLogic: "and" | "or";
}

// ---------- Formulas (user-defined functions) ----------

export interface Formula {
  readonly id: string;
  name: string;
  body: string;
  defaults?: Record<string, number>;
  description?: string;
}

// ---------- Alerts ----------

export type AlertStatus = "active" | "paused" | "triggered" | "expired";
export type AlertFrequency = "once" | "once_per_minute" | "once_per_bar" | "end_of_day";
/**
 * Synthesised beep families. Each maps to a `playBeep(...)` recipe in
 * `lib/audio.ts` (Web Audio API). All synthesised — no audio files
 * shipped in the extension bundle.
 */
export type AlertSound = "none" | "beep" | "buzzer" | "digital" | "chime";

/**
 * Drawing-alert kinds. Each maps to a native TradingView shape the user
 * drew on the chart; the alert's geometry rides alongside in `condition`
 * and stays in sync with the shape via the chart bridge's
 * `notifyDrawingMoved` event.
 */
export type DrawingShape = "hline" | "trendline" | "rectangle";

export type DrawingTrigger =
  | "crosses_above"
  | "crosses_below"
  | "enters"
  | "exits"
  | "enters_or_exits";

export interface DrawingPoint {
  /** Unix seconds (TV bar timestamp space). */
  time: number;
  price: number;
}

/**
 * Geometry + trigger for a drawing alert. Discriminated by `shape`.
 *
 * Coordinates are stored in the chart's natural coord space — `price`
 * is the y-axis value, `time` is unix seconds. The runner compares the
 * last bar's close + timestamp directly against these.
 */
export type DrawingCondition =
  | {
      shape: "hline";
      trigger: "crosses_above" | "crosses_below";
      price: number;
    }
  | {
      shape: "trendline";
      trigger: "crosses_above" | "crosses_below";
      points: [DrawingPoint, DrawingPoint];
    }
  | {
      shape: "rectangle";
      trigger: "enters" | "exits" | "enters_or_exits";
      left: number;
      right: number;
      top: number;
      bottom: number;
    };

export interface Alert {
  readonly id: string;
  name: string;
  /**
   * Symbol the alert evaluates against. Required for `target === "symbol"`
   * (the default) and for drawing alerts. Undefined for `target === "list"`
   * alerts — the runner expands them to one evaluation per list member.
   */
  symbol?: string;
  /**
   * Discriminator for the alert's target scope.
   *
   *   - `"symbol"` (default when absent) — legacy single-symbol alert. The
   *     runner subscribes to bars for `symbol` and evaluates `formula`
   *     against them.
   *   - `"list"` — formula alert attached to a watchlist. The runner
   *     resolves `listId` into its current member symbols and runs one
   *     per-symbol evaluation. Adding / removing a symbol from the list
   *     re-subscribes the alert reactively. Allowed list types: simple,
   *     color, combo (system lists are excluded in v1).
   *
   * Always paired with `kind: "formula"` — drawing alerts stay symbol-scoped.
   */
  target?: "symbol" | "list";
  /** Watchlist id (required when `target === "list"`). */
  listId?: string;
  /**
   * Trigger formula in the screener DSL (e.g. `C > 1500`, `RSI(C,14) > 80`).
   * Required for formula alerts; optional for drawing alerts (which use
   * `condition` instead).
   */
  formula?: string;
  /** Timeframe to evaluate against. Default `1D`. */
  timeframe?: string;
  /**
   * Polymorphic discriminator. Absent (legacy alerts) and `"formula"`
   * both mean "evaluate `formula` against bars"; `"drawing"` evaluates
   * `condition` against the last bar's close + timestamp.
   */
  kind?: "formula" | "drawing";
  /** Drawing-mode trigger. Required when `kind === "drawing"`. */
  condition?: DrawingCondition;
  /**
   * TV shape id this alert is bound to (drawing alerts only). Used to
   * keep the alert geometry in sync with the on-chart drawing, and to
   * remove the shape from the chart when the alert is deleted.
   */
  drawingId?: string;
  /**
   * Widget instance id of the chart that owns the linked drawing. Lets
   * the chart filter alerts to its own drawings + propagate visual
   * styling (color, label) back to TV.
   */
  chartInstanceId?: string;
  /** Optional formula guards — alert fires only when ALL guards are truthy. */
  guardConditions?: string[];
  /** How often to re-arm after firing. Default `once`. */
  frequency?: AlertFrequency;
  status: AlertStatus;
  /** ISO date string. Alert auto-transitions to `expired` past this. */
  expiresAt?: string;
  createdAt?: string;
  updatedAt?: string;
  lastTriggeredAt?: string;
  /** Lifetime count — bumped each time the alert fires. */
  triggerCount?: number;
  /** Delivery channels — at least one must be enabled to fire externally. */
  channels?: AlertChannel[];
  /** Sound to play on fire. `none` = silent. */
  alertSound?: AlertSound;
}

export type AlertChannel = "in_app" | "sound" | "telegram";

export interface AlertLog {
  readonly id: string;
  alertId: string;
  symbol: string;
  value?: number;
  message?: string;
  timestamp: string;
  read?: boolean;
}

// ---------- Preferences (persisted as prefs.json) ----------

export interface Preferences {
  readonly version: 1;
  lists: List[];
  columnSets: ColumnSet[];
  conditionSets: ConditionSet[];
  formulas: Formula[];
  alerts: Alert[];
  layout?: unknown; // opaque — defined by the layout engine
  settings: Settings;
  /**
   * TradingView Charting Library save/load adapter contents — named
   * chart layouts, study templates, and drawing templates the user has
   * saved. The "current" chart state (auto-saved indicators + drawings
   * + pane layout, shared across every chart tab) lives separately on
   * `currentChartLayout`; this slice is the cross-instance "library"
   * of named saves the chart's Save / Load dialog manages.
   */
  chartStorage?: ChartStorage;
  /**
   * Single shared TradingView chart state — opaque blob from
   * `widget.save()` containing indicators, drawings, and pane layout.
   * All chart tabs read this on init (`saved_data`) and write to it on
   * `onAutoSaveNeeded`, so adding an indicator on one chart shows up
   * on every chart tab on next mount. Tabs themselves no longer store
   * chart state — they only carry symbol/interval/account.
   */
  currentChartLayout?: object | null;
}

// ---------- Chart Storage (TradingView save/load adapter) ----------

export interface ChartStorage {
  layouts: ChartStorageLayout[];
  studyTemplates: ChartStorageStudyTemplate[];
  drawingTemplates: ChartStorageDrawingTemplate[];
  /**
   * Color/style theme presets the user saved via the chart's Theme
   * dropdown. Optional in the schema for back-compat with older blobs.
   */
  chartTemplates?: ChartStorageChartTemplate[];
  /**
   * Line-tools-and-groups blobs — the modern TT path for drawing
   * persistence (independent of named chart layouts). The chart calls
   * `saveLineToolsAndGroups` whenever drawings change; we round-trip
   * the opaque state through here and hand it back on
   * `getAllLineToolsAndGroups`.
   *
   * Keyed by `(layoutId, chartId)` joined with `|`. `layoutId` is `""`
   * for unsaved layouts; the chart sends what it has. Storing per-key
   * lets the same workspace span multiple charts each with their own
   * drawings.
   */
  lineToolsAndGroups?: ChartStorageLineToolsEntry[];
}

export interface ChartStorageLayout {
  /** Stable id assigned on first save. TV sends it back on subsequent
   *  `saveChart` calls so we update in place. */
  id: string;
  name: string;
  symbol: string;
  resolution: string;
  /** Opaque JSON string from `widget.save()` — passed back verbatim. */
  content: string;
  /** Epoch ms of the most recent save. */
  modified: number;
}

export interface ChartStorageStudyTemplate {
  name: string;
  content: string;
}

export interface ChartStorageDrawingTemplate {
  toolName: string;
  name: string;
  content: string;
}

export interface ChartStorageChartTemplate {
  /** Theme preset name as shown in TT's Theme dropdown. */
  name: string;
  /** Opaque JSON string from `saveChartTemplate(name, theme)`. */
  content: string;
}

export interface ChartStorageLineToolsEntry {
  /** `<layoutId>|<chartId>` — empty layoutId for unsaved layouts. */
  key: string;
  /** Opaque state object TT passes through saveLineToolsAndGroups. */
  state: unknown;
}

export interface Settings {
  wsUrl: string;
  theme: "dark" | "light";
  alertsEnabled: boolean;
  alertDefaultChannels: AlertChannel[];
  /**
   * How often (ms) the screener re-applies sort order on live updates.
   * Currently unused — kept in the schema for back-compat with prefs
   * blobs written by older builds. Live re-sort is governed per-widget
   * via the `Live sort` toggle in the screener's status bar.
   */
  screenerSortRefreshMs: number;
  /**
   * Auto-refresh the IDB candle cache after market close. The SW
   * checks once an hour; when local time is past
   * `eodRefreshHourLocal` and the previous refresh was more than ~12 h
   * ago, it walks every cached `(symbol, timeframe)` key and pulls
   * fresh bars over the proxy's HTTP `/bars` endpoint. Default
   * enabled — keeps the dataset current without the user having to
   * trigger a manual sync.
   */
  enableEodRefresh: boolean;
  /**
   * Local hour-of-day after which the EOD refresh is allowed to run
   * (24 h, browser-local time). Default 16 — about 30 min after NSE
   * close in IST and well before US session for IST-based users.
   */
  eodRefreshHourLocal: number;
  /**
   * How often the screener polls `/scan` to refresh today's 1D OHLCV bar
   * for formula evaluation, in seconds. Lower values = fresher formulas
   * but more requests against the proxy. Default 10.
   *
   * Clamped to [5, 300] in the settings UI.
   */
  screenerSnapshotRefreshSeconds: number;
  /**
   * Lists the user has pinned to the screener toolbar's favourites
   * strip. Stored as an ordered array of list IDs (insertion order
   * controls display order). Empty by default — the user opts in via
   * the star button in the list-selection dialog.
   */
  favouriteListIds: string[];
  /** Default Kite account id for new widgets / quick-order. */
  kiteDefaultAccountId?: string;
  /** Fire a Chrome notification on terminal Kite order events. Default true. */
  kiteNotifyOnOrderUpdate?: boolean;
  /**
   * Poll interval (seconds) for Kite's `/orders` endpoint. Order events
   * are derived by diffing successive responses; lower = lower latency
   * to a status change, higher = lighter REST quota use. Clamped to
   * [1, 10] at runtime. Default 2.
   */
  kiteOrderPollSeconds?: number;
  /**
   * Sticky context for the order dialog — restored on next open so the
   * user doesn't have to re-pick the same variety / product / type
   * every time. Updated after a successful submission.
   */
  kiteLastOrderContext?: {
    variety?: "regular" | "amo" | "co";
    product?: "CNC" | "NRML" | "MIS";
    orderType?: "MARKET" | "LIMIT" | "SL" | "SL-M";
    validity?: "DAY" | "IOC";
    exchange?: string;
    /** GTT-mode equivalents. */
    gttType?: "single" | "two-leg";
    gttProduct?: "CNC" | "NRML" | "MIS";
  };
}
