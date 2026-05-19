import type { DrawingCondition, DrawingShape } from "@terminal/shared";

/**
 * Typed contract between the chart iframe (hosted by the tv-realtime
 * worker at /widget) and the sidepanel React widget that embeds it.
 *
 * The transport is a small RPC + event-stream layer over
 * `window.postMessage` — see `message-bridge.ts`. This file defines:
 *
 *   - The wire envelope (`Envelope`) — what flies over postMessage.
 *   - The typed method surfaces each side exposes (`ParentMethods`,
 *     `IframeMethods`) and the streams it serves (`ParentStreams`,
 *     `IframeStreams`). Both halves of the bridge are pinned to these
 *     interfaces, so adding a new capability is one entry per side
 *     instead of three new switch cases.
 *
 * To add a new capability (e.g. a Kite broker `placeOrder` call):
 *   1. Add `placeOrder(args: ...): Promise<...>` to `ParentMethods`.
 *   2. Parent side: `bridge.handle("placeOrder", impl)`.
 *   3. Iframe side: `bridge.call("placeOrder", args)`.
 * No new envelope type, no new dispatch switch.
 */

// ── Domain types ────────────────────────────────────────────────────

export interface SandboxBar {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ResolvedSymbol {
  symbol: string;
  ticker: string;
  name: string;
  description: string;
  type: string;
  exchange: string;
  pricescale: number;
  logoUrls?: string[];
}

/** `null` means the symbol can't be resolved (e.g. Upstox doesn't serve it). */
export type ResolvedSymbolOrNull = ResolvedSymbol | null;

export interface InitArgs {
  initialSymbol: string;
  initialResolution: string;
  theme: "dark" | "light";
  savedState: object | null;
  /** Widget instance id — the iframe stamps this into outbound
   *  `requestCreateDrawingAlert` events so the parent can scope alerts
   *  to the owning chart on restore + multi-chart layouts. */
  chartInstanceId: string;
}

export interface GetBarsArgs {
  symbol: string;
  resolution: string;
  fromSec: number;
  toSec: number;
  /** TV's preferred bar count before `toSec`. The library uses this
   *  (rather than `fromSec`) as the authoritative signal for how
   *  many bars it expects — honour it so narrow scrollback queries
   *  across weekends / holidays still return prior trading-day bars
   *  even when no bar exists within `[fromSec, toSec]`. */
  countBack?: number;
  firstRequest: boolean;
}

export interface BarsResult {
  bars: SandboxBar[];
  noData: boolean;
}

export interface SubscribeBarsArgs {
  symbol: string;
  resolution: string;
}

// ── TV save_load_adapter DTOs ──────────────────────────────────────
//
// Mirror the shapes TradingView's IExternalSaveLoadAdapter passes to /
// from each method, restated locally so the bridge doesn't pull the
// CL types. Field names match TV's contract verbatim.

export interface ChartMetaInfo {
  id: string | number;
  name: string;
  symbol: string;
  resolution: string;
  /** Epoch seconds (TV convention) of the most recent save. */
  timestamp: number;
}

export interface ChartData extends ChartMetaInfo {
  /** Opaque JSON from `widget.save()` — round-tripped on load. */
  content: string;
}

export interface StudyTemplateMetaInfo {
  name: string;
}

// ── Method surfaces ────────────────────────────────────────────────

/**
 * Methods + fire-and-forget events the parent (sidepanel) exposes to
 * the iframe. The iframe calls these on resolveSymbol / getBars /
 * symbolChanged / etc.
 */
export interface ParentMethods {
  // RPC — iframe awaits a response
  resolveSymbol(symbol: string): Promise<ResolvedSymbolOrNull>;
  getBars(args: GetBarsArgs): Promise<BarsResult>;
  /** Symbol picker search — filters the local NSE + BSE symbols
   *  cache by ticker/description. Returns at most ~30 hits. */
  searchSymbols(args: {
    query: string;
    exchange: string;
    type: string;
  }): Promise<SearchHit[]>;
  // Fire-and-forget — iframe notifies, no response
  symbolChanged(symbol: string): void;
  intervalChanged(interval: string): void;
  saveState(state: object): void;
  ready(): void;

