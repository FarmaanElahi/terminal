import { describe, it, expect, vi, beforeEach } from "vitest";
import { TradingViewClient } from "./tradingview-client";
import { decode, encode } from "./tv-framing";

describe("TradingViewClient", () => {
  let mockWs: any;
  let sentMessages: string[] = [];

  beforeEach(() => {
    sentMessages = [];
    mockWs = {
      readyState: 1, // OPEN
      send: vi.fn((data: string) => {
        sentMessages.push(data);
      }),
      close: vi.fn(),
      addEventListener: vi.fn(),
      accept: vi.fn(),
    };

    // Global fetch mock to simulate 101 Switching Protocols upgrade
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        status: 101,
        statusText: "Switching Protocols",
        webSocket: mockWs,
      }),
    );
  });

  function getDecodedSentFrames(): any[] {
    const frames: any[] = [];
    for (const raw of sentMessages) {
      for (const f of decode(raw)) {
        if (f.kind === "message" && f.data) {
          frames.push(f.data);
        }
      }
    }
    return frames;
  }

  function simulateIncomingTvMessage(_client: any, msg: { m: string; p: any[] }) {
    const encoded = encode([msg]);
    // Call the message event listener attached to mockWs
    const listener = mockWs.addEventListener.mock.calls.find(
      (call: any[]) => call[0] === "message",
    )?.[1];
    if (listener) {
      listener({ data: encoded });
    }
  }

  it("fetches initial bars with create_series and subsequent older bars with request_more_data", async () => {
    const client = new TradingViewClient();
    client.connect();
    await client.waitUntilReady();

    // 1. Initial bars fetch
    const pInitial = client.fetchBars("NASDAQ:AAPL", "1D", 300);
    await Promise.resolve();

    const sent1 = getDecodedSentFrames();
    const createSeriesMsg = sent1.find((m) => m.m === "create_series");
    expect(createSeriesMsg).toBeDefined();
    expect(createSeriesMsg.p[3]).toBe("sds_sym_1");
    expect(createSeriesMsg.p[4]).toBe("1D");
    expect(createSeriesMsg.p[5]).toBe(300);

    const csId = createSeriesMsg.p[0];

    // Simulate TradingView response for initial load
    simulateIncomingTvMessage(client, {
      m: "symbol_resolved",
      p: [csId, "sds_sym_1", { name: "AAPL" }],
    });
    simulateIncomingTvMessage(client, {
      m: "timescale_update",
      p: [
        csId,
        {
          sds_1: {
            s: [
              { v: [1700000, 100, 105, 95, 102, 1000] },
              { v: [1700001, 102, 108, 101, 106, 1200] },
              { v: [1700002, 106, 110, 104, 109, 1500] },
            ],
          },
        },
      ],
    });
    simulateIncomingTvMessage(client, {
      m: "series_completed",
      p: [csId, "sds_1", "streaming", {}],
    });

    const initialBars = await pInitial;
    expect(initialBars).toHaveLength(3);
    expect(initialBars[0].time).toBe(1700000 * 1000);
    expect(initialBars[2].time).toBe(1700002 * 1000);

    // 2. Subsequent older bars fetch (pagination when scrolling back)
    sentMessages = [];
    const pOlder = client.fetchBars("NASDAQ:AAPL", "1D", 100);
    await Promise.resolve();

    const sent2 = getDecodedSentFrames();
    const requestMoreMsg = sent2.find((m) => m.m === "request_more_data");
    expect(requestMoreMsg).toBeDefined();
    expect(requestMoreMsg.p[0]).toBe(csId); // Uses the same active session!
    expect(requestMoreMsg.p[1]).toBe("sds_1");
    expect(requestMoreMsg.p[2]).toBe(100);

    // Simulate TradingView response for older bars (older timestamps 1699998, 1699999, plus overlap 1700000)
    simulateIncomingTvMessage(client, {
      m: "timescale_update",
      p: [
        csId,
        {
          sds_1: {
            s: [
              { v: [1699998, 90, 94, 89, 93, 800] },
              { v: [1699999, 93, 98, 92, 97, 950] },
              { v: [1700000, 100, 105, 95, 102, 1000] }, // Overlapping bar already seen
            ],
          },
        },
      ],
    });
    simulateIncomingTvMessage(client, {
      m: "series_completed",
      p: [csId, "sds_1", "streaming", {}],
    });

    const olderBars = await pOlder;
    // Overlapping bar 1700000 should be filtered out; only newly retrieved older bars returned
    expect(olderBars).toHaveLength(2);
    expect(olderBars[0].time).toBe(1699998 * 1000);
    expect(olderBars[1].time).toBe(1699999 * 1000);

    // 3. Third fetch: when TradingView has no more older bars left in history
    sentMessages = [];
    const pEnd = client.fetchBars("NASDAQ:AAPL", "1D", 100);
    await Promise.resolve();

    const sent3 = getDecodedSentFrames();
    expect(sent3.find((m) => m.m === "request_more_data")).toBeDefined();

    // TradingView returns series_completed with no new bars
    simulateIncomingTvMessage(client, {
      m: "series_completed",
      p: [csId, "sds_1", "streaming", {}],
    });

    const endBars = await pEnd;
    expect(endBars).toEqual([]);
  });

  it("subscribes to live streaming developing candles on the persistent session", async () => {
    let receivedBar: any = null;
    const client = new TradingViewClient({
      onBarUpdate: (_sym, _res, bar) => {
        receivedBar = bar;
      },
    });
    client.connect();
    await client.waitUntilReady();

    await client.subscribeLive("NASDAQ:AAPL:1D", "NASDAQ:AAPL", "1D");

    const sent = getDecodedSentFrames();
    const createSeriesMsg = sent.find((m) => m.m === "create_series");
    expect(createSeriesMsg).toBeDefined();
    const csId = createSeriesMsg.p[0];

    // Simulate incoming live developing candle ('du')
    simulateIncomingTvMessage(client, {
      m: "du",
      p: [
        csId,
        {
          sds_1: {
            s: [{ v: [1700005, 150, 155, 149, 154.5, 3000] }],
          },
        },
      ],
    });

    expect(receivedBar).toBeDefined();
    expect(receivedBar.time).toBe(1700005 * 1000);
    expect(receivedBar.close).toBe(154.5);
    expect(receivedBar.volume).toBe(3000);
  });
});
