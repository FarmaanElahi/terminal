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

export type TvBridgeEvent = ChangeSymbolEvent | SymbolChangedEvent;
