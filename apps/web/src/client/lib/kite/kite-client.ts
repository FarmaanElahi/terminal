/**
 * Kite Connect REST Client for the web application.
 * Dispatches requests through the Hono /api/kite/proxy and /api/kite/session routes.
 * Zero non-null assertions (!).
 */

import { updateAccount, type KiteAccount } from "./kite-accounts.js";

export interface KitePosition {
  tradingsymbol: string;
  exchange: string;
  instrument_token: number;
  product: string;
  quantity: number;
  overnight_quantity?: number;
  multiplier?: number;
  average_price: number;
  close_price: number;
  last_price: number;
  pnl: number;
  m2m: number;
  unrealised: number;
  realised: number;
  buy_quantity: number;
  buy_price?: number;
  buy_value?: number;
  sell_quantity: number;
  sell_price?: number;
  sell_value?: number;
  day_buy_quantity?: number;
  day_buy_price?: number;
  day_buy_value?: number;
  day_sell_quantity?: number;
  day_sell_price?: number;
  day_sell_value?: number;
}

export interface KiteHolding {
  tradingsymbol: string;
  exchange: string;
  instrument_token: number;
  isin?: string;
  quantity: number;
  t1_quantity?: number;
  realised_quantity?: number;
  authorised_quantity?: number;
  used_quantity?: number;
  average_price: number;
  last_price: number;
  close_price: number;
  pnl: number;
  day_change: number;
  day_change_percentage: number;
  product: string;
  collateral_quantity?: number;
  collateral_type?: string;
}

export interface KiteOrder {
  order_id: string;
  exchange: string;
  tradingsymbol: string;
  transaction_type: "BUY" | "SELL";
  order_type: string;
  quantity: number;
  disclosed_quantity?: number;
  price: number;
  trigger_price?: number;
  average_price: number;
  filled_quantity: number;
  pending_quantity?: number;
  cancelled_quantity?: number;
  status: string;
  status_message?: string;
  order_timestamp?: string;
  variety: string;
  product: string;
  validity?: string;
  tag?: string;
}

export interface KiteGtt {
  id: number;
  user_id: string;
  parent_trigger?: number | null;
  type: "single" | "two-leg";
  status: "active" | "triggered" | "disabled" | "expired" | "cancelled";
  condition: {
    exchange: string;
    tradingsymbol: string;
    instrument_token: number;
    last_price: number;
    trigger_values: number[];
  };
  orders: Array<{
    transaction_type: "BUY" | "SELL";
    quantity: number;
    order_type: "LIMIT";
    product: string;
    price: number;
  }>;
  created_at?: string;
  updated_at?: string;
}

export interface KiteMarginsData {
  equity?: {
    enabled: boolean;
    net: number;
    available?: {
      cash?: number;
      intraday_payin?: number;
      live_balance?: number;
    };
  };
  commodity?: {
    enabled: boolean;
    net: number;
  };
}

export interface KiteProfile {
  user_id: string;
  user_name: string;
  user_type: string;
  email: string;
  broker: string;
}

export interface KiteRestResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  tokenInvalid?: boolean;
}

export interface SessionResult {
  access_token: string;
  public_token?: string;
  user_id?: string;
  user_name?: string;
  login_time?: string;
}

class KiteClient {
  /**
   * Exchanges requestToken for access_token by invoking /api/kite/session.
   * Supports accountId for server-side encrypted vault updating.
   */
  async exchangeSessionToken(
    accountIdOrApiKey: string,
    requestTokenOrApiSecret: string,
    legacyRequestToken?: string,
  ): Promise<KiteRestResult<SessionResult>> {
    try {
      const isAccountId = !legacyRequestToken;
      const body = isAccountId
        ? { accountId: accountIdOrApiKey, requestToken: requestTokenOrApiSecret }
        : {
            apiKey: accountIdOrApiKey,
            apiSecret: requestTokenOrApiSecret,
            requestToken: legacyRequestToken,
          };

      const resp = await fetch("/api/kite/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await resp.json() as {
        ok: boolean;
        status?: number;
        data?: SessionResult;
        error?: string;
      };
      return {
        ok: resp.ok && json.ok,
        status: resp.status,
        data: json.data,
        error: json.error ?? (!resp.ok ? `HTTP ${resp.status}` : undefined),
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : "network error",
      };
    }
  }

