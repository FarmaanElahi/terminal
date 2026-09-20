import { describe, expect, it } from "vitest";
import { ProtoReader } from "../proto-reader";
import { decodeFeedResponse } from "../feed-decoder";
import { UpstoxFeed } from "../UpstoxFeed";

describe("ProtoReader", () => {
  it("reads varints correctly", () => {
    // 300 = 0b100101100 -> 0xAC 0x02
    const bytes = new Uint8Array([0xac, 0x02]);
    const reader = new ProtoReader(bytes);
    expect(reader.varintNumber()).toBe(300);
    expect(reader.done).toBe(true);
  });

  it("reads double precision floats", () => {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setFloat64(0, 1234.56, true);
    const reader = new ProtoReader(new Uint8Array(buffer));
    expect(reader.double()).toBeCloseTo(1234.56);
  });

  it("reads strings", () => {
    const text = "NSE_EQ|INE002A01018";
    const encoded = new TextEncoder().encode(text);
    const buf = new Uint8Array(1 + encoded.length);
    buf[0] = encoded.length; // varint length prefix
    buf.set(encoded, 1);

    const reader = new ProtoReader(buf);
    expect(reader.string()).toBe(text);
  });
});

describe("decodeFeedResponse", () => {
  it("returns empty array for empty bytes", () => {
    const res = decodeFeedResponse(new Uint8Array([]));
    expect(res).toEqual([]);
  });

  it("ignores unhandled or malformed frames without throwing", () => {
    const garbage = new Uint8Array([0xff, 0xff, 0xff, 0x00]);
    expect(() => decodeFeedResponse(garbage)).not.toThrow();
  });
});

describe("UpstoxFeed Multi-Consumer Multiplexing", () => {
  it("ref-counts subscriptions and only unsubs when all consumers leave", () => {
    const feed = new UpstoxFeed();

    feed.subscribe(["NSE_EQ|INE002A01018"], "full", "chart-1");
    // @ts-expect-error accessing private property for verification
    expect(feed.subscribed.get("NSE_EQ|INE002A01018")).toBe("full");

    // Second consumer asks for same key with full_d30
    feed.subscribe(["NSE_EQ|INE002A01018"], "full_d30", "dom-1");
    // @ts-expect-error accessing private property for verification
    expect(feed.subscribed.get("NSE_EQ|INE002A01018")).toBe("full_d30");

    // Chart-1 unsubs; DOM-1 is still active so key should stay subscribed
    feed.unsubscribe(["NSE_EQ|INE002A01018"], "chart-1");
    // @ts-expect-error accessing private property for verification
    expect(feed.subscribed.has("NSE_EQ|INE002A01018")).toBe(true);
    // @ts-expect-error accessing private property for verification
    expect(feed.subscribed.get("NSE_EQ|INE002A01018")).toBe("full_d30");

    // DOM-1 unsubs; no consumers left, so key should be dropped
    feed.unsubscribe(["NSE_EQ|INE002A01018"], "dom-1");
    // @ts-expect-error accessing private property for verification
    expect(feed.subscribed.has("NSE_EQ|INE002A01018")).toBe(false);
  });
});
