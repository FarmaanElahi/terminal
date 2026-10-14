import { describe, expect, it, vi } from "vitest";
import { getIstToday, parseNseDateToUtc } from "@terminal/shared";
import { normalizeNseRows } from "../../earnings/earnings-service";
import earningsRoute from "../earnings";

describe("earnings-service", () => {
  it("normalizes and cleans NSE event rows and correlates announcements", () => {
    const rawCalRows = [
      {
        symbol: "TCS",
        company: "Tata Consultancy Services Limited",
        purpose: "Financial Results/Dividend",
        bm_desc: "Board to approve Q2 results",
        date: "15-Oct-2026",
      },
      {
        symbol: "HEROMOTORS",
        company: "Hero Motors Limited",
        purpose: "Financial Results",
        bm_desc: "Board meeting for results",
        date: "14-Oct-2026",
      },
      {
        symbol: "NORESULTS",
        company: "Company Without Results",
        purpose: "Fund Raising / Other Matters",
        date: "16-Oct-2026",
      },
      {
        symbol: "BAD_DATE",
        company: "Bad Date Company",
        purpose: "Financial Results",
        date: "invalid-date",
      },
    ];

    const rawAnnRows = [
      {
        symbol: "HEROMOTORS",
        desc: "Outcome of Board Meeting",
        attchmntText:
          "Hero Motors Limited has submitted to the Exchange, the financial results for the period ended Jun 30",
        an_dt: "14-Oct-2026 21:18:37",
        sort_date: "2026-10-14 21:18:37",
      },
    ];

    const events = normalizeNseRows(rawCalRows, rawAnnRows);
    expect(events).toHaveLength(2);

    // HEROMOTORS should be on 14-Oct-2026 with status: announced
    expect(events[0]).toEqual({
      symbol: "NSE:HEROMOTORS",
      ticker: "HEROMOTORS",
      company: "Hero Motors Limited",
      date: "2026-10-14T00:00:00.000Z",
      timestamp: Date.UTC(2026, 9, 14, 0, 0, 0, 0),
      announcedAt: "2026-10-14T15:48:37.000Z",
      announcedTimestamp: 1791992917000,
      status: "announced",
      note: "Hero Motors Limited has submitted to the Exchange, the financial results for the period ended Jun 30",
    });

    // TCS should be on 15-Oct-2026 with status: scheduled
    expect(events[1]).toEqual({
      symbol: "NSE:TCS",
      ticker: "TCS",
      company: "Tata Consultancy Services Limited",
      date: "2026-10-15T00:00:00.000Z",
      timestamp: Date.UTC(2026, 9, 15, 0, 0, 0, 0),
      announcedAt: null,
      announcedTimestamp: null,
      status: "scheduled",
      note: "Board to approve Q2 results",
    });
  });

  it("handles empty or malformed rows gracefully", () => {
    expect(normalizeNseRows([])).toEqual([]);
    expect(normalizeNseRows([null as any, undefined as any, {}])).toEqual([]);
  });
});

describe("GET /api/earnings", () => {
  it("returns earnings events from R2", async () => {
    const mockEvents = [
      {
        symbol: "NSE:INFY",
        ticker: "INFY",
        company: "Infosys Limited",
        date: "2099-10-20T00:00:00.000Z",
        timestamp: Date.UTC(2099, 9, 20),
        announcedAt: null,
        announcedTimestamp: null,
        status: "scheduled",
        note: "Q2 Results",
      },
    ];

    const mockBucket = {
      get: vi.fn().mockResolvedValue({
        text: async () => JSON.stringify({ fetchedAt: 1700000000000, events: mockEvents }),
      }),
      put: vi.fn().mockResolvedValue(undefined),
    };

    const res = await earningsRoute.request(
      "/?market=india",
      {
        method: "GET",
      },
      {
        BUCKET: mockBucket as any,
      } as any,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.events).toHaveLength(1);
    expect(data.events[0].ticker).toBe("INFY");
    expect(data.events[0].status).toBe("scheduled");
    expect(mockBucket.get).toHaveBeenCalledWith("earnings/india/calendar.json");
  });

  it("retains yesterday's earnings while filtering out older past events", async () => {
    const todayParsed = parseNseDateToUtc(getIstToday());
    const todayTs = todayParsed ? todayParsed.timestamp : 0;
    const yesterdayTs = todayTs - 86_400_000; // Exact midnight of yesterday
    const oldPastTs = todayTs - 5 * 86_400_000; // 5 days ago

    const mockEvents = [
      {
        symbol: "NSE:YESTERDAY_CO",
        ticker: "YESTERDAY_CO",
        company: "Yesterday Company",
        date: new Date(yesterdayTs).toISOString(),
        timestamp: yesterdayTs,
        announcedAt: null,
        announcedTimestamp: null,
        status: "announced",
      },
      {
        symbol: "NSE:OLD_CO",
        ticker: "OLD_CO",
        company: "Old Company",
        date: new Date(oldPastTs).toISOString(),
        timestamp: oldPastTs,
        announcedAt: null,
        announcedTimestamp: null,
        status: "announced",
      },
    ];

    const mockBucket = {
      get: vi.fn().mockResolvedValue({
        text: async () => JSON.stringify({ fetchedAt: Date.now(), events: mockEvents }),
      }),
      put: vi.fn().mockResolvedValue(undefined),
    };

    const res = await earningsRoute.request(
      "/?market=india",
      { method: "GET" },
      { BUCKET: mockBucket as any } as any,
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.events).toHaveLength(1);
    expect(data.events[0].ticker).toBe("YESTERDAY_CO");
  });
});