  /**
   * Forward a REST call to Kite via /api/kite/proxy.
   * Uses accountId to securely leverage server-side encrypted credentials.
   */
  async callProxy<T>(
    account: KiteAccount,
    endpoint: string,
    options: {
      method?: string;
      body?: unknown;
      query?: Record<string, string | number>;
    } = {},
  ): Promise<KiteRestResult<T>> {
    if (!account || !account.id) {
      return {
        ok: false,
        status: 401,
        error: "Account ID is missing",
      };
    }

    if (account.expired) {
      return {
        ok: false,
        status: 401,
        tokenInvalid: true,
        error: "Account session expired. Please log in again.",
      };
    }

    try {
      const resp = await fetch("/api/kite/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: account.id,
          endpoint,
          method: options.method ?? "GET",
          apiKey: account.apiKey,
          accessToken: account.accessToken,
          body: options.body,
          query: options.query,
        }),
      });

      const json = await resp.json() as {
        ok: boolean;
        status?: number;
        data?: T;
        error?: string;
        tokenInvalid?: boolean;
      };

      if ((json.tokenInvalid || resp.status === 403) && !account.expired) {
        updateAccount(account.id, { expired: true });
      }

      return {
        ok: resp.ok && json.ok,
        status: resp.status,
        data: json.data,
        error: json.error ?? (!resp.ok ? `HTTP ${resp.status}` : undefined),
        tokenInvalid: json.tokenInvalid,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : "network error",
      };
    }
  }

  async getPositions(
    account: KiteAccount,
  ): Promise<KiteRestResult<{ net: KitePosition[]; day: KitePosition[] }>> {
    return this.callProxy<{ net: KitePosition[]; day: KitePosition[] }>(
      account,
      "/portfolio/positions",
    );
  }

  async getHoldings(account: KiteAccount): Promise<KiteRestResult<KiteHolding[]>> {
    return this.callProxy<KiteHolding[]>(account, "/portfolio/holdings");
  }

  async getOrders(account: KiteAccount): Promise<KiteRestResult<KiteOrder[]>> {
    return this.callProxy<KiteOrder[]>(account, "/orders");
  }

  async cancelOrder(
    account: KiteAccount,
    variety: string,
    orderId: string,
  ): Promise<KiteRestResult<unknown>> {
    return this.callProxy(account, `/orders/${encodeURIComponent(variety)}/${encodeURIComponent(orderId)}`, {
      method: "DELETE",
    });
  }

  async modifyOrder(
    account: KiteAccount,
    variety: string,
    orderId: string,
    fields: Record<string, unknown>,
  ): Promise<KiteRestResult<unknown>> {
    return this.callProxy(account, `/orders/${encodeURIComponent(variety)}/${encodeURIComponent(orderId)}`, {
      method: "PUT",
      body: fields,
    });
  }

  async getGtts(account: KiteAccount): Promise<KiteRestResult<KiteGtt[]>> {
    return this.callProxy<KiteGtt[]>(account, "/gtt/triggers");
  }

  async cancelGtt(
    account: KiteAccount,
    triggerId: number | string,
  ): Promise<KiteRestResult<unknown>> {
    return this.callProxy(account, `/gtt/triggers/${encodeURIComponent(String(triggerId))}`, {
      method: "DELETE",
    });
  }

  async placeOrder(
    account: KiteAccount,
    variety: string,
    params: Record<string, unknown>,
  ): Promise<KiteRestResult<{ order_id: string }>> {
    return this.callProxy<{ order_id: string }>(
      account,
      `/orders/${encodeURIComponent(variety)}`,
      { method: "POST", body: params },
    );
  }

  async getOrderHistory(
    account: KiteAccount,
    orderId: string,
  ): Promise<KiteRestResult<KiteOrder[]>> {
    return this.callProxy<KiteOrder[]>(
      account,
      `/orders/${encodeURIComponent(orderId)}`,
    );
  }

  async placeGtt(
    account: KiteAccount,
    params: Record<string, unknown>,
  ): Promise<KiteRestResult<{ trigger_id: number }>> {
    return this.callProxy<{ trigger_id: number }>(
      account,
      "/gtt/triggers",
      { method: "POST", body: params },
    );
  }

  async modifyGtt(
    account: KiteAccount,
    triggerId: number | string,
    params: Record<string, unknown>,
  ): Promise<KiteRestResult<{ trigger_id: number }>> {
    return this.callProxy<{ trigger_id: number }>(
      account,
      `/gtt/triggers/${encodeURIComponent(String(triggerId))}`,
      { method: "PUT", body: params },
    );
  }

  async calculateOrderMargins(
    account: KiteAccount,
    orders: unknown[],
  ): Promise<KiteRestResult<Array<{
    total?: number;
    margins?: { total?: number };
    required?: number;
    charges?: {
      brokerage?: number;
      transaction_tax?: number;
      exchange_turnover_charge?: number;
      sebi_turnover_charge?: number;
      stamp_duty?: number;
      gst?: {
        igst?: number;
        cgst?: number;
        sgst?: number;
        total?: number;
      };
      total?: number;
    };
  }>>> {
    return this.callProxy(account, "/margins/orders", {
      method: "POST",
      body: orders,
    });
  }

  async getQuoteLtp(
    account: KiteAccount,
    instrument: string,
  ): Promise<KiteRestResult<Record<string, { last_price: number; instrument_token?: number }>>> {
    return this.callProxy(account, "/quote/ltp", {
      method: "GET",
      query: { i: instrument },
    });
  }

  async getMargins(account: KiteAccount): Promise<KiteRestResult<KiteMarginsData>> {
    return this.callProxy<KiteMarginsData>(account, "/user/margins");
  }

  async getProfile(account: KiteAccount): Promise<KiteRestResult<KiteProfile>> {
    return this.callProxy<KiteProfile>(account, "/user/profile");
  }
}

export const kiteClient = new KiteClient();
