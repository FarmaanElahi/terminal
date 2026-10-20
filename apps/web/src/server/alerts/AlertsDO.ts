/**
 * AlertsDO — one Durable Object per user (`idFromName("user:" + userId)`).
 *
 * Real-time event-driven actor:
 * - Direct DO-to-DO WebSocket streaming from ChartDO
 * - Local high-speed Float64Array OhlcvView buffers via ChartCandleProvider
 * - Direct DO storage persistence for trigger history & cooldown states via AlertTriggerStore
 * - Edge database persistence via AlertStore
 * - Write-through RPC mutations with instant connected-tab synchronization
 * - Web App Push notification delivery on alert fire
 * - Zero-cost hibernation when all user browser tabs are closed
 * Zero non-null assertions (!).
 */

import { DurableObject } from "cloudflare:workers";
import { evaluateScript, parse, preprocess } from "@terminal/shared";
import type { Env } from "../env.js";
import type { OHLCV } from "../chart/providers/types.js";
import { AlertStore } from "./alert-store.js";
import { AlertEvaluator, combinedFormula } from "./alert-evaluator.js";
import { AlertRegistry } from "./alert-registry.js";
import { AlertTriggerStore } from "./alert-trigger-store.js";
import { istSessionDate } from "./alert-cooldown.js";
import { renderMessage } from "./alert-message.js";
import {
  MAX_ALERTS_PER_USER,
  applyPatch,
  assertFormulaParses,
  buildAlert,
} from "./alert-validation.js";
import { ChartCandleProvider } from "./chart-candle-provider.js";
import { ChartConnector } from "./chart-connector.js";
import { createListResolver } from "./list-resolver.js";
import { PushNotificationService } from "./push-notification-service.js";
import type {
  Alert,
  AlertClientMessage,
  AlertFiredEvent,
  AlertInput,
  AlertLog,
  AlertPatch,
  AlertServerMessage,
  AlertType,
} from "./types.js";

const THROTTLE_WINDOW_MS = 750;

export class AlertsDO extends DurableObject<Env> {
  private readonly store: AlertStore;
  private readonly registry = new AlertRegistry();
  private readonly chartConnector: ChartConnector;
  private readonly candleProvider: ChartCandleProvider;
  private readonly triggerStore: AlertTriggerStore;
  private evaluator: AlertEvaluator | null = null;
  private userId = "";
  private isHydrated = false;

  // Throttle state: symbol -> timestamp of last evaluation
  private readonly lastEvalTs = new Map<string, number>();
  // Pending ticks during throttle window: symbol -> latest ltp
  private readonly pendingTicks = new Map<string, number>();
  private readonly throttleTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new AlertStore(env.DB);
    this.triggerStore = new AlertTriggerStore(ctx.storage);

    const chartStub = env.CHART_DO.get(env.CHART_DO.idFromName("global"));
    this.candleProvider = new ChartCandleProvider(chartStub);
    this.chartConnector = new ChartConnector(env, chartStub);

    this.chartConnector.setBarCallback((ticker, timeframe, bar) => {
      this.handleIncomingBar(ticker, timeframe, bar);
    });

