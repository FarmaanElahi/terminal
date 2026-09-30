/**
 * Unit tests for ProtoReader and feed-decoder.
 */

import { describe, expect, it } from "vitest";
import { ProtoReader } from "../proto-reader.js";
import { decodeLtpcResponse } from "../feed-decoder.js";

/** Helper to encode a varint */
function encodeVarint(val: number | bigint): number[] {
  let v = BigInt(val);
  const out: number[] = [];
  while (true) {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    if (v === 0n) {
      out.push(byte);
      break;
    }
    out.push(byte | 0x80);
  }
  return out;
}

/** Helper to encode wire tag: (fieldNumber << 3) | wireType */
function encodeTag(fieldNumber: number, wireType: number): number[] {
  return encodeVarint((fieldNumber << 3) | wireType);
}

/** Helper to encode double (float64) little-endian */
function encodeDouble(val: number): number[] {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, val, true);
  return Array.from(new Uint8Array(buf));
}

/** Helper to encode length-delimited bytes */
function encodeLengthDelimited(fieldNumber: number, bytes: number[]): number[] {
  return [...encodeTag(fieldNumber, 2), ...encodeVarint(bytes.length), ...bytes];
}

/** Helper to encode string */
function encodeString(fieldNumber: number, str: string): number[] {
  const encoded = Array.from(new TextEncoder().encode(str));
  return encodeLengthDelimited(fieldNumber, encoded);
}

describe("ProtoReader", () => {
  it("reads varints and tags correctly", () => {
    const bytes = new Uint8Array([0x08, 0x96, 0x01]); // field 1, varint 150
    const reader = new ProtoReader(bytes);

    expect(reader.done).toBe(false);
    const tag = reader.tag();
    expect(tag.fieldNumber).toBe(1);
    expect(tag.wireType).toBe(0);

    const val = reader.varintNumber();
    expect(val).toBe(150);
    expect(reader.done).toBe(true);
  });

  it("reads float64 / double correctly", () => {
    const doubleBytes = encodeDouble(1234.5);
    const bytes = new Uint8Array([...encodeTag(1, 1), ...doubleBytes]);
    const reader = new ProtoReader(bytes);

    const tag = reader.tag();
    expect(tag.fieldNumber).toBe(1);
    expect(tag.wireType).toBe(1);

    expect(reader.double()).toBeCloseTo(1234.5);
  });

  it("skips unknown fields safely", () => {
    const bytes = new Uint8Array([
      ...encodeTag(99, 0),
      ...encodeVarint(42),
      ...encodeTag(1, 2),
      ...encodeVarint(5),
      ...new TextEncoder().encode("hello"),
    ]);
    const reader = new ProtoReader(bytes);

    const tag1 = reader.tag();
    expect(tag1.fieldNumber).toBe(99);
    reader.skip(tag1.wireType);

    const tag2 = reader.tag();
    expect(tag2.fieldNumber).toBe(1);
    expect(reader.string()).toBe("hello");
  });
});

describe("decodeLtpcResponse", () => {
  it("decodes top-level Feed.ltpc correctly", () => {
    // Construct LTPC message:
    // field 1 (ltp, double) = 2450.50
    // field 2 (ltt, int64)  = 1711956000000
    // field 3 (ltq, int64)  = 50
    // field 4 (cp, double)   = 2440.00
    const ltpcBytes = [
      ...encodeTag(1, 1),
      ...encodeDouble(2450.5),
      ...encodeTag(2, 0),
      ...encodeVarint(1711956000000),
      ...encodeTag(3, 0),
      ...encodeVarint(50),
      ...encodeTag(4, 1),
      ...encodeDouble(2440.0),
    ];

    // Feed message: field 1 = ltpc (length-delimited)
    const feedBytes = encodeLengthDelimited(1, ltpcBytes);

    // FeedsEntry message: field 1 = key, field 2 = Feed
    const feedsEntryBytes = [
      ...encodeString(1, "NSE_EQ|INE002A01018"),
      ...encodeLengthDelimited(2, feedBytes),
    ];

    // FeedResponse: field 2 = feeds entry
    const feedResponseBytes = new Uint8Array(encodeLengthDelimited(2, feedsEntryBytes));

    const ticks = decodeLtpcResponse(feedResponseBytes);
    expect(ticks.length).toBe(1);
    const tick = ticks[0]!;
    expect(tick.instrumentKey).toBe("NSE_EQ|INE002A01018");
    expect(tick.ltp).toBeCloseTo(2450.5);
    expect(tick.ltt).toBe(1711956000000);
    expect(tick.ltq).toBe(50);
    expect(tick.cp).toBeCloseTo(2440.0);
  });

  it("decodes MarketFullFeed.ltpc fallback correctly", () => {
    const ltpcBytes = [
      ...encodeTag(1, 1),
      ...encodeDouble(500.25),
      ...encodeTag(2, 0),
      ...encodeVarint(1711956100000),
      ...encodeTag(3, 0),
      ...encodeVarint(100),
      ...encodeTag(4, 1),
      ...encodeDouble(495.0),
    ];

    // MarketFullFeed: field 1 = ltpc
    const marketFFBytes = encodeLengthDelimited(1, ltpcBytes);

    // FullFeed: field 1 = marketFF
    const fullFeedBytes = encodeLengthDelimited(1, marketFFBytes);

    // Feed: field 2 = fullFeed
    const feedBytes = encodeLengthDelimited(2, fullFeedBytes);

    // FeedsEntry: field 1 = key, field 2 = Feed
    const feedsEntryBytes = [
      ...encodeString(1, "NSE_EQ|INE123A01012"),
      ...encodeLengthDelimited(2, feedBytes),
    ];

    // FeedResponse: field 2 = feeds entry
    const feedResponseBytes = new Uint8Array(encodeLengthDelimited(2, feedsEntryBytes));

    const ticks = decodeLtpcResponse(feedResponseBytes);
    expect(ticks.length).toBe(1);
    const tick = ticks[0]!;
    expect(tick.instrumentKey).toBe("NSE_EQ|INE123A01012");
    expect(tick.ltp).toBeCloseTo(500.25);
    expect(tick.ltt).toBe(1711956100000);
    expect(tick.ltq).toBe(100);
    expect(tick.cp).toBeCloseTo(495.0);
  });

  it("returns empty array for empty or unparseable frames", () => {
    expect(decodeLtpcResponse(new Uint8Array(0))).toEqual([]);
    expect(decodeLtpcResponse(new Uint8Array([0x08, 0x01]))).toEqual([]);
  });
});
