/**
 * Decode Upstox V3 market-data `FeedResponse` protobuf messages to extract LTPC quotes.
 * Zero non-null assertions (!).
 */

import { ProtoReader } from "./proto-reader.js";

export interface LtpcTick {
  instrumentKey: string;
  ltp: number;
  ltt: number;
  ltq: number;
  cp: number;
}

/**
 * Returns an array of LtpcTick for every instrument present in the FeedResponse frame.
 */
export function decodeLtpcResponse(bytes: Uint8Array): LtpcTick[] {
  const r = new ProtoReader(bytes);
  const updates: LtpcTick[] = [];

  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 2 && wireType === 2) {
      // map<string,Feed> entry — `FeedsEntry { string key=1; Feed value=2 }`
      const entry = r.bytesField();
      const tick = decodeFeedsEntry(entry);
      if (tick !== null) {
        updates.push(tick);
      }
    } else {
      r.skip(wireType);
    }
  }

  return updates;
}

function decodeFeedsEntry(bytes: Uint8Array): LtpcTick | null {
  const r = new ProtoReader(bytes);
  let key = "";
  let ltpc: LtpcTick | null = null;
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      key = r.string();
    } else if (fieldNumber === 2 && wireType === 2) {
      ltpc = decodeFeed(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  if (!key || !ltpc) return null;
  ltpc.instrumentKey = key;
  return ltpc;
}

function decodeFeed(bytes: Uint8Array): LtpcTick | null {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      // ltpc — top-level Feed.ltpc (LTP-only mode)
      return decodeLtpc(r.bytesField());
    } else if (fieldNumber === 2 && wireType === 2) {
      // fullFeed fallback (if subscribed in full mode)
      return decodeFullFeed(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  return null;
}

function decodeFullFeed(bytes: Uint8Array): LtpcTick | null {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if ((fieldNumber === 1 || fieldNumber === 2) && wireType === 2) {
      // marketFF (1) or indexFF (2)
      return decodeMarketOrIndexFullFeed(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  return null;
}

function decodeMarketOrIndexFullFeed(bytes: Uint8Array): LtpcTick | null {
  const r = new ProtoReader(bytes);
  while (!r.done) {
    const { fieldNumber, wireType } = r.tag();
    if (fieldNumber === 1 && wireType === 2) {
      // ltpc
      return decodeLtpc(r.bytesField());
    } else {
      r.skip(wireType);
    }
  }
  return null;
}

function decodeLtpc(bytes: Uint8Array): LtpcTick {
  const r = new ProtoReader(bytes);
  const out: LtpcTick = { instrumentKey: "", ltp: 0, ltt: 0, ltq: 0, cp: 0 };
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
