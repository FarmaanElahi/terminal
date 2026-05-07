/**
 * Reusable data-fetch hooks for the three Kite widgets. Each hook:
 *   - issues a REST call via `bus.callKiteRest`
 *   - subscribes to `kite-order-update` to auto-refresh on relevant events
 *   - returns `{ data, loading, error, refresh }`
 *
 * The hooks are deliberately thin — heavier filtering / sorting belongs in
 * each widget body.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type { KiteOrder, KiteRestOp } from "../../../lib/protocol.js";

interface FetchState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

function useKiteFetch<T>(
  accountId: string | null,
  op: KiteRestOp,
  payload: unknown,
  refreshOnOrder: (order: KiteOrder) => boolean = () => true,
): FetchState<T> & { refresh: () => void } {
  const [state, setState] = useState<FetchState<T>>({
    data: null,
    loading: false,
    error: null,
  });
  const inflight = useRef(0);

  const refresh = useCallback(() => {
    if (accountId === null) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    const seq = ++inflight.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    getBusClient()
      .callKiteRest(accountId, op, payload)
      .then((data) => {
        if (seq !== inflight.current) return;
        setState({ data: data as T, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (seq !== inflight.current) return;
        setState({
          data: null,
          loading: false,
          error: err instanceof Error ? err.message : "request failed",
        });
      });
  }, [accountId, op, payload]);

  useEffect(refresh, [refresh]);

  // Auto-refresh on order updates the caller cares about.
  useEffect(() => {
    if (accountId === null) return;
    return getBusClient().subscribeKiteOrders(accountId, (_id, order) => {
      if (refreshOnOrder(order)) refresh();
    });
  }, [accountId, refresh, refreshOnOrder]);

  return { ...state, refresh };
}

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
  day_sell_quantity?: number;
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

export function usePositions(accountId: string | null): FetchState<{
  net: KitePosition[];
  day: KitePosition[];
}> & { refresh: () => void } {
  return useKiteFetch(accountId, "positions.get", {});
}

export function useHoldings(accountId: string | null): FetchState<KiteHolding[]> & {
  refresh: () => void;
} {
  return useKiteFetch(accountId, "holdings.get", {});
}

export function useOrders(accountId: string | null): FetchState<KiteOrder[]> & {
  refresh: () => void;
} {
  return useKiteFetch(accountId, "orders.list", {});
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
    result?: { order_result?: { order_id?: string; status?: string } } | null;
  }>;
  created_at?: string;
  updated_at?: string;
  expires_at?: string;
}

export function useGtts(
  accountId: string | null,
  pollMs = 30_000,
): FetchState<KiteGtt[]> & { refresh: () => void } {
  const out = useKiteFetch<KiteGtt[]>(accountId, "gtt.list", {});
  // GTT state is not on the WS — poll on an interval too.
  useEffect(() => {
    if (accountId === null) return;
    const id = window.setInterval(out.refresh, pollMs);
    return () => window.clearInterval(id);
  }, [accountId, pollMs, out.refresh]);
  return out;
}
