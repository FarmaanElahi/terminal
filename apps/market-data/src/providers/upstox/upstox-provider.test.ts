import { describe, expect, it } from "vitest";
import { ProviderRouter } from "../provider-router";
import {
  normalizeUpstoxCandleTime,
  UpstoxProvider,
} from "./upstox-provider";

describe("UpstoxProvider", () => {
  const provider = new UpstoxProvider();

  it("supports NSE and BSE exchanges", () => {
    expect(provider.supportsExchange("NSE")).toBe(true);
    expect(provider.supportsExchange("nse")).toBe(true);
    expect(provider.supportsExchange("BSE")).toBe(true);
    expect(provider.supportsExchange("NASDAQ")).toBe(false);
  });

  it("resolves equity instrument keys using ISIN", () => {
    const reliance = {
      s: "NSE:RELIANCE",
      n: "RELIANCE",
      d: "Reliance Industries",
      type: "stock",
      exch: "NSE",
      isin: "INE002A01018",
    };
    expect(provider.resolveInstrumentKey(reliance)).toBe("NSE_EQ|INE002A01018");

    const tcsBse = {
      s: "BSE:TCS",
      n: "TCS",
      d: "Tata Consultancy Services",
      type: "stock",
      exch: "BSE",
      isin: "INE467B01029",
    };
    expect(provider.resolveInstrumentKey(tcsBse)).toBe("BSE_EQ|INE467B01029");
  });

  it("resolves known indices to Upstox-specific instrument keys", () => {
    expect(
      provider.resolveInstrumentKey({
        s: "NSE:NIFTY",
        n: "NIFTY 50",
        d: "Nifty 50 Index",
        type: "index",
        exch: "NSE",
      }),
    ).toBe("NSE_INDEX|Nifty 50");

    expect(
      provider.resolveInstrumentKey({
        s: "NSE:BANKNIFTY",
        n: "NIFTY BANK",
        d: "Nifty Bank Index",
        type: "index",
        exch: "NSE",
      }),
    ).toBe("NSE_INDEX|Nifty Bank");

    expect(
      provider.resolveInstrumentKey({
        s: "BSE:SENSEX",
        n: "SENSEX",
        d: "BSE Sensex Index",
        type: "index",
        exch: "BSE",
      }),
    ).toBe("BSE_INDEX|SENSEX");
  });

  it("falls back to generic index key if not in known indices table", () => {
    expect(
      provider.resolveInstrumentKey({
        s: "NSE:CUSTOMINDEX",
        n: "CUSTOM INDEX",
        d: "Custom Index",
        type: "index",
        exch: "NSE",
      }),
    ).toBe("NSE_INDEX|CUSTOM INDEX");
  });

  it("anchors daily/weekly/monthly candle times to 00:00:00 UTC", () => {
    const rawTime = "2024-03-01T00:00:00+05:30";
    const utcMs = normalizeUpstoxCandleTime(rawTime, true);
    const date = new Date(utcMs);

    expect(date.getUTCFullYear()).toBe(2024);
    expect(date.getUTCMonth()).toBe(2); // 0-indexed March is 2
    expect(date.getUTCDate()).toBe(1);
    expect(date.getUTCHours()).toBe(0);
    expect(date.getUTCMinutes()).toBe(0);
    expect(date.getUTCSeconds()).toBe(0);
  });

  it("preserves intraday minute candle times in UTC ms", () => {
    const rawTime = "2024-03-01T09:15:00+05:30";
    const utcMs = normalizeUpstoxCandleTime(rawTime, false);

    // 09:15 IST is 03:45 UTC
    const date = new Date(utcMs);
    expect(date.getUTCHours()).toBe(3);
    expect(date.getUTCMinutes()).toBe(45);
  });
});

describe("ProviderRouter", () => {
  const router = new ProviderRouter();

  it("routes NSE and BSE symbols to UpstoxProvider", () => {
    const p1 = router.getProviderForSymbol({
      s: "NSE:INFY",
      n: "INFY",
      d: "Infosys",
      type: "stock",
      exch: "NSE",
    });
    expect(p1?.id).toBe("upstox");

    const p2 = router.getProviderForExchange("BSE");
    expect(p2?.id).toBe("upstox");
  });

  it("returns null for unsupported exchange", () => {
    const p = router.getProviderForExchange("NASDAQ");
    expect(p).toBeNull();
  });
});
