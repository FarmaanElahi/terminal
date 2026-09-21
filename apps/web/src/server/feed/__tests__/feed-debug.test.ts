/**
 * Unit tests for Upstox Feed Diagnostics & Telemetry
 * Covers:
 * 1. Close code explanations & fault analysis (explainCloseCode)
 * 2. JWT token expiry decoding (parseJwtInfo)
 * 3. UpstoxFeed debug event lifecycle (onDebug listener, setToken, clearToken)
 * 4. FeedDO isolated debug message dispatch (sub_debug, unsub_debug, set_debug, history replay)
 * Zero non-null assertions (!).
 */

import { describe, expect, it, vi } from "vitest";

// Mock cloudflare:workers for DurableObject base class
vi.mock("cloudflare:workers", () => {
  return {
    DurableObject: class MockDurableObject {
      ctx: any;
      env: any;
      constructor(ctx: any, env: any) {
        this.ctx = ctx;
        this.env = env;
      }
    },
  };
});

import {
  explainCloseCode,
  parseJwtInfo,
  UpstoxFeed,
} from "../upstox/UpstoxFeed.js";
import { FeedDO } from "../FeedDO.js";
import type { FeedDebugEvent } from "../feed-protocol.js";

describe("explainCloseCode", () => {
  it("explains standard WebSocket codes accurately", () => {
    expect(explainCloseCode(1000)).toContain("Normal closure");
    expect(explainCloseCode(1001)).toContain("Going away");
    expect(explainCloseCode(1006)).toContain("Abnormal closure");
    expect(explainCloseCode(1006)).toContain("TCP socket was dropped abruptly");
    expect(explainCloseCode(1008)).toContain("Policy violation");
    expect(explainCloseCode(1008)).toContain("authentication failure");
  });

  it("explains Upstox custom close codes", () => {
    expect(explainCloseCode(4001)).toContain("Upstox Auth Error");
    expect(explainCloseCode(4002)).toContain("Upstox Bad Request");
    expect(explainCloseCode(4003)).toContain("Upstox Rate Limit");
  });

  it("handles unknown close codes gracefully", () => {
    const res = explainCloseCode(4999);
    expect(res).toContain("4999");
    expect(res).toContain("unrecognized");
  });
});

describe("parseJwtInfo", () => {
  it("returns null for malformed tokens", () => {
    expect(parseJwtInfo("")).toBeNull();
    expect(parseJwtInfo("not-a-jwt")).toBeNull();
    expect(parseJwtInfo("part1.invalid-base64!#%")).toBeNull();
  });

  it("extracts exp and detects active vs expired tokens", () => {
    const futureSec = Math.floor(Date.now() / 1000) + 3600; // 1 hour in future
    const payloadActive = {
      sub: "user-123",
      exp: futureSec,
    };
    const tokenActive = `header.${btoa(JSON.stringify(payloadActive))}.sig`;
    const infoActive = parseJwtInfo(tokenActive);

    expect(infoActive).not.toBeNull();
    expect(infoActive?.expired).toBe(false);
    expect(infoActive?.exp).toBe(futureSec);
    expect(infoActive?.subject).toBe("user-123");
    expect(infoActive?.remainingMinutes).toBeGreaterThan(50);

    const pastSec = Math.floor(Date.now() / 1000) - 1800; // 30 min ago
    const payloadExpired = {
      sub: "user-expired",
      exp: pastSec,
    };
    const tokenExpired = `header.${btoa(JSON.stringify(payloadExpired))}.sig`;
    const infoExpired = parseJwtInfo(tokenExpired);

    expect(infoExpired).not.toBeNull();
    expect(infoExpired?.expired).toBe(true);
    expect(infoExpired?.remainingMinutes).toBeLessThan(0);
  });
});

describe("UpstoxFeed debug event lifecycle", () => {
  it("emits debug events when setting and clearing token", () => {
    const events: FeedDebugEvent[] = [];
    const feed = new UpstoxFeed({
      onDebug: (evt) => events.push(evt),
    });

    const futureSec = Math.floor(Date.now() / 1000) + 7200;
    const token = `header.${btoa(JSON.stringify({ exp: futureSec }))}.sig`;

    feed.setToken(token);

    expect(events.length).toBeGreaterThanOrEqual(1);
    const tokenEvent = events.find((e) => e.stage === "token");
    expect(tokenEvent).toBeDefined();
    expect(tokenEvent?.level).toBe("info");
    expect(tokenEvent?.summary).toContain("Upstox access token loaded");
    expect(tokenEvent?.data?.expired).toBe(false);

    // Now clear token
    feed.clearToken();
    const clearEvent = events.find((e) => e.summary.includes("cleared"));
    expect(clearEvent).toBeDefined();
    expect(clearEvent?.level).toBe("info");
  });
});

