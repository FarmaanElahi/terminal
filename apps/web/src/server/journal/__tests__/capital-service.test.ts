import { describe, it, expect } from "vitest";
import { CapitalService } from "../capital-service";
import type { CapitalLedgerEntry, Trade } from "../types";

describe("CapitalService — Timeline & NAV Engine", () => {
  it("initializes base NAV at 100.0 with starting capital", () => {
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 1000000,
        timestamp: new Date("2024-01-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const { summary } = CapitalService.evaluateCapitalTimeline(ledger, [], "year:2024", new Date("2024-06-01"));

    expect(summary.allTime.startingCapital).toBe(1000000);
    expect(summary.allTime.currentCapital).toBe(1000000);
    expect(summary.allTime.cumulativeReturnPct).toBe(0);
    expect(summary.hasCapitalConfigured).toBe(true);
  });

  it("deposit increases cash capital but preserves exact cumulative return % (NAV Unitization)", () => {
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 1000000, // 10,000 units @ 100.0
        timestamp: new Date("2024-01-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "l-2",
        journalId: "j-1",
        eventType: "deposit",
        amount: 550000, // Depositing at NAV 110.0 => 5,000 new units
        timestamp: new Date("2024-03-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const trade: Trade = {
      id: "t-1",
      tradeKey: "tk-1",
      journalId: "j-1",
      journalAccountId: "acc-1",
      symbol: "NSE:RELIANCE",
      exchange: "NSE",
      direction: "long",
      status: "closed_win",
      quantity: 100,
      openQuantity: 0,
      avgEntryPrice: 2000,
      avgExitPrice: 3000,
      grossPnl: 100000,
      fees: 0,
      netPnl: 100000, // Profit makes capital 1,100,000 => NAV becomes 110.0 (+10%)
      returnPct: 50,
      openedAt: new Date("2024-01-15T09:15:00Z"),
      closedAt: new Date("2024-02-01T15:30:00Z"),
      executionCount: 2,
      legs: [],
    };

    const { summary } = CapitalService.evaluateCapitalTimeline(ledger, [trade], "year:2024", new Date("2024-06-01"));

    // Total capital: 1,000,000 (initial) + 100,000 (profit) + 550,000 (deposit) = 1,650,000
    expect(summary.allTime.currentCapital).toBe(1650000);
    expect(summary.allTime.totalDeposits).toBe(550000);
    expect(summary.allTime.totalRealizedPnl).toBe(100000);

    // Return % must remain exactly +10% despite the 5.5L deposit!
    expect(Math.round(summary.allTime.cumulativeReturnPct)).toBe(10);
  });

  it("charges event deducts cash and lowers NAV appropriately", () => {
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 1000000,
        timestamp: new Date("2024-01-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "l-2",
        journalId: "j-1",
        eventType: "charges",
        amount: 50000, // -5% charge
        timestamp: new Date("2024-01-31T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const { summary } = CapitalService.evaluateCapitalTimeline(ledger, [], "year:2024", new Date("2024-06-01"));

    expect(summary.allTime.currentCapital).toBe(950000);
    expect(summary.allTime.totalCharges).toBe(50000);
    expect(Math.round(summary.allTime.cumulativeReturnPct)).toBe(-5);
  });

  it("calculates point-in-time trade allocation % and planned risk % correctly", () => {
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 1000000, // 10L capital
        timestamp: new Date("2024-01-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const trade: Trade = {
      id: "t-1",
      tradeKey: "tk-1",
      journalId: "j-1",
      journalAccountId: "acc-1",
      symbol: "NSE:TCS",
      exchange: "NSE",
      direction: "long",
      status: "closed_win",
      quantity: 100,
      openQuantity: 0,
      avgEntryPrice: 2000, // Position value = 200,000 (20% of 10L portfolio)
      avgExitPrice: 2100,
      grossPnl: 10000,
      fees: 0,
      netPnl: 10000,
      returnPct: 5,
      openedAt: new Date("2024-01-10T09:15:00Z"),
      closedAt: new Date("2024-01-12T15:30:00Z"),
      executionCount: 2,
      legs: [],
      stopLoss: 1900, // Planned risk = 100 * 100 = 10,000 (1% of 10L portfolio)
    };

    const { tradeMetrics } = CapitalService.evaluateCapitalTimeline(ledger, [trade], "year:2024");
    const m = tradeMetrics["t-1"];

    expect(m).toBeDefined();
    expect(m?.portfolioCapitalAtEntry).toBe(1000000);
    expect(m?.allocationPct).toBe(20);
    expect(m?.plannedRiskPct).toBe(1);
    expect(m?.realizedRocPct).toBe(1);
  });

  it("pins analysis period and isolates current year progress from past novice losses", () => {
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 1000000,
        timestamp: new Date("2024-01-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    // Novice trade in 2024: Lost -200,000 (-20%)
    const trade2024: Trade = {
      id: "t-2024",
      tradeKey: "tk-2024",
      journalId: "j-1",
      journalAccountId: "acc-1",
      symbol: "NSE:INFY",
      exchange: "NSE",
      direction: "long",
      status: "closed_loss",
      quantity: 200,
      openQuantity: 0,
      avgEntryPrice: 1500,
      avgExitPrice: 500,
      grossPnl: -200000,
      fees: 0,
      netPnl: -200000,
      returnPct: -66.6,
      openedAt: new Date("2024-05-01T09:15:00Z"),
      closedAt: new Date("2024-05-10T15:30:00Z"),
      executionCount: 2,
      legs: [],
    };

    // Experienced trade in 2026: Made +160,000 (+20% on 800k base)
    const trade2026: Trade = {
      id: "t-2026",
      tradeKey: "tk-2026",
      journalId: "j-1",
      journalAccountId: "acc-1",
      symbol: "NSE:RELIANCE",
      exchange: "NSE",
      direction: "long",
      status: "closed_win",
      quantity: 100,
      openQuantity: 0,
      avgEntryPrice: 2500,
      avgExitPrice: 4100,
      grossPnl: 160000,
      fees: 0,
      netPnl: 160000,
      returnPct: 64,
      openedAt: new Date("2026-02-01T09:15:00Z"),
      closedAt: new Date("2026-02-15T15:30:00Z"),
      executionCount: 2,
      legs: [],
    };

    // Slicing for year:2026
    const { summary } = CapitalService.evaluateCapitalTimeline(
      ledger,
      [trade2024, trade2026],
      "year:2026",
      new Date("2026-06-01"),
    );

    // All time: Started with 10L, lost 2L in 2024, made 1.6L in 2026 => 9.6L (-4% all time)
    expect(summary.allTime.currentCapital).toBe(960000);
    expect(Math.round(summary.allTime.cumulativeReturnPct)).toBe(-4);

    // Period (2026):
    // Starting capital on Jan 1, 2026 was 800,000 (after 2024 losses)
    expect(summary.period.startingCapital).toBe(800000);
    expect(summary.period.endingCapital).toBe(960000);
    expect(summary.period.periodNetPnl).toBe(160000);
    expect(summary.period.closedTradesCount).toBe(1);
    expect(summary.period.periodWinRate).toBe(100);

    // 2026 Return %: from 800k to 960k is exactly +20%! (2024 losses do not drag it down!)
    expect(Math.round(summary.period.periodReturnPct)).toBe(20);

    // Available years includes 2024 and 2026
    expect(summary.availableYears).toContain(2024);
    expect(summary.availableYears).toContain(2026);
  });

  it("carried_forward_pnl integrates into all-time final P&L and baseline capital seamlessly", () => {
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 500000,
        timestamp: new Date("2024-01-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "l-2",
        journalId: "j-1",
        eventType: "charges",
        amount: 10000,
        timestamp: new Date("2024-12-31T12:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "l-3",
        journalId: "j-1",
        eventType: "carried_forward_pnl",
        amount: -150000, // -150k novice loss
        timestamp: new Date("2024-12-31T12:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const trade2025: Trade = {
      id: "t-2025",
      tradeKey: "tk-2025",
      journalId: "j-1",
      journalAccountId: "acc-1",
      symbol: "NSE:TCS",
      exchange: "NSE",
      direction: "long",
      status: "closed_win",
      quantity: 50,
      openQuantity: 0,
      avgEntryPrice: 3000,
      avgExitPrice: 4000,
      grossPnl: 50000,
      fees: 0,
      netPnl: 50000,
      returnPct: 33.3,
      openedAt: new Date("2025-02-01T09:15:00Z"),
      closedAt: new Date("2025-02-15T15:30:00Z"),
      executionCount: 2,
      legs: [],
    };

    // 1. Evaluate Current Year 2025
    const res2025 = CapitalService.evaluateCapitalTimeline(ledger, [trade2025], "year:2025", new Date("2025-06-01"));
    expect(res2025.summary.period.startingCapital).toBe(340000);
    expect(res2025.summary.period.endingCapital).toBe(390000);
    expect(res2025.summary.period.periodNetPnl).toBe(50000);

    // 2. Evaluate All-Time
    const resAll = CapitalService.evaluateCapitalTimeline(ledger, [trade2025], "all", new Date("2025-06-01"));
    expect(resAll.summary.allTime.totalRealizedPnl).toBe(-100000);
    expect(resAll.summary.allTime.carriedForwardPnl).toBe(-150000);
    expect(resAll.summary.allTime.totalCharges).toBe(10000);
    expect(resAll.summary.allTime.currentCapital).toBe(390000);
  });

  it("accurately computes Gross Return % and Net Return % when capital is funded mid-year and for all-time", () => {
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 884993.45,
        timestamp: new Date("2026-07-31T12:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "l-2",
        journalId: "j-1",
        eventType: "carried_forward_pnl",
        amount: -145555.58,
        timestamp: new Date("2026-07-31T12:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "l-3",
        journalId: "j-1",
        eventType: "charges",
        amount: 48167.89,
        timestamp: new Date("2026-07-31T12:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const trade: Trade = {
      id: "t-1",
      tradeKey: "tk-1",
      journalId: "j-1",
      journalAccountId: "acc-1",
      symbol: "NSE:EXICOM",
      exchange: "NSE",
      direction: "long",
      status: "closed_win",
      quantity: 1779,
      openQuantity: 0,
      avgEntryPrice: 163.02,
      avgExitPrice: 181.2,
      grossPnl: 124413.75,
      fees: 0,
      netPnl: 124413.75,
      returnPct: 11.15,
      openedAt: new Date("2026-08-01T09:15:00Z"),
      closedAt: new Date("2026-09-01T15:30:00Z"),
      executionCount: 6,
      legs: [],
    };

    // 1. Evaluate Current Year (2026)
    const resYear = CapitalService.evaluateCapitalTimeline(ledger, [trade], "year:2026", new Date("2026-09-29"));

    // Starting capital for the period must be the funded capital (884,993.45), NOT 0
    expect(resYear.summary.period.startingCapital).toBe(884993.45);

    // Gross P&L: 124,413.75 - 145,555.58 = -21,141.83
    expect(Math.round(resYear.summary.period.periodNetPnl * 100) / 100).toBe(-21141.83);

    // Gross Return %: (-21,141.83 / 884,993.45) * 100 = -2.3889...% ≈ -2.39% (MUST NOT BE 0!)
    expect(resYear.summary.period.grossReturnPct).toBeCloseTo(-2.39, 1);

    // Net P&L: -21,141.83 - 48,167.89 = -69,309.72
    expect(Math.round(resYear.summary.period.netRealizedPnl * 100) / 100).toBe(-69309.72);

    // Net Return % (TWR NAV): approx -7.83%
    expect(resYear.summary.period.periodReturnPct).toBeCloseTo(-7.83, 1);

    // 2. Evaluate All-Time
    const resAll = CapitalService.evaluateCapitalTimeline(ledger, [trade], "all", new Date("2026-09-29"));
    expect(resAll.summary.period.startingCapital).toBe(884993.45);
    expect(resAll.summary.period.grossReturnPct).toBeCloseTo(-2.39, 1);
    expect(resAll.summary.allTime.grossReturnPct).toBeCloseTo(-2.39, 1);
    expect(resAll.summary.allTime.netRealizedPnl).toBeCloseTo(-69309.72, 1);
  });

  it("computes peak position allocation across multiple buy and sell scaling legs rather than summing gross buys", () => {
    // Portfolio has 1,000,000 capital
    const ledger: CapitalLedgerEntry[] = [
      {
        id: "l-1",
        journalId: "j-1",
        eventType: "initial_balance",
        amount: 1000000,
        timestamp: new Date("2026-08-01T00:00:00Z"),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    // User buys 2,000 @ 100, sells 1,500 @ 110, buys 2,000 @ 105, sells 2,500 @ 120
    // Gross cumulative buys: 4,000 shares * ~102.5 avg = ~410,000 (would be 41% if summed)
    // But peak exposure at any one point is 2,500 shares @ ~104 = ~260,000 (26%)
    const scaledTrade: Trade = {
      id: "t-scaled",
      tradeKey: "tk-scaled",
      journalId: "j-1",
      journalAccountId: "acc-1",
      symbol: "NSE:SCALED",
      exchange: "NSE",
      direction: "long",
      status: "closed_win",
      quantity: 4000, // Total gross buys
      openQuantity: 0,
      avgEntryPrice: 102.5,
      avgExitPrice: 116.25,
      grossPnl: 55000,
      fees: 0,
      netPnl: 55000,
      returnPct: 13.4,
      openedAt: new Date("2026-08-02T09:15:00Z"),
      closedAt: new Date("2026-08-10T15:30:00Z"),
      executionCount: 4,
      legs: [
        { id: "leg1", side: "buy", quantity: 2000, avgPrice: 100, totalValue: 200000, fee: 0, executedAt: new Date("2026-08-02T09:15:00Z"), fillCount: 1, brokerTradeIds: ["1"] },
        { id: "leg2", side: "sell", quantity: 1500, avgPrice: 110, totalValue: 165000, fee: 0, executedAt: new Date("2026-08-03T10:00:00Z"), fillCount: 1, brokerTradeIds: ["2"] },
        { id: "leg3", side: "buy", quantity: 2000, avgPrice: 105, totalValue: 210000, fee: 0, executedAt: new Date("2026-08-04T11:00:00Z"), fillCount: 1, brokerTradeIds: ["3"] },
        { id: "leg4", side: "sell", quantity: 2500, avgPrice: 120, totalValue: 300000, fee: 0, executedAt: new Date("2026-08-10T15:30:00Z"), fillCount: 1, brokerTradeIds: ["4"] },
      ],
    };

    const { tradeMetrics } = CapitalService.evaluateCapitalTimeline(ledger, [scaledTrade], "year:2026", new Date("2026-08-20"));
    const metrics = tradeMetrics["t-scaled"];

    expect(metrics).toBeDefined();
    // Peak position value should be 260,000, NOT 410,000
    expect(metrics?.peakPositionValue).toBe(260000);
    expect(metrics?.peakQuantity).toBe(2500);

    // Peak allocation % is 260,000 / 1,000,000 = 26.0% (NOT 41.0%!)
    expect(metrics?.allocationPct).toBe(26.0);
  });
});
