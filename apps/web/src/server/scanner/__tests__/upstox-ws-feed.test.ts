/**
 * Unit tests for UpstoxWsFeed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UpstoxWsFeed, type UpstoxFeedStatus } from "../upstox-ws-feed.js";
import type { LtpcTick } from "../feed-decoder.js";

// Mock WebSocket class
class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static OPEN = 1;
  static CLOSED = 3;

  url: string;
  readyState = MockWebSocket.OPEN;
  binaryType = "blob";
  sentData: Array<string | ArrayBuffer | Uint8Array> = [];

  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
    // Simulate async open on next tick
    setTimeout(() => {
      this.onopen?.();
    }, 10);
  }

  send(data: string | ArrayBuffer | Uint8Array): void {
    this.sentData.push(data);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

describe("UpstoxWsFeed", () => {
  const originalFetch = globalThis.fetch;
  const originalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    // @ts-expect-error Mocking global WebSocket
    globalThis.WebSocket = MockWebSocket;
    vi.useFakeTimers();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.WebSocket = originalWebSocket;
    vi.useRealTimers();
  });

  it("authorizes, connects with binaryType arraybuffer, and sends binary subscription", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: { authorized_redirect_uri: "wss://feed.upstox.com/v3" },
      }),
    });

    const receivedTicks: LtpcTick[] = [];
    const statuses: UpstoxFeedStatus[] = [];

    const feed = new UpstoxWsFeed({
      onTick: (tick) => receivedTicks.push(tick),
      onStatus: (status) => statuses.push(status),
    });

    feed.setToken("fake-token");
    feed.subscribe(["NSE_EQ|INE002A01018", "NSE_INDEX|Nifty 50"]);

    // Allow authorize fetch and socket open
    await vi.runAllTimersAsync();

    expect(statuses).toContain("connecting");
    expect(statuses).toContain("connected");

    const ws = MockWebSocket.instances[0]!;
    expect(ws.url).toBe("wss://feed.upstox.com/v3");
    expect(ws.binaryType).toBe("arraybuffer");

    // Verify subscription was sent as binary (Uint8Array)
    expect(ws.sentData.length).toBe(1);
    const sent = ws.sentData[0]!;
    expect(sent instanceof Uint8Array).toBe(true);

    const decodedPayload = JSON.parse(new TextDecoder().decode(sent as Uint8Array));
    expect(decodedPayload.method).toBe("sub");
    expect(decodedPayload.data.mode).toBe("ltpc");
    expect(decodedPayload.data.instrumentKeys).toEqual([
      "NSE_EQ|INE002A01018",
      "NSE_INDEX|Nifty 50",
    ]);

    feed.dispose();
  });

  it("chunks subscriptions into batches of max 200 keys", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: { authorized_redirect_uri: "wss://feed.upstox.com/v3" },
      }),
    });

    const feed = new UpstoxWsFeed({
      onTick: () => {},
    });

    feed.setToken("fake-token");
    const keys350 = Array.from({ length: 350 }, (_, i) => `NSE_EQ|STOCK${i}`);
    feed.subscribe(keys350);

    await vi.runAllTimersAsync();

    const ws = MockWebSocket.instances[0]!;
    expect(ws.sentData.length).toBe(2); // 200 in first, 150 in second

    const first = JSON.parse(new TextDecoder().decode(ws.sentData[0] as Uint8Array));
    const second = JSON.parse(new TextDecoder().decode(ws.sentData[1] as Uint8Array));
    expect(first.data.instrumentKeys.length).toBe(200);
    expect(second.data.instrumentKeys.length).toBe(150);

    feed.dispose();
  });

  it("clears token and closes socket on clearToken()", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: { authorized_redirect_uri: "wss://feed.upstox.com/v3" },
      }),
    });

    const feed = new UpstoxWsFeed({ onTick: () => {} });
    feed.setToken("fake-token");
    feed.subscribe(["NSE_EQ|INE002A01018"]);

    await vi.runAllTimersAsync();
    expect(feed.isConnected).toBe(true);

    feed.clearToken();
    expect(feed.isConnected).toBe(false);
  });

  // ─── Demand gating (an accepted socket pins the owning Durable Object) ────

  it("closes the socket when the last instrument is released", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: { authorized_redirect_uri: "wss://feed.upstox.com/v3" },
      }),
    });

    const feed = new UpstoxWsFeed({ onTick: () => {} });
    feed.setToken("fake-token");
    feed.subscribe(["NSE_EQ|INE002A01018"]);

    await vi.runAllTimersAsync();
    const ws = MockWebSocket.instances[0]!;
    expect(feed.isConnected).toBe(true);

    // Releasing every instrument must tear the socket down, not just clear the
    // key list. Otherwise ChartDO/ScannerDO stay resident after the last client
    // disconnects and bill their 128 MB floor indefinitely.
    feed.subscribe([]);

    expect(ws.readyState).toBe(MockWebSocket.CLOSED);
    expect(feed.isConnected).toBe(false);
  });

  it("does not reconnect after the subscription set is emptied", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: { authorized_redirect_uri: "wss://feed.upstox.com/v3" },
      }),
    });

    const feed = new UpstoxWsFeed({ onTick: () => {} });
    feed.setToken("fake-token");
    feed.subscribe(["NSE_EQ|INE002A01018"]);
    await vi.runAllTimersAsync();

    feed.subscribe([]);
    await vi.runAllTimersAsync();

    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it("revives after an idle teardown when a new subscription arrives", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: { authorized_redirect_uri: "wss://feed.upstox.com/v3" },
      }),
    });

    const feed = new UpstoxWsFeed({ onTick: () => {} });
    feed.setToken("fake-token");
    feed.subscribe(["NSE_EQ|INE002A01018"]);
    await vi.runAllTimersAsync();
    feed.subscribe([]);

    feed.subscribe(["NSE_EQ|INE002A01018"]);
    await vi.runAllTimersAsync();

    expect(MockWebSocket.instances).toHaveLength(2);
    expect(feed.isConnected).toBe(true);
  });
});
