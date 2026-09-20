/**
 * Decode an Upstox V3 market-data `FeedResponse` protobuf message into
 * the typed events we need. Mirrors `feed.py`'s `_extract_*` family.
 *
 * Schema (from MarketDataFeed.proto):
 *
 *   FeedResponse { Type type=1; map<string,Feed> feeds=2; ... }
 *   Feed         { oneof { LTPC ltpc=1; FullFeed fullFeed=2; ... } }
 *   FullFeed     { oneof { MarketFullFeed marketFF=1; IndexFullFeed indexFF=2 } }
 *   MarketFullFeed { LTPC ltpc=1; MarketLevel marketLevel=2;
 *                    OptionGreeks optionGreeks=3; MarketOHLC marketOHLC=4;
 *                    double atp=5; int64 vtt=6; double oi=7; double iv=8;
 *                    double tbq=9; double tsq=10; }
 *   IndexFullFeed  { LTPC ltpc=1; MarketOHLC marketOHLC=2; }
 *   MarketLevel  { repeated Quote bidAskQuote=1; }
 *   Quote        { int64 bidQ=1; double bidP=2; int64 askQ=3; double askP=4; }
 *   MarketOHLC   { repeated OHLC ohlc=1; }
 *   OHLC         { string interval=1; double open=2; double high=3;
 *                  double low=4; double close=5; int64 vol=6; int64 ts=7; }
 *   LTPC         { double ltp=1; int64 ltt=2; int64 ltq=3; double cp=4; }
 *
 * One protobuf frame yields one `FeedUpdate` per instrument carrying:
 *   - the bar ticks (resolved per `OHLC.interval`)
 *   - the most recent LTPC (last-traded price + close)
 *   - the depth book (5-level by default, 30 with `full_d30`)
 *
 * All three slots are optional — TT's DOM/quote subscribers care only
 * about depth+ltpc; the chart datafeed cares only about bars. The hub
 * fans out the same FeedUpdate to all interested subscribers and lets
 * each filter what it needs.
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

/** Last-traded price + close. Surfaced to TT as the snapshot quote. */
export interface UpstoxLtpc {
  /** Last-traded price. */
  ltp: number;
  /** Last-traded timestamp (epoch ms). */
  ltt: number;
  /** Last-traded quantity. */
  ltq: number;
  /** Previous-day close — `cp` in the proto. Used for ch/chp computation. */
  cp: number;
}

/** One level of the bid/ask book. */
export interface UpstoxDepthLevel {
  bidQ: number;
  bidP: number;
  askQ: number;
  askP: number;
}

export interface FeedUpdate {
  instrumentKey: string;
  /** Bar ticks (one per resolution Upstox is computing for this symbol). */
  ohlc: UpstoxOhlc[];
  /** Latest LTPC, undefined if the frame didn't carry one. */
  ltpc?: UpstoxLtpc;
  /** Depth book (5 or 30 levels per `RequestMode`). Empty when the
   *  feed mode is `ltpc` only. */
  depth: UpstoxDepthLevel[];
  /** Cumulative traded volume for the day, from `MarketFullFeed.vtt`.
   *  Undefined for indices (`IndexFullFeed` has no vtt field). Used
   *  by the live 1m candle synthesizer to compute per-minute volume
   *  deltas without inspecting raw trade quantities. */
  vtt?: number;
}

