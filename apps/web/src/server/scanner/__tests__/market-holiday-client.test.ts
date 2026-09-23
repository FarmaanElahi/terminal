import { describe, it, expect } from "vitest";
import { evaluateUpstoxHolidayData, type UpstoxHolidayItem } from "../market-holiday-client.js";

describe("market-holiday-client", () => {
  it("recognizes normal weekdays as trading days when no holiday exists", () => {
    // Wednesday (dayOfWeek = 3)
    const result = evaluateUpstoxHolidayData("2026-09-23", [], 3);
    expect(result).toBe(true);
  });

  it("recognizes normal weekends as closed when no special session exists", () => {
    // Saturday (dayOfWeek = 6)
    const saturday = evaluateUpstoxHolidayData("2026-09-26", [], 6);
    expect(saturday).toBe(false);

    // Sunday (dayOfWeek = 0)
    const sunday = evaluateUpstoxHolidayData("2026-09-27", [], 0);
    expect(sunday).toBe(false);
  });

  it("identifies full trading holidays for NSE", () => {
    const republicDay: UpstoxHolidayItem[] = [
      {
        date: "2026-01-26",
        description: "Republic Day",
        holiday_type: "TRADING_HOLIDAY",
        closed_exchanges: ["NSE", "NFO", "BSE", "MCX"],
        open_exchanges: [],
      },
    ];
    // Monday (dayOfWeek = 1)
    const result = evaluateUpstoxHolidayData("2026-01-26", republicDay, 1);
    expect(result).toBe(false);
  });

  it("identifies special weekend trading sessions (e.g. Budget Day / Muhurat Trading)", () => {
    const budgetDay: UpstoxHolidayItem[] = [
      {
        date: "2026-02-01",
        description: "Budget Day Session",
        holiday_type: "SPECIAL_TIMING",
        closed_exchanges: ["CDS"],
        open_exchanges: [
          { exchange: "NSE", start_time: 1769917500000, end_time: 1769940000000 },
          { exchange: "BSE", start_time: 1769917500000, end_time: 1769940000000 },
        ],
      },
    ];
    // Sunday (dayOfWeek = 0)
    const result = evaluateUpstoxHolidayData("2026-02-01", budgetDay, 0);
    expect(result).toBe(true);
  });

  it("identifies settlement holidays where trading is open on NSE", () => {
    const shivajiJayanti: UpstoxHolidayItem[] = [
      {
        date: "2026-02-19",
        description: "Chhatrapati Shivaji Maharaj Jayanti",
        holiday_type: "SETTLEMENT_HOLIDAY",
        closed_exchanges: ["CDS", "BCD"],
        open_exchanges: [
          { exchange: "NSE", start_time: 1771472700000, end_time: 1771495200000 },
          { exchange: "BSE", start_time: 1771472700000, end_time: 1771495200000 },
        ],
      },
    ];
    // Thursday (dayOfWeek = 4)
    const result = evaluateUpstoxHolidayData("2026-02-19", shivajiJayanti, 4);
    expect(result).toBe(true);
  });
});
