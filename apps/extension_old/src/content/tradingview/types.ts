/**
 * Message shapes for the TradingView bridge.
 *
 * Three runtime worlds are involved:
 *
 *   - **Sidepanel + SW** — extension JS, talks chrome.runtime messages.
 *   - **Isolated content script** — runs on every tradingview.com page in
 *     the extension's isolated world; bridges chrome.runtime ↔ window.
 *   - **Main content script** — runs on the same page in MAIN world so it
 *     can touch `window.TradingViewApi`. Talks to the isolated script via
 *     `window.postMessage`.
 *
 * The `destination` discriminator on every message lets each layer cheaply
 * filter for traffic intended for it. Modeled on FarmaanElahi/terminal-
 * extension's `tv_main.ts` / `tv_content.ts` so the wiring matches the
 * project the user already shipped.
 */

/** Sidepanel/SW → MAIN world: change the chart's symbol. */
export interface ChangeSymbolEvent {
  type: "changeSymbol";
  payload: { symbol: string };
  destination: "page";
}

/** MAIN world → sidepanel/SW: user picked a different symbol on TV. */
export interface SymbolChangedEvent {
  type: "symbolChanged";
  payload: { symbol: string };
  /**
   * `side-panel` is the canonical sink — the SW broadcasts to all sidepanel
   * clients. `background` is included so the same event can target the SW
   * directly (e.g. if we later add SW-level symbol persistence). The
   * isolated bridge filters on either value.
   */
  destination: "side-panel" | "background";
}

/**
 * Isolated → MAIN world: render (or clear) the earnings note in the
 * top-right of TV's chart.
 *
 * An empty `text` means "clear" — sent when the symbol has no filed date,
 * when the user turns the setting off, or when the lookup fails. The MAIN
 * script always removes the previous note first, so this is a wholesale
 * replace and never accumulates shapes.
 */
export interface SetEarningsNoteEvent {
  type: "setEarningsNote";
  payload: { text: string };
  destination: "page";
}

/**
 * MAIN world → isolated content script: the chart's current symbol.
 *
 * Deliberately a separate event from `SymbolChangedEvent` with a
 * destination the isolated bridge does **not** forward. It fires on page
 * load as well as on every change, which `symbolChanged` must not do —
 * that one drives the sidepanel's selected symbol, and republishing it at
 * load would make every TradingView tab hijack the sidepanel on open.
 */
export interface SymbolSnapshotEvent {
  type: "symbolSnapshot";
  payload: { symbol: string };
  destination: "content";
}

export type TvBridgeEvent =
  | ChangeSymbolEvent
  | SymbolChangedEvent
  | SetEarningsNoteEvent
  | SymbolSnapshotEvent;

/**
 * Isolated content script → SW: what has this symbol filed?
 *
 * Sent over `chrome.runtime.sendMessage` rather than the sidepanel's Port
 * bus — content scripts have no Port, and this is a single request/response
 * with no streaming.
 */
export interface EarningsForSymbolRequest {
  type: "earnings-for-symbol";
  symbol: string;
}

/** SW → isolated content script. `date` is `null` when nothing is filed. */
export interface EarningsForSymbolResponse {
  date: string | null;
  error?: string;
}
