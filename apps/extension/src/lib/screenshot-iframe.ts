/**
 * Hidden chart iframe used to capture screenshots for alert
 * Telegram messages.
 *
 * The iframe loads the same `/widget` route the user-facing chart
 * widget uses, sits off-screen, and exposes a single function:
 *
 *   `captureAlertScreenshot(symbol, resolution)` → `Blob | null`
 *
 * Implementation notes:
 *
 *  - Lazy. The iframe is created on the first call so users who never
 *    fire a Telegram-photo alert pay nothing.
 *  - Serialised. We only allow one capture in flight; concurrent
 *    requests queue. Changing symbols on the iframe mid-capture would
 *    corrupt the screenshot.
 *  - Realtime-free. The parent answers TV CL's `bars` stream with a
 *    no-op (returns a cancel function that never emits) because a
 *    static snapshot doesn't need live ticks. Historical bars come
 *    over the SW bus via `bus.getBars` / `bus.loadMoreBars`
 *    (TradingView) like the main chart.
 *  - Symbol-cache fallback. `resolveSymbol` reuses the same
 *    `ensureSymbolMeta` helper the chart widget uses, falling back to
 *    `minimalResolved` so any symbol TradingView serves resolves.
 */

import type {
  IframeMethods,
  IframeStreams,
  ParentMethods,
  ParentStreams,
  SandboxBar,
} from "../components/widgets/upstox-chart/chart-protocol.js";
import { MessageBridge } from "../components/widgets/upstox-chart/message-bridge.js";
import {
  ensureSymbolMeta,
  metaToResolved,
  minimalResolved,
} from "../components/widgets/upstox-chart/symbol-resolution.js";

import { getBusClient } from "./bus-client.js";
import { type Bar, DEFAULT_WS_URL, httpOriginFromWs } from "./protocol.js";

const WS_URL_STORAGE_KEY = "terminal:ws-url";
const IFRAME_WIDTH = 1200;
const IFRAME_HEIGHT = 675;
const CAPTURE_TIMEOUT_MS = 15_000;
const MOUNT_TIMEOUT_MS = 15_000;
const DEFAULT_BAR_COUNT = 300;

/**
 * Open chart sessions keyed by `"symbol|resolution"`, so a scrollback
 * `getBars` paginates the right session. Captures are serialised
 * (`captureChain`), so a single shared map is safe. Sessions are closed
 * after each capture completes (`closeCapturedCharts`) — the screenshot
 * iframe is long-lived, so leaving them open would leak SW chart hubs.
 */
const chartIds = new Map<string, string>();

/** Convert a TradingView `Bar` (seconds) into a `SandboxBar` (ms). */
function barToSandbox(b: Bar): SandboxBar {
  return {
    ts: b[0] * 1000,
    open: b[1],
    high: b[2],
    low: b[3],
    close: b[4],
    volume: b[5],
  };
}

/** Close + forget every open chart session. Called after a capture. */
function closeCapturedCharts(): void {
  const bus = getBusClient();
  for (const chartId of chartIds.values()) bus.closeChart(chartId);
  chartIds.clear();
}

type Bridge = MessageBridge<
  ParentMethods,
  IframeMethods,
  ParentStreams,
  IframeStreams
>;

interface ScreenshotInstance {
  iframe: HTMLIFrameElement;
  bridge: Bridge;
  /** Resolves when the iframe-side fires `ready` AND we've handshaked
   *  `init` for the first capture. We wait for this before issuing
   *  any `takeAlertScreenshot` RPC. */
  ready: Promise<void>;
}

let instancePromise: Promise<ScreenshotInstance> | null = null;
let captureChain: Promise<unknown> = Promise.resolve();

async function resolveWidgetUrl(): Promise<string> {
  const fallback = `${httpOriginFromWs(DEFAULT_WS_URL)}/widget`;
  try {
    const r = await chrome.storage.local.get(WS_URL_STORAGE_KEY);
    const wsUrl = r[WS_URL_STORAGE_KEY];
    const ws =
      typeof wsUrl === "string" && wsUrl !== "" ? wsUrl : DEFAULT_WS_URL;
    const origin = httpOriginFromWs(ws);
    return origin === "" ? fallback : `${origin}/widget`;
  } catch {
    return fallback;
  }
}