  // ── Right-click trade ────────────────────────────────────────
  // Iframe-side fire (no response). Triggered when the user picks
  // the "Trade NSE:XYZ" entry CL injects via `tv.onContextMenu`.
  // Parent opens the existing `kite-order-dialog.tsx` prefilled.
  openKiteTrade(args: { symbol: string; price: number | null }): void;

  // ── Alerts integration (iframe → parent) ────────────────────
  // The chart's right-click menu and drawing-events plumbing fire
  // these to drive the alerts subsystem. All are fire-and-forget;
  // the parent routes them into the prefs store + the global
  // alerts-dialog store.

  /** Right-click on empty chart → "Alert above/below @ price". The
   *  parent pops the alerts dialog pre-filled in formula mode
   *  (`C >= price` for `>=`, `C <= price` for `<=`). */
  requestCreateFormulaAlert(args: {
    symbol: string;
    price: number;
    op: ">=" | "<=";
    timeframe: string;
  }): void;

  /** Right-click on a supported TV drawing → "Add alert on this
   *  drawing". The parent pops the alerts dialog in drawing mode
   *  pre-filled with the geometry the iframe extracted. */
  requestCreateDrawingAlert(args: {
    symbol: string;
    timeframe: string;
    drawingId: string;
    drawingType: DrawingShape;
    geometry: DrawingCondition;
    chartInstanceId: string;
  }): void;

  /** A linked drawing was moved / resized / its properties changed.
   *  The parent updates the alert's `condition` in prefs so the
   *  runner re-arms against the new geometry on the next reconcile. */
  notifyDrawingMoved(args: {
    drawingId: string;
    geometry: DrawingCondition;
  }): void;

  /** A linked drawing was removed from the chart. The parent
   *  deletes any alerts bound to this `drawingId`. */
  notifyDrawingRemoved(args: { drawingId: string }): void;

  // ── TV save_load_adapter (parent backs prefs.chartStorage) ────────
  // All methods round-trip opaque content strings — TV serializes
  // whatever it wants, we hand it back verbatim. The iframe builds a
  // thin adapter object that proxies each method through one of these
  // RPCs; the parent dispatches to the prefs-store chartStorage*
  // mutations.

  getAllCharts(): Promise<ChartMetaInfo[]>;
  saveChart(args: { chartData: ChartData }): Promise<string | number>;
  removeChart(args: { id: string | number }): Promise<void>;
  getChartContent(args: { chartId: string | number }): Promise<string>;

  getAllStudyTemplates(): Promise<StudyTemplateMetaInfo[]>;
  saveStudyTemplate(args: { name: string; content: string }): Promise<void>;
  removeStudyTemplate(args: { name: string }): Promise<void>;
  getStudyTemplateContent(args: { name: string }): Promise<string>;

  getAllChartTemplates(): Promise<string[]>;
  saveChartTemplate(args: { name: string; content: string }): Promise<void>;
  removeChartTemplate(args: { name: string }): Promise<void>;
  getChartTemplateContent(args: { name: string }): Promise<string>;

  getDrawingTemplates(args: { toolName: string }): Promise<string[]>;
  saveDrawingTemplate(args: {
    toolName: string;
    templateName: string;
    content: string;
  }): Promise<void>;
  removeDrawingTemplate(args: {
    toolName: string;
    templateName: string;
  }): Promise<void>;
  loadDrawingTemplate(args: {
    toolName: string;
    templateName: string;
  }): Promise<string>;

