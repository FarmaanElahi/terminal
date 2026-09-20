/**
 * Decode an Upstox V3 market-data `FeedResponse` protobuf message.
 * Extracts OHLC bars, LTPC quote, and market depth levels.
 * Zero non-null assertions (!).
 */

import { ProtoReader } from "./proto-reader";

export interface UpstoxOhlc {
  /** Upstox feed interval string — e.g. "I1" (1 min), "1d", "1w", "1month". */
  interval: string;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Volume */
  vol: number;
  /** Epoch ms */
  ts: number;
}

/** Last-traded price + close. */
export interface UpstoxLtpc {
  /** Last-traded price */
  ltp: number;
  /** Last-traded timestamp (epoch ms) */
  ltt: number;
  /** Last-traded quantity */
  ltq: number;
  /** Previous-day close */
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
  ohlc: UpstoxOhlc[];
  ltpc?: UpstoxLtpc;
  depth: UpstoxDepthLevel[];
  vtt?: number;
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

export function decodeFeedResponse(bytes: Uint8Array): FeedUpdate[] {
  const r = new ProtoReader(bytes);
  const updates: FeedUpdate[] = [];

  try {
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
  } catch {
    // Gracefully ignore truncated or corrupted network frames
  }

  return updates;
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
      payload.ltpc = decodeLtpc(r.bytesField());
    } else if (fieldNumber === 2 && wireType === 2) {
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
      payload = decodeMarketFullFeed(r.bytesField());
    } else if (fieldNumber === 2 && wireType === 2) {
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