async function createInstance(seed: {
  symbol: string;
  resolution: string;
}): Promise<ScreenshotInstance> {
  const url = await resolveWidgetUrl();
  const iframe = document.createElement("iframe");
  iframe.title = "Alert screenshot";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;left:-99999px;top:-99999px;" +
    `width:${IFRAME_WIDTH}px;height:${IFRAME_HEIGHT}px;` +
    "border:0;pointer-events:none;";
  document.body.appendChild(iframe);

  const loaded = new Promise<void>((resolve) => {
    iframe.addEventListener("load", () => resolve(), { once: true });
  });
  iframe.src = url;
  await loaded;

  const win = iframe.contentWindow;
  if (win === null) {
    throw new Error("screenshot iframe contentWindow is null");
  }

  const bridge: Bridge = new MessageBridge(win);
  const bus = getBusClient();

  // ── Parent → iframe RPC + stream handlers ─────────────────────
  bridge.handle("resolveSymbol", async (symbol) => {
    const meta = await ensureSymbolMeta(symbol);
    return meta !== null ? metaToResolved(symbol, meta) : minimalResolved(symbol);
  });

  bridge.handle("searchSymbols", async () => {
    // The screenshot iframe never opens the symbol picker UI.
    return [];
  });

  bridge.handle("getBars", async (args) => {
    // Same TradingView chart-session mapping as the main chart widget:
    // firstRequest opens a session (remember its chartId), scrollback
    // paginates it. The screenshot only needs a screenful of recent
    // bars, but TV may still scroll back while computing the snapshot.
    const cacheKey = `${args.symbol}|${args.resolution}`;
    const count =
      args.countBack !== undefined && args.countBack > 0
        ? args.countBack
        : DEFAULT_BAR_COUNT;
    try {
      if (args.firstRequest) {
        const stale = chartIds.get(cacheKey);
        if (stale !== undefined) {
          bus.closeChart(stale);
          chartIds.delete(cacheKey);
        }
        const { chartId, bars } = await bus.getBars(
          args.symbol,
          args.resolution,
          count,
        );
        chartIds.set(cacheKey, chartId);
        return { bars: bars.map(barToSandbox), noData: bars.length === 0 };
      }
      const chartId = chartIds.get(cacheKey);
      if (chartId === undefined) return { bars: [], noData: true };
      const older = await bus.loadMoreBars(chartId, count);
      return { bars: older.map(barToSandbox), noData: older.length === 0 };
    } catch (err) {
      console.warn(`[screenshot-iframe] getBars failed for ${cacheKey}:`, err);
      return { bars: [], noData: true };
    }
  });

  // No-op for symbol / interval / saveState / context-menu / drawing
  // events — the screenshot iframe never user-interacts.
  bridge.handleFire("symbolChanged", () => {});
  bridge.handleFire("intervalChanged", () => {});
  bridge.handleFire("saveState", () => {});
  bridge.handleFire("openKiteTrade", () => {});
  bridge.handleFire("requestCreateFormulaAlert", () => {});
  bridge.handleFire("requestCreateDrawingAlert", () => {});
  bridge.handleFire("notifyDrawingMoved", () => {});
  bridge.handleFire("notifyDrawingRemoved", () => {});

  // No-op bars stream — the screenshot is static; we don't need
  // realtime ticks. Returning a cancel fn that never emits keeps TV
  // CL happy.
  bridge.handleStream("bars", () => () => {});

  // ── Init handshake ────────────────────────────────────────────
  const readyHandshake = new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      console.warn("[screenshot-iframe] mount timeout");
      resolve();
    }, MOUNT_TIMEOUT_MS);
    bridge.handleFire("ready", () => {
      clearTimeout(timeout);
      resolve();
    });
  });

  // Fire init immediately — the iframe is loaded by the time we
  // reach here (we awaited `load` above). The init handler in
  // bridge.txt is idempotent so receiving it twice is harmless.
  bridge.fire("init", {
    initialSymbol: seed.symbol,
    initialResolution: seed.resolution,
    theme: "dark",
    savedState: null,
    chartInstanceId: "alert-screenshot",
  });

  return { iframe, bridge, ready: readyHandshake };
}

async function ensureInstance(seed: {
  symbol: string;
  resolution: string;
}): Promise<ScreenshotInstance> {
  if (instancePromise !== null) {
    const inst = await instancePromise;
    return inst;
  }
  instancePromise = createInstance(seed).catch((err) => {
    instancePromise = null; // allow retry on next call
    throw err;
  });
  return instancePromise;
}

/**
 * Capture a chart screenshot for the given symbol + resolution. Returns
 * `null` on failure (timeout, iframe error, CL refused, …) so the
 * caller can gracefully fall back to text-only delivery.
 */
export async function captureAlertScreenshot(
  symbol: string,
  resolution: string,
): Promise<Blob | null> {
  // Serialise: at most one capture in flight. Changing symbols on
  // the iframe mid-capture would race the screenshot.
  let release: () => void = () => {};
  const wait = captureChain;
  captureChain = new Promise<void>((r) => {
    release = r;
  });
  try {
    await wait;
    const inst = await ensureInstance({ symbol, resolution });
    await inst.ready;
    const timeout = new Promise<null>((resolve) => {
      setTimeout(() => {
        console.warn(
          `[screenshot-iframe] capture timeout symbol=${symbol} res=${resolution}`,
        );
        resolve(null);
      }, CAPTURE_TIMEOUT_MS);
    });
    const captured = inst.bridge
      .call("takeAlertScreenshot", { symbol, resolution })
      .catch((err) => {
        console.warn("[screenshot-iframe] capture RPC threw:", err);
        return null;
      });
    const blob = await Promise.race([captured, timeout]);
    return blob ?? null;
  } catch (err) {
    console.warn("[screenshot-iframe] captureAlertScreenshot failed:", err);
    return null;
  } finally {
    // Close the chart sessions this capture opened so they don't leak
    // in the SW hub (the screenshot iframe itself stays mounted).
    closeCapturedCharts();
    release();
  }
}
