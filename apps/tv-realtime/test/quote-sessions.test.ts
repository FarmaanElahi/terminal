import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { QuoteSessionPool } from "../src/quote-sessions";
import { loadConfig, type Config } from "../src/protocol";

function mkCfg(overrides: Partial<Config> = {}): Config {
  return {
    ...loadConfig({} as never),
    ...overrides,
  };
}

function captureSender() {
  const sent: unknown[] = [];
  const fn = (msg: unknown | unknown[]) => {
    if (Array.isArray(msg)) sent.push(...msg);
    else sent.push(msg);
    return true;
  };
  return { fn, sent };
}

describe("QuoteSessionPool", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("ref-counts and only emits subscribe on 0→1", () => {
    const cfg = mkCfg({ maxSessionSymbols: 10 });
    const { fn, sent } = captureSender();
    const pool = new QuoteSessionPool(cfg, fn);
    pool.onUpstreamReady();

    const first = pool.subscribe(["NSE:RELIANCE"]);
    expect(first).toEqual(["NSE:RELIANCE"]);
    // create_session + set_fields + add_symbols
    expect(sent.map((m: any) => m.m)).toEqual([
      "quote_create_session",
      "quote_set_fields",
      "quote_add_symbols",
    ]);

    sent.length = 0;
    const second = pool.subscribe(["NSE:RELIANCE"]);
    expect(second).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("grace-period defers unsubscribe and cancels on re-subscribe", () => {
    const cfg = mkCfg({ maxSessionSymbols: 10, unsubscribeGraceMs: 30_000 });
    const { fn, sent } = captureSender();
    const pool = new QuoteSessionPool(cfg, fn);
    pool.onUpstreamReady();

    pool.subscribe(["NSE:RELIANCE"]);
    pool.subscribe(["NSE:RELIANCE"]); // ref = 2
    sent.length = 0;

    pool.unsubscribe(["NSE:RELIANCE"]); // ref = 1 → no grace
    expect(sent).toEqual([]);
    pool.unsubscribe(["NSE:RELIANCE"]); // ref = 0 → grace pending
    expect(sent).toEqual([]);
    expect(pool.isSubscribed("NSE:RELIANCE")).toBe(false);

    // Re-subscribe within grace window
    vi.advanceTimersByTime(10_000);
    pool.subscribe(["NSE:RELIANCE"]);
    // No new upstream subscribe; it was still attached
    expect(sent).toEqual([]);

    // Advance past original grace window — nothing should happen
    vi.advanceTimersByTime(25_000);
    expect(sent).toEqual([]);
    expect(pool.allSubscribedSymbols()).toEqual(["NSE:RELIANCE"]);
  });

  it("grace-period fires when no one resubscribes", () => {
    const cfg = mkCfg({ maxSessionSymbols: 10, unsubscribeGraceMs: 30_000 });
    const { fn, sent } = captureSender();
    const pool = new QuoteSessionPool(cfg, fn);
    pool.onUpstreamReady();

    pool.subscribe(["NSE:RELIANCE"]);
    sent.length = 0;
    pool.unsubscribe(["NSE:RELIANCE"]);

    vi.advanceTimersByTime(29_999);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(2);
    const types = sent.map((m: any) => m.m);
    expect(types).toEqual(["quote_remove_symbols", "quote_delete_session"]);
  });

  it("spills into new session when exceeding maxSessionSymbols", () => {
    const cfg = mkCfg({ maxSessionSymbols: 3 });
    const { fn, sent } = captureSender();
    const pool = new QuoteSessionPool(cfg, fn);
    pool.onUpstreamReady();

    pool.subscribe(["A", "B", "C", "D", "E", "F", "G"]);
    const stats = pool.stats();
    expect(stats.sessions.length).toBe(3);
    expect(stats.sessions.map((s) => s.count).sort()).toEqual([1, 3, 3]);
    expect(stats.activeSymbols).toBe(7);

    // Check we issued the right number of create_session calls
    const createCount = sent.filter((m: any) => m.m === "quote_create_session").length;
    expect(createCount).toBe(3);
  });

  it("restores sessions on upstream reconnect", () => {
    const cfg = mkCfg({ maxSessionSymbols: 2 });
    const { fn, sent } = captureSender();
    const pool = new QuoteSessionPool(cfg, fn);

    pool.onUpstreamReady();
    pool.subscribe(["A", "B", "C"]);
    sent.length = 0;

    pool.onUpstreamDisconnect();
    pool.onUpstreamReady();

    // Should re-create both sessions and re-add their symbols.
    const kinds = sent.map((m: any) => m.m);
    expect(kinds.filter((k) => k === "quote_create_session").length).toBe(2);
    expect(kinds.filter((k) => k === "quote_set_fields").length).toBe(2);
    expect(kinds.filter((k) => k === "quote_add_symbols").length).toBe(2);
  });

  it("drops session when last symbol leaves after grace", () => {
    const cfg = mkCfg({ maxSessionSymbols: 5, unsubscribeGraceMs: 1_000 });
    const { fn, sent } = captureSender();
    const pool = new QuoteSessionPool(cfg, fn);
    pool.onUpstreamReady();

    pool.subscribe(["A"]);
    pool.unsubscribe(["A"]);
    sent.length = 0;
    vi.advanceTimersByTime(1_001);
    expect(sent.map((m: any) => m.m)).toEqual([
      "quote_remove_symbols",
      "quote_delete_session",
    ]);
    expect(pool.stats().sessions).toEqual([]);
  });

  it("reset() clears every session so nothing is re-subscribed on the next upstream", () => {
    const cfg = mkCfg({ maxSessionSymbols: 5 });
    const { fn, sent } = captureSender();
    const pool = new QuoteSessionPool(cfg, fn);
    pool.onUpstreamReady();

    pool.subscribe(["A", "B"]);
    expect(pool.allSubscribedSymbols()).toEqual(["A", "B"]);

    pool.reset();
    expect(pool.stats().sessions).toEqual([]);
    expect(pool.allSubscribedSymbols()).toEqual([]);

    // A later upstream connect must not resurrect the old symbols.
    sent.length = 0;
    pool.onUpstreamReady();
    expect(sent).toEqual([]);
  });
});
