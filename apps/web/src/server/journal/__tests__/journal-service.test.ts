import { describe, it, expect, vi, beforeEach } from "vitest";
import { JournalService } from "../journal-service";
import type { Execution, Trade } from "../types";

// In-memory mock R2Bucket implementation
class MockR2Bucket {
  private store = new Map<string, { content: string; etag: string }>();

  async get(key: string) {
    const item = this.store.get(key);
    if (!item) return null;
    return {
      text: async () => item.content,
      httpEtag: item.etag,
    };
  }

  async put(key: string, content: string) {
    const etag = `"${crypto.randomUUID()}"`;
    this.store.set(key, { content, etag });
    return { httpEtag: etag };
  }

  clear() {
    this.store.clear();
  }
}

// In-memory mock D1Database implementation
class MockD1Database {
  trades: any[] = [];
  accounts: any[] = [];
  journals: any[] = [];
  splits: any[] = [];
  annotations: any[] = [];

  batchCalls: any[][] = [];
  insertCalls: any[] = [];
  updateCalls: any[] = [];
  deleteCalls: any[] = [];

  select(fields?: any) {
    const self = this;
    return {
      from(table: any) {
        return {
          where(condition?: any) {
            return {
              orderBy() {
                return {
                  limit(l: number) {
                    return {
                      offset(o: number) {
                        return self.trades.slice(o, o + l);
                      },
                    };
                  },
                };
              },
              get: async () => {
                if (table._?.name === "journals" || String(table).includes("journals")) {
                  return self.journals[0] || { id: "journal_1", calcMethod: "wavg", timeZone: "Asia/Kolkata" };
                }
                return self.trades[0] || null;
              },
              then: (resolve: any) => {
                if (fields && fields.count) {
                  return resolve([{ count: self.trades.length }]);
                }
                return resolve([...self.trades]);
              },
            };
          },
          get: async () => {
            return self.journals[0] || { id: "journal_1", calcMethod: "wavg", timeZone: "Asia/Kolkata" };
          },
          then: (resolve: any) => {
            if (String(table).includes("journal_execution_splits")) {
              return resolve([...self.splits]);
            }
            if (String(table).includes("journal_accounts")) {
              return resolve([...self.accounts]);
            }
            if (String(table).includes("journal_trade_annotations")) {
              return resolve([...self.annotations]);
            }
            return resolve([...self.trades]);
          },
        };
      },
    };
  }

  insert(table: any) {
    const self = this;
    return {
      values(rows: any | any[]) {
        const arr = Array.isArray(rows) ? rows : [rows];
        self.insertCalls.push(...arr);
        return {
          then: (resolve: any) => {
            self.trades.push(...arr);
            resolve({ meta: { changes: arr.length } });
          },
        };
      },
    };
  }

  update(table: any) {
    const self = this;
    return {
      set(values: any) {
        return {
          where(cond: any) {
            self.updateCalls.push(values);
            return {
              then: (resolve: any) => resolve({ meta: { changes: 1 } }),
            };
          },
        };
      },
    };
  }

  delete(table: any) {
    const self = this;
    return {
      where(cond: any) {
        self.deleteCalls.push(cond);
        return {
          then: (resolve: any) => resolve({ meta: { changes: 1 } }),
        };
      },
    };
  }

  async batch(statements: any[]) {
    this.batchCalls.push(statements);
    const results = [];
    for (const stmt of statements) {
      const res = await stmt;
      results.push(res);
    }
    return results;
  }
}

