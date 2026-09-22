import { describe, it, expect } from "vitest";
import type { ScannerStatus, ScanResponse } from "../types.js";

describe("Scanner Source Telemetry", () => {
  it("supports upstox and tradingview data sources in ScannerStatus", () => {
    const upstoxStatus: ScannerStatus = {
      ready: true,
      stockCount: 3160,
      maxStocks: 4000,
      ramBytes: 4000 * 12000,
      lastSnapshotTs: 1757000100,
      snapshotAgeSec: 5,
      candleVersion: 12,
      watermarkTs: 1757000100,
      source: "upstox",
    };

    const tvStatus: ScannerStatus = {
      ...upstoxStatus,
      source: "tradingview",
    };

    expect(upstoxStatus.source).toBe("upstox");
    expect(tvStatus.source).toBe("tradingview");
  });

  it("supports source field in ScanResponse for immediate UI telemetry", () => {
    const res: ScanResponse = {
      total: 100,
      filterCount: 50,
      filteredCount: 50,
      columns: ["_last", "_chg"],
      rows: [{ symbol: "NSE:RELIANCE", values: [2500, 1.5] }],
      cached: false,
      snapshotAgeMs: 250,
      durationMs: 4,
      evalDurationMs: 1.5,
      source: "upstox",
    };

    expect(res.source).toBe("upstox");

    const cachedRes: ScanResponse = {
      ...res,
      cached: true,
      source: "tradingview",
    };

    expect(cachedRes.source).toBe("tradingview");
  });
});
