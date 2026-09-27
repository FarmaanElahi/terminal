import { describe, it, expect } from "vitest";
import { fetchKiteDailyTrades, KiteAuthError } from "../zerodha-sync";
import { parseKiteApiTrades } from "../adapters/zerodha-adapter";

describe("Zerodha EOD Trade Sync Provider", () => {
  it("fetches daily trades successfully from Kite Connect REST API with proper authorization headers", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers as Record<string, string>) || {};

      return new Response(
        JSON.stringify({
          status: "success",
          data: [
            {
              trade_id: "2001",
              order_id: "10001",
              exchange: "NSE",
              tradingsymbol: "RELIANCE",
              transaction_type: "BUY",
              quantity: 50,
              price: 2950.5,
              average_price: 2950.5,
              fill_timestamp: "2026-09-25 11:30:00",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const trades = await fetchKiteDailyTrades("mock_api_key", "mock_access_token", mockFetch);

    expect(capturedUrl).toBe("https://api.kite.trade/trades");
    expect(capturedHeaders["Authorization"]).toBe("token mock_api_key:mock_access_token");
    expect(capturedHeaders["X-Kite-Version"]).toBe("3");
    expect(trades).toHaveLength(1);
    expect(trades[0]?.tradingsymbol).toBe("RELIANCE");

    // Verify mapping to canonical Execution
    const executions = parseKiteApiTrades(trades);
    expect(executions).toHaveLength(1);
    expect(executions[0]?.symbol).toBe("NSE:RELIANCE");
    expect(executions[0]?.side).toBe("buy");
    expect(executions[0]?.quantity).toBe(50);
    expect(executions[0]?.price).toBe(2950.5);
    expect(executions[0]?.source).toBe("broker_sync");
    expect(executions[0]?.executedAt.toISOString()).toBe("2026-09-25T06:00:00.000Z"); // 11:30 IST
  });

  it("throws KiteAuthError when response is 403 or TokenException", async () => {
    const mockExpiredFetch: typeof fetch = async () => {
      return new Response(
        JSON.stringify({
          status: "error",
          error_type: "TokenException",
          message: "Token is invalid or has expired.",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    };

    await expect(
      fetchKiteDailyTrades("api_key", "expired_token", mockExpiredFetch),
    ).rejects.toThrow(KiteAuthError);
  });

  it("returns empty array gracefully when no trades occurred today", async () => {
    const mockEmptyFetch: typeof fetch = async () => {
      return new Response(
        JSON.stringify({
          status: "success",
          data: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const trades = await fetchKiteDailyTrades("api_key", "token", mockEmptyFetch);
    expect(trades).toHaveLength(0);
    expect(parseKiteApiTrades(trades)).toHaveLength(0);
  });
});
