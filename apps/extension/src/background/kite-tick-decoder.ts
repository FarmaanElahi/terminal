/**
 * Decoder for Kite Connect v3 binary tick frames.
 *
 * Frame layout:
 *   bytes 0..1   uint16 BE   number of packets `N`
 *   for each of N packets:
 *     bytes 0..1 uint16 BE   packet length `L`
 *     bytes 2..L+1           packet payload
 *
 * Packet payloads (all multi-byte ints big-endian, 32-bit):
 *
 *   8   bytes — `ltp` mode (index quotes etc): [token][last_price]
 *   28  bytes — `quote` mode for indices:      [token][last_price][high][low][open][close][change]
 *   32  bytes — extended index quote:          (28-byte form) + [exchange_timestamp]
 *   44  bytes — `quote` mode for tradeable instruments
 *   184 bytes — `full` mode (44-byte form + last_traded_time + oi + oi_high
 *               + oi_low + exchange_timestamp + 5x{quantity, price, orders} buy
 *               + 5x{quantity, price, orders} sell)
 *
 * Prices are scaled — divide by:
 *   - 10_000_000 for currency pairs (segment "CDS"/"BCD")
 *   - 10_000 for BSE (token segment 4) — actually Kite docs are ambiguous here;
 *     in practice BSE uses 100 like NSE
 *   - 100 for everything else (NSE, NFO, MCX, equity)
 *
 * Reference: https://kite.trade/docs/connect/v3/websocket/#message-structure
 */

import type { KiteTick } from "../lib/protocol.js";

/** Top byte of `instrument_token & 0xff` is the segment id. */
function segmentOf(token: number): number {
  return token & 0xff;
}

const SEG_NSE_CM = 1;
const SEG_NSE_FO = 2;
const SEG_NSE_CD = 3;
const SEG_BSE_CM = 4;
// const SEG_BSE_FO = 5;
// const SEG_BSE_CD = 6;
const SEG_MCX_FO = 7;
// const SEG_MCX_SX = 8;
const SEG_INDICES = 9;

function priceDivisor(token: number): number {
  const seg = segmentOf(token);
  if (seg === SEG_NSE_CD) return 10_000_000;
  // BSE CDS would be 10_000_000 too, kept simple — currency segments only.
  return 100;
}

function isIndexToken(token: number): boolean {
  return segmentOf(token) === SEG_INDICES;
}

/**
 * Parse a binary tick frame into a list of decoded ticks. Pure function —
 * tested with golden fixtures.
 */
export function decodeTickFrame(buf: ArrayBuffer): KiteTick[] {
  const view = new DataView(buf);
  if (view.byteLength < 2) return [];
  const n = view.getUint16(0, false);
  const out: KiteTick[] = [];
  let off = 2;
  for (let i = 0; i < n; i++) {
    if (off + 2 > view.byteLength) break;
    const len = view.getUint16(off, false);
    off += 2;
    if (off + len > view.byteLength) break;
    const tick = decodePacket(buf, off, len);
    if (tick !== null) out.push(tick);
    off += len;
  }
  return out;
}

function decodePacket(
  buf: ArrayBuffer,
  off: number,
  len: number,
): KiteTick | null {
  if (len < 4) return null;
  const v = new DataView(buf, off, len);
  const token = v.getInt32(0, false);
  const isIndex = isIndexToken(token);
  const div = priceDivisor(token);

  if (len === 8) {
    return {
      instrument_token: token,
      mode: "ltp",
      ltp: v.getInt32(4, false) / div,
    };
  }

  if (len === 28 || len === 32) {
    // Index quote — fields differ: [token, lp, high, low, open, close, change]
    // (unscaled "change" in some docs; scale defensively)
    const ltp = v.getInt32(4, false) / div;
    const high = v.getInt32(8, false) / div;
    const low = v.getInt32(12, false) / div;
    const open = v.getInt32(16, false) / div;
    const close = v.getInt32(20, false) / div;
    const change = v.getInt32(24, false) / div;
    const tick: KiteTick = {
      instrument_token: token,
      mode: "quote",
      ltp,
      ohlc: { open, high, low, close },
      change,
    };
    if (len === 32) tick.exchange_timestamp = v.getUint32(28, false);
    return tick;
  }

  if (len === 44 || len === 184) {
    const ltp = v.getInt32(4, false) / div;
    const ltq = v.getInt32(8, false);
    const avg = v.getInt32(12, false) / div;
    const volume = v.getInt32(16, false);
    const totalBuy = v.getInt32(20, false);
    const totalSell = v.getInt32(24, false);
    const open = v.getInt32(28, false) / div;
    const high = v.getInt32(32, false) / div;
    const low = v.getInt32(36, false) / div;
    const close = v.getInt32(40, false) / div;
    const tick: KiteTick = {
      instrument_token: token,
      mode: len === 184 ? "full" : "quote",
      ltp,
      ltq,
      avg_traded_price: avg,
      volume,
      total_buy_quantity: totalBuy,
      total_sell_quantity: totalSell,
      ohlc: { open, high, low, close },
    };
    if (len === 184) {
      tick.last_traded_time = v.getUint32(44, false);
      tick.oi = v.getInt32(48, false);
      tick.oi_high = v.getInt32(52, false);
      tick.oi_low = v.getInt32(56, false);
      tick.exchange_timestamp = v.getUint32(60, false);
      // Depth: 64..183 (10 entries × 12 bytes = 120). Buy first then sell.
      const readLevel = (base: number) => ({
        quantity: v.getInt32(base, false),
        price: v.getInt32(base + 4, false) / div,
        orders: v.getInt16(base + 8, false),
      });
      const buy = [0, 1, 2, 3, 4].map((i) => readLevel(64 + i * 12));
      const sell = [0, 1, 2, 3, 4].map((i) => readLevel(64 + 60 + i * 12));
      tick.depth = { buy, sell };
    }
    void isIndex;
    return tick;
  }

  // Unknown packet length — skip rather than throw; Kite occasionally
  // ships heartbeat or vendor packets we don't decode.
  return null;
}

/** Pure-JS encoder used only by tests to round-trip golden fixtures. */
export function encodeTickFrameForTest(packets: ArrayBuffer[]): ArrayBuffer {
  const total = 2 + packets.reduce((s, p) => s + 2 + p.byteLength, 0);
  const out = new ArrayBuffer(total);
  const v = new DataView(out);
  v.setUint16(0, packets.length, false);
  let off = 2;
  for (const p of packets) {
    v.setUint16(off, p.byteLength, false);
    off += 2;
    new Uint8Array(out, off, p.byteLength).set(new Uint8Array(p));
    off += p.byteLength;
  }
  return out;
}
