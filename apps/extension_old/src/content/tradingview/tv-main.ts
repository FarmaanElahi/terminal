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
  SetEarningsNoteEvent,
  SymbolChangedEvent,
  SymbolSnapshotEvent,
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
    /**
     * Anchored shapes are positioned in normalized pane coordinates
     * (0..1 from the top-left) rather than on the time/price axes, so
     * they stay put while the chart scrolls and zoom. That is what makes
     * a fixed top-right note possible.
     */
    createAnchoredShape: (
      point: { x: number; y: number },
      options: Record<string, unknown>,
    ) => unknown;
    removeEntity: (id: string) => void;
    /**
     * Fires `cb` once the chart's data is loaded, immediately if it already
     * is, and returns whether it was already ready. Verified present on
     * tradingview.com — `onChartReady` is *not*.
     */
    dataReady: (cb: () => void) => boolean;
    /** Fires after each data load, including on symbol change. */
    onDataLoaded: () => {
      subscribe: (id: string, cb: () => void) => void;
      unsubscribe: (cb: () => void) => void;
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
    publishSymbolSnapshot(symbol);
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

function publishSymbolSnapshot(symbol: string): void {
  const ev: SymbolSnapshotEvent = {
    type: "symbolSnapshot",
    payload: { symbol },
    destination: "content",
  };
  window.postMessage(ev, "*");
}

/**
 * Publish the symbol the chart is *already* showing.
 *
 * `onSymbolChanged` does not fire for the symbol present at load, so
 * without this the note would only appear after the user switched symbols
 * at least once.
 */
function publishInitialSymbol(): void {
  if (typeof TradingViewApi === "undefined") return;
  try {
    const symbol = TradingViewApi.getSymbolInterval().symbol;
    if (typeof symbol === "string" && symbol.length > 0) {
      publishSymbolSnapshot(symbol);
    }
  } catch (err) {
    console.warn("[terminal:tv-main] getSymbolInterval threw:", err);
  }
}

// ── Earnings note ─────────────────────────────────────────────────────
//
// Renders the string the isolated script hands us as anchored text in the
// top-right of the chart. Wholesale replace: the previous entity is always
// removed first, and an empty string just clears.

/** Entity id of the note currently on the chart, if any. */
let earningsNoteEntity: string | null = null;
/** Last text rendered, so a resize can re-place it without a round trip. */
let earningsNoteText = "";

/** TradingView's own down/red, so the note reads as native chart chrome. */
const NOTE_COLOR = "#F23645";
const NOTE_FONT_SIZE = 12;
/** Gap between the end of the text and the right edge of the plot area. */
const NOTE_MARGIN_PX = 10;
/** Fraction of pane height below the top — clears TV's own OHLC legend row. */
const NOTE_Y = 0.04;

/**
 * Normalized x that lands the *end* of `text` near the right edge.
 *
 * `anchored_text` has no alignment property — verified against the live
 * site, where `getProperties()` returns only color/fontsize/bold/italic/
 * wordWrap/background/border keys. Text therefore always runs rightward
 * from the anchor, so right-alignment has to be computed from the
 * rendered width. Anchored coordinates are normalized to the pane's
 * drawing surface, which excludes the price scale — hence measuring the
 * largest canvas rather than the window.
 */
function noteAnchorX(text: string): number {
  let paneW = window.innerWidth;
  try {
    const areas = Array.from(document.querySelectorAll("canvas"))
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 100 && r.height > 100)
      .sort((a, b) => b.width * b.height - a.width * a.height);
    if (areas.length > 0 && areas[0] !== undefined) paneW = areas[0].width;
  } catch {
    // Fall back to the window width — worst case the note sits left of ideal.
  }
  let textW = text.length * NOTE_FONT_SIZE * 0.55; // rough fallback
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx !== null) {
      ctx.font = `${String(NOTE_FONT_SIZE)}px ${getComputedStyle(document.body).fontFamily}`;
      textW = ctx.measureText(text).width;
    }
  } catch {
    // Keep the estimate.
  }
  return Math.min(0.99, Math.max(0.02, 1 - (textW + NOTE_MARGIN_PX) / paneW));
}

function setEarningsNote(ev: SetEarningsNoteEvent): void {
  earningsNoteText = ev.payload.text;
  drawEarningsNote();
}

/**
 * Draw once the chart's data is ready.
 *
 * Shapes created before the initial data load either throw or get wiped
 * when the load completes, which is why the note could vanish on a fresh
 * page even though the API call itself succeeded. `dataReady` fires
 * immediately when the chart is already loaded, so this costs nothing in
 * the common case.
 */
