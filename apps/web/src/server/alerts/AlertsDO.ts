/**
 * AlertsDO — one Durable Object per user (`idFromName("user:" + userId)`).
 *
 * Real-time event-driven actor:
 * - Direct DO-to-DO WebSocket streaming from ScannerDO.LiveTickService
 * - Edge database persistence via AlertStore
 * - Write-through RPC mutations with instant connected-tab synchronization
 * - Web App Push notification delivery on alert fire
 * - Zero-cost hibernation when all user browser tabs are closed
 */

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { ScreenerGateway } from "../gateway/screener-gateway.js";
import { AlertStore } from "./alert-store.js";
import { AlertEvaluator } from "./alert-evaluator.js";
import { AlertRegistry } from "./alert-registry.js";
import { istSessionDate } from "./alert-cooldown.js";
import { renderMessage } from "./alert-message.js";
import {
  MAX_ALERTS_PER_USER,
  applyPatch,
  assertFormulaParses,
  buildAlert,
} from "./alert-validation.js";
import { createListResolver } from "./list-resolver.js";
import { PushNotificationService } from "./push-notification-service.js";
import { ScannerConnector } from "./scanner-connector.js";
import type {
  Alert,
  AlertClientMessage,
  AlertFiredEvent,
  AlertLog,
  AlertPatch,
  AlertServerMessage,
  AlertInput,
} from "./types.js";

const THROTTLE_WINDOW_MS = 750;

export class AlertsDO extends DurableObject<Env> {
  private readonly store: AlertStore;
  private readonly registry = new AlertRegistry();
  private readonly scannerConnector: ScannerConnector;
  private evaluator: AlertEvaluator | null = null;
  private gateway: ScreenerGateway;
  private userId = "";
  private isHydrated = false;

  // Throttle state: symbol -> timestamp of last evaluation
  private lastEvalTs = new Map<string, number>();
  // Pending ticks during throttle window: symbol -> latest ltp
  private pendingTicks = new Map<string, number>();
  private throttleTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new AlertStore(env.DB);
    this.gateway = ScreenerGateway.fromEnv(env);
    this.scannerConnector = new ScannerConnector(env);

    this.scannerConnector.setTickCallback((symbol, ltp) => {
      this.handleIncomingTick(symbol, ltp);
    });

    ctx.blockConcurrencyWhile(async () => {
      this.userId = (await ctx.storage.get<string>("userId")) ?? "";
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
    this.evaluator = null; // Re-create with current dependencies
  }

  private getEvaluator(): AlertEvaluator {
    if (!this.evaluator) {
      this.evaluator = new AlertEvaluator({
        registry: this.registry,
        store: this.store,
        gateway: this.gateway,
        resolveList: createListResolver(this.env, this.userId),
      });
    }
    return this.evaluator;
  }

  // ─── Real-Time DO-to-DO Tick Pipeline ──────────────────────────────────────

  private handleIncomingTick(symbol: string, ltp: number): void {
    const sym = symbol.toUpperCase();
    const now = Date.now();
    const last = this.lastEvalTs.get(sym) ?? 0;
    const elapsed = now - last;

    if (elapsed >= THROTTLE_WINDOW_MS) {
      this.lastEvalTs.set(sym, now);
      void this.executeTickEvaluation(sym, ltp);
    } else {
      // Stash latest price and schedule evaluation for remaining window
      this.pendingTicks.set(sym, ltp);
      if (!this.throttleTimers.has(sym)) {
        const remaining = THROTTLE_WINDOW_MS - elapsed;
        const timer = setTimeout(() => {
          this.throttleTimers.delete(sym);
          const pendingPrice = this.pendingTicks.get(sym);
          this.pendingTicks.delete(sym);
          if (pendingPrice !== undefined) {
            this.lastEvalTs.set(sym, Date.now());
            void this.executeTickEvaluation(sym, pendingPrice);
          }
        }, remaining);
        this.throttleTimers.set(sym, timer);
      }
    }
  }

  private async executeTickEvaluation(symbol: string, ltp: number): Promise<void> {
    try {
      const { fired, changed } = await this.getEvaluator().evaluateSymbol(symbol, ltp);

      if (changed.length > 0) {
        this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
      }

      for (const ev of fired) {
        this.broadcast(ev);
        // Dispatch Web Push notification to user's registered devices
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
            this.env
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
    const hasSockets = this.ctx.getWebSockets().length > 0;
    if (!hasSockets) {
      this.scannerConnector.disconnectAll();
      return;
    }
    const monitored = this.registry.getMonitoredSymbols();
    await this.scannerConnector.syncSubscriptions(monitored);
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
    await this.syncMarketSubscriptions();
    this.broadcast({ type: "alerts_updated", alerts: this.registry.all() });
    return next.value;
  }

  async deleteAlert(id: string, userId?: string): Promise<boolean> {
    if (userId) await this.ensureUserId(userId);
    if (!this.isHydrated) await this.hydrateAlerts();

    this.registry.remove(id);
    await this.store.deleteAlert(id, this.userId);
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

    const [r] = await this.gateway.evaluateFormulas([
      { id: a.id, symbol, formula: a.formula, timeframe: a.timeframe },
    ]);
    const price = r?.ltp ?? 0;
    const nowIso = new Date().toISOString();
    const message = `[Test] ${renderMessage(a.messageTemplate, {
      symbol,
      name: a.name,
      close: r?.ltp ?? null,
      value: typeof r?.result === "number" ? r.result : null,
      timeIso: nowIso,
    })}`;

    const log: AlertLog = {
      id: `log_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      alertId: a.id,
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
        this.env
      );
    }

    return true;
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

    // Start live market subscriptions since client connected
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
          const [r] = await this.gateway.evaluateFormulas([
            {
              id: "preview",
              symbol: msg.symbol.toUpperCase(),
              formula: msg.formula,
              timeframe: msg.timeframe ?? "1D",
            },
          ]);
          if (!r || r.error) return ack(false, r?.error ?? "No result");
          return ack(true, undefined, {
            result: r.result,
            ltp: r.ltp,
            session: istSessionDate(Date.now()),
          });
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

    // If zero open client tabs remain, disconnect upstream market WebSockets and hibernate
    if (this.ctx.getWebSockets().length === 0) {
      this.scannerConnector.disconnectAll();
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
