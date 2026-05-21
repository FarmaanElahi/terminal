/**
 * Background service worker boot sequence.
 *
 * Order of initialisation:
 *   1. Resolve WS URL from chrome.storage.local (default = prod proxy).
 *   2. Construct WsClient, QuoteHub, ChartHub, BarStreamHub.
 *   3. Wire WsClient → hubs (onMessage dispatch).
 *   4. Wire hubs → Bus (quotes / chart results / bar streams fan out to clients).
 *   5. Open the sidepanel on action click.
 *
 * The WS URL is persisted in chrome.storage.local (not FSA) because the SW
 * needs it before the sidepanel's FSA-backed prefs.json is available.
 */

import type { Preferences } from "@terminal/shared";

import { DEFAULT_WS_URL, type WsStatus } from "../lib/protocol.js";
import { listAccounts } from "../lib/kite-credentials.js";
import { BarStreamHub } from "./bar-stream-hub.js";
import { Bus } from "./bus.js";
import { ChartHub } from "./chart-hub.js";
import { setupEodRefresh } from "./eod-refresh.js";
import { KiteHub } from "./kite-hub.js";
import { KiteRestClient } from "./kite-rest-client.js";
import { QuoteHub } from "./quote-hub.js";
import { UpstoxBarsHub } from "./upstox/upstox-bars-hub.js";
import { WsClient, type ProxyClientMsg, type ProxyServerMsg } from "./ws-client.js";

interface KiteSwSettings {
  notifyOnOrderUpdate: boolean;
  pollSeconds: number;
}

const PREFS_KEY = "terminal:prefs";

async function readKiteSwSettings(): Promise<KiteSwSettings> {
  try {
    const raw = await chrome.storage.local.get(PREFS_KEY);
    const blob = raw[PREFS_KEY];
    if (typeof blob !== "string") return { notifyOnOrderUpdate: true, pollSeconds: 2 };
    const prefs = JSON.parse(blob) as Preferences;
    return {
      notifyOnOrderUpdate: prefs.settings.kiteNotifyOnOrderUpdate !== false,
      pollSeconds:
        typeof prefs.settings.kiteOrderPollSeconds === "number" &&
        prefs.settings.kiteOrderPollSeconds >= 1
          ? prefs.settings.kiteOrderPollSeconds
          : 2,
    };
  } catch {
    return { notifyOnOrderUpdate: true, pollSeconds: 2 };
  }
}

const WS_URL_STORAGE_KEY = "terminal:ws-url";

async function getWsUrl(): Promise<string> {
  try {
    const result = await chrome.storage.local.get(WS_URL_STORAGE_KEY);
    const v = result[WS_URL_STORAGE_KEY];
    return typeof v === "string" && v.length > 0 ? v : DEFAULT_WS_URL;
  } catch {
    return DEFAULT_WS_URL;
  }
}

async function persistWsUrl(url: string): Promise<void> {
  try {
    await chrome.storage.local.set({ [WS_URL_STORAGE_KEY]: url });
  } catch (err) {
    console.warn("[terminal] failed to persist ws url:", err);
  }
}