describe("FeedDO debug event telemetry & isolation", () => {
  function createMockWs(): { ws: any; sent: string[] } {
    const sent: string[] = [];
    const ws = {
      send: vi.fn((data: string) => {
        sent.push(data);
      }),
      close: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    return { ws, sent };
  }

  it("handles sub_debug, unsub_debug, set_debug and isolates debug events to opted-in clients only", async () => {
    const mockCtx = {
      acceptWebSocket: vi.fn(),
      getWebSockets: vi.fn(() => []),
    };
    const mockEnv = {
      UPSTOX_ACCESS_TOKEN: "mock-token",
    };

    const feedDO = new FeedDO(mockCtx as any, mockEnv as any);

    // Seed a debug event in history
    // @ts-expect-error accessing private emitDebugEvent
    feedDO.emitDebugEvent({
      id: "seed-dbg-0",
      ts: Date.now(),
      level: "info",
      stage: "client",
      summary: "Server initialized",
    });

    const client1 = createMockWs();
    const client2 = createMockWs();

    const ws1 = client1.ws as unknown as WebSocket;
    const ws2 = client2.ws as unknown as WebSocket;

    // Simulate clients connecting and sending messages
    await feedDO.webSocketMessage(ws1, JSON.stringify({ type: "sub_quotes", symbols: ["NSE:RELIANCE"] }));
    await feedDO.webSocketMessage(ws2, JSON.stringify({ type: "sub_quotes", symbols: ["NSE:INFY"] }));

    // Client 1 opts into debug events
    await feedDO.webSocketMessage(ws1, JSON.stringify({ type: "sub_debug" }));

    // Client 1 should immediately receive feed_debug_history
    const c1History = client1.sent
      .map((s) => JSON.parse(s))
      .find((m) => m.type === "feed_debug_history");
    expect(c1History).toBeDefined();
    expect(Array.isArray(c1History.events)).toBe(true);

    // Client 2 did NOT subscribe to debug, so client 2 should NOT receive feed_debug_history
    const c2History = client2.sent
      .map((s) => JSON.parse(s))
      .find((m) => m.type === "feed_debug_history");
    expect(c2History).toBeUndefined();

    // Now trigger an emitDebugEvent via onDebug or private helper
    // @ts-expect-error accessing private emitDebugEvent for verification
    feedDO.emitDebugEvent({
      id: "test-dbg-1",
      ts: Date.now(),
      level: "error",
      stage: "close",
      summary: "Upstox abnormal closure (1006)",
      detail: "Socket terminated abruptly",
      diagnosis: "TCP drop or proxy cutoff",
    });

    // Verify Client 1 received feed_debug
    const c1Debug = client1.sent
      .map((s) => JSON.parse(s))
      .find((m) => m.type === "feed_debug" && m.event?.id === "test-dbg-1");
    expect(c1Debug).toBeDefined();
    expect(c1Debug.event.level).toBe("error");
    expect(c1Debug.event.summary).toBe("Upstox abnormal closure (1006)");

    // Verify Client 2 NEVER received the debug event (strictly isolated!)
    const c2Debug = client2.sent
      .map((s) => JSON.parse(s))
      .find((m) => m.type === "feed_debug");
    expect(c2Debug).toBeUndefined();

    // Now client 1 unsubs via unsub_debug
    await feedDO.webSocketMessage(ws1, JSON.stringify({ type: "unsub_debug" }));

    client1.sent.length = 0; // reset buffer

    // Emit another debug event
    // @ts-expect-error accessing private emitDebugEvent
    feedDO.emitDebugEvent({
      id: "test-dbg-2",
      ts: Date.now(),
      level: "info",
      stage: "subscription",
      summary: "Subscribed key",
    });

    // Now client 1 should NOT receive it since it unsubscribed
    const c1PostUnsub = client1.sent
      .map((s) => JSON.parse(s))
      .find((m) => m.type === "feed_debug");
    expect(c1PostUnsub).toBeUndefined();

    // Test set_debug with enabled: true
    await feedDO.webSocketMessage(ws2, JSON.stringify({ type: "set_debug", enabled: true }));

    // Emit test-dbg-3
    // @ts-expect-error accessing private emitDebugEvent
    feedDO.emitDebugEvent({
      id: "test-dbg-3",
      ts: Date.now(),
      level: "warn",
      stage: "connection",
      summary: "Reconnecting backoff",
    });

    // Client 2 should now receive test-dbg-3
    const c2PostSetDebug = client2.sent
      .map((s) => JSON.parse(s))
      .find((m) => m.type === "feed_debug" && m.event?.id === "test-dbg-3");
    expect(c2PostSetDebug).toBeDefined();
    expect(c2PostSetDebug.event.stage).toBe("connection");
  });
});
