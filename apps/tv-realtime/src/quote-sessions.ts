import type { Config } from "./protocol";

const BATCH_CHUNK_SIZE = 200;

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Tracks per-ticker ref counts with deferred unsubscribe, and distributes the
 * currently-active tickers across one or more upstream `qs_*` sessions (≤
 * cfg.maxSessionSymbols each).
 *
 * All upstream-side effects flow through the injected `send` callback, which
 * accepts a TradingView wire message (or array of messages). The pool never
 * imports the upstream client directly — tests can pass a mock.
 */
export class QuoteSessionPool {
  private readonly refCounts = new Map<string, number>();
  private readonly graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly symbolToSession = new Map<string, string>();
  private readonly sessions = new Map<string, Set<string>>(); // qs_id -> symbols
  private nextSessionId = 1;
  private upstreamReady = false;

  constructor(
    private readonly cfg: Config,
    private readonly send: (msg: unknown | unknown[]) => boolean,
  ) {}

  /** Call when upstream finishes handshake. Re-creates sessions + re-adds symbols. */
  onUpstreamReady(): void {
    this.upstreamReady = true;
    // Re-create every non-empty session on the wire, chunked to avoid oversized frames.
    for (const [qsId, symbols] of this.sessions) {
      this.sendSessionCreate(qsId);
      const arr = [...symbols];
      for (const chunk of chunkArray(arr, BATCH_CHUNK_SIZE)) {
        this.send({ m: "quote_add_symbols", p: [qsId, ...chunk] });
      }
    }
  }

  /** Upstream dropped; forget session->wire state but keep logical ref-counts. */
  onUpstreamDisconnect(): void {
    this.upstreamReady = false;
  }

  /**
   * Register interest in these symbols. Returns the subset that transitioned
   * from 0 refs to 1 (newly activated upstream).
   *
   * Symbols are batched per session before sending to TradingView — subscribing
   * thousands of symbols sends one chunked message per session rather than one
   * message per symbol, avoiding upstream rate-limiting.
   */
  subscribe(symbols: string[]): string[] {
    const newlyActive: string[] = [];
    // Collect pending wire adds per session so we can batch them.
    const pendingAdds = new Map<string, string[]>();

    for (const sym of symbols) {
      this.cancelGrace(sym);
      const next = (this.refCounts.get(sym) ?? 0) + 1;
      this.refCounts.set(sym, next);
      if (next === 1 && !this.symbolToSession.has(sym)) {
        const qsId = this.assignToSession(sym);
        newlyActive.push(sym);
        if (this.upstreamReady) {
          const pending = pendingAdds.get(qsId) ?? [];
          pending.push(sym);
          pendingAdds.set(qsId, pending);
        }
      }
    }

    // Flush per-session in BATCH_CHUNK_SIZE chunks.
    for (const [qsId, syms] of pendingAdds) {
      for (const chunk of chunkArray(syms, BATCH_CHUNK_SIZE)) {
        this.send({ m: "quote_add_symbols", p: [qsId, ...chunk] });
      }
    }

    return newlyActive;
  }

  /**
   * Decrement ref counts. Symbols reaching 0 are scheduled for upstream
   * unsubscribe after `unsubscribeGraceMs`; if re-subscribed before the timer
   * fires, they stay attached with no wire churn.
   */
  unsubscribe(symbols: string[]): void {
    for (const sym of symbols) {
      const cur = this.refCounts.get(sym);
      if (!cur) continue;
      if (cur > 1) {
        this.refCounts.set(sym, cur - 1);
        continue;
      }
      this.refCounts.set(sym, 0);
      this.scheduleGrace(sym);
    }
  }

  /** Returns `true` if any client currently holds a ref for this symbol. */
  isSubscribed(symbol: string): boolean {
    return (this.refCounts.get(symbol) ?? 0) > 0;
  }

  stats(): { sessions: { id: string; count: number }[]; activeSymbols: number } {
    return {
      sessions: [...this.sessions].map(([id, s]) => ({ id, count: s.size })),
      activeSymbols: [...this.refCounts.values()].filter((n) => n > 0).length,
    };
  }

  /** For health / debug endpoints. */
  allSubscribedSymbols(): string[] {
    const out: string[] = [];
    for (const [sym, n] of this.refCounts) if (n > 0) out.push(sym);
    return out;
  }

  /** Flush every pending grace timer (e.g. on DO shutdown). Does not send wire msgs. */
  flushGraceTimers(): void {
    for (const t of this.graceTimers.values()) clearTimeout(t);
    this.graceTimers.clear();
  }

  /**
   * Drop all session state. Used when the last client disconnects and the
   * upstream is closed: no client is watching, so nothing should be
   * re-subscribed on the next upstream connection.
   */
  reset(): void {
    this.flushGraceTimers();
    this.refCounts.clear();
    this.symbolToSession.clear();
    this.sessions.clear();
    this.upstreamReady = false;
  }

  // --- internal ---

  private scheduleGrace(sym: string): void {
    this.cancelGrace(sym);
    const timer = setTimeout(() => {
      this.graceTimers.delete(sym);
      // Double-check the ref count is still zero — a late re-subscribe may
      // have already resurrected it.
      if ((this.refCounts.get(sym) ?? 0) > 0) return;
      this.detach(sym);
    }, this.cfg.unsubscribeGraceMs);
    this.graceTimers.set(sym, timer);
  }

  private cancelGrace(sym: string): void {
    const t = this.graceTimers.get(sym);
    if (t) {
      clearTimeout(t);
      this.graceTimers.delete(sym);
    }
  }

  /**
   * Assigns sym to an existing session with capacity, or creates a new one.
   * Does NOT send any wire message — callers batch the sends.
   */
  private assignToSession(sym: string): string {
    let target: { id: string; symbols: Set<string> } | null = null;
    for (const [id, symbols] of this.sessions) {
      if (symbols.size < this.cfg.maxSessionSymbols) {
        target = { id, symbols };
        break;
      }
    }
    if (!target) {
      const id = `qs_${this.nextSessionId++}`;
      const symbols = new Set<string>();
      this.sessions.set(id, symbols);
      target = { id, symbols };
      if (this.upstreamReady) this.sendSessionCreate(id);
    }
    target.symbols.add(sym);
    this.symbolToSession.set(sym, target.id);
    return target.id;
  }

  private detach(sym: string): void {
    const qsId = this.symbolToSession.get(sym);
    if (!qsId) return;
    const symbols = this.sessions.get(qsId);
    this.symbolToSession.delete(sym);
    this.refCounts.delete(sym);
    if (!symbols) return;
    symbols.delete(sym);
    if (this.upstreamReady) {
      this.send({ m: "quote_remove_symbols", p: [qsId, sym] });
    }
    if (symbols.size === 0) {
      this.sessions.delete(qsId);
      if (this.upstreamReady) {
        this.send({ m: "quote_delete_session", p: [qsId] });
      }
    }
  }

  private sendSessionCreate(qsId: string): void {
    this.send([
      { m: "quote_create_session", p: [qsId] },
      { m: "quote_set_fields", p: [qsId, ...this.cfg.defaultFields] },
    ]);
  }
}
