import { describe, expect, it } from "vitest";
import {
  formatDayLabel,
  formatLocalDateLabel,
  getIstToday,
  getIstYesterday,
  getRelativeDayLabel,
  getUtcTodayMidnight,
  parseNseDate,
  parseNseDateTimeToUtc,
  parseNseDateToUtc,
} from "./date.js";

describe("date helpers", () => {
  it("getIstToday and getIstYesterday return YYYY-MM-DD format", () => {
    const today = getIstToday();
    const yesterday = getIstYesterday();
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(yesterday).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("parseNseDate parses DD-Mon-YYYY into YYYY-MM-DD", () => {
    expect(parseNseDate("13-Oct-2026")).toBe("2026-10-13");
    expect(parseNseDate("01-Jan-2027")).toBe("2027-01-01");
    expect(parseNseDate("28-Feb-2026")).toBe("2026-02-28");
    expect(parseNseDate("")).toBeNull();
    expect(parseNseDate("invalid-date")).toBeNull();
  });

  it("parseNseDateToUtc parses into exact UTC midnight timestamp and ISO string", () => {
    const parsed = parseNseDateToUtc("13-Oct-2026");
    expect(parsed).not.toBeNull();
    expect(parsed?.iso).toBe("2026-10-13T00:00:00.000Z");
    expect(parsed?.timestamp).toBe(Date.UTC(2026, 9, 13, 0, 0, 0, 0));

    const isoParsed = parseNseDateToUtc("2026-10-13");
    expect(isoParsed?.iso).toBe("2026-10-13T00:00:00.000Z");
    expect(isoParsed?.timestamp).toBe(Date.UTC(2026, 9, 13, 0, 0, 0, 0));

    expect(parseNseDateToUtc("bad-date")).toBeNull();
  });

  it("parseNseDateTimeToUtc converts IST filing timestamp into exact UTC timestamp", () => {
    // 21:18:37 IST is 15:48:37 UTC
    const parsed1 = parseNseDateTimeToUtc("13-Oct-2026 21:18:37");
    expect(parsed1).not.toBeNull();
    expect(parsed1?.iso).toBe("2026-10-13T15:48:37.000Z");
    expect(parsed1?.timestamp).toBe(1791906517000);

    const parsed2 = parseNseDateTimeToUtc("2026-10-13 21:18:37");
    expect(parsed2).not.toBeNull();
    expect(parsed2?.iso).toBe("2026-10-13T15:48:37.000Z");
    expect(parsed2?.timestamp).toBe(1791906517000);

    expect(parseNseDateTimeToUtc("")).toBeNull();
    expect(parseNseDateTimeToUtc("not-a-date")).toBeNull();
  });

  it("formatDayLabel formats YYYY-MM-DD or ISO into short weekday, day, and month", () => {
    expect(formatDayLabel("2026-10-13")).toBe("Tue 13 Oct");
    expect(formatDayLabel("2026-10-13T00:00:00.000Z")).toBe("Tue 13 Oct");
    expect(formatDayLabel("2026-01-01")).toBe("Thu 1 Jan");
  });

  it("formatLocalDateLabel formats UTC timestamp or ISO string", () => {
    const ts = Date.UTC(2026, 9, 13, 0, 0, 0);
    const label = formatLocalDateLabel(ts);
    expect(label).toContain("13");
    expect(label).toContain("Oct");
  });

  it("getRelativeDayLabel returns accurate relative descriptions", () => {
    const base = "2026-10-13";
    expect(getRelativeDayLabel("2026-10-12", base)).toBe("Yesterday");
    expect(getRelativeDayLabel("2026-10-13", base)).toBe("Today");
    expect(getRelativeDayLabel("2026-10-14", base)).toBe("Tomorrow");
    expect(getRelativeDayLabel("2026-10-17", base)).toBe("in 4 days");
    expect(getRelativeDayLabel("2026-10-10", base)).toBeNull(); // 3 days ago (past limit)
  });

  it("getUtcTodayMidnight returns midnight UTC timestamp", () => {
    const now = new Date("2026-10-13T14:30:00Z");
    const midnight = getUtcTodayMidnight(now);
    expect(midnight).toBe(Date.UTC(2026, 9, 13, 0, 0, 0));
  });
});