/**
 * Returns one FeedUpdate per `(instrument_key, payload)` pair extracted
 * from a single FeedResponse frame. Includes entries that carry only
 * depth or LTPC (used to be dropped — Phase B).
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
      if (
        update !== null &&
        (update.ohlc.length > 0 ||
          update.ltpc !== undefined ||
          update.depth.length > 0)
      ) {
        updates.push(update);
      }
    } else {
      r.skip(wireType);
    }
  }

  return updates;
}

interface FeedPayload {
  ohlc: UpstoxOhlc[];
  ltpc?: UpstoxLtpc;
  depth: UpstoxDepthLevel[];
  vtt?: number;
}

function emptyPayload(): FeedPayload {
  return { ohlc: [], depth: [] };
}

function decodeFeedsEntry(bytes: Uint8Array): FeedUpdate | null {
  const r = new ProtoReader(bytes);
  let key = "";
  let payload: FeedPayload = emptyPayload();
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      key = r.string();
    } else if (fieldNumber === 2 && wireType === 2) {
      payload = decodeFeed(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  if (key === "") return null;
  return {
    instrumentKey: key,
    ohlc: payload.ohlc,
    ltpc: payload.ltpc,
    depth: payload.depth,
    vtt: payload.vtt,
  };
}

function decodeFeed(bytes: Uint8Array): FeedPayload {
  const r = new ProtoReader(bytes);
  let payload: FeedPayload = emptyPayload();
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      // ltpc — top-level Feed.ltpc (LTP-only mode)
      payload.ltpc = decodeLtpc(r.bytesField());
    } else if (fieldNumber === 2 && wireType === 2) {
      // fullFeed
      payload = decodeFullFeed(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  return payload;
}

function decodeFullFeed(bytes: Uint8Array): FeedPayload {
  const r = new ProtoReader(bytes);
  let payload: FeedPayload = emptyPayload();
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      // marketFF — MarketFullFeed
      payload = decodeMarketFullFeed(r.bytesField());
    } else if (fieldNumber === 2 && wireType === 2) {
      // indexFF — IndexFullFeed
      payload = decodeIndexFullFeed(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  return payload;
}

function decodeMarketFullFeed(bytes: Uint8Array): FeedPayload {
  const r = new ProtoReader(bytes);
  const out: FeedPayload = emptyPayload();
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    switch (fieldNumber) {
      case 1:
        if (wireType === 2) out.ltpc = decodeLtpc(r.bytesField());
        else r.skip(wireType);
        break;
      case 2:
        if (wireType === 2) out.depth = decodeMarketLevel(r.bytesField());
        else r.skip(wireType);
        break;
      case 4:
        if (wireType === 2) out.ohlc = decodeMarketOhlc(r.bytesField());
        else r.skip(wireType);
        break;
      case 6:
        // vtt — cumulative volume traded today (int64 varint).
        if (wireType === 0) out.vtt = r.varintNumber();
        else r.skip(wireType);
        break;
      default:
        r.skip(wireType);
    }
  }
  return out;
}

function decodeIndexFullFeed(bytes: Uint8Array): FeedPayload {
  const r = new ProtoReader(bytes);
  const out: FeedPayload = emptyPayload();
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    switch (fieldNumber) {
      case 1:
        if (wireType === 2) out.ltpc = decodeLtpc(r.bytesField());
        else r.skip(wireType);
        break;
      case 2:
        if (wireType === 2) out.ohlc = decodeMarketOhlc(r.bytesField());
        else r.skip(wireType);
        break;
      default:
        r.skip(wireType);
    }
  }
  return out;
}

function decodeMarketLevel(bytes: Uint8Array): UpstoxDepthLevel[] {
  const r = new ProtoReader(bytes);
  const levels: UpstoxDepthLevel[] = [];
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      levels.push(decodeQuote(r.bytesField()));
    } else {
      r.skip(wireType);
    }
  }
  return levels;
}

function decodeQuote(bytes: Uint8Array): UpstoxDepthLevel {
  const r = new ProtoReader(bytes);
  const out: UpstoxDepthLevel = { bidQ: 0, bidP: 0, askQ: 0, askP: 0 };
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    switch (fieldNumber) {
      case 1:
        out.bidQ = wireType === 0 ? r.varintNumber() : (r.skip(wireType), 0);
        break;
      case 2:
        out.bidP = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      case 3:
        out.askQ = wireType === 0 ? r.varintNumber() : (r.skip(wireType), 0);
        break;
      case 4:
        out.askP = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      default:
        r.skip(wireType);
    }
  }
  return out;
}

function decodeLtpc(bytes: Uint8Array): UpstoxLtpc {
  const r = new ProtoReader(bytes);
  const out: UpstoxLtpc = { ltp: 0, ltt: 0, ltq: 0, cp: 0 };
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    switch (fieldNumber) {
      case 1:
        out.ltp = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      case 2:
        out.ltt = wireType === 0 ? r.varintNumber() : (r.skip(wireType), 0);
        break;
      case 3:
        out.ltq = wireType === 0 ? r.varintNumber() : (r.skip(wireType), 0);
        break;
      case 4:
        out.cp = wireType === 1 ? r.double() : (r.skip(wireType), 0);
        break;
      default:
        r.skip(wireType);
    }
  }
  return out;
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
