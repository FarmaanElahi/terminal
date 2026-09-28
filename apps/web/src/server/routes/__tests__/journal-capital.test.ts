import { describe, expect, it, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import journalRoute from "../journal";
import { CapitalService } from "../../journal/capital-service";
import { JournalService } from "../../journal/journal-service";

vi.mock("../../db/client", () => ({
  getDb: () => ({}),
}));

vi.mock("../../journal/journal-service", () => ({
  JournalService: {
    getOrCreateDefaultJournal: vi.fn(),
    getJournalTrades: vi.fn(),
  },
}));

vi.mock("../../journal/capital-service", () => ({
  CapitalService: {
    getLedgerEntries: vi.fn(),
    evaluateCapitalTimeline: vi.fn(),
    addLedgerEntry: vi.fn(),
    updateLedgerEntry: vi.fn(),
    deleteLedgerEntry: vi.fn(),
  },
}));

describe("Journal Capital Routes (/api/journal/capital)", () => {
  let app: Hono<any>;

  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(JournalService.getOrCreateDefaultJournal).mockResolvedValue({
      journal: { id: "journal-1", userId: "user-1", name: "Main Journal" } as any,
      accounts: [],
    });

    app = new Hono();
    // Simulate auth middleware setting user & env
    app.use("*", async (c, next) => {
      c.set("user", { id: "user-1", email: "user@example.com" });
      (c as any).env = { BUCKET: {} };
      return next();
    });
    app.route("/api/journal", journalRoute);
  });

  describe("GET /api/journal/capital", () => {
    it("returns 401 when unauthorized", async () => {
      const unauthedApp = new Hono();
      unauthedApp.route("/api/journal", journalRoute);

      const res = await unauthedApp.request("/api/journal/capital");
      expect(res.status).toBe(401);
    });

    it("evaluates capital timeline and returns summary, ledger, and tradeMetrics", async () => {
      const mockLedger = [
        {
          id: "c-1",
          journalId: "journal-1",
          eventType: "initial_balance",
          amount: 500000,
          timestamp: "2025-01-01T09:15:00.000Z",
          createdAt: new Date().toISOString(),
        },
      ];
      const mockTrades = [
        {
          tradeKey: "tr-1",
          symbol: "RELIANCE",
          netPnl: 10000,
          status: "closed",
          openedAt: "2025-01-05T09:30:00.000Z",
          closedAt: "2025-01-05T15:15:00.000Z",
        },
      ];

      vi.mocked(CapitalService.getLedgerEntries).mockResolvedValue(mockLedger as any);
      vi.mocked(JournalService.getJournalTrades).mockResolvedValue({ trades: mockTrades as any, total: 1 });
      vi.mocked(CapitalService.evaluateCapitalTimeline).mockReturnValue({
        summary: {
          allTime: {
            startingCapital: 500000,
            currentCapital: 510000,
            totalDeposits: 0,
            totalWithdrawals: 0,
            totalCharges: 0,
            totalRealizedPnl: 10000,
            netRealizedPnl: 10000,
            carriedForwardPnl: 0,
            netInflows: 0,
            cumulativeReturnPct: 2,
            grossReturnPct: 2,
            peakCapital: 510000,
            currentDrawdownPct: 0,
          },
          period: {
            periodKey: "current_year",
            periodLabel: "2025",
            periodStart: new Date("2025-01-01T00:00:00.000Z"),
            periodEnd: new Date("2025-12-31T23:59:59.999Z"),
            startingCapital: 500000,
            endingCapital: 510000,
            netInflows: 0,
            periodNetPnl: 10000,
            periodCharges: 0,
            netRealizedPnl: 10000,
            carriedForwardPnl: 0,
            periodReturnPct: 2,
            grossReturnPct: 2,
            periodWinRate: 100,
            closedTradesCount: 1,
            winningTradesCount: 1,
            losingTradesCount: 0,
            periodDrawdownPct: 0,
          },
          availableYears: [2025],
          hasCapitalConfigured: true,
        },
        tradeMetrics: {
          "tr-1": {
            tradeKey: "tr-1",
            portfolioCapitalAtEntry: 500000,
            allocationPct: 10,
            realizedRocPct: 2,
          },
        },
      });

      const res = await app.request("/api/journal/capital?period=current_year");
      expect(res.status).toBe(200);

      const json = await res.json() as any;
      expect(json.summary.allTime.currentCapital).toBe(510000);
      expect(json.summary.allTime.cumulativeReturnPct).toBe(2);
      expect(json.ledger).toHaveLength(1);
      expect(json.tradeMetrics["tr-1"].realizedRocPct).toBe(2);
    });
  });

  describe("POST /api/journal/capital/ledger", () => {
    it("rejects invalid eventType", async () => {
      const res = await app.request("/api/journal/capital/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "dividend", // not supported
          amount: 5000,
          timestamp: new Date().toISOString(),
        }),
      });

      expect(res.status).toBe(400);
      const json = await res.json() as any;
      expect(json.error).toContain("eventType");
    });

    it("rejects non-positive amount", async () => {
      const res = await app.request("/api/journal/capital/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "deposit",
          amount: -500,
          timestamp: new Date().toISOString(),
        }),
      });

      expect(res.status).toBe(400);
      const json = await res.json() as any;
      expect(json.error).toContain("positive number");
    });

    it("rejects missing timestamp", async () => {
      const res = await app.request("/api/journal/capital/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "charges",
          amount: 1200,
        }),
      });

      expect(res.status).toBe(400);
      const json = await res.json() as any;
      expect(json.error).toContain("Timestamp is required");
    });

    it("creates ledger entry successfully", async () => {
      const mockCreated = {
        id: "cap-new-1",
        journalId: "journal-1",
        eventType: "charges",
        amount: 850,
        timestamp: "2025-02-01T00:00:00.000Z",
        notes: "Monthly platform fees",
        createdAt: new Date().toISOString(),
      };

      vi.mocked(CapitalService.addLedgerEntry).mockResolvedValue(mockCreated as any);

      const res = await app.request("/api/journal/capital/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "charges",
          amount: 850,
          timestamp: "2025-02-01T00:00:00.000Z",
          notes: "Monthly platform fees",
        }),
      });

      expect(res.status).toBe(200);
      const json = await res.json() as any;
      expect(json.success).toBe(true);
      expect(json.entry.id).toBe("cap-new-1");
      expect(json.entry.amount).toBe(850);
    });

    it("creates carried_forward_pnl entry with negative amount successfully", async () => {
      const mockCreated = {
        id: "cap-cf-1",
        journalId: "journal-1",
        eventType: "carried_forward_pnl",
        amount: -135000,
        timestamp: "2024-12-31T23:59:59.000Z",
        notes: "Novice trading loss",
        createdAt: new Date().toISOString(),
      };

      vi.mocked(CapitalService.addLedgerEntry).mockResolvedValue(mockCreated as any);

      const res = await app.request("/api/journal/capital/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "carried_forward_pnl",
          amount: -135000,
          timestamp: "2024-12-31T23:59:59.000Z",
          notes: "Novice trading loss",
        }),
      });

      expect(res.status).toBe(200);
      const json = await res.json() as any;
      expect(json.success).toBe(true);
      expect(json.entry.amount).toBe(-135000);
    });
  });

  describe("PUT /api/journal/capital/ledger/:id", () => {
    it("rejects invalid eventType", async () => {
      const res = await app.request("/api/journal/capital/ledger/c-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType: "interest" }),
      });

      expect(res.status).toBe(400);
      const json = await res.json() as any;
      expect(json.error).toContain("Invalid eventType");
    });

    it("rejects non-positive amount", async () => {
      const res = await app.request("/api/journal/capital/ledger/c-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 0 }),
      });

      expect(res.status).toBe(400);
    });

    it("returns 404 when entry does not exist", async () => {
      vi.mocked(CapitalService.updateLedgerEntry).mockResolvedValue(null);

      const res = await app.request("/api/journal/capital/ledger/c-999", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 200000 }),
      });

      expect(res.status).toBe(404);
    });

    it("updates entry successfully", async () => {
      vi.mocked(CapitalService.updateLedgerEntry).mockResolvedValue({
        id: "c-1",
        journalId: "journal-1",
        eventType: "deposit",
        amount: 250000,
        timestamp: "2025-02-15T10:00:00.000Z",
        createdAt: new Date().toISOString(),
      } as any);

      const res = await app.request("/api/journal/capital/ledger/c-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 250000 }),
      });

      expect(res.status).toBe(200);
      const json = await res.json() as any;
      expect(json.success).toBe(true);
      expect(json.entry.amount).toBe(250000);
    });
  });

  describe("DELETE /api/journal/capital/ledger/:id", () => {
    it("deletes ledger entry successfully", async () => {
      vi.mocked(CapitalService.deleteLedgerEntry).mockResolvedValue(true);

      const res = await app.request("/api/journal/capital/ledger/c-1", {
        method: "DELETE",
      });

      expect(res.status).toBe(200);
      const json = await res.json() as any;
      expect(json.success).toBe(true);
      expect(CapitalService.deleteLedgerEntry).toHaveBeenCalledWith(expect.anything(), "journal-1", "c-1");
    });
  });
});