    ctx.blockConcurrencyWhile(async () => {
      this.userId = (await ctx.storage.get<string>("userId")) ?? "";
      await this.triggerStore.loadAll();
      if (this.userId) {
        await this.hydrateAlerts();
      }
    });
  }

  private async ensureUserId(uid: string): Promise<void> {
    if (!this.userId && uid) {
      this.userId = uid;
      await this.ctx.storage.put("userId", uid);
    }
    if (!this.isHydrated && this.userId) {
      await this.hydrateAlerts();
    }
  }

  private async hydrateAlerts(): Promise<void> {
    if (!this.userId) return;
    const loaded = await this.store.loadAlerts(this.userId);
    this.registry.load(loaded);
    this.isHydrated = true;
    this.evaluator = null;
    await this.syncMarketSubscriptions();
  }

  private getEvaluator(): AlertEvaluator {
    if (!this.evaluator) {
      this.evaluator = new AlertEvaluator({
        registry: this.registry,
        store: this.store,
        candleProvider: this.candleProvider,
        triggerStore: this.triggerStore,
        resolveList: createListResolver(this.env, this.userId),
      });
    }
    return this.evaluator;
  }

  // ─── Real-Time DO-to-DO Bar Pipeline ───────────────────────────────────────

  private handleIncomingBar(ticker: string, timeframe: string, bar: OHLCV): void {
    if (timeframe === "T") {
      // Incoming tick channel for price alerts
      this.handleIncomingTick(ticker, bar.close);
      return;
    }

    const prevView = this.candleProvider.getView(ticker, timeframe);
    const lastBarTime =
      prevView && prevView.length > 0 && prevView.timestamp
        ? prevView.timestamp[prevView.length - 1]
        : undefined;
    const isNewBar = lastBarTime !== undefined && bar.time > lastBarTime;

    this.candleProvider.applyBar(ticker, timeframe, bar);

    // Evaluate timeframe-based Script/Plot alerts on alive forming candles as well as bar rollovers
    void this.executeTickEvaluation(ticker, bar.close, isNewBar, { timeframe });
  }

  private handleIncomingTick(symbol: string, ltp: number): void {
    const sym = symbol.toUpperCase();
    const now = Date.now();
    const last = this.lastEvalTs.get(sym) ?? 0;
    const elapsed = now - last;

    if (elapsed >= THROTTLE_WINDOW_MS) {
      this.lastEvalTs.set(sym, now);
      void this.executeTickEvaluation(sym, ltp, false, { alertType: "price" });
    } else {
      this.pendingTicks.set(sym, ltp);
      if (!this.throttleTimers.has(sym)) {
        const remaining = THROTTLE_WINDOW_MS - elapsed;
        const timer = setTimeout(() => {
          this.throttleTimers.delete(sym);
          const pendingPrice = this.pendingTicks.get(sym);
          this.pendingTicks.delete(sym);
          if (pendingPrice !== undefined) {
            this.lastEvalTs.set(sym, Date.now());
            void this.executeTickEvaluation(sym, pendingPrice, false, { alertType: "price" });
          }
        }, remaining);
        this.throttleTimers.set(sym, timer);
      }
    }
  }

  private async executeTickEvaluation(
    symbol: string,
    ltp: number,
    isBarClosed = false,
    options?: { alertType?: AlertType; timeframe?: string },
  ): Promise<void> {
    try {
      const { fired, changed } = await this.getEvaluator().evaluateSymbol(
        symbol,
        ltp,
        isBarClosed,
        options,
      );

      if (changed.length > 0) {
        this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
      }

      for (const ev of fired) {
        this.broadcast(ev);
        const alert = this.registry.get(ev.alertId);
        if (alert && alert.notifyPush !== false) {
          const cleanTicker = ev.symbol.includes(":") ? ev.symbol.split(":")[1] : ev.symbol;
          void PushNotificationService.sendPushToUser(
            this.userId,
            {
              title: `${cleanTicker}: Alert Triggered`,
              body: ev.message,
              symbol: ev.symbol,
              price: ev.price,
              alertId: ev.alertId,
              timestamp: Date.now(),
            },
            this.env,
          );
        }
      }

      if (fired.length > 0) {
        const recentLogs = await this.store.getRecentLogs(this.userId, 100);
        this.broadcast({ type: "logs_updated", logs: recentLogs });
      }
    } catch (err) {
      console.error(`[AlertsDO] Error evaluating tick for ${symbol}:`, err);
    }
  }

  private async syncMarketSubscriptions(): Promise<void> {
    // Demand gate: alerts only consume market data while a client is actually
    // attached. Hydration also runs on cold boot and on every write-through RPC
    // (create/update/delete), which used to open a live ChartDO socket with no
    // user connected — pinning both AlertsDO and ChartDO in memory all day.
    if (this.ctx.getWebSockets().length === 0) {
      this.chartConnector.disconnectAll();
      return;
    }

    const monitored = this.registry.getMonitoredChannels();
    for (const alert of this.registry.active()) {
      if (alert.target === "list" && alert.listId) {
        try {
          const listResolver = createListResolver(this.env, this.userId);
          const symbols = await listResolver(alert.listId);
          this.registry.indexListSymbols(alert.id, symbols);
          for (const s of symbols) {
            monitored.add(`${s.toUpperCase()}:${alert.timeframe}`);
          }
        } catch (err) {
          console.warn("[AlertsDO] Error resolving list symbols:", err);
        }
      }
    }

    await this.chartConnector.syncSubscriptions(monitored);
  }

  // ─── RPC Methods (Write-Through) ───────────────────────────────────────────

  async createAlert(input: AlertInput, userId?: string): Promise<Alert> {
    if (userId) await this.ensureUserId(userId);
    if (!this.isHydrated) await this.hydrateAlerts();

    if (this.registry.size >= MAX_ALERTS_PER_USER) {
      throw new Error(`Alert limit reached (${MAX_ALERTS_PER_USER})`);
    }

    const id = `alt_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const built = buildAlert(input, { id, userId: this.userId, nowIso });
    if (!built.ok) {
      throw new Error(built.error);
    }

    this.registry.addOrUpdate(built.value);
    await this.store.saveAlert(built.value);
    await this.syncMarketSubscriptions();
    this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
    return built.value;
  }

  async updateAlert(id: string, patch: AlertPatch, userId?: string): Promise<Alert> {
    if (userId) await this.ensureUserId(userId);
    if (!this.isHydrated) await this.hydrateAlerts();

    const existing = this.registry.get(id);
    if (!existing) {
      throw new Error("Alert not found");
    }

    const nowIso = new Date().toISOString();
    const next = applyPatch(existing, patch, nowIso);
    if (!next.ok) {
      throw new Error(next.error);
    }

    this.registry.addOrUpdate(next.value);
    await this.store.saveAlert(next.value);
    await this.triggerStore.deleteForAlert(id);
    await this.syncMarketSubscriptions();
    this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
    return next.value;
  }

  async deleteAlert(id: string, userId?: string): Promise<boolean> {
    if (userId) await this.ensureUserId(userId);
    if (!this.isHydrated) await this.hydrateAlerts();

    this.registry.remove(id);
    await this.store.deleteAlert(id, this.userId);
    await this.triggerStore.deleteForAlert(id);
    this.evaluator?.clearAlert(id);
    await this.syncMarketSubscriptions();
    this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
    return true;
  }

  async toggleAlert(id: string, status: "active" | "paused", userId?: string): Promise<Alert> {
    if (userId) await this.ensureUserId(userId);
    if (!this.isHydrated) await this.hydrateAlerts();

    const existing = this.registry.get(id);
    if (!existing) {
      throw new Error("Alert not found");
    }

    const nowIso = new Date().toISOString();
    const next: Alert = { ...existing, status, updatedAt: nowIso };
    if (status === "active") {
      delete (next as { errorReason?: string }).errorReason;
      if (existing.status === "triggered") next.triggerCount = 0;
      await this.triggerStore.deleteForAlert(id);
    }

    this.registry.addOrUpdate(next);
    await this.store.saveAlert(next);
    await this.syncMarketSubscriptions();
    this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
    return next;
  }

  async testFire(id: string, userId?: string): Promise<boolean> {
    if (userId) await this.ensureUserId(userId);
    if (!this.isHydrated) await this.hydrateAlerts();

    const a = this.registry.get(id);
    if (!a) throw new Error("Alert not found");

    const symbol =
      a.symbol ??
      (a.listId ? (await createListResolver(this.env, this.userId)(a.listId))[0] : undefined);
    if (!symbol) throw new Error("No symbol to test against");

    const ohlcv = await this.candleProvider.getBars(symbol, a.timeframe);
    const lastIdx = ohlcv && ohlcv.length > 0 ? ohlcv.length - 1 : -1;
    const price = lastIdx >= 0 ? (ohlcv.close[lastIdx] ?? 0) : 0;
    let evalVal: number | null = null;

    if (ohlcv && ohlcv.length > 0) {
      try {
        const { body, params } = preprocess(combinedFormula(a));
        const ast = parse(body, { params });
        const { result } = evaluateScript(ast, ohlcv);
        if (result && lastIdx >= 0) {
          const raw = result.values[lastIdx];
          evalVal = typeof raw === "number" && !Number.isNaN(raw) ? raw : null;
        }
      } catch {}
    }

    const nowIso = new Date().toISOString();
    let testTpl = a.messageTemplate;
    if (!testTpl) {
      if (a.alertType === "price" && a.priceConfig) {
        const opLabel =
          a.priceConfig.operator === "crossunder"
            ? "crossed below"
            : a.priceConfig.operator === "cross"
              ? "crossed"
              : "crossed above";
        const cleanSym = symbol.includes(":") ? symbol.split(":")[1] ?? symbol : symbol;
        testTpl = `${cleanSym} ${opLabel} ${a.priceConfig.targetPrice.toFixed(2)}`;
      } else if (a.alertType === "plot" && a.plotConfig) {
        const opLabel =
          a.plotConfig.operator === "crossunder"
            ? "crossed below"
            : a.plotConfig.operator === "cross"
              ? "crossed"
              : "crossed above";
        testTpl = `${a.plotConfig.formula} ${opLabel} ${a.plotConfig.targetValue.toFixed(2)}`;
      }
    }

    const message = `[Test] ${renderMessage(testTpl, {
      symbol,
      name: a.name,
      close: price > 0 ? price : null,
      value: evalVal,
      timeIso: nowIso,
    })}`;

    const log: AlertLog = {
      id: `log_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      alertId: a.id,
      alertType: a.alertType,
      name: a.name,
      symbol,
      price,
      message,
      sound: a.sound,
      timeframe: a.timeframe,
      timestamp: nowIso,
    };

    await this.store.appendLog(log, this.userId);
    const ev: AlertFiredEvent = {
      type: "alert_fired",
      alertType: a.alertType,
      alertId: a.id,
      logId: log.id,
      name: a.name,
      symbol,
      price,
      message,
      sound: a.sound,
      timeframe: a.timeframe,
      timestamp: nowIso,
      test: true,
    };

    this.broadcast(ev);
    const logs = await this.store.getRecentLogs(this.userId, 100);
    this.broadcast({ type: "logs_updated", logs });

    if (a.notifyPush !== false) {
      const cleanTicker = symbol.includes(":") ? symbol.split(":")[1] : symbol;
      void PushNotificationService.sendPushToUser(
        this.userId,
        {
          title: `[Test] ${cleanTicker} Alert`,
          body: message,
          symbol,
          price,
          alertId: a.id,
          timestamp: Date.now(),
        },
        this.env,
      );
    }

    return true;
  }

  async simulateTick(
    symbol: string,
    price: number,
    userId?: string,
    timeframe?: string,
  ): Promise<{ fired: number }> {
    if (userId) await this.ensureUserId(userId);
    if (!this.isHydrated) await this.hydrateAlerts();

    const cleanSym = symbol.toUpperCase();
    const cachedView = this.candleProvider.getView(cleanSym, "1m");
    if (cachedView && cachedView.length < 10) {
      this.candleProvider.clear(cleanSym);
    }

    const options =
      timeframe === "T"
        ? { alertType: "price" as const }
        : timeframe
          ? { timeframe }
          : undefined;

    const res = await this.getEvaluator().evaluateSymbol(cleanSym, price, false, options);

    if (res.changed.length > 0) {
      this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
    }

    for (const ev of res.fired) {
      this.broadcast(ev);
      const alert = this.registry.get(ev.alertId);
      if (alert && alert.notifyPush !== false) {
        const cleanTicker = ev.symbol.includes(":") ? ev.symbol.split(":")[1] : ev.symbol;
        void PushNotificationService.sendPushToUser(
          this.userId,
          {
            title: `${cleanTicker}: Alert Triggered`,
            body: ev.message,
            symbol: ev.symbol,
            price: ev.price,
            alertId: ev.alertId,
            timestamp: Date.now(),
          },
          this.env,
        );
      }
    }

    if (res.fired.length > 0) {
      const recentLogs = await this.store.getRecentLogs(this.userId, 100);
      this.broadcast({ type: "logs_updated", logs: recentLogs });
    }

    return { fired: res.fired.length };
  }

  // ─── HTTP / WebSocket Upgrade ──────────────────────────────────────────────

  override async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const uid = req.headers.get("x-user-id");
    if (!uid) return new Response("Unauthorized", { status: 401 });

    await this.ensureUserId(uid);

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);

    const logs = await this.store.getRecentLogs(this.userId, 100);
    this.send(server, {
      type: "init",
      alerts: this.registry.all(),
      logs,
    });

    await this.syncMarketSubscriptions();

    return new Response(null, { status: 101, webSocket: client });
  }

  // ─── Client WebSocket Protocol ─────────────────────────────────────────────

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string") return;
    let msg: AlertClientMessage;
    try {
      msg = JSON.parse(raw) as AlertClientMessage;
    } catch {
      return;
    }
    const rid = "rid" in msg ? msg.rid : undefined;
    const ack = (ok: boolean, error?: string, data?: unknown) =>
      this.send(ws, {
        type: "ack",
        ok,
        ...(rid !== undefined ? { rid } : {}),
        ...(error !== undefined ? { error } : {}),
        ...(data !== undefined ? { data } : {}),
      });

    try {
      switch (msg.type) {
        case "ping":
          this.send(ws, { type: "pong", ts: Date.now() });
          return;

        case "get_state": {
          const logs = await this.store.getRecentLogs(this.userId, 100);
          this.send(ws, {
            type: "init",
            alerts: this.registry.all(),
            logs,
          });
          ack(true);
          return;
        }

        case "create_alert": {
          const alert = await this.createAlert(msg.alert);
          return ack(true, undefined, alert);
        }

        case "update_alert": {
          const alert = await this.updateAlert(msg.id, msg.patch);
          return ack(true, undefined, alert);
        }

        case "delete_alert": {
          await this.deleteAlert(msg.id);
          return ack(true);
        }

        case "toggle_alert": {
          const alert = await this.toggleAlert(msg.id, msg.status);
          return ack(true, undefined, alert);
        }

        case "test_fire": {
          await this.testFire(msg.id);
          return ack(true);
        }

        case "get_logs": {
          const logs = await this.store.getRecentLogs(this.userId, 100);
          this.send(ws, { type: "logs_updated", logs });
          return ack(true);
        }

        case "clear_logs": {
          await this.store.clearLogs(this.userId);
          this.broadcast({ type: "logs_updated", logs: [] });
          return ack(true);
        }

        case "preview_formula": {
          try {
            assertFormulaParses(msg.formula);
          } catch (err) {
            return ack(false, err instanceof Error ? err.message : String(err));
          }
          const symbol = msg.symbol.toUpperCase();
          const timeframe = msg.timeframe ?? "1D";
          try {
            const ohlcv = await this.candleProvider.getBars(symbol, timeframe);
            if (!ohlcv || ohlcv.length === 0) {
              return ack(false, "No bar data available for symbol");
            }
            const { body, params } = preprocess(msg.formula);
            const ast = parse(body, { params });
            const { result } = evaluateScript(ast, ohlcv);
            const lastIdx = ohlcv.length - 1;
            const ltp = ohlcv.close[lastIdx] ?? 0;
            const resVal =
              result !== null
                ? result.dtype === "bool"
                  ? result.values[lastIdx] === 1
                  : result.values[lastIdx]
                : null;
            return ack(true, undefined, {
              result: resVal,
              ltp,
              session: istSessionDate(Date.now()),
            });
          } catch (err) {
            return ack(false, err instanceof Error ? err.message : String(err));
          }
        }
      }
    } catch (err) {
      ack(false, err instanceof Error ? err.message : String(err));
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {}

    if (this.ctx.getWebSockets().length === 0) {
      this.chartConnector.disconnectAll();
      for (const timer of this.throttleTimers.values()) {
        clearTimeout(timer);
      }
      this.throttleTimers.clear();
      this.pendingTicks.clear();
    }
  }

  override async webSocketError(_ws: WebSocket, error: unknown): Promise<void> {
    console.error("[AlertsDO] WebSocket error:", error);
  }

  // ─── Socket Transport Helpers ──────────────────────────────────────────────

  private send(ws: WebSocket, msg: AlertServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {}
  }

  private broadcast(msg: AlertServerMessage): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {}
    }
  }
}
