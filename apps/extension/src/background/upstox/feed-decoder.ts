/**
 * Decode an Upstox V3 market-data `FeedResponse` protobuf message into
 * the OHLC tuples we need. Mirrors `feed.py`'s `_extract_ohlc`.
 *
 * Schema (from MarketDataFeed.proto):
 *
 *   FeedResponse { Type type=1; map<string,Feed> feeds=2; ... }
 *   Feed         { oneof { LTPC ltpc=1; FullFeed fullFeed=2; ... } }
 *   FullFeed     { oneof { MarketFullFeed marketFF=1; IndexFullFeed indexFF=2 } }
 *   MarketFullFeed { ... MarketOHLC marketOHLC=4; ... }
 *   IndexFullFeed  { LTPC ltpc=1; MarketOHLC marketOHLC=2; }
 *   MarketOHLC   { repeated OHLC ohlc=1; }
 *   OHLC         { string interval=1; double open=2; double high=3;
 *                  double low=4; double close=5; int64 vol=6; int64 ts=7; }
 */

import { ProtoReader } from "./proto-reader.js";

export interface UpstoxOhlc {
  /** Upstox feed interval string — e.g. "I1" (1 min), "1d", "1w", "1month". */
  interval: string;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Volume — int64 as number (loses precision past 2^53 but volume is fine). */
  vol: number;
  /** Epoch ms. */
  ts: number;
}

export interface FeedUpdate {
  instrumentKey: string;
  ohlc: UpstoxOhlc[];
}

/**
 * Returns one entry per `(instrument_key, ohlc_list)` pair extracted from
 * a single FeedResponse frame. Entries with no OHLC (e.g. LTP-only feeds)
 * are dropped.
 */
export function decodeFeedResponse(bytes: Uint8Array): FeedUpdate[] {
  const r = new ProtoReader(bytes);
  const updates: FeedUpdate[] = [];

  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 2 && wireType === 2) {
      // map<string,Feed> entry — `FeedsEntry { string key=1; Feed value=2 }`
      const entry = r.bytesField();
      const update = decodeFeedsEntry(entry);
      if (update !== null && update.ohlc.length > 0) updates.push(update);
    } else {
      r.skip(wireType);
    }
  }

  return updates;
}

function decodeFeedsEntry(bytes: Uint8Array): FeedUpdate | null {
  const r = new ProtoReader(bytes);
  let key = "";
  let ohlc: UpstoxOhlc[] = [];
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      key = r.string();
    } else if (fieldNumber === 2 && wireType === 2) {
      ohlc = decodeFeed(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  if (key === "") return null;
  return { instrumentKey: key, ohlc };
}

function decodeFeed(bytes: Uint8Array): UpstoxOhlc[] {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 2 && wireType === 2) {
      // fullFeed
      return decodeFullFeed(r.bytesField());
    }
    r.skip(wireType);
  }
  return [];
}

function decodeFullFeed(bytes: Uint8Array): UpstoxOhlc[] {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      // marketFF — MarketFullFeed
      return decodeMarketFullFeed(r.bytesField());
    }
    if (fieldNumber === 2 && wireType === 2) {
      // indexFF — IndexFullFeed
      return decodeIndexFullFeed(r.bytesField());
    }
    r.skip(wireType);
  }
  return [];
}

function decodeMarketFullFeed(bytes: Uint8Array): UpstoxOhlc[] {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 4 && wireType === 2) {
      // marketOHLC
      return decodeMarketOhlc(r.bytesField());
    }
    r.skip(wireType);
  }
  return [];
}

function decodeIndexFullFeed(bytes: Uint8Array): UpstoxOhlc[] {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 2 && wireType === 2) {
      // marketOHLC
      return decodeMarketOhlc(r.bytesField());
    }
    r.skip(wireType);
  }
  return [];
}

function decodeMarketOhlc(bytes: Uint8Array): UpstoxOhlc[] {
  const r = new ProtoReader(bytes);
  const out: UpstoxOhlc[] = [];
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      out.push(decodeOhlc(r.bytesField()));
    } else {
      r.skip(wireType);
    }
  }
  return out;
}

function decodeOhlc(bytes: Uint8Array): UpstoxOhlc {
  const r = new ProtoReader(bytes);
  const out: UpstoxOhlc = {
    interval: "",
    open: 0,
    high: 0,
    low: 0,
    close: 0,
    vol: 0,
    ts: 0,
  };
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    switch (fieldNumber) {
      case 1:
        out.interval = wireType === 2 ? r.string() : (r.skip(wireType), "");
        break;
      case 2:
        out.open = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      case 3:
        out.high = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      case 4:
        out.low = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      case 5:
        out.close = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      case 6:
        out.vol = wireType === 0 ? r.varintNumber() : (r.skip(wireType), 0);
        break;
      case 7:
        out.ts = wireType === 0 ? r.varintNumber() : (r.skip(wireType), 0);
        break;
      default:
        r.skip(wireType);
    }
  }
  return out;
}
