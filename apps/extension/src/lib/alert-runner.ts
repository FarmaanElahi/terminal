/**
 * Sidepanel-side alert runner — direct TradingView streaming.
 *
 * Each alert opens its **own** `bus.subscribeBars(symbol, tf, count, …)`
 * and keeps a private `Bar[]` buffer. When TV sends a `bar_update` for
 * that subscription, we merge the bar(s) into the buffer and re-evaluate
 * the alert's formula immediately. No detour through the screener's
 * `OhlcvStore` ring buffer; no global cache-notify driving other alerts.
 *
 * Benefits over the cache-coupled design:
 *
 *   - **Uniform intraday cadence.** The screener's bars cache only refreshes
 *     today's *1D* bar (via the periodic `/scan` snapshot). With direct
 *     streaming, a `5m` alert re-evaluates on every TV `bar_update` for the
 *     5m bar (same as the mini-chart) — not just on a 10 s daily snapshot.
 *
 *   - **Decoupled from screener lifecycle.** Alerts keep firing whether
 *     or not any screener / mini-chart is mounted on the same symbol.
 *     The bus client still ref-counts, so multiple consumers of the
 *     same `(symbol, resolution)` pair share one upstream chart session.
 *
 *   - **Less re-render work.** Each alert's bar updates trigger only its
 *     own evaluation, not a sweep over every active alert.
 *
 * Side-effects on fire:
 *
 *   1. `prefs.recordAlertFired(id)` bumps `triggerCount` + `lastTriggeredAt`.
 *   2. Logs store push — drives the Logs tab + AlertsWidget toast.
 *   3. `playBeep(...)` — Web Audio synthesised tone family.
 *   4. `chrome.notifications.create(...)` — only when sidepanel hidden.
 *
 * MV3 caveat unchanged: alerts fire while the sidepanel is open. The SW
 * idles after ~30 s without a connected port, so closing the sidepanel
 * tears down the WebSocket and stops new evaluations. v1 contract.
 */

import {
  computeLookback,
  drawingConditionSummary,
  evaluateDrawingTruthy,
  evaluateLast,
  parse,
  shouldFire,
  type Alert,
  type AlertChannel,
  type DrawingCondition,
  type Node,
  type OhlcvView,
} from "@terminal/shared";
import { useEffect, useRef } from "react";

import { playBeep } from "./audio.js";
import { getBusClient } from "./bus-client.js";
import type { Bar } from "./protocol.js";
import { readSymbolCache } from "./symbols-cache.js";
import { buildAlertHtml, sendTelegramMessage } from "./telegram.js";
import { useAlertLogsStore } from "../stores/alert-logs-store.js";
import { usePrefsStore } from "../stores/prefs-store.js";
import {
  isTelegramConfigured,
} from "../stores/telegram-config-store.js";

interface CompiledAlert {
  kind: "formula" | "drawing";
  /** Formula source (formula alerts only). */
  formula: string;
  /** Joined-string fingerprint of guard formulas — used for change detect. */
  guardsKey: string;
  /** Symbol|timeframe|kind|formula-or-condition|guards — full identity
   *  for re-subscription. */
  compileKey: string;
  ast: Node | null;
  lookback: number;
  guards: Array<{ ast: Node | null; lookback: number }>;
  /** Drawing condition snapshot (drawing alerts only). The runner reads
   *  `condition.trigger` to decide between rising-edge (`enters` / `exits`
   *  / `crosses_*`) and any-transition (`enters_or_exits`). */
  condition: DrawingCondition | null;
  /** Last bars snapshot — driven by `bus.subscribeBars` callbacks. */
  bars: Bar[];
  /** Cached previous evaluation result for rising-edge detection. */
  prev: boolean | null;
  /** Disposers for this alert's bars subscription. */
  disposers: Array<() => void>;
  /** Compile error message — disables evaluation. */
  error: string | null;
}

const GUARDS_SEP = "";
const KEY_SEP = "";

