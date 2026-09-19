import { describe, expect, it } from "vitest";
import protobuf from "protobufjs";
import marketDataFeedJson from "../../proto/MarketDataFeed.json";
import { UpstoxWsClient } from "./upstox-ws-client";

describe("UpstoxWsClient", () => {
  it("initializes Protobuf schema without eval or runtime syntax errors", () => {
    const root = protobuf.Root.fromJSON(marketDataFeedJson as any);
    const FeedResponseType = root.lookupType(
      "com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse",
    );
    expect(FeedResponseType).toBeDefined();

    const sample = {
      type: 1,
      currentTs: 1730000000000,
      feeds: {
        "NSE_INDEX|Nifty 50": {
          ltpc: {
            ltp: 24500.5,
            ltt: 1730000000000,
            ltq: 75,
            cp: 24450.0,
          },
        },
      },
    };

    const buf = FeedResponseType.encode(sample).finish();
    expect(buf.byteLength).toBeGreaterThan(0);

    const decoded = FeedResponseType.decode(buf) as any;
    expect(decoded.feeds["NSE_INDEX|Nifty 50"].ltpc.ltp).toBe(24500.5);
  });

  it("reports connection_error immediately when upstock_read_token is missing", () => {
    let lastStatus: any = null;
    const client = new UpstoxWsClient({
      token: null,
      onStatusChange: (s) => {
        lastStatus = s;
      },
    });

    client.connect();
    expect(client.status).toBe("connection_error");
    expect(lastStatus?.status).toBe("connection_error");
    expect(lastStatus?.message).toContain("upstock_read_token");
  });

  it("defers disconnect with idleTimeoutMs when all subscriptions are removed", async () => {
    let statusEvents: any[] = [];
    const client = new UpstoxWsClient({
      token: "dummy_token",
      idleTimeoutMs: 50,
      onStatusChange: (s) => statusEvents.push(s),
    });

    // Mock an active open WebSocket
    let wsClosed = false;
    (client as any).ws = {
      readyState: 1, // WebSocket.OPEN
      send: () => {},
      close: () => {
        wsClosed = true;
      },
    };
    (client as any).currentStatus = "connected";
    (client as any).subscribedKeys.add("NSE_INDEX|Nifty 50");

    // Unsubscribe the only active symbol (e.g. symbol switch)
    client.unsubscribe(["NSE_INDEX|Nifty 50"]);

    // Should NOT disconnect immediately
    expect(wsClosed).toBe(false);
    expect((client as any).idleDisconnectTimer).not.toBeNull();

    // Immediately subscribe a new symbol (as happens during chart symbol change)
    client.subscribe(["NSE_EQ|INE002A01018"]);

    // Idle disconnect timer must be cancelled
    expect((client as any).idleDisconnectTimer).toBeNull();
    expect(wsClosed).toBe(false);
    expect(client.activeSubscribedKeys).toEqual(["NSE_EQ|INE002A01018"]);

    // Unsubscribe again and allow timer to expire
    client.unsubscribe(["NSE_EQ|INE002A01018"]);
    expect(wsClosed).toBe(false);

    await new Promise((r) => setTimeout(r, 80));
    // Timer expired: now it should have disconnected and become idle
    expect(wsClosed).toBe(true);
    expect(client.status).toBe("idle");
  });
});
