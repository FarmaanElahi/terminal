import { describe, expect, it } from "vitest";
import { getMarketSession, getZonedEpoch } from "../market-session.js";

describe("market-session", () => {
  // Test IST Helper: year, month, day, hour, minute in Asia/Kolkata
  function istDate(year: number, month: number, day: number, hour: number, minute: number): Date {
    return new Date(getZonedEpoch(year, month, day, hour, minute, "Asia/Kolkata"));
  }

  it("identifies Indian market as OPEN during trading hours (09:00 - 16:05 IST)", () => {
    // 2026-09-21 is a Monday
    const morning = istDate(2026, 9, 21, 9, 15);
    const sessionMorning = getMarketSession("india", morning);
    expect(sessionMorning.isOpen).toBe(true);

    const afternoon = istDate(2026, 9, 21, 14, 30);
    const sessionAfternoon = getMarketSession("india", afternoon);
    expect(sessionAfternoon.isOpen).toBe(true);
  });

  it("keeps Indian market OPEN until 16:05 IST (+30 min post-market auction/settlement)", () => {
    // 15:30 IST is official market close
    const atMarketClose = istDate(2026, 9, 21, 15, 30);
    expect(getMarketSession("india", atMarketClose).isOpen).toBe(true);

    // 16:00 IST is post-market auction
    const postMarketAuction = istDate(2026, 9, 21, 16, 0);
    expect(getMarketSession("india", postMarketAuction).isOpen).toBe(true);

    // 16:04 IST is right before active window ends
    const rightBeforeEnd = istDate(2026, 9, 21, 16, 4);
    expect(getMarketSession("india", rightBeforeEnd).isOpen).toBe(true);
  });

  it("identifies Indian market as CLOSED after 16:05 IST and schedules next open for tomorrow 09:00 IST", () => {
    // 16:10 IST on Monday Sep 21, 2026
    const evening = istDate(2026, 9, 21, 16, 10);
    const session = getMarketSession("india", evening);
    expect(session.isOpen).toBe(false);

    // Next open should be Tuesday Sep 22, 2026 at 09:00 IST
    const expectedOpen = getZonedEpoch(2026, 9, 22, 9, 0, "Asia/Kolkata");
    expect(session.nextOpenMs).toBe(expectedOpen);
  });

  it("identifies Indian market as CLOSED before 09:00 IST and schedules next open for today 09:00 IST", () => {
    // 08:30 IST on Monday Sep 21, 2026
    const earlyMorning = istDate(2026, 9, 21, 8, 30);
    const session = getMarketSession("india", earlyMorning);
    expect(session.isOpen).toBe(false);

    // Next open should be Monday Sep 21, 2026 at 09:00 IST
    const expectedOpen = getZonedEpoch(2026, 9, 21, 9, 0, "Asia/Kolkata");
    expect(session.nextOpenMs).toBe(expectedOpen);
  });

  it("handles Friday close by skipping weekend to Monday 09:00 IST", () => {
    // 2026-09-25 is a Friday. 17:00 IST.
    const fridayEvening = istDate(2026, 9, 25, 17, 0);
    const session = getMarketSession("india", fridayEvening);
    expect(session.isOpen).toBe(false);

    // Next open should be Monday Sep 28, 2026 at 09:00 IST
    const expectedMondayOpen = getZonedEpoch(2026, 9, 28, 9, 0, "Asia/Kolkata");
    expect(session.nextOpenMs).toBe(expectedMondayOpen);
  });

  it("handles Sunday by scheduling Monday 09:00 IST", () => {
    // 2026-09-27 is a Sunday at 12:00 PM IST
    const sundayNoon = istDate(2026, 9, 27, 12, 0);
    const session = getMarketSession("india", sundayNoon);
    expect(session.isOpen).toBe(false);

    // Next open should be Monday Sep 28, 2026 at 09:00 IST
    const expectedMondayOpen = getZonedEpoch(2026, 9, 28, 9, 0, "Asia/Kolkata");
    expect(session.nextOpenMs).toBe(expectedMondayOpen);
  });
});
