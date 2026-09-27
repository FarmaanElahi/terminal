import { describe, it, expect } from "vitest";
import { parseZerodhaTradebook } from "../adapters/zerodha-adapter";
import { aggregateExecutionsToLegs } from "../matching-engine/order-aggregator";
import { WavgMatchingEngine } from "../matching-engine/wavg-engine";
import { FifoMatchingEngine } from "../matching-engine/fifo-engine";
import type { Execution } from "../types";

describe("Trade Matching Engine & Order Aggregator", () => {
  const sampleCsv = `symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,103.000000,38.680000,203740876,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,1.000000,38.680000,203747648,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,1984.000000,38.680000,203782380,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,497.000000,38.680000,203742661,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,2593.000000,38.549999,203885750,1100000034442565,2026-08-05T11:10:04
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,1301.000000,38.410000,205538071,1100000035810984,2026-08-05T12:19:38
FCL,INE045J01034,2026-08-06,NSE,EQ,EQ,sell,false,1000.000000,41.599998,204125227,1100000022996331,2026-08-06T11:25:32`;

  it("consolidates 4 partial exchange fills sharing the same order_id into 1 clean trade leg", () => {
    const { executions } = parseZerodhaTradebook(sampleCsv);
    expect(executions).toHaveLength(7);

    // The first 4 fills all share order_id 1100000033907590
    const first4Fills = executions.slice(0, 4);
    const legs = aggregateExecutionsToLegs(first4Fills);

    expect(legs).toHaveLength(1);
    const orderLeg = legs[0];
    expect(orderLeg?.orderId).toBe("1100000033907590");
    expect(orderLeg?.quantity).toBe(103 + 1 + 1984 + 497); // 2585
    expect(orderLeg?.avgPrice).toBe(38.68);
    expect(orderLeg?.fillCount).toBe(4);
    expect(orderLeg?.brokerTradeIds).toEqual([
      "203740876",
      "203747648",
      "203782380",
      "203742661",
    ]);
  });

  it("matches FCL trades using WavgMatchingEngine with consolidated order legs", () => {
    const { executions } = parseZerodhaTradebook(sampleCsv);
    const engine = new WavgMatchingEngine();

    const trades = engine.match(executions);
    expect(trades).toHaveLength(1);

    const trade = trades[0];
    expect(trade?.symbol).toBe("NSE:FCL");
    expect(trade?.direction).toBe("long");
    expect(trade?.status).toBe("open");

    // Total bought: 2585 + 2593 + 1301 = 6479
    expect(trade?.quantity).toBe(6479);
    // Open quantity remaining after selling 1000 shares: 5479
    expect(trade?.openQuantity).toBe(5479);

    // The legs must be consolidated by order ID:
    // Order 1 (4 fills) + Order 2 (1 fill) + Order 3 (1 fill) + Order 4 (1 sell fill) = 4 order legs!
    expect(trade?.legs).toHaveLength(4);
    expect(trade?.executionCount).toBe(7); // Total raw exchange fills preserved

    // Check legs order IDs
    expect(trade?.legs[0]?.orderId).toBe("1100000033907590");
    expect(trade?.legs[0]?.fillCount).toBe(4);
    expect(trade?.legs[1]?.orderId).toBe("1100000034442565");
    expect(trade?.legs[1]?.fillCount).toBe(1);
    expect(trade?.legs[2]?.orderId).toBe("1100000035810984");
    expect(trade?.legs[2]?.fillCount).toBe(1);
    expect(trade?.legs[3]?.orderId).toBe("1100000022996331");
    expect(trade?.legs[3]?.fillCount).toBe(1);

    // Partial closed Net P&L: 1000 shares * (41.599998 - avgEntryPrice)
    expect(trade?.grossPnl).toBeGreaterThan(0);
  });

  it("transitions trade to closed_win when position reaches flat", () => {
    const { executions } = parseZerodhaTradebook(sampleCsv);
    // Add closing sell execution for the remaining 5,479 shares
    const finalSell: Execution = {
      brokerTradeId: "FINAL_SELL_999",
      orderId: "1100000099999999",
      symbol: "NSE:FCL",
      exchange: "NSE",
      assetClass: "equity",
      side: "sell",
      quantity: 5479,
      price: 42.0,
      fee: 15.5,
      executedAt: new Date("2026-08-07T14:30:00Z"),
      source: "csv_import",
    };

    const allExecutions = [...executions, finalSell];
    const engine = new WavgMatchingEngine();
    const trades = engine.match(allExecutions);

    expect(trades).toHaveLength(1);
    const closedTrade = trades[0];
    expect(closedTrade?.status).toBe("closed_win");
    expect(closedTrade?.openQuantity).toBe(0);
    expect(closedTrade?.closedAt).toBeDefined();
    expect(closedTrade?.netPnl).toBeGreaterThan(0);
    expect(closedTrade?.legs).toHaveLength(5);
  });

  it("matches lots correctly with FIFO matching engine", () => {
    const { executions } = parseZerodhaTradebook(sampleCsv);
    const engine = new FifoMatchingEngine();

    const trades = engine.match(executions);
    expect(trades).toHaveLength(1);
    const fifoTrade = trades[0];
    expect(fifoTrade?.symbol).toBe("NSE:FCL");
    expect(fifoTrade?.direction).toBe("long");
    expect(fifoTrade?.quantity).toBe(6479);
    expect(fifoTrade?.openQuantity).toBe(5479);
    // First 1000 shares matched against the oldest lot (Order 1 @ 38.68)
    const expectedGrossPnl = 1000 * (41.599998 - 38.68);
    expect(Math.abs((fifoTrade?.grossPnl ?? 0) - expectedGrossPnl)).toBeLessThan(0.01);
  });

  it("correctly calculates Net P&L for multi-scale-in/scale-out flat trade cycle matching exact cashflow", () => {
    const multiScaleExecutions: Execution[] = [
      { brokerTradeId: "1", orderId: "ord1", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 2585, price: 38.68, fee: 0, executedAt: new Date("2026-08-05T11:05:00Z"), source: "csv_import" },
      { brokerTradeId: "2", orderId: "ord2", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 2593, price: 38.549999, fee: 0, executedAt: new Date("2026-08-05T11:10:00Z"), source: "csv_import" },
      { brokerTradeId: "3", orderId: "ord3", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 1301, price: 38.41, fee: 0, executedAt: new Date("2026-08-05T12:19:00Z"), source: "csv_import" },
      { brokerTradeId: "4", orderId: "ord4", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 4500, price: 41.599744, fee: 0, executedAt: new Date("2026-08-06T11:25:00Z"), source: "csv_import" },
      { brokerTradeId: "5", orderId: "ord5", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 5000, price: 42.15, fee: 0, executedAt: new Date("2026-08-06T12:40:00Z"), source: "csv_import" },
      { brokerTradeId: "6", orderId: "ord6", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 3000, price: 42.00, fee: 0, executedAt: new Date("2026-08-06T13:23:00Z"), source: "csv_import" },
      { brokerTradeId: "7", orderId: "ord7", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 3000, price: 42.39493, fee: 0, executedAt: new Date("2026-08-06T13:46:00Z"), source: "csv_import" },
      { brokerTradeId: "8", orderId: "ord8", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 1000, price: 42.66, fee: 0, executedAt: new Date("2026-08-07T09:43:00Z"), source: "csv_import" },
      { brokerTradeId: "9", orderId: "ord9", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 1000, price: 42.55, fee: 0, executedAt: new Date("2026-08-07T09:50:00Z"), source: "csv_import" },
      { brokerTradeId: "10", orderId: "ord10", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 2500, price: 42.901088, fee: 0, executedAt: new Date("2026-08-07T11:07:00Z"), source: "csv_import" },
      { brokerTradeId: "11", orderId: "ord11", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 5189, price: 48.169998, fee: 0, executedAt: new Date("2026-09-01T14:12:00Z"), source: "csv_import" },
      { brokerTradeId: "12", orderId: "ord12", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 2032, price: 49.20, fee: 0, executedAt: new Date("2026-09-02T14:12:00Z"), source: "csv_import" },
      { brokerTradeId: "13", orderId: "ord13", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 1016, price: 49.20, fee: 0, executedAt: new Date("2026-09-02T14:30:00Z"), source: "csv_import" },
      { brokerTradeId: "14", orderId: "ord14", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 943, price: 53.00, fee: 0, executedAt: new Date("2026-09-15T10:10:00Z"), source: "csv_import" },
      { brokerTradeId: "15", orderId: "ord15", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 943, price: 55.539999, fee: 0, executedAt: new Date("2026-09-15T10:37:00Z"), source: "csv_import" },
      { brokerTradeId: "16", orderId: "ord16", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 3, price: 54.56, fee: 0, executedAt: new Date("2026-09-15T11:08:00Z"), source: "csv_import" },
      { brokerTradeId: "17", orderId: "ord17", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 3, price: 54.56, fee: 0, executedAt: new Date("2026-09-15T11:08:01Z"), source: "csv_import" },
      { brokerTradeId: "18", orderId: "ord18", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 916, price: 54.56, fee: 0, executedAt: new Date("2026-09-15T11:09:00Z"), source: "csv_import" },
      { brokerTradeId: "19", orderId: "ord19", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 365, price: 54.66, fee: 0, executedAt: new Date("2026-09-15T11:15:00Z"), source: "csv_import" },
      { brokerTradeId: "20", orderId: "ord20", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 182, price: 54.74, fee: 0, executedAt: new Date("2026-09-15T11:16:00Z"), source: "csv_import" },
      { brokerTradeId: "21", orderId: "ord21", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 922, price: 54.50, fee: 0, executedAt: new Date("2026-09-15T11:19:00Z"), source: "csv_import" },
      { brokerTradeId: "22", orderId: "ord22", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 3, price: 54.52, fee: 0, executedAt: new Date("2026-09-15T11:19:01Z"), source: "csv_import" },
      { brokerTradeId: "23", orderId: "ord23", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 544, price: 54.52, fee: 0, executedAt: new Date("2026-09-15T11:19:02Z"), source: "csv_import" },
      { brokerTradeId: "24", orderId: "ord24", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 924, price: 54.44, fee: 0, executedAt: new Date("2026-09-15T11:28:00Z"), source: "csv_import" },
      { brokerTradeId: "25", orderId: "ord25", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 371, price: 54.28, fee: 0, executedAt: new Date("2026-09-15T11:38:00Z"), source: "csv_import" },
      { brokerTradeId: "26", orderId: "ord26", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 1295, price: 54.07, fee: 0, executedAt: new Date("2026-09-15T11:43:00Z"), source: "csv_import" },
      { brokerTradeId: "27", orderId: "ord27", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 918, price: 54.42, fee: 0, executedAt: new Date("2026-09-15T12:04:00Z"), source: "csv_import" },
      { brokerTradeId: "28", orderId: "ord28", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 918, price: 54.00, fee: 0, executedAt: new Date("2026-09-15T13:02:00Z"), source: "csv_import" },
      { brokerTradeId: "29", orderId: "ord29", symbol: "NSE:FCL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 4620, price: 52.259998, fee: 0, executedAt: new Date("2026-09-16T09:24:00Z"), source: "csv_import" },
    ];

    const totalBuyCost = multiScaleExecutions
      .filter((e) => e.side === "buy")
      .reduce((sum, e) => sum + e.quantity * e.price, 0);
    const totalSellProceeds = multiScaleExecutions
      .filter((e) => e.side === "sell")
      .reduce((sum, e) => sum + e.quantity * e.price, 0);

    const expectedExactPnl = totalSellProceeds - totalBuyCost; // ~60699.50

    // 1. Continuous flat-to-flat matching (intradayNetting: false)
    const wavgEngine = new WavgMatchingEngine();
    const wavgContinuousTrades = wavgEngine.match(multiScaleExecutions, { intradayNetting: false });
    expect(wavgContinuousTrades).toHaveLength(1);
    const wavgTrade = wavgContinuousTrades[0];

    expect(wavgTrade?.status).toBe("closed_win");
    expect(wavgTrade?.quantity).toBe(24293);
    expect(wavgTrade?.openQuantity).toBe(0);
    expect(Math.abs((wavgTrade?.avgEntryPrice ?? 0) - 44.80)).toBeLessThan(0.02);
    expect(Math.abs((wavgTrade?.avgExitPrice ?? 0) - 47.30)).toBeLessThan(0.02);
    expect(Math.abs((wavgTrade?.grossPnl ?? 0) - expectedExactPnl)).toBeLessThan(0.01);
    expect(Math.abs((wavgTrade?.netPnl ?? 0) - expectedExactPnl)).toBeLessThan(0.01);
    expect(Math.abs((wavgTrade?.returnPct ?? 0) - 5.58)).toBeLessThan(0.02);
    expect(wavgTrade?.legs).toHaveLength(29);

    // 2. Zerodha-compliant matching with same-day intraday netting
    const wavgIntradayTrades = wavgEngine.match(multiScaleExecutions, { intradayNetting: true });
    const totalWavgIntradayPnl = wavgIntradayTrades.reduce((sum, t) => sum + t.grossPnl, 0);
    expect(Math.abs(totalWavgIntradayPnl - expectedExactPnl)).toBeLessThan(0.01);

    // 3. FIFO Engine continuous matching
    const fifoEngine = new FifoMatchingEngine();
    const fifoContinuous = fifoEngine.match(multiScaleExecutions, { intradayNetting: false });
    expect(fifoContinuous).toHaveLength(1);
    const fifoTrade = fifoContinuous[0];
    expect(fifoTrade?.status).toBe("closed_win");
    expect(fifoTrade?.openQuantity).toBe(0);
    expect(Math.abs((fifoTrade?.grossPnl ?? 0) - expectedExactPnl)).toBeLessThan(0.01);
    expect(Math.abs((fifoTrade?.netPnl ?? 0) - expectedExactPnl)).toBeLessThan(0.01);

    // 4. FIFO Engine with intraday netting
    const fifoIntraday = fifoEngine.match(multiScaleExecutions, { intradayNetting: true });
    const totalFifoIntradayPnl = fifoIntraday.reduce((sum, t) => sum + t.grossPnl, 0);
    expect(Math.abs(totalFifoIntradayPnl - expectedExactPnl)).toBeLessThan(0.01);
  });

  it("matches KALYANKJIL with pure chronological matching as separate trade at loss (-₹2,966.50) and fresh buy at 572.80", () => {
    const kalyanExecutions: Execution[] = [
      { brokerTradeId: "1", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 171, price: 581.85, executedAt: new Date("2026-09-18T14:35:32Z"), source: "csv_import" },
      { brokerTradeId: "2", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 171, price: 583.00, executedAt: new Date("2026-09-21T14:43:04Z"), source: "csv_import" },
      { brokerTradeId: "3", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 170, price: 585.50, executedAt: new Date("2026-09-23T12:47:43Z"), source: "csv_import" },
      { brokerTradeId: "4", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 170, price: 568.05, executedAt: new Date("2026-09-25T07:16:36Z"), source: "csv_import" },
      { brokerTradeId: "5", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 170, price: 572.80, executedAt: new Date("2026-09-25T09:40:53Z"), source: "csv_import" },
    ];

    const engine = new WavgMatchingEngine();
    // Default is pure chronological matching (intradayNetting: false)
    const trades = engine.match(kalyanExecutions);

    const closedTrades = trades.filter((t) => t.status !== "open");
    const openTrades = trades.filter((t) => t.status === "open");

    expect(closedTrades).toHaveLength(2);
    expect(openTrades).toHaveLength(1);

    // Trade 1: +196.65 (Win)
    // Trade 2: -2966.50 (Loss)
    // Open Trade 3: 170 shares @ 572.80
    const trade1 = closedTrades.find((t) => Math.abs(t.netPnl - 196.65) < 0.01);
    const trade2 = closedTrades.find((t) => Math.abs(t.netPnl - (-2966.50)) < 0.01);
    expect(trade1).toBeDefined();
    expect(trade2).toBeDefined();

    const openTrade = openTrades[0];
    expect(openTrade?.quantity).toBe(170);
    expect(openTrade?.openQuantity).toBe(170);
    expect(Math.abs((openTrade?.avgEntryPrice ?? 0) - 572.80)).toBeLessThan(0.01);
  });

  it("matches KALYANKJIL execution history with Zerodha intraday netting (-₹610.85 realized, 170 @ 585.50 open)", () => {
    const kalyanExecutions: Execution[] = [
      { brokerTradeId: "1", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 171, price: 581.85, executedAt: new Date("2026-09-18T14:35:32Z"), source: "csv_import" },
      { brokerTradeId: "2", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 171, price: 583.00, executedAt: new Date("2026-09-21T14:43:04Z"), source: "csv_import" },
      { brokerTradeId: "3", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 170, price: 585.50, executedAt: new Date("2026-09-23T12:47:43Z"), source: "csv_import" },
      { brokerTradeId: "4", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "sell", quantity: 170, price: 568.05, executedAt: new Date("2026-09-25T07:16:36Z"), source: "csv_import" },
      { brokerTradeId: "5", symbol: "NSE:KALYANKJIL", exchange: "NSE", assetClass: "equity", side: "buy", quantity: 170, price: 572.80, executedAt: new Date("2026-09-25T09:40:53Z"), source: "csv_import" },
    ];

    const engine = new WavgMatchingEngine();
    const trades = engine.match(kalyanExecutions, { timeZone: "Asia/Kolkata", intradayNetting: true });

    const closedTrades = trades.filter((t) => t.status !== "open");
    const openTrades = trades.filter((t) => t.status === "open");

    expect(closedTrades).toHaveLength(2);
    expect(openTrades).toHaveLength(1);

    const totalRealisedPnl = closedTrades.reduce((sum, t) => sum + t.netPnl, 0);
    expect(Math.abs(totalRealisedPnl - (-610.85))).toBeLessThan(0.01);

    const openTrade = openTrades[0];
    expect(openTrade?.quantity).toBe(170);
    expect(openTrade?.openQuantity).toBe(170);
    expect(Math.abs((openTrade?.avgEntryPrice ?? 0) - 585.50)).toBeLessThan(0.01);
  });

  it("reconciles full 19-symbol Zerodha tradebook in both trader chronological mode (₹1,28,542.15) and Zerodha tax mode (₹1,30,701.14)", async () => {
    const fs = await import("fs");
    const { execSync } = await import("child_process");
    const path = await import("path");
    const dbPath = path.resolve(process.cwd(), ".wrangler/state/v3/d1/miniflare-D1DatabaseObject/3a50f43e88bbf4412d171b005bfa7327b2567e16a79f7c83c5dd948e5b6deb34.sqlite");

    if (!fs.existsSync(dbPath)) return;

    const jsonStr = execSync(`sqlite3 "${dbPath}" "SELECT brokerTradeId, orderId, symbol, exchange, side, quantity, price, fee, executedAt FROM journal_executions ORDER BY executedAt ASC;" --json`).toString();
    const rows = JSON.parse(jsonStr);
    expect(rows.length).toBe(310);

    const executions: Execution[] = rows.map((r: any) => ({
      brokerTradeId: r.brokerTradeId,
      orderId: r.orderId || undefined,
      symbol: r.symbol,
      exchange: r.exchange || "NSE",
      assetClass: "equity",
      side: r.side,
      quantity: r.quantity,
      price: r.price,
      fee: r.fee || 0,
      executedAt: new Date(r.executedAt * 1000),
      source: "csv_import",
    }));

    const engine = new WavgMatchingEngine();

    // 1. Trader Chronological Mode (Default): Net P&L = +₹1,28,542.15
    const traderTrades = engine.match(executions, { intradayNetting: false });
    const traderClosed = traderTrades.filter((t) => t.status !== "open");
    const traderTotalPnl = traderClosed.reduce((sum, t) => sum + t.netPnl, 0);
    expect(Math.abs(traderTotalPnl - 128542.15)).toBeLessThan(0.02);

    // 2. Zerodha Tax Mode (Intraday Netting): Net P&L = +₹1,30,701.14
    const zerodhaTrades = engine.match(executions, { timeZone: "Asia/Kolkata", intradayNetting: true });
    const zerodhaClosed = zerodhaTrades.filter((t) => t.status !== "open");
    const zerodhaTotalPnl = zerodhaClosed.reduce((sum, t) => sum + t.netPnl, 0);
    expect(Math.abs(zerodhaTotalPnl - 130701.14)).toBeLessThan(0.02);
  });
});
