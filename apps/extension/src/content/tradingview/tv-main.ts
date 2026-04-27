/**
 * MAIN-world content script — runs on every tradingview.com page with full
 * access to the page's globals (including `window.TradingViewApi`).
 *
 * Two responsibilities:
 *
 *   1. **Apply incoming symbol changes**: listen for `window.postMessage`
 *      events with `destination: "page"` and `type: "changeSymbol"` (sent
 *      by `tv-isolated.ts`) and call
 *      `TradingViewApi.changeSymbol(symbol, currentInterval)`.
 *
 *   2. **Publish outgoing symbol changes**: subscribe to TV's own
 *      `chart().onSymbolChanged()` and post a `window.postMessage` event
 *      with `destination: "side-panel"` whenever the user changes the
 *      symbol on TV (e.g. by clicking a watchlist row in TV's UI). The
 *      isolated script forwards that to the SW, which forwards it to the
 *      sidepanel.
 *
 * Modeled on FarmaanElahi/terminal-extension's `tv_main.ts` — the
 * 2-second startup delay is intentional: TradingView injects its globals
 * asynchronously and `TradingViewApi` is otherwise undefined when the
 * content script runs at `document_idle`.
 */

import type {
  ChangeSymbolEvent,
  SymbolChangedEvent,
  TvBridgeEvent,
} from "./types.js";

// Re-declared here so the MAIN script doesn't need to import the full
// terminal-data charting library typings — only the surface we use.
interface ResolvedSymbolMin {
  pro_name?: string;
  base_name?: string[];
}
interface TradingViewApiMin {
  getSymbolInterval: () => { symbol: string; interval: string };
  changeSymbol: (symbol: string, interval: string) => void;
  chart: () => {
    onSymbolChanged: () => {
      subscribe: (id: string, cb: (r: ResolvedSymbolMin) => void) => void;
      unsubscribe: (cb: (r: ResolvedSymbolMin) => void) => void;
    };
  };
}

declare const TradingViewApi: TradingViewApiMin;

function pushSymbolChangedEvent(): () => void {
  // TV's chart API isn't around immediately on document_idle — guard.
  if (typeof TradingViewApi === "undefined") return () => undefined;

  const onChanged = TradingViewApi.chart().onSymbolChanged();
  const handler = (r: ResolvedSymbolMin): void => {
    // Skip multi-symbol "+" expressions (e.g. NASDAQ:AAPL+NASDAQ:MSFT) —
    // those represent compound charts, not a single ticker.
    if (typeof r.pro_name === "string" && r.pro_name.includes("+")) return;
    const symbol = r.base_name?.[0];
    if (typeof symbol !== "string" || symbol.length === 0) return;
    const ev: SymbolChangedEvent = {
      type: "symbolChanged",
      payload: { symbol },
      destination: "side-panel",
    };
    window.postMessage(ev, "*");
  };
  onChanged.subscribe("terminal:tv-main", handler);
  return () => {
    try {
      onChanged.unsubscribe(handler);
    } catch {
      // ignore — TV may have torn down by the time we unmount
    }
  };
}

function changeSymbol(ev: ChangeSymbolEvent): void {
  if (typeof TradingViewApi === "undefined") {
    console.warn(
      "[terminal:tv-main] TradingViewApi not available — chart not yet loaded?",
    );
    return;
  }
  try {
    const interval = TradingViewApi.getSymbolInterval().interval;
    console.log(
      `[terminal:tv-main] changeSymbol("${ev.payload.symbol}", "${interval}")`,
    );
    TradingViewApi.changeSymbol(ev.payload.symbol, interval);
  } catch (err) {
    console.warn("[terminal:tv-main] changeSymbol failed:", err);
  }
}

function subscribeToBridge(): () => void {
  const cb = (event: MessageEvent<TvBridgeEvent>): void => {
    if (
      event.source !== window ||
      event.data === null ||
      typeof event.data !== "object" ||
      event.data.destination !== "page"
    ) {
      return;
    }
    if (event.data.type === "changeSymbol") {
      changeSymbol(event.data);
    }
  };
  window.addEventListener("message", cb);
  return () => window.removeEventListener("message", cb);
}

function main(): void {
  console.log(
    `[terminal:tv-main] starting; TradingViewApi typeof = ${typeof TradingViewApi}`,
  );
  const unsubBridge = subscribeToBridge();
  const unsubPush = pushSymbolChangedEvent();

  window.addEventListener("beforeunload", () => {
    unsubBridge();
    unsubPush();
  });
}

// Idempotency guard — the SW may executeScript this file again on existing
// tabs (post-extension-reload bootstrap); the manifest auto-injects on
// fresh loads. Either way, only run `main` once per tab.
declare global {
  interface Window {
    __terminalTvMainLoaded?: boolean;
  }
}
if (!window.__terminalTvMainLoaded) {
  window.__terminalTvMainLoaded = true;
  // 2-second delay matches the reference repo — gives TradingView's chart
  // host time to attach `window.TradingViewApi` before we subscribe.
  setTimeout(main, 2000);
}
