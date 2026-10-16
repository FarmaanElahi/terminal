/**
 * In-memory view of a user's alerts plus evaluation scratch state.
 * Pure data structure — no I/O.
 */

import type { Alert } from "./types.js";

export interface FireState {
  atMs: number;
  iso: string;
  sessionDate: string;
}

export class AlertRegistry {
  private readonly alerts = new Map<string, Alert>();
  /** symbol (upper) → alert ids, for symbol-target alerts. */
  private readonly symbolIndex = new Map<string, Set<string>>();
  /** `${alertId}|${symbol}` → previous truthiness (for rising-edge detection). */
  private readonly truth = new Map<string, boolean>();
  /** `${alertId}|${symbol}` → last fire (per-symbol cooldown for list alerts). */
  private readonly fires = new Map<string, FireState>();

  sessionDate: string | null = null;

  get size(): number {
    return this.alerts.size;
  }

  load(alerts: Alert[]): void {
    this.alerts.clear();
    this.symbolIndex.clear();
    for (const a of alerts) this.addOrUpdate(a);
  }

  addOrUpdate(alert: Alert): void {
    const prev = this.alerts.get(alert.id);
    if (prev) this.unindex(prev);
    this.alerts.set(alert.id, alert);
    if (alert.target === "symbol" && alert.symbol) {
      const key = alert.symbol.toUpperCase();
      let set = this.symbolIndex.get(key);
      if (!set) this.symbolIndex.set(key, (set = new Set()));
      set.add(alert.id);
    }
    // Editing the rule invalidates edge state.
    if (prev && (prev.formula !== alert.formula || prev.symbol !== alert.symbol)) {
      this.clearAlertState(alert.id);
    }
  }

  remove(id: string): void {
    const prev = this.alerts.get(id);
    if (!prev) return;
    this.unindex(prev);
    this.alerts.delete(id);
    this.clearAlertState(id);
  }

  get(id: string): Alert | undefined {
    return this.alerts.get(id);
  }

  all(): Alert[] {
    return [...this.alerts.values()];
  }

  active(): Alert[] {
    return this.all().filter((a) => a.status === "active");
  }

  getCandidatesForSymbol(symbol: string): Alert[] {
    const ids = this.symbolIndex.get(symbol.toUpperCase());
    if (!ids) return [];
    const out: Alert[] = [];
    for (const id of ids) {
      const a = this.alerts.get(id);
      if (a && a.status === "active") out.push(a);
    }
    return out;
  }

  // ── edge state ──
  getTruth(key: string): boolean | null {
    return this.truth.get(key) ?? null;
  }
  setTruth(key: string, v: boolean): void {
    this.truth.set(key, v);
  }
  clearTruth(): void {
    this.truth.clear();
  }

  getFire(key: string): FireState | undefined {
    return this.fires.get(key);
  }
  setFire(key: string, s: FireState): void {
    this.fires.set(key, s);
  }
  clearFires(): void {
    this.fires.clear();
  }

  getMonitoredSymbols(): Set<string> {
    const set = new Set<string>();
    for (const alert of this.alerts.values()) {
      if (alert.status === "active" && alert.target === "symbol" && alert.symbol) {
        set.add(alert.symbol.toUpperCase());
      }
    }
    return set;
  }

  getMonitoredChannels(): Set<string> {
    const set = new Set<string>();
    for (const alert of this.alerts.values()) {
      if (alert.status === "active" && alert.target === "symbol" && alert.symbol) {
        set.add(`${alert.symbol.toUpperCase()}:${alert.timeframe}`);
      }
    }
    return set;
  }

  private unindex(alert: Alert): void {
    if (alert.target === "symbol" && alert.symbol) {
      const key = alert.symbol.toUpperCase();
      const set = this.symbolIndex.get(key);
      set?.delete(alert.id);
      if (set && set.size === 0) this.symbolIndex.delete(key);
    }
  }

  private clearAlertState(id: string): void {
    const prefix = `${id}|`;
    for (const k of [...this.truth.keys()]) if (k.startsWith(prefix)) this.truth.delete(k);
    for (const k of [...this.fires.keys()]) if (k.startsWith(prefix)) this.fires.delete(k);
  }
}