async function boot(): Promise<void> {
  const wsUrl = await getWsUrl();
  let currentStatus: WsStatus = "disconnected";

  // Declared up-front so hub sender closures can reference `ws` after it's
  // assigned below. Hubs only call `.send()`, so a thin closure is enough.
  let ws: WsClient;
  const send = (msg: ProxyClientMsg): void => {
    ws.send(msg);
  };

  const quoteHub = new QuoteHub(send, (clientId, symbol, data) => {
    bus.sendTo(clientId, { t: "quote", symbol, data });
  });

  const chartHub = new ChartHub(send, (clientId, reqId, result) => {
    bus.sendTo(clientId, {
      t: "bars-result",
      reqId,
      ...(result.chartId !== undefined ? { chartId: result.chartId } : {}),
      ...(result.bars !== undefined ? { bars: result.bars } : {}),
      ...(result.error !== undefined ? { error: result.error } : {}),
    });
  });

  // BarStreamHub uses `bars-result` to deliver initial bars (same envelope
  // chartHub uses) and `bars-update` for streaming updates.
  const barStreamHub = new BarStreamHub(
    send,
    {
      onUpdate: (clientId, update) => {
        bus.sendTo(clientId, {
          t: "bars-update",
          symbol: update.symbol,
          resolution: update.resolution,
          bars: update.bars,
        });
      },
    },
    (clientId, reqId, result) => {
      bus.sendTo(clientId, {
        t: "bars-result",
        reqId,
        ...(result.chartId !== undefined ? { chartId: result.chartId } : {}),
        ...(result.bars !== undefined ? { bars: result.bars } : {}),
        ...(result.error !== undefined ? { error: result.error } : {}),
      });
    },
  );

  ws = new WsClient({
    url: wsUrl,
    onOpen: () => {
      console.log("[terminal] WS open — rehydrating subscriptions");
      quoteHub.rehydrate();
      // Bar streams will need re-subscribing too once the proxy supports
      // resuming sessions; for now, on reconnect, all chart sessions die
      // upstream and clients will retry on next render.
    },
    onStatus: (status) => {
      currentStatus = status;
      bus.broadcast({ t: "ws-status", status });
    },
    onMessage: (msg) => dispatchProxy(msg, quoteHub, chartHub, barStreamHub),
  });

  // ── Kite ──
  // Snapshot the SW-side Kite settings (notification toggle + poll
  // interval) from chrome.storage.local — kept in sync via
  // `chrome.storage.onChanged` so the user's settings flips take effect
  // without a SW reload.
  let kiteSettings = await readKiteSwSettings();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes["terminal:prefs"] === undefined) return;
    void readKiteSwSettings().then((s) => {
      kiteSettings = s;
    });
  });

  const kiteRest = new KiteRestClient();
  const kiteHub = new KiteHub(
    kiteRest,
    {
      onOrderUpdate: (clientId, accountId, order) =>
        bus.sendTo(clientId, { t: "kite-order-update", accountId, order }),
      onStreamStatus: (clientId, accountId, status) =>
        bus.sendTo(clientId, { t: "kite-stream-status", accountId, status }),
      onAuthRequired: (accountId) =>
        bus.broadcast({ t: "kite-auth-required", accountId }),
    },
    {
      notifyOnOrderUpdate: () => kiteSettings.notifyOnOrderUpdate,
      getPollSeconds: () => kiteSettings.pollSeconds,
    },
  );

  const upstoxBarsHub = new UpstoxBarsHub({
    onTick: (clientId, instrumentKey, ohlc) => {
      bus.sendTo(clientId, {
        t: "upstox-bar-tick",
        instrumentKey,
        interval: ohlc.interval,
        ts: ohlc.ts,
        open: ohlc.open,
        high: ohlc.high,
        low: ohlc.low,
        close: ohlc.close,
        volume: ohlc.vol,
      });
    },
    onQuote: (clientId, snap) => {
      bus.sendTo(clientId, {
        t: "upstox-depth-tick",
        instrumentKey: snap.instrumentKey,
        depth: snap.depth.map((q) => ({
          bidQ: q.bidQ,
          bidP: q.bidP,
          askQ: q.askQ,
          askP: q.askP,
        })),
        ltp: snap.ltpc?.ltp,
        ltt: snap.ltpc?.ltt,
        ltq: snap.ltpc?.ltq,
        cp: snap.ltpc?.cp,
      });
    },
    onLiveSnapshot: (clientId, snap) => {
      bus.sendTo(clientId, {
        t: "upstox-live-snapshot",
        instrumentKey: snap.instrumentKey,
        minuteBars: snap.minuteBars.map((b) => ({
          ts: b.ts,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        })),
        dailyBar:
          snap.dailyBar === null
            ? null
            : {
                ts: snap.dailyBar.ts,
                open: snap.dailyBar.open,
                high: snap.dailyBar.high,
                low: snap.dailyBar.low,
                close: snap.dailyBar.close,
                volume: snap.dailyBar.volume,
              },
      });
    },
    onLiveMinute: (clientId, instrumentKey, bar) => {
      bus.sendTo(clientId, {
        t: "upstox-live-minute",
        instrumentKey,
        bar: {
          ts: bar.ts,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        },
      });
    },
    onLiveDaily: (clientId, instrumentKey, bar) => {
      bus.sendTo(clientId, {
        t: "upstox-live-daily",
        instrumentKey,
        bar: {
          ts: bar.ts,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        },
      });
    },
    onStatus: (status) => {
      bus.broadcast({ t: "upstox-feed-status", status });
    },
  });

  const bus = new Bus({
    ws,
    quoteHub,
    chartHub,
    barStreamHub,
    kiteHub,
    upstoxBarsHub,
    getWsStatus: () => currentStatus,
    setWsUrl: (url) => {
      void persistWsUrl(url);
      ws.setUrl(url);
    },
    setUpstoxToken: (token) => upstoxBarsHub.setToken(token),
  });

  ws.connect();

  // ── Kite token-staleness probe on boot + daily alarm ──
  void (async () => {
    const accounts = await listAccounts();
    await kiteHub.verifyStaleAccounts(accounts);
  })();
  try {
    chrome.alarms.create("terminal:kite-verify", {
      delayInMinutes: 60, // first run within an hour, in case SW boots before 06:00 IST
      periodInMinutes: 60, // and hourly thereafter — verifyStaleAccounts is a no-op until past cutoff
    });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name !== "terminal:kite-verify") return;
      void (async () => {
        const accounts = await listAccounts();
        await kiteHub.verifyStaleAccounts(accounts);
      })();
    });
  } catch (err) {
    console.warn("[terminal:kite] alarm setup failed:", err);
  }

  // Hook the end-of-day refresher into the same `ws` instance so it can
  // derive the proxy's HTTP origin from the current WS URL — keeps the
  // refresh aimed at whichever proxy the user has configured (prod /
  // localhost / staging) without an extra setting.
  setupEodRefresh({
    getWsUrl: () => ws.getUrl(),
    fetchBarsViaWs: (symbol, resolution, count) =>
      chartHub.createChartInternal(symbol, resolution, count),
    closeChartViaWs: (chartId) => chartHub.closeChartInternal(chartId),
    getWsStatus: () => currentStatus,
  });
}

