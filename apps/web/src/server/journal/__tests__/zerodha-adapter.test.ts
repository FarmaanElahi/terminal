import { describe, it, expect } from "vitest";
import { parseZerodhaTradebook, parseKiteApiTrades } from "../adapters/zerodha-adapter";

describe("Zerodha Console Tradebook Adapter", () => {
  const sampleCsv = `symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,103.000000,38.680000,203740876,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,1.000000,38.680000,203747648,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,1984.000000,38.680000,203782380,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,497.000000,38.680000,203742661,1100000033907590,2026-08-05T11:05:25
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,2593.000000,38.549999,203885750,1100000034442565,2026-08-05T11:10:04
FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,1301.000000,38.410000,205538071,1100000035810984,2026-08-05T12:19:38
FCL,INE045J01034,2026-08-06,NSE,EQ,EQ,sell,false,1000.000000,41.599998,204125227,1100000022996331,2026-08-06T11:25:32`;

  it("successfully parses real Zerodha tradebook CSV into standardized Execution records", () => {
    const result = parseZerodhaTradebook(sampleCsv);

    expect(result.errors).toHaveLength(0);
    expect(result.executions).toHaveLength(7);
    expect(result.totalRows).toBe(7);

    // Verify first fill
    const first = result.executions[0];
    expect(first?.symbol).toBe("NSE:FCL");
    expect(first?.exchange).toBe("NSE");
    expect(first?.side).toBe("buy");
    expect(first?.quantity).toBe(103);
    expect(first?.price).toBe(38.68);
    expect(first?.brokerTradeId).toBe("203740876");
    expect(first?.orderId).toBe("1100000033907590");
    expect(first?.assetClass).toBe("equity");
    // Verify Indian Standard Time parsing (11:05:25 IST = 05:35:25Z UTC)
    expect(first?.executedAt.toISOString()).toBe("2026-08-05T05:35:25.000Z");
    expect(
      first?.executedAt.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }),
    ).toBe("11:05:25");

    // Verify sell fill
    const sellFill = result.executions[6];
    expect(sellFill?.symbol).toBe("NSE:FCL");
    expect(sellFill?.side).toBe("sell");
    expect(sellFill?.quantity).toBe(1000);
    expect(sellFill?.price).toBe(41.599998);
    expect(sellFill?.brokerTradeId).toBe("204125227");
    expect(sellFill?.orderId).toBe("1100000022996331");
    // 11:25:32 IST = 05:55:32Z UTC
    expect(sellFill?.executedAt.toISOString()).toBe("2026-08-06T05:55:32.000Z");
  });

  it("handles whitespace and quotes in CSV gracefully", () => {
    const quotedCsv = ` "Symbol" , "Trade_Date" , "Exchange" , "Trade_Type" , "Quantity" , "Price" , "Trade_Id" , "Order_Id"
 "RELIANCE" , "2026-09-01" , "NSE" , "BUY" , "50" , "2950.50" , "TRD991" , "ORD110" `;

    const result = parseZerodhaTradebook(quotedCsv);
    expect(result.errors).toHaveLength(0);
    expect(result.executions).toHaveLength(1);
    expect(result.executions[0]?.symbol).toBe("NSE:RELIANCE");
    expect(result.executions[0]?.side).toBe("buy");
    expect(result.executions[0]?.quantity).toBe(50);
    expect(result.executions[0]?.price).toBe(2950.50);
  });

  it("reports descriptive errors for invalid quantities or missing required columns", () => {
    const invalidHeaderCsv = `foo,bar,baz\n1,2,3`;
    const res1 = parseZerodhaTradebook(invalidHeaderCsv);
    expect(res1.executions).toHaveLength(0);
    expect(res1.errors.length).toBeGreaterThan(0);
    expect(res1.errors[0]).toContain("Missing required columns");

    const badRowCsv = `symbol,trade_type,quantity,price,trade_id\nFCL,buy,invalid_qty,38.5,123`;
    const res2 = parseZerodhaTradebook(badRowCsv);
    expect(res2.executions).toHaveLength(0);
    expect(res2.errors[0]).toContain("Invalid quantity");
  });

  it("successfully parses live Kite Connect GET /trades API JSON array into canonical Execution records", () => {
    const apiTrades = [
      {
        trade_id: "159918",
        order_id: "151220000000000",
        exchange: "NSE",
        tradingsymbol: "SBIN",
        transaction_type: "BUY",
        product: "CNC",
        average_price: 250.0,
        price: 250.0,
        quantity: 10,
        fill_timestamp: "2026-09-25 10:15:23",
        exchange_timestamp: "2026-09-25 10:15:23",
      },
      {
        trade_id: 159919,
        order_id: 151220000000001,
        exchange: "NSE",
        tradingsymbol: "SBIN",
        transaction_type: "SELL",
        product: "CNC",
        average_price: 255.5,
        price: 255.5,
        quantity: 10,
        fill_timestamp: "2026-09-25 14:30:00",
        exchange_timestamp: "2026-09-25 14:30:00",
      },
    ];

    const executions = parseKiteApiTrades(apiTrades);
    expect(executions).toHaveLength(2);

    const buyExec = executions[0];
    expect(buyExec?.symbol).toBe("NSE:SBIN");
    expect(buyExec?.exchange).toBe("NSE");
    expect(buyExec?.side).toBe("buy");
    expect(buyExec?.quantity).toBe(10);
    expect(buyExec?.price).toBe(250.0);
    expect(buyExec?.brokerTradeId).toBe("159918");
    expect(buyExec?.orderId).toBe("151220000000000");
    expect(buyExec?.source).toBe("broker_sync");
    // 10:15:23 IST = 04:45:23 UTC
    expect(buyExec?.executedAt.toISOString()).toBe("2026-09-25T04:45:23.000Z");

    const sellExec = executions[1];
    expect(sellExec?.symbol).toBe("NSE:SBIN");
    expect(sellExec?.side).toBe("sell");
    expect(sellExec?.quantity).toBe(10);
    expect(sellExec?.price).toBe(255.5);
    expect(sellExec?.brokerTradeId).toBe("159919");
    expect(sellExec?.orderId).toBe("151220000000001");
    // 14:30:00 IST = 09:00:00 UTC
    expect(sellExec?.executedAt.toISOString()).toBe("2026-09-25T09:00:00.000Z");
  });
});