export function useAlertRunner(): void {
  // Stable fingerprint of the active alert *set*. Used to gate
  // subscriptions and reconcile compiles. The runner is a complete
  // no-op when the user has no active alerts — no bars subscriptions,
  // no compiled state.
  const activeAlertIds = usePrefsStore((s) => {
    const ids: string[] = [];
    for (const a of s.alerts) {
      if (a.status === "active") ids.push(a.id);
    }
    return ids.join("|");
  });
  const hasActive = activeAlertIds.length > 0;
  const compiledRef = useRef<Map<string, CompiledAlert>>(new Map());

  useEffect(() => {
    const compiled = compiledRef.current;

    if (!hasActive) {
      // Drop everything when the active set goes empty.
      for (const c of compiled.values()) {
        for (const dispose of c.disposers) dispose();
      }
      compiled.clear();
      return;
    }

    const alerts = usePrefsStore.getState().alerts;
    const live = new Map<string, Alert>();
    for (const a of alerts) {
      if (a.status === "active") live.set(a.id, a);
    }

    // Drop alerts that disappeared / went inactive.
    for (const [id, c] of compiled) {
      if (!live.has(id)) {
        for (const dispose of c.disposers) dispose();
        compiled.delete(id);
      }
    }

    // Add or refresh alerts whose formula / guards / condition changed.
    // Note: symbol or timeframe changes also need a re-subscribe; we
    // bundle them into the compile key so any drift triggers a clean
    // dispose + re-create.
    for (const [id, alert] of live) {
      const guards = alert.guardConditions ?? [];
      const guardsKey = guards.join(GUARDS_SEP);
      const kind: "formula" | "drawing" =
        alert.kind === "drawing" ? "drawing" : "formula";
      const triggerKey =
        kind === "drawing"
          ? JSON.stringify(alert.condition ?? null)
          : alert.formula ?? "";
      const compileKey =
        `${alert.symbol}${KEY_SEP}${alert.timeframe ?? "1D"}${KEY_SEP}${kind}` +
        `${KEY_SEP}${triggerKey}${KEY_SEP}${guardsKey}`;

      const existing = compiled.get(id);
      if (
        existing !== undefined &&
        existing.kind === kind &&
        existing.guardsKey === guardsKey &&
        existing.compileKey === compileKey
      ) {
        // Compile state is reusable; the bus subscription is already
        // open and ref-counted upstream.
        continue;
      }

      // Replace the compile entry from scratch.
      if (existing !== undefined) {
        for (const dispose of existing.disposers) dispose();
      }

      const c: CompiledAlert = {
        kind,
        formula: alert.formula ?? "",
        guardsKey,
        compileKey,
        ast: null,
        lookback: 0,
        guards: [],
        condition: kind === "drawing" ? alert.condition ?? null : null,
        bars: [],
        prev: null,
        disposers: [],
        error: null,
      };

      if (kind === "formula") {
        if (alert.formula === undefined || alert.formula.trim() === "") {
          c.error = "formula alert is missing its formula";
        } else {
          try {
            const ast = parse(alert.formula);
            c.ast = ast;
            c.lookback = computeLookback(ast);
          } catch (err) {
            c.error = err instanceof Error ? err.message : String(err);
          }
        }
      } else {
        // Drawing alert: no formula parsing. Two-bar lookback is
        // enough — we only need the latest close + bar timestamp for
        // the truthy check; `shouldFire` handles edge detection on top
        // of that.
        if (c.condition === null) {
          c.error = "drawing alert is missing its condition";
        } else {
          c.lookback = 2;
        }
      }

      for (const g of guards) {
        try {
          const ast = parse(g);
          c.guards.push({ ast, lookback: computeLookback(ast) });
        } catch (err) {
          c.error = err instanceof Error ? err.message : String(err);
          c.guards.push({ ast: null, lookback: 0 });
        }
      }

      // Lookback for the bus subscription: max formula/guard lookback
      // plus a small head-room. Lower-bound at 50 so cross detection
      // has at least a few bars even for trivial `C > X` formulas.
      const reqCount = Math.max(
        50,
        c.lookback,
        ...c.guards.map((g) => g.lookback),
      );
      const tf = alert.timeframe ?? "1D";

      // Direct bar subscription — TV via the SW Port. `onInitial` seeds
      // the bars buffer; `onUpdate` merges incoming bar(s) and triggers
      // a single-alert re-evaluation. The bus client ref-counts identical
      // (symbol, resolution) pairs, so multiple alerts on the same key
      // share one upstream chart session with the screener and mini-chart.
      const dispose = getBusClient().subscribeBars(
        alert.symbol,
        tf,
        reqCount,
        {
          onInitial: (initial) => {
            c.bars = initial.slice();
            c.prev = null; // first eval after bars arrive doesn't fire
            void evaluateAndDispatch(id, alert, c);
          },
          onUpdate: (updates) => {
            c.bars = mergeBars(c.bars, updates);
            void evaluateAndDispatch(id, alert, c);
          },
        },
      );
      c.disposers.push(dispose);

      compiled.set(id, c);
    }
    // We deliberately depend on the stable id fingerprint, not the
    // alerts array reference. Re-running on every `lastTriggeredAt`
    // bump would dispose + re-subscribe bars on every fire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAlertIds, hasActive]);
}

// ─── Per-alert evaluation ───────────────────────────────────────────

/**
 * Evaluate one alert against its current bar buffer. Decides via the
 * shared `shouldFire(...)` engine whether to publish, then dispatches
 * side-effects in one place. Lookups for the live alert state come
 * from the prefs store (one cheap read per call), so this stays
 * responsive to pause / resume / status flips that the user issues
 * while the bars are streaming in.
 */
function evaluateAndDispatch(
  id: string,
  alertSnapshot: Alert,
  c: CompiledAlert,
): void {
  if (c.error !== null) return;
  const bars = c.bars;
  if (bars.length < c.lookback) return;

  // Pull the *current* alert from the store — lets us short-circuit
  // when the user paused / deleted between subscription init and the
  // first onUpdate.
  const alert = usePrefsStore.getState().alerts.find((a) => a.id === id);
  if (alert === undefined || alert.status !== "active") return;

  let truthy: boolean;
  const lastBar = bars[bars.length - 1]!;
  const lastClose = lastBar[4];
  const lastTsSec = lastBar[0];

  if (c.kind === "drawing") {
    if (c.condition === null) return;
    truthy = evaluateDrawingTruthy(c.condition, lastClose, lastTsSec);
  } else {
    if (c.ast === null) return;
    const view = barsToView(bars);
    try {
      const r = evaluateLast(c.ast, view);
      truthy =
        typeof r === "boolean"
          ? r
          : typeof r === "number" && Number.isFinite(r)
            ? r > 0
            : false;
    } catch {
      return;
    }

    if (truthy && c.guards.length > 0) {
      for (const g of c.guards) {
        if (g.ast === null || bars.length < g.lookback) {
          truthy = false;
          break;
        }
        try {
          const gr = evaluateLast(g.ast, view);
          const gTruthy =
            typeof gr === "boolean"
              ? gr
              : typeof gr === "number" && Number.isFinite(gr)
                ? gr > 0
                : false;
          if (!gTruthy) {
            truthy = false;
            break;
          }
        } catch {
          truthy = false;
          break;
        }
      }
    }
  }

  const nowMs = Date.now();
  // Rectangle `enters_or_exits` fires on ANY transition of the
  // "inside" boolean — we still want cooldown / status guards, just
  // not the rising-edge gate. Synthesise a rising edge for `shouldFire`
  // by feeding (false, true) on each transition.
  const isAnyTransition =
    c.kind === "drawing" &&
    c.condition !== null &&
    c.condition.shape === "rectangle" &&
    c.condition.trigger === "enters_or_exits";

  let fire = false;
  if (isAnyTransition) {
    if (c.prev !== null && c.prev !== truthy) {
      fire = shouldFire(alert, false, true, nowMs);
    }
  } else {
    fire = shouldFire(alert, c.prev, truthy, nowMs);
  }

  if (fire) {
    dispatchFire(alert, lastClose);
  }
  c.prev = truthy;
  // alertSnapshot is reserved for a future "fire under this snapshot's
  // settings" semantic — currently unused but kept on the call signature
  // so consumers don't have to rewrap.
  void alertSnapshot;
}

function dispatchFire(alert: Alert, value: number | undefined): void {
  console.log(
    `[alert-runner] FIRE alert=${alert.id} sym=${alert.symbol} ` +
      `kind=${alert.kind ?? "formula"} value=${
        typeof value === "number" ? value.toFixed(2) : "—"
      }`,
  );
  usePrefsStore.getState().recordAlertFired(alert.id);

  useAlertLogsStore.getState().push({
    alertId: alert.id,
    symbol: alert.symbol,
    value,
    message: buildMessage(alert, value),
  });

  // Default channel set for legacy alerts (no `channels` field). When
  // Telegram is system-configured it's included by default — the user
  // can still uncheck it on a per-alert basis via the dialog.
  const defaultChannels: AlertChannel[] = isTelegramConfigured()
    ? ["in_app", "chrome_notification", "sound", "telegram"]
    : ["in_app", "chrome_notification", "sound"];
  const channels = alert.channels ?? defaultChannels;

  if (channels.includes("sound")) {
    playBeep(alert.alertSound ?? "beep");
  }

  if (channels.includes("chrome_notification")) {
    void fireChromeNotification(alert, value);
  }

  if (shouldDeliverTelegram(alert, channels)) {
    void fireTelegram(alert, value);
  }
}

/**
 * Telegram delivery decision that also covers pre-Telegram alerts —
 * the ones the user created before the option existed, whose
 * `channels` array is the exact 3-entry pre-Telegram default
 * (`in_app + chrome_notification + sound`). For those we treat the
 * stored value as "no explicit decision about Telegram" and include
 * it when the system is configured. Any other custom channel mix
 * (e.g. the user explicitly unchecked Telegram, leaving 3 entries
 * that don't all match the legacy default, or any other length) is
 * respected verbatim.
 */
function shouldDeliverTelegram(
  alert: Alert,
  resolvedChannels: ReadonlyArray<AlertChannel>,
): boolean {
  if (!isTelegramConfigured()) return false;
  if (resolvedChannels.includes("telegram")) return true;
  const ch = alert.channels;
  if (ch === undefined) return true; // unreachable: default would have it
  if (ch.length !== 3) return false;
  const ok =
    ch.includes("in_app") &&
    ch.includes("chrome_notification") &&
    ch.includes("sound");
  return ok;
}

async function fireTelegram(
  alert: Alert,
  value: number | undefined,
): Promise<void> {
  try {
    const displayName = await resolveDisplayName(alert.symbol);
    const triggerSummary =
      alert.kind === "drawing" && alert.condition !== undefined
        ? drawingConditionSummary(alert.condition)
        : alert.formula ?? "";
    const html = buildAlertHtml({ alert, value, displayName, triggerSummary });
    const res = await sendTelegramMessage(html);
    if (!res.ok) {
      console.warn("[alert-runner] telegram send failed:", res.error);
      useAlertLogsStore.getState().push({
        alertId: alert.id,
        symbol: alert.symbol,
        message: `Telegram delivery failed: ${res.error}`,
      });
    }
  } catch (err) {
    console.warn("[alert-runner] telegram delivery threw:", err);
  }
}

/** Best-effort display-name lookup for the Telegram message header.
 *  Reads from the local symbols cache — returns null when the symbol
 *  isn't in the cache (NSE / BSE sync hasn't run, foreign instrument,
 *  etc.) so the caller can fall back to the raw ticker. */
async function resolveDisplayName(symbol: string): Promise<string | null> {
  const colon = symbol.indexOf(":");
  if (colon < 0) return null;
  const market = symbol.slice(0, colon);
  // Symbols cache keys are `india_NSE` / `india_BSE`.
  const key = `india_${market}`;
  try {
    const cache = await readSymbolCache(key);
    if (cache === null) return null;
    const hit = cache.symbols.find((m) => m.s === symbol);
    if (hit === undefined) return null;
    return hit.d ?? hit.n ?? null;
  } catch {
    return null;
  }
}

function buildMessage(alert: Alert, value: number | undefined): string {
  const v = typeof value === "number" ? ` (${value.toFixed(2)})` : "";
  const trigger =
    alert.kind === "drawing" && alert.condition !== undefined
      ? drawingConditionSummary(alert.condition)
      : alert.formula ?? "";
  return `${alert.symbol} · ${trigger}${v}`;
}

async function fireChromeNotification(
  alert: Alert,
  value: number | undefined,
): Promise<void> {
  if (typeof chrome === "undefined" || chrome.notifications === undefined) {
    console.warn(
      "[alert-runner] chrome.notifications unavailable — check the " +
        '"notifications" permission in the manifest.',
    );
    return;
  }
  try {
    chrome.notifications.create(
      `alert-${alert.id}-${Date.now()}`,
      {
        type: "basic",
        // Required by the API. A 1×1 transparent PNG keeps the icon
        // slot empty rather than showing Chrome's "broken image"
        // fallback — we don't ship a branded icon asset yet.
        iconUrl: TRANSPARENT_PNG_DATA_URL,
        title:
          alert.name !== undefined && alert.name !== ""
            ? alert.name
            : `Alert: ${alert.symbol}`,
        message: buildMessage(alert, value),
        priority: 1,
      },
      (notifId) => {
        const err = chrome.runtime.lastError;
        if (err !== undefined) {
          console.warn(
            "[alert-runner] chrome.notifications.create failed:",
            err.message,
          );
          return;
        }
        if (typeof notifId !== "string" || notifId === "") {
          console.warn(
            "[alert-runner] chrome.notifications.create returned no id",
          );
        }
      },
    );
  } catch (err) {
    console.warn("[alert-runner] chrome.notifications threw:", err);
  }
}

/** 1×1 transparent PNG, base64. Pure layout filler for the Chrome
 *  notification `iconUrl` slot — until we ship a real icon asset. */
const TRANSPARENT_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

// ─── Helpers ────────────────────────────────────────────────────────

/**
 * Merge a batch of bar updates into the existing array. `bus.subscribeBars`
 * delivers bars in time-ascending order. Updates almost always fall
 * into one of two cases:
 *
 *   - **Tick into the current bar** — same timestamp as the last bar.
 *     Replace the last entry in place.
 *   - **New bar boundary** — strictly newer timestamp than the last bar.
 *     Append.
 *
 * The third (rare) case is a backfill / correction in the middle of the
 * array; we fall through to a `findIndex` for that one symbol's worth
 * of work, which is fine.
 */
function mergeBars(existing: Bar[], updates: ReadonlyArray<Bar>): Bar[] {
  if (updates.length === 0) return existing;
  if (existing.length === 0) return [...updates];
  const out = existing.slice();
  for (const u of updates) {
    const last = out[out.length - 1]!;
    if (u[0] === last[0]) {
      out[out.length - 1] = u;
    } else if (u[0] > last[0]) {
      out.push(u);
    } else {
      const idx = out.findIndex((b) => b[0] === u[0]);
      if (idx !== -1) out[idx] = u;
      else out.push(u);
    }
  }
  return out;
}

/**
 * Project a `Bar[]` into the column-oriented `OhlcvView` the formula
 * evaluator expects. We allocate fresh Float64Arrays per call — for a
 * 500-bar alert evaluating a few times per minute that's a few KB of
 * GC pressure, which is well below anything noticeable.
 */
function barsToView(bars: ReadonlyArray<Bar>): OhlcvView {
  const n = bars.length;
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);
  const timestamp = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const b = bars[i]!;
    timestamp[i] = b[0];
    open[i] = b[1];
    high[i] = b[2];
    low[i] = b[3];
    close[i] = b[4];
    volume[i] = b[5];
  }
  return { length: n, open, high, low, close, volume, timestamp };
}
