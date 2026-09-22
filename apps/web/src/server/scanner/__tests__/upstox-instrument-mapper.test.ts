import { describe, it, expect, vi } from "vitest";
import {
  formatInstrumentKey,
  buildInstrumentMapping,
  loadInstrumentsFromR2,
  saveInstrumentsToR2,
  CURATED_INDEX_KEYS,
  ISIN_REGEX,
} from "../upstox-instrument-mapper.js";

describe("upstox-instrument-mapper", () => {
  describe("ISIN Regex Validation", () => {
    it("validates standard 12-char international ISINs", () => {
      expect(ISIN_REGEX.test("INE002A01018")).toBe(true); // Reliance
      expect(ISIN_REGEX.test("INE785G01026")).toBe(true); // PC Jeweller
      expect(ISIN_REGEX.test("INF760K01EH4")).toBe(true); // Mutual Fund
      expect(ISIN_REGEX.test("IN9292025016")).toBe(true); // Gov Bond
    });

    it("rejects invalid or malformed ISINs", () => {
      expect(ISIN_REGEX.test("")).toBe(false);
      expect(ISIN_REGEX.test("INVALID")).toBe(false);
      expect(ISIN_REGEX.test("INE002A0101")).toBe(false); // 11 chars
      expect(ISIN_REGEX.test("INE002A010188")).toBe(false); // 13 chars
      expect(ISIN_REGEX.test("INE002A0101A")).toBe(false); // Last char must be digit
      expect(ISIN_REGEX.test("12E002A01018")).toBe(false); // First 2 must be country code letters
    });
  });

  describe("formatInstrumentKey", () => {
    it("formats valid equity instrument keys from symbol and ISIN", () => {
      expect(formatInstrumentKey("NSE:RELIANCE", "INE002A01018")).toBe("NSE_EQ|INE002A01018");
      expect(formatInstrumentKey("BSE:TCS", "INE467B01029")).toBe("BSE_EQ|INE467B01029");
    });

    it("handles whitespace and case insensitivity", () => {
      expect(formatInstrumentKey("nse:infy", " ine009a01021 ")).toBe("NSE_EQ|INE009A01021");
    });

    it("returns null for missing, null, or invalid ISINs", () => {
      expect(formatInstrumentKey("NSE:UNKNOWN", undefined)).toBeNull();
      expect(formatInstrumentKey("NSE:UNKNOWN", "")).toBeNull();
      expect(formatInstrumentKey("NSE:UNKNOWN", "INVALID_ISIN")).toBeNull();
    });
  });

  describe("buildInstrumentMapping", () => {
    it("merges curated indices and valid stock items", () => {
      const stocks = [
        { s: "NSE:RELIANCE", isin: "INE002A01018" },
        { s: "NSE:INVALID", isin: "bad-isin" },
        { s: "NSE:NO_ISIN" },
        { s: "NSE:TCS", isin: "INE467B01029" },
      ];

      const mapping = buildInstrumentMapping(stocks);

      // Equities
      expect(mapping["NSE:RELIANCE"]).toBe("NSE_EQ|INE002A01018");
      expect(mapping["NSE:TCS"]).toBe("NSE_EQ|INE467B01029");
      expect(mapping["NSE:INVALID"]).toBeUndefined();
      expect(mapping["NSE:NO_ISIN"]).toBeUndefined();

      // Curated Indices
      expect(mapping["NSE:NIFTY"]).toBe(CURATED_INDEX_KEYS["NSE:NIFTY"]);
      expect(mapping["NSE:BANKNIFTY"]).toBe(CURATED_INDEX_KEYS["NSE:BANKNIFTY"]);
    });
  });

  describe("R2 load and save", () => {
    it("returns null if bucket is undefined or key does not exist", async () => {
      expect(await loadInstrumentsFromR2(undefined, "india")).toBeNull();

      const mockBucket = {
        get: vi.fn().mockResolvedValue(null),
      } as unknown as R2Bucket;

      expect(await loadInstrumentsFromR2(mockBucket, "india")).toBeNull();
      expect(mockBucket.get).toHaveBeenCalledWith("scanner/india/instruments.json");
    });

    it("loads mapping from R2 file", async () => {
      const stored = {
        market: "india",
        updatedAt: 123456789,
        count: 2,
        instruments: {
          "NSE:RELIANCE": "NSE_EQ|INE002A01018",
          "NSE:TCS": "NSE_EQ|INE467B01029",
        },
      };

      const mockBucket = {
        get: vi.fn().mockResolvedValue({
          json: async () => stored,
        }),
      } as unknown as R2Bucket;

      const res = await loadInstrumentsFromR2(mockBucket, "india");
      expect(res).toEqual(stored.instruments);
    });

    it("saves mapping to R2 file with proper metadata", async () => {
      const mockBucket = {
        put: vi.fn().mockResolvedValue({}),
      } as unknown as R2Bucket;

      const instruments = {
        "NSE:RELIANCE": "NSE_EQ|INE002A01018",
      };

      await saveInstrumentsToR2(mockBucket, "india", instruments);
      expect(mockBucket.put).toHaveBeenCalledWith(
        "scanner/india/instruments.json",
        expect.stringContaining("NSE_EQ|INE002A01018"),
        expect.objectContaining({
          httpMetadata: { contentType: "application/json" },
          customMetadata: expect.objectContaining({
            market: "india",
            count: "1",
          }),
        }),
      );
    });
  });
});
