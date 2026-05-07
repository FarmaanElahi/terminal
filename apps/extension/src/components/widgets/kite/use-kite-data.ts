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
  /** Epoch ms of the last successful fetch — `null` until first response. */
  lastFetchedAt: number | null;
}

interface UseKiteFetchOptions {
  refreshOnOrder?: (order: KiteOrder) => boolean;
  /**
   * Poll interval in ms. When > 0, the hook re-fires the request on a
   * timer in addition to the on-mount + order-update triggers. Set to
   * 0 / undefined to disable polling.
   */
  pollMs?: number;
}

function useKiteFetch<T>(
  accountId: string | null,
  op: KiteRestOp,
  payload: unknown,
  options: UseKiteFetchOptions = {},
): FetchState<T> & { refresh: () => void } {
  const [state, setState] = useState<FetchState<T>>({
    data: null,
    loading: false,
    error: null,
    lastFetchedAt: null,
  });
  const inflight = useRef(0);

  // Key the dep on a stringified payload — most callers pass an inline `{}`
  // which is a fresh reference every render. JSON.stringify returns a stable
  // string, so React's dep-array equality holds across renders and we don't
  // re-create `refresh` on every commit (which would fire `useEffect(refresh,
  // [refresh])` forever and flood both REST and the WS hub).
  const payloadKey = JSON.stringify(payload ?? null);

  const refresh = useCallback(() => {
    if (accountId === null) {
      setState({ data: null, loading: false, error: null, lastFetchedAt: null });
      return;
    }
    const seq = ++inflight.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    const parsed: unknown = payloadKey === "null" ? null : JSON.parse(payloadKey);
    getBusClient()
      .callKiteRest(accountId, op, parsed)
      .then((data) => {
        if (seq !== inflight.current) return;
        setState({
          data: data as T,
          loading: false,
          error: null,
          lastFetchedAt: Date.now(),
        });
      })
      .catch((err: unknown) => {
        if (seq !== inflight.current) return;
        setState((prev) => ({
          data: prev.data,
          loading: false,
          error: err instanceof Error ? err.message : "request failed",
          lastFetchedAt: prev.lastFetchedAt,
        }));
      });
  }, [accountId, op, payloadKey]);

  useEffect(refresh, [refresh]);

  // Auto-refresh on order updates the caller cares about. The filter ref
  // dodges the "new function each render" trap — callers can pass an inline
  // arrow without re-installing the subscription on every commit.
  const filterRef = useRef(options.refreshOnOrder);
  filterRef.current = options.refreshOnOrder;
  useEffect(() => {
    if (accountId === null) return;
    return getBusClient().subscribeKiteOrders(accountId, (_id, order) => {
      const f = filterRef.current;
      if (f === undefined || f(order)) refresh();
    });
  }, [accountId, refresh]);

  // Optional interval poll — used by widgets where the user has chosen a
  // refresh cadence in widget settings. `0` / `undefined` disables it.
  const pollMs = options.pollMs ?? 0;
  useEffect(() => {
    if (accountId === null) return;
    if (pollMs <= 0) return;
    const id = window.setInterval(refresh, pollMs);
    return () => window.clearInterval(id);
  }, [accountId, refresh, pollMs]);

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

export function usePositions(
  accountId: string | null,
  pollMs = 0,
): FetchState<{ net: KitePosition[]; day: KitePosition[] }> & {
  refresh: () => void;
} {
  return useKiteFetch(accountId, "positions.get", {}, { pollMs });
}

export function useHoldings(
  accountId: string | null,
  pollMs = 0,
): FetchState<KiteHolding[]> & { refresh: () => void } {
  return useKiteFetch(accountId, "holdings.get", {}, { pollMs });
}

export function useOrders(
  accountId: string | null,
): FetchState<KiteOrder[]> & { refresh: () => void } {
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
  // GTT state isn't pushed via order_update postbacks — depend on the
  // hook's interval poll to refresh.
  return useKiteFetch<KiteGtt[]>(accountId, "gtt.list", {}, { pollMs });
}