function dispatchProxy(
  msg: ProxyServerMsg,
  quoteHub: QuoteHub,
  chartHub: ChartHub,
  barStreamHub: BarStreamHub,
): void {
  switch (msg.type) {
    case "welcome":
      console.log(`[terminal] proxy welcome: client_id=${msg.client_id}`);
      return;
    case "quote":
      quoteHub.dispatchQuote(msg.symbol, msg.data);
      return;
    case "subscribed":
    case "unsubscribed":
      return;
    case "chart_created":
      // Route by `req_id` first — that's unambiguous. Falling back to
      // `BarStreamHub`'s `(symbol, resolution)` match SECOND is critical:
      // if a watchlist widget is already streaming bars for the same
      // pair the user is syncing, claiming by (symbol, resolution)
      // first would hijack the chart-hub reply and leave the sync
      // request hanging until its timeout. Symptom: "this watchlisted
      // symbol fails every time I sync".
      if (chartHub.handleChartCreated(msg.req_id, msg.chart_id, msg.bars)) {
        return;
      }
      barStreamHub.handleChartCreated(
        msg.chart_id,
        msg.symbol,
        msg.resolution,
        msg.bars,
      );
      return;
    case "more_bars":
      chartHub.handleMoreBars(msg.req_id, msg.chart_id, msg.bars);
      return;
    case "bar_update":
      // Proxy now ships one bar tuple per message. Wrap into a 1-element
      // array so the bar-stream hub + downstream `bars-update` ServerMsg
      // can keep their batch-shape signatures unchanged.
      barStreamHub.handleBarUpdate(msg.chart_id, [msg.bar]);
      return;
    case "chart_closed":
      return;
    case "error":
      console.warn(`[terminal] proxy error: ${msg.code} — ${msg.message}`);
      // Try the bar-stream hub first (it has chart_id context); fall back to
      // the one-shot chart hub for req_id-based errors.
      // The proxy sends errors with req_id, not chart_id, so today this lands
      // in chartHub. If/when the proxy adds chart-scoped errors, route them
      // through barStreamHub.handleError.
      chartHub.handleError(msg.req_id, msg.message);
      return;
    case "pong":
      return;
  }
}

// --- Lifecycle entrypoints ---

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error("[terminal] setPanelBehavior failed:", err));

chrome.runtime.onInstalled.addListener(({ reason }) => {
  console.log(`[terminal] installed (${reason})`);
  // Pre-existing TradingView tabs don't get content scripts injected by
  // the manifest's `content_scripts` declaration on extension reload —
  // Chrome only auto-injects on fresh page loads. Walk the open tabs once
  // and inject the bridge scripts manually so the user doesn't have to
  // refresh every TV tab. Idempotent (the scripts guard themselves).
  void injectIntoExistingTvTabs();
});

// Re-inject on every SW wake-up too, in case the user kept the extension
// installed but the SW was idle when a TV tab loaded.
void injectIntoExistingTvTabs();

/**
 * Resolve the built filenames of the two content scripts from the runtime
 * manifest (crxjs hashes them — `assets/tv-isolated.ts-AbCd1234.js`) and
 * inject each into every matching tab.
 *
 *   - `tv-isolated.ts` → ISOLATED world (default).
 *   - `tv-main.ts`     → MAIN world (needs explicit `world: "MAIN"`).
 *
 * Both scripts have a `window.__terminalTv*Loaded` guard so re-running
 * them (e.g. when the manifest auto-inject also fires) is a no-op.
 */
async function injectIntoExistingTvTabs(): Promise<void> {
  try {
    const manifest = chrome.runtime.getManifest();
    // The `world` field is part of MV3 but not yet in `@types/chrome`'s
    // manifest typings. Cast through unknown so we can read it.
    const cs = (manifest.content_scripts ?? []) as ReadonlyArray<{
      js?: string[];
      world?: "ISOLATED" | "MAIN";
    }>;
    const isolatedFile = cs.find((entry) => entry.world !== "MAIN")?.js?.[0];
    const mainFile = cs.find((entry) => entry.world === "MAIN")?.js?.[0];
    if (isolatedFile === undefined || mainFile === undefined) {
      console.warn(
        "[terminal] content script files missing from manifest — skipping injection",
      );
      return;
    }
    const tabs = await chrome.tabs.query({
      url: ["*://*.tradingview.com/*"],
    });
    if (tabs.length === 0) return;
    console.log(
      `[terminal] injecting bridge scripts into ${tabs.length} pre-existing TV tab(s)`,
    );
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: false },
          files: [isolatedFile],
        });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: false },
          files: [mainFile],
          world: "MAIN",
        });
      } catch (err) {
        console.warn(
          `[terminal] inject into tab ${tab.id} failed:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  } catch (err) {
    console.warn("[terminal] injectIntoExistingTvTabs failed:", err);
  }
}

void boot();

export {};