describe("JournalService (Option C Architecture)", () => {
  let mockBucket: MockR2Bucket;
  let mockDb: MockD1Database;
  const journalId = "test-journal-uuid";
  const accountId = "test-account-uuid";

  beforeEach(() => {
    mockBucket = new MockR2Bucket();
    mockDb = new MockD1Database();
    mockDb.journals = [{ id: journalId, calcMethod: "wavg", timeZone: "Asia/Kolkata" }];
    mockDb.accounts = [{ id: accountId, journalId, label: "Zerodha" }];
  });

  describe("Execution Ledger in R2", () => {
    it("saves and loads executions with ISO timestamp conversion and etag", async () => {
      const execs: Execution[] = [
        {
          id: "ex1",
          journalAccountId: accountId,
          brokerTradeId: "T1001",
          orderId: "O1001",
          symbol: "NSE:RELIANCE",
          exchange: "NSE",
          assetClass: "equity",
          side: "buy",
          quantity: 10,
          price: 2500,
          fee: 5,
          executedAt: new Date("2026-09-25T10:00:00Z"),
          source: "broker_sync",
        },
      ];

      const etag = await JournalService.saveExecutions(mockBucket as any, journalId, execs);
      expect(etag).toBeTruthy();

      const { executions, etag: loadedEtag } = await JournalService.loadExecutions(
        mockBucket as any,
        journalId,
      );
      expect(loadedEtag).toBe(etag);
      expect(executions).toHaveLength(1);
      expect(executions[0]?.brokerTradeId).toBe("T1001");
      expect(executions[0]?.executedAt).toBeInstanceOf(Date);
      expect(executions[0]?.executedAt.toISOString()).toBe("2026-09-25T10:00:00.000Z");
    });

    it("returns empty array gracefully when ledger file does not exist", async () => {
      const { executions, etag } = await JournalService.loadExecutions(
        mockBucket as any,
        "non-existent-journal",
      );
      expect(executions).toEqual([]);
      expect(etag).toBeUndefined();
    });
  });

  describe("In-Memory Deduplication", () => {
    it("skips identical brokerTradeIds in O(1) time without redundant R2 saves", async () => {
      const initialExecs: Execution[] = [
        {
          id: "ex1",
          journalAccountId: accountId,
          brokerTradeId: "TRADE_101",
          symbol: "NSE:TCS",
          side: "buy",
          quantity: 20,
          price: 3500,
          executedAt: new Date("2026-09-25T09:30:00Z"),
          source: "csv_import",
        },
      ];

      // Initial ingestion
      const result1 = await JournalService.ingestExecutions(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        accountId,
        initialExecs,
      );
      expect(result1.insertedCount).toBe(1);
      expect(result1.duplicateCount).toBe(0);

      // Re-ingest the exact same trade + one new trade
      const secondBatch: Execution[] = [
        {
          id: "ex1_dup",
          journalAccountId: accountId,
          brokerTradeId: "TRADE_101", // Duplicate!
          symbol: "NSE:TCS",
          side: "buy",
          quantity: 20,
          price: 3500,
          executedAt: new Date("2026-09-25T09:30:00Z"),
          source: "csv_import",
        },
        {
          id: "ex2",
          journalAccountId: accountId,
          brokerTradeId: "TRADE_102", // New!
          symbol: "NSE:TCS",
          side: "sell",
          quantity: 20,
          price: 3600,
          executedAt: new Date("2026-09-25T14:30:00Z"),
          source: "csv_import",
        },
      ];

      const result2 = await JournalService.ingestExecutions(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        accountId,
        secondBatch,
      );

      expect(result2.insertedCount).toBe(1);
      expect(result2.duplicateCount).toBe(1);
      expect(result2.totalReceived).toBe(2);

      // Verify R2 ledger has exactly 2 fills
      const { executions } = await JournalService.loadExecutions(mockBucket as any, journalId);
      expect(executions).toHaveLength(2);
      expect(executions.map((e) => e.brokerTradeId)).toEqual(["TRADE_101", "TRADE_102"]);
    });

    it("returns zero writes when 100% of incoming fills are duplicates", async () => {
      const putSpy = vi.spyOn(mockBucket, "put");

      const execs: Execution[] = [
        {
          id: "ex1",
          journalAccountId: accountId,
          brokerTradeId: "EXISTING_1",
          symbol: "NSE:INFY",
          side: "buy",
          quantity: 15,
          price: 1800,
          executedAt: new Date(),
          source: "broker_sync",
        },
      ];

      await JournalService.saveExecutions(mockBucket as any, journalId, execs);
      putSpy.mockClear();

      const dupResult = await JournalService.ingestExecutions(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        accountId,
        execs,
      );

      expect(dupResult.insertedCount).toBe(0);
      expect(dupResult.duplicateCount).toBe(1);
      // R2 put should not be called again!
      expect(putSpy).not.toHaveBeenCalled();
    });
  });

  describe("Smart Incremental D1 Trade Materialization", () => {
    it("performs 0 D1 writes when trades are unchanged", async () => {
      const execs: Execution[] = [
        {
          id: "ex1",
          journalAccountId: accountId,
          brokerTradeId: "T1",
          symbol: "NSE:SBIN",
          side: "buy",
          quantity: 100,
          price: 800,
          executedAt: new Date("2026-09-25T09:30:00Z"),
          source: "broker_sync",
        },
        {
          id: "ex2",
          journalAccountId: accountId,
          brokerTradeId: "T2",
          symbol: "NSE:SBIN",
          side: "sell",
          quantity: 100,
          price: 820,
          executedAt: new Date("2026-09-25T11:00:00Z"),
          source: "broker_sync",
        },
      ];

      // First run: inserts the closed trade
      await JournalService.materializeTrades(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        execs,
      );

      expect(mockDb.insertCalls.length).toBeGreaterThan(0);
      const insertedTrade = mockDb.insertCalls[0];
      mockDb.trades = [insertedTrade]; // Seed D1 as if persisted

      // Clear call trackers
      mockDb.insertCalls = [];
      mockDb.updateCalls = [];
      mockDb.deleteCalls = [];
      mockDb.batchCalls = [];

      // Second run: exact same executions
      await JournalService.materializeTrades(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        execs,
      );

      // ZERO D1 writes!
      expect(mockDb.insertCalls).toHaveLength(0);
      expect(mockDb.updateCalls).toHaveLength(0);
      expect(mockDb.deleteCalls).toHaveLength(0);
      expect(mockDb.batchCalls).toHaveLength(0);
    });

    it("only updates the modified open trade when new fill changes its quantity", async () => {
      const fill1: Execution = {
        id: "ex1",
        journalAccountId: accountId,
        brokerTradeId: "T1",
        symbol: "NSE:HDFC",
        side: "buy",
        quantity: 50,
        price: 1500,
        executedAt: new Date("2026-09-25T09:30:00Z"),
        source: "broker_sync",
      };

      // First run: creates open position
      await JournalService.materializeTrades(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        [fill1],
      );

      const firstTrade = mockDb.insertCalls[0];
      mockDb.trades = [firstTrade];

      mockDb.insertCalls = [];
      mockDb.updateCalls = [];
      mockDb.deleteCalls = [];

      // Add second fill to the open position
      const fill2: Execution = {
        id: "ex2",
        journalAccountId: accountId,
        brokerTradeId: "T2",
        symbol: "NSE:HDFC",
        side: "buy",
        quantity: 50,
        price: 1520,
        executedAt: new Date("2026-09-25T10:00:00Z"),
        source: "broker_sync",
      };

      await JournalService.materializeTrades(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        [fill1, fill2],
      );

      // Should perform 1 update and 0 inserts
      expect(mockDb.insertCalls).toHaveLength(0);
      expect(mockDb.updateCalls).toHaveLength(1);
      expect(mockDb.updateCalls[0]?.quantity).toBe(100);
      expect(mockDb.updateCalls[0]?.executionCount).toBe(2);
    });
  });

  describe("Executions Query & Clear Account", () => {
    it("filters executions by symbol and side in memory", async () => {
      const execs: Execution[] = [
        {
          id: "ex1",
          journalAccountId: accountId,
          brokerTradeId: "T1",
          symbol: "NSE:TATA",
          side: "buy",
          quantity: 10,
          price: 100,
          executedAt: new Date("2026-09-25T09:00:00Z"),
          source: "csv_import",
        },
        {
          id: "ex2",
          journalAccountId: accountId,
          brokerTradeId: "T2",
          symbol: "NSE:TATA",
          side: "sell",
          quantity: 10,
          price: 110,
          executedAt: new Date("2026-09-25T10:00:00Z"),
          source: "csv_import",
        },
        {
          id: "ex3",
          journalAccountId: accountId,
          brokerTradeId: "T3",
          symbol: "NSE:RELIANCE",
          side: "buy",
          quantity: 5,
          price: 2900,
          executedAt: new Date("2026-09-25T11:00:00Z"),
          source: "csv_import",
        },
      ];

      await JournalService.saveExecutions(mockBucket as any, journalId, execs);

      // Filter by symbol
      const tataOnly = await JournalService.getExecutions(mockBucket as any, journalId, {
        symbol: "TATA",
      });
      expect(tataOnly.total).toBe(2);
      expect(tataOnly.executions.every((e) => e.symbol === "NSE:TATA")).toBe(true);

      // Filter by side
      const buysOnly = await JournalService.getExecutions(mockBucket as any, journalId, {
        side: "buy",
      });
      expect(buysOnly.total).toBe(2);
      expect(buysOnly.executions.every((e) => e.side === "buy")).toBe(true);
    });

    it("clears account executions while keeping other accounts intact", async () => {
      const account2 = "account_2_other";
      const execs: Execution[] = [
        {
          id: "ex1",
          journalAccountId: accountId,
          brokerTradeId: "T1",
          symbol: "NSE:ABC",
          side: "buy",
          quantity: 10,
          price: 100,
          executedAt: new Date(),
          source: "csv_import",
        },
        {
          id: "ex2",
          journalAccountId: account2,
          brokerTradeId: "T2",
          symbol: "NSE:XYZ",
          side: "buy",
          quantity: 5,
          price: 200,
          executedAt: new Date(),
          source: "csv_import",
        },
      ];

      await JournalService.saveExecutions(mockBucket as any, journalId, execs);

      await JournalService.clearAccountExecutions(
        mockDb as any,
        { BUCKET: mockBucket as any } as any,
        journalId,
        accountId,
      );

      const { executions } = await JournalService.loadExecutions(mockBucket as any, journalId);
      expect(executions).toHaveLength(1);
      expect(executions[0]?.journalAccountId).toBe(account2);
    });
  });
});
