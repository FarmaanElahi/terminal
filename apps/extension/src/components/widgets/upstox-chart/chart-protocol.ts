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

