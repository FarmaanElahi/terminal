import { describe, expect, it } from "vitest";

import {
  INDIAN_INDEX_MAP,
  toUpstoxInstrumentKey,
} from "./upstox-instrument-key.js";

describe("upstox-instrument-key", () => {
  it("resolves major benchmark and sectoral indices correctly", () => {
    expect(INDIAN_INDEX_MAP["NSE:NIFTY"]).toBe("NSE_INDEX|Nifty 50");
    expect(INDIAN_INDEX_MAP["NSE:BANKNIFTY"]).toBe("NSE_INDEX|Nifty Bank");
    expect(INDIAN_INDEX_MAP["BSE:SENSEX"]).toBe("BSE_INDEX|SENSEX");
    expect(INDIAN_INDEX_MAP["NSE:FINNIFTY"]).toBe("NSE_INDEX|Nifty Fin Service");
    expect(INDIAN_INDEX_MAP["NSE:CNXIT"]).toBe("NSE_INDEX|Nifty IT");
  });

  it("converts equity symbols with ISIN to Upstox key", () => {
    expect(
      toUpstoxInstrumentKey({
        symbol: "NSE:RELIANCE",
        isin: "ine002a01018",
      }),
    ).toBe("NSE_EQ|INE002A01018");

    expect(
      toUpstoxInstrumentKey({
        symbol: "BSE:TCS",
        isin: "INE467B01029",
      }),
    ).toBe("BSE_EQ|INE467B01029");
  });

  it("converts index symbols without ISIN if type is index", () => {
    expect(
      toUpstoxInstrumentKey({
        symbol: "NSE:NIFTY 50",
        type: "index",
        ticker: "Nifty 50",
      }),
    ).toBe("NSE_INDEX|Nifty 50");
  });

  it("returns null for symbols without ISIN that are not indices", () => {
    expect(
      toUpstoxInstrumentKey({
        symbol: "NSE:UNKNOWN",
      }),
    ).toBeNull();
  });

  it("returns null for non-Indian exchanges", () => {
    expect(
      toUpstoxInstrumentKey({
        symbol: "NASDAQ:AAPL",
        isin: "US0378331005",
      }),
    ).toBeNull();
  });
});
