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
 *    over the SW bus via `fetchUpstoxBars` like the main chart.
 *  - Symbol-cache fallback. `resolveSymbol` reuses the same
 *    `ensureSymbolMeta` helper the chart widget uses, so the
 *    screenshot iframe inherits the local NSE / BSE cache + scanner
 *    fallback for symbols missing from the cache.
 */

import type {
  IframeMethods,
  IframeStreams,
  ParentMethods,
  ParentStreams,
  ResolvedSymbolOrNull,
} from "../components/widgets/upstox-chart/chart-protocol.js";
import { MessageBridge } from "../components/widgets/upstox-chart/message-bridge.js";
import {
  ensureSymbolMeta,
  metaToResolved,
} from "../components/widgets/upstox-chart/symbol-resolution.js";

import { getBusClient } from "./bus-client.js";
import { DEFAULT_WS_URL, httpOriginFromWs } from "./protocol.js";
import { toUpstoxInstrumentKey } from "./upstox-instrument-key.js";

const WS_URL_STORAGE_KEY = "terminal:ws-url";
const IFRAME_WIDTH = 1200;
const IFRAME_HEIGHT = 675;
const CAPTURE_TIMEOUT_MS = 15_000;
const MOUNT_TIMEOUT_MS = 15_000;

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
    if (meta === null) return null as ResolvedSymbolOrNull;
    const key = toUpstoxInstrumentKey({
      symbol,
      type: meta.t ?? null,
      ticker: meta.n ?? null,
      isin: meta.isin ?? null,
    });
    if (key === null) return null as ResolvedSymbolOrNull;
    return metaToResolved(symbol, meta);
  });

  bridge.handle("searchSymbols", async () => {
    // The screenshot iframe never opens the symbol picker UI.
    return [];
  });

  bridge.handle("getBars", async (args) => {
    const meta = await ensureSymbolMeta(args.symbol);
    const key =
      meta !== null
        ? toUpstoxInstrumentKey({
            symbol: args.symbol,
            type: meta.t ?? null,
            ticker: meta.n ?? null,
            isin: meta.isin ?? null,
          })
        : null;
    if (key === null) return { bars: [], noData: true };
    const result = await bus.fetchUpstoxBars({
      instrumentKey: key,
      resolution: args.resolution,
      fromSec: args.fromSec,
      toSec: args.toSec,
    });
    const toMs =
      args.toSec !== undefined && Number.isFinite(args.toSec)
        ? args.toSec * 1000
        : Infinity;
    const bars = result.bars.filter((b) => b.ts <= toMs);
    return {
      bars: bars.map((b) => ({
        ts: b.ts,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      })),
      noData: bars.length === 0 || result.endOfData,
    };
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
    release();
  }
}
