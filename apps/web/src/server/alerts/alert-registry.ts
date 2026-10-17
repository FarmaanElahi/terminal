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
  /** alertId -> Set of symbols for list alerts */
  private readonly listAlertSymbols = new Map<string, Set<string>>();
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
    this.listAlertSymbols.clear();
    for (const a of alerts) this.addOrUpdate(a);
  }

  addOrUpdate(alert: Alert): void {
    const prev = this.alerts.get(alert.id);
    if (prev) this.unindex(prev);
    this.alerts.set(alert.id, alert);
    if (alert.status === "active" && alert.target === "symbol" && alert.symbol) {
      this.indexSymbol(alert.symbol, alert.id);
    }
    // Editing the rule invalidates edge state.
    if (prev && (prev.formula !== alert.formula || prev.symbol !== alert.symbol)) {
      this.clearAlertState(alert.id);
    }
  }

  indexListSymbols(alertId: string, symbols: string[]): void {
    const existing = this.listAlertSymbols.get(alertId);
    if (existing) {
      for (const sym of existing) {
        this.unindexSymbol(sym, alertId);
      }
    }
    const alert = this.alerts.get(alertId);
    if (!alert || alert.status !== "active") {
      this.listAlertSymbols.delete(alertId);
      return;
    }
    const newSet = new Set<string>();
    for (const sym of symbols) {
      this.indexSymbol(sym, alertId);
      newSet.add(sym.toUpperCase());
    }
    this.listAlertSymbols.set(alertId, newSet);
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
    if (!ids || ids.size === 0) return [];
    const out: Alert[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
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
      if (alert.status !== "active") continue;
      if (alert.target === "symbol" && alert.symbol) {
        const tf = alert.alertType === "price" ? "T" : alert.timeframe;
        set.add(`${alert.symbol.toUpperCase()}:${tf}`);
      } else if (alert.target === "list") {
        const listSymbols = this.listAlertSymbols.get(alert.id);
        if (listSymbols) {
          for (const sym of listSymbols) {
            set.add(`${sym.toUpperCase()}:${alert.timeframe}`);
          }
        }
      }
    }
    return set;
  }

  private indexSymbol(sym: string, alertId: string): void {
    const upper = sym.toUpperCase();
    let set = this.symbolIndex.get(upper);
    if (!set) this.symbolIndex.set(upper, (set = new Set()));
    set.add(alertId);

    if (upper.includes(":")) {
      const bare = upper.split(":")[1] ?? "";
      if (bare) {
        let bSet = this.symbolIndex.get(bare);
        if (!bSet) this.symbolIndex.set(bare, (bSet = new Set()));
        bSet.add(alertId);
      }
    } else {
      const nse = `NSE:${upper}`;
      let nSet = this.symbolIndex.get(nse);
      if (!nSet) this.symbolIndex.set(nse, (nSet = new Set()));
      nSet.add(alertId);
    }
  }

  private unindex(alert: Alert): void {
    if (alert.target === "symbol" && alert.symbol) {
      this.unindexSymbol(alert.symbol, alert.id);
    } else if (alert.target === "list") {
      const indexed = this.listAlertSymbols.get(alert.id);
      if (indexed) {
        for (const sym of indexed) {
          this.unindexSymbol(sym, alert.id);
        }
        this.listAlertSymbols.delete(alert.id);
      }
    }
  }

  private unindexSymbol(sym: string, alertId: string): void {
    const upper = sym.toUpperCase();
    this.symbolIndex.get(upper)?.delete(alertId);
    if (upper.includes(":")) {
      const bare = upper.split(":")[1] ?? "";
      if (bare) this.symbolIndex.get(bare)?.delete(alertId);
    } else {
      this.symbolIndex.get(`NSE:${upper}`)?.delete(alertId);
    }
  }

  private clearAlertState(id: string): void {
    const prefix = `${id}|`;
    for (const k of [...this.truth.keys()]) if (k.startsWith(prefix)) this.truth.delete(k);
    for (const k of [...this.fires.keys()]) if (k.startsWith(prefix)) this.fires.delete(k);
  }
}
