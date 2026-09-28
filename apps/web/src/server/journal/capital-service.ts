/**
 * CapitalService — Journal Capital Ledger, Risk Tracking & NAV Engine.
 * Manages capital deposits, withdrawals, initial balances, and periodic charges.
 * Evaluates continuous portfolio timeline with Time-Weighted Return (TWR) NAV unitization.
 * Zero non-null assertions (!).
 */

import { eq, and, desc, asc } from "drizzle-orm";
import { journalCapitalLedger } from "../db/schema";
import type {
  CapitalLedgerEntry,
  CapitalLedgerEventType,
  EnrichedTradeMetrics,
  JournalCapitalSummary,
  JournalPeriodSummary,
  Trade,
} from "./types";

interface TimelineSnapshot {
  timestamp: number;
  capital: number;
  nav: number;
}

export class CapitalService {
  /**
   * Fetches all ledger entries for a journal sorted chronologically.
   */
  static async getLedgerEntries(db: any, journalId: string): Promise<CapitalLedgerEntry[]> {
    const rows = await db
      .select()
      .from(journalCapitalLedger)
      .where(eq(journalCapitalLedger.journalId, journalId))
      .orderBy(asc(journalCapitalLedger.timestamp));

    return rows.map((r: any) => ({
      id: r.id,
      journalId: r.journalId,
      journalAccountId: r.journalAccountId || null,
      eventType: r.eventType as CapitalLedgerEventType,
      amount: Number(r.amount),
      timestamp: new Date(r.timestamp),
      notes: r.notes || null,
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    }));
  }

