/**
 * AlertTransport — singleton WebSocket client for /api/alerts/ws.
 *
 * One socket per browser tab; the server-side AlertsDO (1 per user) fans
 * events out to every tab. Provides request/ack RPC on top of the socket,
 * automatic reconnect with backoff, and a keep-alive ping.
 */

import type {
  Alert,
  AlertClientMessage,
  AlertFiredEvent,
  AlertInput,
  AlertLog,
  AlertPatch,
  AlertServerMessage,
  AlertTimeframe,
} from "../../server/alerts/types.js";

export type AlertConnectionStatus = "idle" | "connecting" | "open" | "closed";

export interface FormulaPreview {
  result: number | boolean | null;
  ltp: number | null;
}

type Listener<T> = (v: T) => void;
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
type RpcMessage = DistributiveOmit<AlertClientMessage, "rid">;

interface Pending {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const RPC_TIMEOUT_MS = 10_000;
const PING_MS = 25_000;
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 10_000];

export class AlertTransport {
  private ws: WebSocket | null = null;
  private status: AlertConnectionStatus = "idle";
  private wantOpen = false;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private ridCounter = 0;
  private readonly pending = new Map<string, Pending>();

  private readonly firedListeners = new Set<Listener<AlertFiredEvent>>();
  private readonly alertsListeners = new Set<Listener<Alert[]>>();
  private readonly logsListeners = new Set<Listener<AlertLog[]>>();
  private readonly statusListeners = new Set<Listener<AlertConnectionStatus>>();

  // ── subscriptions ──
  onAlertFired(cb: Listener<AlertFiredEvent>): () => void {
    this.firedListeners.add(cb);
    return () => this.firedListeners.delete(cb);
  }
  onAlertsUpdated(cb: Listener<Alert[]>): () => void {
    this.alertsListeners.add(cb);
    return () => this.alertsListeners.delete(cb);
  }
  onLogsUpdated(cb: Listener<AlertLog[]>): () => void {
    this.logsListeners.add(cb);
    return () => this.logsListeners.delete(cb);
  }
  onStatus(cb: Listener<AlertConnectionStatus>): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => this.statusListeners.delete(cb);
  }

  // ── lifecycle ──
  connect(): void {
    this.wantOpen = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.open();
  }

  disconnect(): void {
    this.wantOpen = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopPing();
    this.ws?.close(1000, "client disconnect");
    this.ws = null;
    this.rejectAll(new Error("disconnected"));
    this.setStatus("closed");
  }

  private url(): string {
    const loc = window.location;
    const proto = loc.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${loc.host}/api/alerts/ws`;
  }

  private open(): void {
    if (typeof window === "undefined") return;
    this.setStatus("connecting");
    const ws = new WebSocket(this.url());
    this.ws = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.setStatus("open");
      this.startPing();
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") this.handle(ev.data);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopPing();
      this.rejectAll(new Error("connection closed"));
      this.setStatus("closed");
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private scheduleReconnect(): void {
    if (!this.wantOpen || this.reconnectTimer) return;
    const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)] ?? 10_000;
    this.attempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.wantOpen) this.open();
    }, delay);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => this.sendRaw({ type: "ping" }), PING_MS);
  }
  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private setStatus(s: AlertConnectionStatus): void {
    if (this.status === s) return;
    this.status = s;
    for (const cb of this.statusListeners) cb(s);
  }

  // ── inbound ──
  private handle(raw: string): void {
    let msg: AlertServerMessage;
    try {
      msg = JSON.parse(raw) as AlertServerMessage;
    } catch {
      return;
    }
    switch (msg.type) {
      case "init":
        for (const cb of this.alertsListeners) cb(msg.alerts);
        for (const cb of this.logsListeners) cb(msg.logs);
        return;
      case "alerts_updated":
        for (const cb of this.alertsListeners) cb(msg.alerts);
        return;
      case "logs_updated":
        for (const cb of this.logsListeners) cb(msg.logs);
        return;
      case "alert_fired":
        for (const cb of this.firedListeners) cb(msg);
        return;
      case "ack": {
        if (msg.rid === undefined) return;
        const p = this.pending.get(msg.rid);
        if (!p) return;
        this.pending.delete(msg.rid);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.data);
        else p.reject(new Error(msg.error ?? "Request failed"));
        return;
      }
      case "pong":
        return;
    }
  }

  // ── outbound ──
  private sendRaw(msg: AlertClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private rpc<T = unknown>(msg: RpcMessage): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const rid = `r${++this.ridCounter}`;
      const timer = setTimeout(() => {
        this.pending.delete(rid);
        reject(new Error("Request timed out"));
      }, RPC_TIMEOUT_MS);
      this.pending.set(rid, { resolve: resolve as (d: unknown) => void, reject, timer });
      if (!this.sendRaw({ ...msg, rid } as AlertClientMessage)) {
        clearTimeout(timer);
        this.pending.delete(rid);
        reject(new Error("Not connected"));
      }
    });
  }

  private rejectAll(err: Error): void {
    for (const [rid, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(err);
      this.pending.delete(rid);
    }
  }

  // ── public API ──
  createAlert(alert: AlertInput): Promise<Alert> {
    return this.rpc<Alert>({ type: "create_alert", alert });
  }
  async updateAlert(id: string, patch: AlertPatch): Promise<void> {
    await this.rpc({ type: "update_alert", id, patch });
  }
  async deleteAlert(id: string): Promise<void> {
    await this.rpc({ type: "delete_alert", id });
  }
  async toggleAlert(id: string, status: "active" | "paused"): Promise<void> {
    await this.rpc({ type: "toggle_alert", id, status });
  }
  async testFire(id: string): Promise<void> {
    await this.rpc({ type: "test_fire", id });
  }
  async clearLogs(): Promise<void> {
    await this.rpc({ type: "clear_logs" });
  }
  previewFormula(symbol: string, formula: string, timeframe?: AlertTimeframe): Promise<FormulaPreview> {
    return this.rpc<FormulaPreview>({
      type: "preview_formula",
      symbol,
      formula,
      ...(timeframe !== undefined ? { timeframe } : {}),
    });
  }
}

export const alertTransport = new AlertTransport();
