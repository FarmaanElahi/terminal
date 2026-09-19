import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QuoteData } from "../lib/protocol.js";
import { QuoteHub } from "./quote-hub.js";
import type { UpstoxQuoteProvider } from "./upstox/upstox-quote-provider.js";
import type { ProxyClientMsg } from "./ws-client.js";

class MockUpstoxProvider {
  public subCalls: string[] = [];
  public unsubCalls: string[] = [];
  public canHandleSet = new Set<string>(["NSE:NIFTY", "NSE:RELIANCE"]);

  canHandle(symbol: string): boolean {
    return this.canHandleSet.has(symbol);
  }

  subscribe(symbol: string): boolean {
    this.subCalls.push(symbol);
    return true;
  }

  unsubscribe(symbol: string): void {
    this.unsubCalls.push(symbol);
  }
}

describe("QuoteHub", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it("routes Indian symbols to Upstox when active, and foreign symbols to TradingView", () => {
    const sentToTv: ProxyClientMsg[] = [];
    const proxySend = (msg: ProxyClientMsg): void => {
      sentToTv.push(msg);
    };
    const onQuote = vi.fn();
    const upstox = new MockUpstoxProvider();

    const hub = new QuoteHub(proxySend, onQuote, {
      upstoxProvider: upstox as unknown as UpstoxQuoteProvider,
      upstoxActive: true,
      unsubscribeGraceMs: 1000,
    });

    // Subscribe client 1 to an Indian symbol and a US symbol
    hub.subscribe("c1", ["NSE:RELIANCE", "NASDAQ:AAPL"]);

    expect(upstox.subCalls).toEqual(["NSE:RELIANCE"]);
    expect(sentToTv).toEqual([{ type: "subscribe", symbols: ["NASDAQ:AAPL"] }]);
  });

  it("falls back to TradingView when Upstox is inactive", () => {
    const sentToTv: ProxyClientMsg[] = [];
    const proxySend = (msg: ProxyClientMsg): void => {
      sentToTv.push(msg);
    };
    const onQuote = vi.fn();
    const upstox = new MockUpstoxProvider();

    const hub = new QuoteHub(proxySend, onQuote, {
      upstoxProvider: upstox as unknown as UpstoxQuoteProvider,
      upstoxActive: false,
      unsubscribeGraceMs: 1000,
    });

    hub.subscribe("c1", ["NSE:RELIANCE"]);

    expect(upstox.subCalls).toHaveLength(0);
    expect(sentToTv).toEqual([{ type: "subscribe", symbols: ["NSE:RELIANCE"] }]);
  });

  it("dynamically re-routes symbols when Upstox token is activated or deactivated", () => {
    const sentToTv: ProxyClientMsg[] = [];
    const proxySend = (msg: ProxyClientMsg): void => {
      sentToTv.push(msg);
    };
    const onQuote = vi.fn();
    const upstox = new MockUpstoxProvider();

    const hub = new QuoteHub(proxySend, onQuote, {
      upstoxProvider: upstox as unknown as UpstoxQuoteProvider,
      upstoxActive: false,
      unsubscribeGraceMs: 1000,
    });

    hub.subscribe("c1", ["NSE:RELIANCE"]);
    expect(sentToTv).toEqual([{ type: "subscribe", symbols: ["NSE:RELIANCE"] }]);

    // User logs into Upstox
    hub.setUpstoxActive(true);

    expect(upstox.subCalls).toEqual(["NSE:RELIANCE"]);
    expect(sentToTv).toContainEqual({
      type: "unsubscribe",
      symbols: ["NSE:RELIANCE"],
    });

    // Token expires
    hub.setUpstoxActive(false);

    expect(upstox.unsubCalls).toEqual(["NSE:RELIANCE"]);
    expect(sentToTv[sentToTv.length - 1]).toEqual({
      type: "subscribe",
      symbols: ["NSE:RELIANCE"],
    });
  });

  it("delivers cached quote snapshot immediately to new subscribers", () => {
    const proxySend = vi.fn();
    const onQuote = vi.fn();
    const hub = new QuoteHub(proxySend, onQuote);

    // First subscriber gets data from upstream
    hub.subscribe("c1", ["NSE:TCS"]);
    const quote: QuoteData = { lp: 3900, ch: 15, chp: 0.38 };
    hub.dispatchQuote("NSE:TCS", quote);

    expect(onQuote).toHaveBeenCalledWith("c1", "NSE:TCS", quote);

    // Second subscriber subscribes later
    hub.subscribe("c2", ["NSE:TCS"]);

    // Immediate snapshot delivery to c2
    expect(onQuote).toHaveBeenCalledWith("c2", "NSE:TCS", quote);
  });

  it("applies unsubscribe grace period to avoid upstream churn", () => {
    const sentToTv: ProxyClientMsg[] = [];
    const proxySend = (msg: ProxyClientMsg): void => {
      sentToTv.push(msg);
    };
    const onQuote = vi.fn();
    const upstox = new MockUpstoxProvider();

    const hub = new QuoteHub(proxySend, onQuote, {
      upstoxProvider: upstox as unknown as UpstoxQuoteProvider,
      upstoxActive: true,
      unsubscribeGraceMs: 2000,
    });

    hub.subscribe("c1", ["NSE:RELIANCE"]);
    expect(upstox.subCalls).toEqual(["NSE:RELIANCE"]);

    // Virtual-scroll unmounts row
    hub.unsubscribe("c1", ["NSE:RELIANCE"]);
    expect(upstox.unsubCalls).toHaveLength(0); // In grace period

    // 1 second later: virtual-scroll scrolls back into view
    vi.advanceTimersByTime(1000);
    hub.subscribe("c1", ["NSE:RELIANCE"]);

    // Advance past grace duration
    vi.advanceTimersByTime(3000);

    // No unsub was ever sent because the grace period protected it!
    expect(upstox.unsubCalls).toHaveLength(0);

    // Now truly unsubscribe and allow grace timer to expire
    hub.unsubscribe("c1", ["NSE:RELIANCE"]);
    vi.advanceTimersByTime(2001);

    expect(upstox.unsubCalls).toEqual(["NSE:RELIANCE"]);
  });
});