function drawEarningsNote(): void {
  if (typeof TradingViewApi === "undefined") return;
  let chart;
  try {
    chart = TradingViewApi.chart();
  } catch (err) {
    console.warn("[terminal:tv-main] setEarningsNote: chart() threw:", err);
    return;
  }
  try {
    // Ignore the boolean return and always go through the callback —
    // `drawNoteNow` is idempotent (it removes the previous entity first),
    // so an extra invocation is harmless and this handles both the
    // already-ready and not-yet-ready cases with one code path.
    chart.dataReady(() => {
      drawNoteNow();
    });
  } catch {
    // Older builds without `dataReady` — draw straight away.
    drawNoteNow();
  }
}

function drawNoteNow(): void {
  if (typeof TradingViewApi === "undefined") return;
  let chart;
  try {
    chart = TradingViewApi.chart();
  } catch (err) {
    console.warn("[terminal:tv-main] drawNoteNow: chart() threw:", err);
    return;
  }

  if (earningsNoteEntity !== null) {
    try {
      chart.removeEntity(earningsNoteEntity);
    } catch {
      // Already gone — TV clears shapes on some symbol/layout changes.
    }
    earningsNoteEntity = null;
  }

  const text = earningsNoteText;
  if (text === "") return;

  let result: unknown;
  try {
    result = chart.createAnchoredShape(
      { x: noteAnchorX(text), y: NOTE_Y },
      {
        shape: "anchored_text",
        text,
        lock: true,
        disableSelection: true,
        disableSave: true,
        disableUndo: true,
        overrides: {
          color: NOTE_COLOR,
          fontsize: NOTE_FONT_SIZE,
          bold: false,
          italic: false,
          wordWrap: false,
        },
      },
    );
  } catch (err) {
    console.warn("[terminal:tv-main] createAnchoredShape threw:", err);
    return;
  }

  // Mirrors the chart-widget bridge: CL returns either the EntityId or a
  // Promise of it depending on build.
  const store = (id: unknown): void => {
    if (typeof id === "string" && id !== "") earningsNoteEntity = id;
  };
  if (result !== null && typeof (result as { then?: unknown }).then === "function") {
    void (result as Promise<unknown>).then(store).catch((err: unknown) => {
      console.warn("[terminal:tv-main] createAnchoredShape rejected:", err);
    });
  } else {
    store(result);
  }
}

/**
 * Re-draw the note after each data load.
 *
 * A symbol change tears the chart's data down and rebuilds it, taking our
 * shape with it. The isolated script pushes fresh text on symbol change
 * too, but the two races: if its text arrives before the reload finishes,
 * the shape is created and then wiped. Re-drawing on `onDataLoaded` closes
 * that window.
 */
function subscribeToDataLoaded(): () => void {
  if (typeof TradingViewApi === "undefined") return () => undefined;
  let evt;
  try {
    evt = TradingViewApi.chart().onDataLoaded();
  } catch {
    return () => undefined;
  }
  const handler = (): void => {
    if (earningsNoteText !== "") drawNoteNow();
  };
  try {
    evt.subscribe("terminal:tv-main-earnings", handler);
  } catch {
    return () => undefined;
  }
  return () => {
    try {
      evt.unsubscribe(handler);
    } catch {
      // TV may have torn down already.
    }
  };
}

/**
 * Re-place the note when the pane resizes. The anchor x is derived from the
 * pane width, so without this the note drifts away from the right edge (or
 * off it) when the user opens a side panel or resizes the window.
 */
function subscribeToResize(): () => void {
  let timer: number | undefined;
  const onResize = (): void => {
    if (earningsNoteText === "") return;
    window.clearTimeout(timer);
    // Debounced — a drag-resize fires continuously, and each redraw is a
    // remove + create round trip through TV's shape store.
    timer = window.setTimeout(drawEarningsNote, 250);
  };
  window.addEventListener("resize", onResize);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("resize", onResize);
  };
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
    } else if (event.data.type === "setEarningsNote") {
      setEarningsNote(event.data);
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
  const unsubResize = subscribeToResize();
  const unsubDataLoaded = subscribeToDataLoaded();
  publishInitialSymbol();

  window.addEventListener("beforeunload", () => {
    unsubBridge();
    unsubPush();
    unsubResize();
    unsubDataLoaded();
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