  loadLineToolsAndGroups(args: {
    layoutId: string | null;
    chartId: string | number;
  }): Promise<unknown>;
  saveLineToolsAndGroups(args: {
    layoutId: string | null;
    chartId: string | number;
    state: unknown;
  }): Promise<void>;
}

/** TV `searchSymbols` result row. */
export interface SearchHit {
  /** Short ticker — e.g. "RELIANCE". TV displays this as the row's
   *  primary label. */
  symbol: string;
  /** "EXCHANGE:TICKER" — what tv.activeChart().setSymbol receives. */
  full_name: string;
  /** Long company name / index description. */
  description: string;
  /** "NSE" / "BSE". */
  exchange: string;
  /** Same as `full_name` — TV sometimes uses one over the other. */
  ticker: string;
  /** "stock" / "index" / "fund" / etc. */
  type: string;
  /** TradingView logo slug, optional — used for the row icon. */
  logo_urls?: string[];
}

/**
 * Methods + fire-and-forget events the iframe exposes to the parent.
 * The parent calls these on init / setSymbol / setTheme / etc.
 */
export interface IframeMethods {
  init(args: InitArgs): void;
  setSymbol(symbol: string): void;
  setTheme(theme: "dark" | "light"): void;

  // ── Alerts integration (parent → iframe) ─────────────────────

  /**
   * Wholesale-replace the set of auto-drawn dashed alert lines on
   * the chart. The iframe wholesale-removes all previously drawn
   * lines on each call, then creates fresh ones from `lines`.
   * Identical pattern to the working terminal-data chart-widget —
   * no drawingId round-trip back to prefs; the iframe keeps its
   * own `Map<alertId, entityId>` and `createShape`'s Promise
   * resolves into that map.
   */
  setAlertLines(args: {
    lines: Array<{
      alertId: string;
      price: number;
      color: string;
      label: string;
    }>;
  }): void;

  /**
   * Switch to `(symbol, resolution)` if not already current, await
   * the chart's `onDataLoaded` event, then call
   * `widget.takeClientScreenshot()` and return the canvas as a
   * PNG Blob. Resolves to `null` on timeout / failure. Used by the
   * Telegram alert path to embed a chart image in the message;
   * the dedicated screenshot iframe in the parent never has a
   * chart visible to the user.
   */
  takeAlertScreenshot(args: {
    symbol: string;
    resolution: string;
  }): Promise<Blob | null>;
}

/**
 * Visual descriptor for a single auto-drawn alert line. The parent
 * builds an array of these and pushes via `setAlertLines`; the
 * iframe owns the lifecycle keyed by `alertId`.
 */
export interface AlertLine {
  alertId: string;
  price: number;
  /** Stroke + label color. Status / direction-driven. */
  color: string;
  label: string;
}

/**
 * Streams the parent serves — long-lived subscriptions the iframe can
 * open and receive events on until it cancels.
 */
export interface ParentStreams {
  /** Live tick stream for a `(symbol, resolution)` pair. */
  bars: { args: SubscribeBarsArgs; event: SandboxBar };
}

export interface IframeStreams {
  // (none today — reserved for future iframe → parent streams)
}

// ── Wire envelope ──────────────────────────────────────────────────

/**
 * Every postMessage frame matches one of these. Single-letter keys keep
 * the wire small; the discriminant is `k` (kind).
 *
 *   - `rpc-call` / `rpc-ok` / `rpc-err` — request/response RPC.
 *   - `fire`                            — one-way notification.
 *   - `stream-open` / `stream-event` / `stream-close` — long-lived
 *     subscriptions. Stream IDs are scoped to the side that opened
 *     them; either side may close.
 */
export type Envelope =
  | { k: "rpc-call"; id: string; m: string; a: unknown }
  | { k: "rpc-ok"; id: string; v: unknown }
  | { k: "rpc-err"; id: string; e: string }
  | { k: "fire"; m: string; a: unknown }
  | { k: "stream-open"; id: string; m: string; a: unknown }
  | { k: "stream-event"; id: string; v: unknown }
  | { k: "stream-close"; id: string };

// (Phase A/B Kite broker DTOs removed — chart now uses a single
// right-click trade fire-event; the dialog prefill shape is local
// to upstox-chart-widget.tsx.)

