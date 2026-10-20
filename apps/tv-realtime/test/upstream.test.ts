/**
 * Regression tests for the tv-realtime upstream lifecycle.
 *
 * The TradingView WebSocket used to stay connected (and keep reconnecting)
 * after the last browser client disconnected, which pinned the Durable Object
 * in memory for hours after the chart was closed. `close()` now runs on idle
 * and `reopen()` revives the upstream for the next session.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../src/protocol";
import { UpstreamClient } from "../src/upstream";

class FakeUpstreamSocket {
  static instances: FakeUpstreamSocket[] = [];

  accepted = false;
  closed = false;
  sent: unknown[] = [];
  private readonly listeners = new Map<string, Array<(ev: unknown) => void>>();

  constructor() {
    FakeUpstreamSocket.instances.push(this);
  }

  accept(): void {
    this.accepted = true;
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  send(_data: string): void {
    this.sent.push(_data);
  }

  close(): void {
    this.closed = true;
    for (const fn of this.listeners.get("close") ?? []) fn({});
  }
}

const cfg: Config = {
  maxSessionSymbols: 300,
  unsubscribeGraceMs: 30_000,
  defaultFields: ["lp"],
  upstreamUrl: "wss://data.tradingview.test/socket",
  upstreamOrigin: "https://www.tradingview.test",
  upstreamUserAgent: "test",
  upstreamAuthToken: "token",
  upstreamLocale: ["en"],
  upstreamTimezone: "Asia/Kolkata",
  reconnectMinMs: 10,
  reconnectMaxMs: 50,
  httpChartIdleTtlMs: 180_000,
  httpQuoteWaitMs: 5_000,
  upstreamReadyTimeoutMs: 1_000,
  corsAllowOrigin: "*",
};

function handlers() {
  return { onReady: () => undefined, onFrame: () => undefined, onDisconnect: () => undefined };
}

describe("UpstreamClient demand lifecycle", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    FakeUpstreamSocket.instances = [];
    globalThis.fetch = vi.fn(async () => ({
      status: 101,
      webSocket: new FakeUpstreamSocket(),
    })) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it("connects lazily and reaches ready", async () => {
    const client = new UpstreamClient(cfg, handlers());
    client.connect();
    await client.waitUntilReady(500);

    expect(client.currentState).toBe("ready");
    expect(FakeUpstreamSocket.instances).toHaveLength(1);
    expect(FakeUpstreamSocket.instances[0]?.accepted).toBe(true);
  });

  it("closes the socket and stops reconnecting when idle", async () => {
    const client = new UpstreamClient(cfg, handlers());
    client.connect();
    await client.waitUntilReady(500);

    client.close();
    expect(FakeUpstreamSocket.instances[0]?.closed).toBe(true);
    expect(client.currentState).toBe("closed");

    const fetchesAfterClose = (globalThis.fetch as unknown as { mock: { calls: unknown[] } }).mock
      .calls.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(
      (globalThis.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length,
    ).toBe(fetchesAfterClose);
  });

  it("revives the upstream on the next client session", async () => {
    const client = new UpstreamClient(cfg, handlers());
    client.connect();
    await client.waitUntilReady(500);
    client.close();

    client.reopen();
    await client.waitUntilReady(500);

    expect(client.currentState).toBe("ready");
    expect(FakeUpstreamSocket.instances).toHaveLength(2);
  });

  it("revives the upstream when a request waits for readiness", async () => {
    const client = new UpstreamClient(cfg, handlers());
    client.connect();
    await client.waitUntilReady(500);
    client.close();

    await client.waitUntilReady(500);
    expect(client.currentState).toBe("ready");
  });
});
