/**
 * Isolated-world content script — injected on every tradingview.com page.
 *
 * Bridges `chrome.runtime` messages and `window.postMessage` events:
 *
 *   - **From SW → page**: any `chrome.runtime.sendMessage` whose
 *     `destination === "page"` is forwarded as a `window.postMessage` so
 *     the MAIN-world script can act on it (e.g. call
 *     `TradingViewApi.changeSymbol(...)`).
 *
 *   - **From page → SW**: any `window.postMessage` whose `destination` is
 *     "side-panel" or "background" is forwarded to the SW via
 *     `chrome.runtime.sendMessage`.
 *
 * No DOM access, no TV API access — that's the MAIN script's job. This
 * script only exists because content scripts in the isolated world can talk
 * to `chrome.runtime` but cannot see page-injected globals like
 * `window.TradingViewApi`, while MAIN-world scripts can see those globals
 * but cannot use `chrome.runtime` directly.
 */

import type { Preferences } from "@terminal/shared";

import { formatDayLabel, istToday, relativeDayLabel } from "../../lib/ist-date.js";

import type {
  EarningsForSymbolResponse,
  SetEarningsNoteEvent,
  TvBridgeEvent,
} from "./types.js";

// Idempotency guard. The manifest auto-injects this script on page load,
// but the SW *also* programmatically injects it (via
// `chrome.scripting.executeScript`) into pre-existing tabs that were open
// before the extension was reloaded — otherwise those tabs never receive
// a `chrome.tabs.sendMessage`. The guard ensures the listeners are wired
// at most once even when both injection paths fire.
declare global {
  interface Window {
    __terminalTvIsolatedLoaded?: boolean;
  }
}

// ── Earnings-note state ───────────────────────────────────────────────
//
// Declared above the guard block below, which calls `setupEarningsNote()`
// synchronously — `let` bindings are in their temporal dead zone until
// evaluated, so declaring these further down would throw on load.

/** Last symbol the MAIN world was told about, so a settings flip can redraw it. */
let lastSymbol: string | null = null;
/** Mirrors `Settings.tvEarningsOverlay`, kept live via storage.onChanged. */
let overlayEnabled = true;

if (!window.__terminalTvIsolatedLoaded) {
  window.__terminalTvIsolatedLoaded = true;

  console.log("[terminal:tv-isolated] loaded on", window.location.href);

  // SW → page bridge.
  chrome.runtime.onMessage.addListener((request: TvBridgeEvent) => {
    if (request === null || typeof request !== "object") return;
    if (request.destination === "page") {
      console.log("[terminal:tv-isolated] SW → page:", request);
      window.postMessage(request, "*");
    }
  });

  // Page → SW bridge.
  window.addEventListener("message", (ev: MessageEvent<TvBridgeEvent>) => {
    if (
      ev.source !== window ||
      ev.data === null ||
      typeof ev.data !== "object"
    ) {
      return;
    }
    // Consumed here, never forwarded — it exists only to drive the
    // earnings note and must not disturb the sidepanel's symbol.
    if (ev.data.destination === "content") {
      if (ev.data.type === "symbolSnapshot") {
        void refreshEarningsNote(ev.data.payload.symbol);
      }
      return;
    }
    if (
      ev.data.destination === "side-panel" ||
      ev.data.destination === "background"
    ) {
      void chrome.runtime.sendMessage(ev.data);
    }
  });

  setupEarningsNote();
}

// ── Earnings note ─────────────────────────────────────────────────────
//
// Looks up the current symbol's NSE-filed results date in the SW and hands
// the finished string to the MAIN world, which owns the actual TradingView
// drawing call. All the string building happens here so the MAIN script
// stays a thin renderer.

function setupEarningsNote(): void {
  void readOverlaySetting().then((enabled) => {
    overlayEnabled = enabled;
    if (enabled && lastSymbol !== null) void refreshEarningsNote(lastSymbol);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || changes["terminal:prefs"] === undefined) return;
    void readOverlaySetting().then((enabled) => {
      if (enabled === overlayEnabled) return;
      overlayEnabled = enabled;
      // Turning off clears immediately; turning on redraws for whatever
      // symbol the chart is currently showing.
      if (!enabled) postNote("");
      else if (lastSymbol !== null) void refreshEarningsNote(lastSymbol);
    });
  });
}

async function readOverlaySetting(): Promise<boolean> {
  try {
    const raw = await chrome.storage.local.get("terminal:prefs");
    const blob = raw["terminal:prefs"];
    if (typeof blob !== "string") return true;
    const prefs = JSON.parse(blob) as Preferences;
    return prefs.settings.tvEarningsOverlay ?? true;
  } catch {
    // Default on — a malformed prefs blob shouldn't silently disable a
    // feature the user opted into.
    return true;
  }
}

/**
 * Ask the SW for `symbol`'s filed date and push the resulting note.
 *
 * Retries because the first call after the service worker has been reaped
 * can reject before its listeners are attached, and because the SW may be
 * mid-restart. Without a retry a cold worker means no note at all until the
 * user happens to change symbol.
 */
async function refreshEarningsNote(symbol: string): Promise<void> {
  lastSymbol = symbol;
  if (!overlayEnabled) return;

  for (let attempt = 0; attempt < LOOKUP_ATTEMPTS; attempt++) {
    try {
      const res = (await chrome.runtime.sendMessage({
        type: "earnings-for-symbol",
        symbol,
      })) as EarningsForSymbolResponse | undefined;
      // The symbol raced ahead while we awaited — drop this stale reply.
      if (lastSymbol !== symbol) return;
      if (res === undefined) throw new Error("no response from service worker");
      postNote(res.date === null ? "" : buildNoteText(res.date));
      return;
    } catch (err) {
      if (lastSymbol !== symbol) return;
      if (attempt === LOOKUP_ATTEMPTS - 1) {
        console.warn("[terminal:tv-isolated] earnings lookup failed:", err);
        // Clear rather than leave the previous symbol's date on screen.
        postNote("");
        return;
      }
      await sleep(LOOKUP_RETRY_MS * (attempt + 1));
    }
  }
}

const LOOKUP_ATTEMPTS = 3;
const LOOKUP_RETRY_MS = 400;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** `"Earnings: Wed 12 Aug (in 3 days)"` — also "(today)" / "(tomorrow)". */
function buildNoteText(date: string): string {
  const day = formatDayLabel(date);
  const relative = relativeDayLabel(date, istToday());
  // Lowercased so the parenthetical reads the same whether it came back as
  // "Today", "Tomorrow", or "in 3 days".
  return relative === null
    ? `Earnings: ${day}`
    : `Earnings: ${day} (${relative.toLowerCase()})`;
}

function postNote(text: string): void {
  const ev: SetEarningsNoteEvent = {
    type: "setEarningsNote",
    payload: { text },
    destination: "page",
  };
  window.postMessage(ev, "*");
}
