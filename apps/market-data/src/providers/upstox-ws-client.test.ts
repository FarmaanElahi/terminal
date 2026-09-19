import { describe, expect, it } from "vitest";
import protobuf from "protobufjs";
import marketDataFeedJson from "../proto/MarketDataFeed.json";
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
});
