import { describe, expect, it, vi } from "vitest";
import { ChartConnector } from "../chart-connector.js";

function createMockWebSocket() {
  const sentMessages: string[] = [];
  const listeners: Record<string, ((event?: any) => void)[]> = {};

  return {
    readyState: 1, // OPEN
    send: vi.fn((msg: string) => {
      sentMessages.push(msg);
    }),
    close: vi.fn(() => {
      // simulate close
    }),
    accept: vi.fn(),
    addEventListener: vi.fn((event: string, cb: (event?: any) => void) => {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
    }),
    getSentMessages: () => sentMessages,
    triggerClose: () => {
      listeners["close"]?.forEach((cb) => cb());
    },
  };
}

describe("ChartConnector", () => {
  it("subscribes to channels on initial connection", async () => {
    const mockWs = createMockWebSocket();
    const mockChartStub = {
      fetch: vi.fn(async () => ({
        webSocket: mockWs as unknown as WebSocket,
      })),
    };

    const connector = new ChartConnector({} as any, mockChartStub as any);
    await connector.syncSubscriptions(new Set(["NSE:RELIANCE:5m", "NSE:INFY:15m"]));

    const sent = mockWs.getSentMessages().map((m) => JSON.parse(m));
    expect(sent).toEqual([
      { type: "subscribe", ticker: "NSE:RELIANCE", timeframe: "5m" },
      { type: "subscribe", ticker: "NSE:INFY", timeframe: "15m" },
    ]);
  });

  it("resubscribes all active channels upon reconnect", async () => {
    let currentWs = createMockWebSocket();
    const createdSockets = [currentWs];

    const mockChartStub = {
      fetch: vi.fn(async () => {
        const nextWs = createMockWebSocket();
        createdSockets.push(nextWs);
        return { webSocket: nextWs as unknown as WebSocket };
      }),
    };

    const connector = new ChartConnector({} as any, mockChartStub as any);

    // Initial subscription
    await connector.syncSubscriptions(new Set(["NSE:TCS:1m", "NSE:WIPRO:5m"]));

    // Socket 2 is the connected socket from fetch
    const firstSocket = createdSockets[1];
    expect(firstSocket).toBeDefined();
    expect(firstSocket?.getSentMessages()).toHaveLength(2);

    // Simulate socket disconnect
    firstSocket?.triggerClose();

    // Reconnect with same channels (as done in scheduleReconnect)
    await connector.syncSubscriptions(new Set(["NSE:TCS:1m", "NSE:WIPRO:5m"]));

    // A third socket was created by fetch on reconnect
    const secondSocket = createdSockets[2];
    expect(secondSocket).toBeDefined();

    // Both channels MUST be re-sent to the new socket
    const resent = secondSocket?.getSentMessages().map((m) => JSON.parse(m));
    expect(resent).toEqual([
      { type: "subscribe", ticker: "NSE:TCS", timeframe: "1m" },
      { type: "subscribe", ticker: "NSE:WIPRO", timeframe: "5m" },
    ]);
  });

  it("disconnectAll clears subscriptions and closes connection", async () => {
    const mockWs = createMockWebSocket();
    const mockChartStub = {
      fetch: vi.fn(async () => ({
        webSocket: mockWs as unknown as WebSocket,
      })),
    };

    const connector = new ChartConnector({} as any, mockChartStub as any);
    await connector.syncSubscriptions(new Set(["NSE:INFY:1D"]));
    expect(connector.getActiveSubscriptions().size).toBe(1);

    connector.disconnectAll();
    expect(connector.getActiveSubscriptions().size).toBe(0);
    expect(mockWs.close).toHaveBeenCalled();
  });
});