  /**
   * Adds a new entry to the journal capital ledger.
   */
  static async addLedgerEntry(
    db: any,
    journalId: string,
    data: {
      eventType: CapitalLedgerEventType;
      amount: number;
      timestamp: Date | string | number;
      journalAccountId?: string | null;
      notes?: string | null;
    },
  ): Promise<CapitalLedgerEntry> {
    const id = crypto.randomUUID();
    const now = new Date();
    const ts = new Date(data.timestamp);
    const rawAmount = Number(data.amount);
    const amount = data.eventType === "carried_forward_pnl" ? rawAmount : Math.abs(rawAmount);

    await db.insert(journalCapitalLedger).values({
      id,
      journalId,
      journalAccountId: data.journalAccountId || null,
      eventType: data.eventType,
      amount,
      timestamp: ts,
      notes: data.notes || null,
      createdAt: now,
      updatedAt: now,
    });

    return {
      id,
      journalId,
      journalAccountId: data.journalAccountId || null,
      eventType: data.eventType,
      amount,
      timestamp: ts,
      notes: data.notes || null,
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * Updates an existing entry in the capital ledger.
   */
  static async updateLedgerEntry(
    db: any,
    journalId: string,
    id: string,
    data: {
      eventType?: CapitalLedgerEventType;
      amount?: number;
      timestamp?: Date | string | number;
      journalAccountId?: string | null;
      notes?: string | null;
    },
  ): Promise<CapitalLedgerEntry | null> {
    const existing = await db
      .select()
      .from(journalCapitalLedger)
      .where(and(eq(journalCapitalLedger.id, id), eq(journalCapitalLedger.journalId, journalId)))
      .get();

    if (!existing) return null;

    const now = new Date();
    const updateValues: Record<string, any> = { updatedAt: now };

    const targetType = data.eventType || (existing.eventType as CapitalLedgerEventType);
    if (data.eventType) updateValues.eventType = data.eventType;
    if (data.amount !== undefined) {
      const rawAmount = Number(data.amount);
      updateValues.amount = targetType === "carried_forward_pnl" ? rawAmount : Math.abs(rawAmount);
    }
    if (data.timestamp) updateValues.timestamp = new Date(data.timestamp);
    if (data.journalAccountId !== undefined) updateValues.journalAccountId = data.journalAccountId;
    if (data.notes !== undefined) updateValues.notes = data.notes;

    await db
      .update(journalCapitalLedger)
      .set(updateValues)
      .where(and(eq(journalCapitalLedger.id, id), eq(journalCapitalLedger.journalId, journalId)));

    const updated = await db
      .select()
      .from(journalCapitalLedger)
      .where(eq(journalCapitalLedger.id, id))
      .get();

    if (!updated) return null;

    return {
      id: updated.id,
      journalId: updated.journalId,
      journalAccountId: updated.journalAccountId || null,
      eventType: updated.eventType as CapitalLedgerEventType,
      amount: Number(updated.amount),
      timestamp: new Date(updated.timestamp),
      notes: updated.notes || null,
      createdAt: new Date(updated.createdAt),
      updatedAt: new Date(updated.updatedAt),
    };
  }

  /**
   * Deletes an entry from the capital ledger.
   */
  static async deleteLedgerEntry(db: any, journalId: string, id: string): Promise<boolean> {
    const res = await db
      .delete(journalCapitalLedger)
      .where(and(eq(journalCapitalLedger.id, id), eq(journalCapitalLedger.journalId, journalId)));
    return true;
  }

  /**
   * Resolves the start and end dates and human-readable label for a period key.
   */
  static resolvePeriodBounds(
    periodKey: string,
    now: Date = new Date(),
  ): { start: Date; end: Date; label: string } {
    const currentYear = now.getFullYear();

    if (!periodKey || periodKey === "current_year") {
      return {
        start: new Date(currentYear, 0, 1, 0, 0, 0, 0),
        end: new Date(currentYear, 11, 31, 23, 59, 59, 999),
        label: `${currentYear} (Current Year)`,
      };
    }

    if (periodKey === "this_month") {
      const monthName = now.toLocaleString("en-US", { month: "short" });
      return {
        start: new Date(currentYear, now.getMonth(), 1, 0, 0, 0, 0),
        end: new Date(currentYear, now.getMonth() + 1, 0, 23, 59, 59, 999),
        label: `This Month (${monthName})`,
      };
    }

    if (periodKey === "last_month") {
      const lastMonthDate = new Date(currentYear, now.getMonth() - 1, 1);
      const monthName = lastMonthDate.toLocaleString("en-US", { month: "short" });
      return {
        start: new Date(lastMonthDate.getFullYear(), lastMonthDate.getMonth(), 1, 0, 0, 0, 0),
        end: new Date(lastMonthDate.getFullYear(), lastMonthDate.getMonth() + 1, 0, 23, 59, 59, 999),
        label: `Last Month (${monthName})`,
      };
    }

    if (periodKey === "last_3_months") {
      const start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      return {
        start: new Date(start.setHours(0, 0, 0, 0)),
        end: now,
        label: "Last 3 Months (90d)",
      };
    }

    if (periodKey === "last_6_months") {
      const start = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
      return {
        start: new Date(start.setHours(0, 0, 0, 0)),
        end: now,
        label: "Last 6 Months (180d)",
      };
    }

    if (periodKey.startsWith("year:")) {
      const parsedYear = parseInt(periodKey.split(":")[1] || "", 10);
      if (!isNaN(parsedYear) && parsedYear > 2000 && parsedYear < 2100) {
        return {
          start: new Date(parsedYear, 0, 1, 0, 0, 0, 0),
          end: new Date(parsedYear, 11, 31, 23, 59, 59, 999),
          label: `${parsedYear}`,
        };
      }
    }

    if (periodKey === "all") {
      return {
        start: new Date(0),
        end: new Date(2100, 0, 1),
        label: "All Time",
      };
    }

    // Default fallback to current year
    return {
      start: new Date(currentYear, 0, 1, 0, 0, 0, 0),
      end: new Date(currentYear, 11, 31, 23, 59, 59, 999),
      label: `${currentYear} (Current Year)`,
    };
  }

  /**
   * Computes the maximum (peak) capital exposure and peak quantity held at any
   * single point in time across the life of a multi-leg trade.
   * Prevents inflated allocations when scaling in and out repeatedly.
   */
  public static computeTradePeakExposure(trade: Trade): {
    peakPositionValue: number;
    peakQuantity: number;
  } {
    const isLong = trade.direction === "long";
    const legs = (trade.legs || []).slice().sort((a, b) => {
      const aTime = a.executedAt instanceof Date ? a.executedAt.getTime() : new Date(a.executedAt).getTime();
      const bTime = b.executedAt instanceof Date ? b.executedAt.getTime() : new Date(b.executedAt).getTime();
      return aTime - bTime;
    });

    if (legs.length === 0) {
      const fallbackQty = trade.openQuantity > 0 ? trade.openQuantity : trade.quantity;
      return {
        peakPositionValue: fallbackQty * trade.avgEntryPrice,
        peakQuantity: fallbackQty,
      };
    }

    let currentQty = 0;
    let currentCostBasis = 0;
    let peakQty = 0;
    let peakPositionValue = 0;

    for (const leg of legs) {
      const isAdding = isLong ? leg.side === "buy" : leg.side === "sell";
      if (isAdding) {
        currentQty += leg.quantity;
        currentCostBasis += leg.quantity * leg.avgPrice;
      } else {
        if (currentQty > 0) {
          const avgCost = currentCostBasis / currentQty;
          const reduceQty = Math.min(currentQty, leg.quantity);
          currentQty -= reduceQty;
          currentCostBasis = Math.max(0, currentCostBasis - reduceQty * avgCost);
        }
      }

      if (currentCostBasis > peakPositionValue) {
        peakPositionValue = currentCostBasis;
      }
      if (currentQty > peakQty) {
        peakQty = currentQty;
      }
    }

    if (peakPositionValue <= 0) {
      const fallbackQty = trade.openQuantity > 0 ? trade.openQuantity : trade.quantity;
      peakPositionValue = fallbackQty * trade.avgEntryPrice;
      peakQty = fallbackQty;
    }

    return { peakPositionValue, peakQuantity: peakQty };
  }

  /**
   * Deterministically evaluates the continuous capital & NAV timeline.
   * Merges capital ledger entries and trades sorted by timestamp.
   * Computes point-in-time metrics for every trade and slices the requested period summary.
   */
  static evaluateCapitalTimeline(
    ledgerEntries: CapitalLedgerEntry[],
    trades: Trade[],
    periodKey: string = "current_year",
    now: Date = new Date(),
  ): {
    summary: JournalCapitalSummary;
    tradeMetrics: Record<string, EnrichedTradeMetrics>;
  } {
    // 1. Identify all available calendar years across ledger and trades
    const currentYear = now.getFullYear();
    const yearSet = new Set<number>([currentYear]);

    for (const e of ledgerEntries) {
      yearSet.add(e.timestamp.getFullYear());
    }
    for (const t of trades) {
      yearSet.add(t.openedAt.getFullYear());
      if (t.closedAt) {
        yearSet.add(t.closedAt.getFullYear());
      }
    }
    const availableYears = Array.from(yearSet).sort((a, b) => b - a);

    // 2. Determine if capital has been configured
    const hasInitial = ledgerEntries.some((e) => e.eventType === "initial_balance");
    const hasCapitalConfigured = hasInitial || ledgerEntries.length > 0;

    // 3. Build unified chronological timeline event stream
    type TimelineItem =
      | { kind: "ledger"; entry: CapitalLedgerEntry; ts: number }
      | { kind: "trade_open"; trade: Trade; ts: number }
      | { kind: "trade_close"; trade: Trade; ts: number };

    const items: TimelineItem[] = [];

    for (const entry of ledgerEntries) {
      items.push({ kind: "ledger", entry, ts: entry.timestamp.getTime() });
    }

    for (const trade of trades) {
      items.push({ kind: "trade_open", trade, ts: trade.openedAt.getTime() });
      if (trade.closedAt && trade.status !== "open") {
        items.push({ kind: "trade_close", trade, ts: trade.closedAt.getTime() });
      }
    }

    // Sort chronologically. If timestamps match, ledger events take precedence before trade opens/closes.
    items.sort((a, b) => {
      if (a.ts !== b.ts) return a.ts - b.ts;
      if (a.kind === "ledger" && b.kind !== "ledger") return -1;
      if (a.kind !== "ledger" && b.kind === "ledger") return 1;
      return 0;
    });

    // 4. Forward simulation
    let runningCapital = 0;
    let startingCapital = 0;
    let currentNav = 100.0;
    let totalUnits = 0;
    let peakCapital = 0;
    let maxDrawdownPct = 0;

    let totalDeposits = 0;
    let totalWithdrawals = 0;
    let totalCharges = 0;
    let totalRealizedPnl = 0;
    let totalCarriedForwardPnl = 0;

    const tradeMetrics: Record<string, EnrichedTradeMetrics> = {};
    const snapshots: TimelineSnapshot[] = [];

    // Record an initial base point at t=0
    snapshots.push({ timestamp: 0, capital: 0, nav: 100.0 });

    for (const item of items) {
      if (item.kind === "ledger") {
        const e = item.entry;
        const amount = e.amount;

        if (e.eventType === "initial_balance") {
          startingCapital = amount;
          runningCapital = amount;
          currentNav = 100.0;
          totalUnits = amount / 100.0;
          peakCapital = Math.max(peakCapital, runningCapital);
        } else if (e.eventType === "deposit") {
          totalDeposits += amount;
          runningCapital += amount;
          if (totalUnits <= 0) {
            currentNav = 100.0;
            totalUnits = amount / 100.0;
          } else {
            const issuedUnits = amount / currentNav;
            totalUnits += issuedUnits;
          }
        } else if (e.eventType === "withdrawal") {
          totalWithdrawals += amount;
          runningCapital = Math.max(0, runningCapital - amount);
          if (totalUnits > 0 && currentNav > 0) {
            const redeemedUnits = amount / currentNav;
            totalUnits = Math.max(0.0001, totalUnits - redeemedUnits);
          }
        } else if (e.eventType === "charges") {
          totalCharges += amount;
          runningCapital = Math.max(0, runningCapital - amount);
          if (totalUnits > 0) {
            currentNav = runningCapital / totalUnits;
          }
        } else if (e.eventType === "carried_forward_pnl") {
          totalRealizedPnl += amount;
          totalCarriedForwardPnl += amount;
          runningCapital = Math.max(0, runningCapital + amount);
          if (totalUnits > 0) {
            currentNav = runningCapital / totalUnits;
          }
        }

        peakCapital = Math.max(peakCapital, runningCapital);
        if (peakCapital > 0) {
          const dd = ((peakCapital - runningCapital) / peakCapital) * 100;
          if (dd > maxDrawdownPct) maxDrawdownPct = dd;
        }

        snapshots.push({ timestamp: item.ts, capital: runningCapital, nav: currentNav });
      } else if (item.kind === "trade_open") {
        const t = item.trade;
        const capAtEntry = Math.max(0, runningCapital);
        const { peakPositionValue, peakQuantity } = CapitalService.computeTradePeakExposure(t);
        const allocationPct = capAtEntry > 0 ? (peakPositionValue / capAtEntry) * 100 : 0;
        const realizedRocPct = capAtEntry > 0 ? (t.netPnl / capAtEntry) * 100 : 0;

        let plannedRiskPct: number | undefined = undefined;
        if (t.stopLoss && t.stopLoss > 0 && capAtEntry > 0) {
          const riskAmount = peakQuantity * Math.abs(t.avgEntryPrice - t.stopLoss);
          plannedRiskPct = (riskAmount / capAtEntry) * 100;
        }

        tradeMetrics[t.id] = {
          tradeKey: t.tradeKey,
          portfolioCapitalAtEntry: capAtEntry,
          allocationPct,
          peakPositionValue,
          peakQuantity,
          realizedRocPct,
          plannedRiskPct,
        };
      } else if (item.kind === "trade_close") {
        const t = item.trade;
        totalRealizedPnl += t.netPnl;
        runningCapital = Math.max(0, runningCapital + t.netPnl);

        if (totalUnits > 0) {
          currentNav = runningCapital / totalUnits;
        }

        peakCapital = Math.max(peakCapital, runningCapital);
        if (peakCapital > 0) {
          const dd = ((peakCapital - runningCapital) / peakCapital) * 100;
          if (dd > maxDrawdownPct) maxDrawdownPct = dd;
        }

        snapshots.push({ timestamp: item.ts, capital: runningCapital, nav: currentNav });
      }
    }

    const netInflows = totalDeposits - totalWithdrawals;
    const allTimeReturnPct = currentNav > 0 ? ((currentNav / 100.0) - 1) * 100 : 0;
    const currentDrawdown = peakCapital > 0 ? Math.max(0, peakCapital - runningCapital) : 0;
    const currentDrawdownPct = peakCapital > 0 ? (currentDrawdown / peakCapital) * 100 : 0;

    // 5. Evaluate Pinned Period Analytics
    const bounds = this.resolvePeriodBounds(periodKey, now);
    const startMs = bounds.start.getTime();
    const endMs = bounds.end.getTime();

    // Find closest snapshot <= startMs
    let periodStartSnapshot: TimelineSnapshot = snapshots[0] || { timestamp: 0, capital: 0, nav: 100.0 };
    for (const snap of snapshots) {
      if (snap.timestamp <= startMs) {
        periodStartSnapshot = snap;
      } else {
        break;
      }
    }

    // Find closest snapshot <= endMs (or last snapshot)
    let periodEndSnapshot: TimelineSnapshot = snapshots[snapshots.length - 1] || periodStartSnapshot;
    for (const snap of snapshots) {
      if (snap.timestamp <= endMs) {
        periodEndSnapshot = snap;
      } else {
        break;
      }
    }

    // Trades closed in this period
    let periodTradesClosed = 0;
    let periodWins = 0;
    let periodLosses = 0;
    let periodGrossTradePnl = 0;
    let periodTradeFees = 0;

    for (const t of trades) {
      if (t.closedAt && t.status !== "open") {
        const closeTime = t.closedAt.getTime();
        if (closeTime >= startMs && closeTime <= endMs) {
          periodTradesClosed++;
          periodGrossTradePnl += t.grossPnl;
          periodTradeFees += t.fees || 0;
          if (t.netPnl > 0.01) periodWins++;
          else if (t.netPnl < -0.01) periodLosses++;
        }
      }
    }

    let periodGrossPnl = periodGrossTradePnl;

    // Charges and cash flows in period
    let periodDeposits = 0;
    let periodWithdrawals = 0;
    let periodCharges = 0;
    let periodCarriedForwardPnl = 0;

    for (const e of ledgerEntries) {
      const eTime = e.timestamp.getTime();
      if (eTime >= startMs && eTime <= endMs) {
        if (e.eventType === "deposit") periodDeposits += e.amount;
        else if (e.eventType === "withdrawal") periodWithdrawals += e.amount;
        else if (e.eventType === "charges") periodCharges += e.amount;
        else if (e.eventType === "carried_forward_pnl") {
          periodGrossPnl += e.amount;
          periodCarriedForwardPnl += e.amount;
        }
      }
    }

    const totalPeriodCharges = periodCharges + periodTradeFees;
    const periodNetInflows = periodDeposits - periodWithdrawals;
    const periodWinRate = periodTradesClosed > 0 ? (periodWins / periodTradesClosed) * 100 : 0;

    // True TWR Return % for period
    const startNav = periodStartSnapshot.nav || 100.0;
    const endNav = periodEndSnapshot.nav || startNav;
    const periodReturnPct = startNav > 0 ? ((endNav / startNav) - 1) * 100 : 0;

    // Calculate peak-to-trough drawdown strictly within this period's snapshots
    let periodPeak = periodStartSnapshot.capital;
    let periodMaxDrawdownPct = 0;
    for (const snap of snapshots) {
      if (snap.timestamp >= startMs && snap.timestamp <= endMs) {
        if (snap.capital > periodPeak) periodPeak = snap.capital;
        if (periodPeak > 0) {
          const dd = ((periodPeak - snap.capital) / periodPeak) * 100;
          if (dd > periodMaxDrawdownPct) periodMaxDrawdownPct = dd;
        }
      }
    }

    let effectivePeriodStartCapital = periodStartSnapshot.capital;
    if (effectivePeriodStartCapital <= 0) {
      for (const snap of snapshots) {
        if (snap.timestamp >= startMs && snap.timestamp <= endMs && snap.capital > 0) {
          effectivePeriodStartCapital = snap.capital;
          break;
        }
      }
    }
    if (effectivePeriodStartCapital <= 0 && startingCapital > 0) {
      effectivePeriodStartCapital = startingCapital;
    }

    const periodNetRealizedPnl = periodGrossPnl - totalPeriodCharges;
    const periodGrossReturnPct =
      effectivePeriodStartCapital > 0
        ? (periodGrossPnl / effectivePeriodStartCapital) * 100
        : 0;

    const periodSummary: JournalPeriodSummary = {
      periodKey,
      periodLabel: bounds.label,
      periodStart: bounds.start,
      periodEnd: bounds.end,
      startingCapital: effectivePeriodStartCapital,
      endingCapital: periodEndSnapshot.capital,
      netInflows: periodNetInflows,
      periodNetPnl: periodGrossPnl,
      periodCharges: totalPeriodCharges,
      netRealizedPnl: periodNetRealizedPnl,
      carriedForwardPnl: periodCarriedForwardPnl,
      periodReturnPct,
      grossReturnPct: periodGrossReturnPct,
      periodWinRate,
      closedTradesCount: periodTradesClosed,
      winningTradesCount: periodWins,
      losingTradesCount: periodLosses,
      periodDrawdownPct: periodMaxDrawdownPct,
    };

    let allTimeTradeFees = 0;
    for (const t of trades) {
      if (t.closedAt && t.status !== "open") {
        allTimeTradeFees += t.fees || 0;
      }
    }
    const allTimeTotalCharges = totalCharges + allTimeTradeFees;
    const allTimeNetRealizedPnl = totalRealizedPnl - allTimeTotalCharges;
    const allTimeGrossReturnPct =
      startingCapital > 0 ? (totalRealizedPnl / startingCapital) * 100 : 0;

    const summary: JournalCapitalSummary = {
      allTime: {
        startingCapital,
        currentCapital: runningCapital,
        totalDeposits,
        totalWithdrawals,
        totalCharges: allTimeTotalCharges,
        totalRealizedPnl,
        netRealizedPnl: allTimeNetRealizedPnl,
        carriedForwardPnl: totalCarriedForwardPnl,
        netInflows,
        cumulativeReturnPct: allTimeReturnPct,
        grossReturnPct: allTimeGrossReturnPct,
        peakCapital,
        currentDrawdownPct,
      },
      period: periodSummary,
      availableYears,
      hasCapitalConfigured,
    };

    return { summary, tradeMetrics };
  }
}
