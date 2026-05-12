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

  /** Round-trip fire from `createAlertLine`: the iframe finished
   *  drawing the locked dashed horizontal line for a formula alert
   *  and is reporting back its TV `drawingId` so the parent can
   *  stamp it onto the alert record. From that point on the alert
   *  acts like any other drawing-linked alert (right-click → Remove
   *  the line deletes the alert; deleting the alert from the
   *  widget removes the line). */
  notifyAlertLineCreated(args: { alertId: string; drawingId: string }): void;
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

  /** Push the latest desired-state for alert-linked drawings. The
   *  iframe walks the list and sets per-shape properties (colour,
   *  label) so the user can see which drawings have an alert and
   *  what state it's in. The parent re-sends the full list any
   *  time the prefs store's drawing-alerts subset changes. */
  applyAlertOverlays(args: { alerts: AlertOverlayInfo[] }): void;

  /** Remove a drawing from the chart (used when the user deletes
   *  an alert from the alerts widget — we fan the deletion back
   *  out to the linked shape). Safe to call with an unknown id. */
  removeDrawing(args: { drawingId: string }): void;

  /** Draw a locked dashed horizontal_line at `price` to visualise a
   *  formula alert created from the chart's right-click menu. The
   *  iframe creates the TV shape and fires `notifyAlertLineCreated`
   *  back so the parent can store the resulting `drawingId` on the
   *  alert record. */
  createAlertLine(args: {
    alertId: string;
    price: number;
    op: ">=" | "<=";
    color: string;
    label: string;
  }): void;
}

/**
 * One row of the alert-overlay state the parent pushes to the
 * iframe. The iframe applies these as TV shape properties so the
 * user can see which drawings carry an alert and what status it's
 * in. The full set is replayed on every change — the iframe
 * computes deltas vs. the last applied state.
 */
export interface AlertOverlayInfo {
  /** Stable alert id — included so the iframe can fire
   *  `notifyAlertLineCreated` with the correct alert when it has to
   *  re-create a missing shape on reload. */
  alertId: string;
  /** TV shape id from the alert record. May be stale (e.g. on chart
   *  reload, the auto-drawn lines aren't saved into `chartState`),
   *  in which case the iframe re-creates the shape when
   *  `recreateHline` is set. */
  drawingId: string;
  /** Used for the shape's stroke color. Status-driven by the parent:
   *  active → green, paused → muted, triggered → amber, expired →
   *  destructive. */
  color: string;
  /** Short human-readable summary appended to the shape's label —
   *  e.g. "↑ 1500.00" for an hline crossing-above alert. */
  label: string;
  status: "active" | "paused" | "triggered" | "expired";
  /** Auto-drawn line spec for chart-originated formula alerts. When
   *  the iframe finds no shape at `drawingId`, this tells it how to
   *  re-create one and fire `notifyAlertLineCreated` back so the
   *  parent updates the alert with the new id. Drawing alerts —
   *  whose shapes are user-drawn and live in `chartState` — leave
   *  this undefined. */
  recreateHline?: { price: number };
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

