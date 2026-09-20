/**
 * Reusable data-fetch hooks for Kite Positions, Holdings, Orders, and GTTs in web app.
 * Optimized with stable callback references, tab visibility awareness, and request throttling.
 * Zero non-null assertions (!).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  kiteClient,
  type KiteGtt,
  type KiteHolding,
  type KiteOrder,
  type KitePosition,
} from "../../../lib/kite/kite-client.js";
import { useKiteStore } from "../../../stores/kite-store.js";

export interface FetchState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  lastFetchedAt: number | null;
}

export function usePositions(
  accountId: string | null,
  pollMs = 0,
): FetchState<{ net: KitePosition[]; day: KitePosition[] }> & { refresh: () => void } {
  const [state, setState] = useState<FetchState<{ net: KitePosition[]; day: KitePosition[] }>>({
    data: null,
    loading: false,
    error: null,
    lastFetchedAt: null,
  });

  const account = useKiteStore((s) =>
    accountId ? (s.accounts.find((a) => a.id === accountId) ?? null) : null,
  );

  const apiKey = account?.apiKey ?? "";
  const accessToken = account?.accessToken ?? "";
  const isExpired = account?.expired ?? false;

  const inflight = useRef(0);

  const refresh = useCallback(() => {
    const acc = accountId
      ? useKiteStore.getState().accounts.find((a) => a.id === accountId)
      : null;

    if (!acc || !acc.accessToken || acc.expired) {
      setState({ data: null, loading: false, error: null, lastFetchedAt: null });
      return;
    }

    const seq = ++inflight.current;
    setState((s) => ({ ...s, loading: true, error: null }));

    kiteClient
      .getPositions(acc)
      .then((res) => {
        if (seq !== inflight.current) return;
        if (res.ok && res.data) {
          setState({
            data: res.data,
            loading: false,
            error: null,
            lastFetchedAt: Date.now(),
          });
        } else {
          setState((prev) => ({
            data: prev.data,
            loading: false,
            error: res.error ?? "Failed to fetch positions",
            lastFetchedAt: prev.lastFetchedAt,
          }));
        }
      })
      .catch((err) => {
        if (seq !== inflight.current) return;
        setState((prev) => ({
          data: prev.data,
          loading: false,
          error: err instanceof Error ? err.message : "Request failed",
          lastFetchedAt: prev.lastFetchedAt,
        }));
      });
  }, [accountId, apiKey, accessToken, isExpired]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!accountId || pollMs <= 0 || !accessToken || isExpired) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      refresh();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [accountId, refresh, pollMs, accessToken, isExpired]);

  return { ...state, refresh };
}

export function useHoldings(
  accountId: string | null,
  pollMs = 0,
): FetchState<KiteHolding[]> & { refresh: () => void } {
  const [state, setState] = useState<FetchState<KiteHolding[]>>({
    data: null,
    loading: false,
    error: null,
    lastFetchedAt: null,
  });

  const account = useKiteStore((s) =>
    accountId ? (s.accounts.find((a) => a.id === accountId) ?? null) : null,
  );

  const apiKey = account?.apiKey ?? "";
  const accessToken = account?.accessToken ?? "";
  const isExpired = account?.expired ?? false;

  const inflight = useRef(0);

  const refresh = useCallback(() => {
    const acc = accountId
      ? useKiteStore.getState().accounts.find((a) => a.id === accountId)
      : null;

    if (!acc || !acc.accessToken || acc.expired) {
      setState({ data: null, loading: false, error: null, lastFetchedAt: null });
      return;
    }

    const seq = ++inflight.current;
    setState((s) => ({ ...s, loading: true, error: null }));

    kiteClient
      .getHoldings(acc)
      .then((res) => {
        if (seq !== inflight.current) return;
        if (res.ok && res.data) {
          setState({
            data: res.data,
            loading: false,
            error: null,
            lastFetchedAt: Date.now(),
          });
        } else {
          setState((prev) => ({
            data: prev.data,
            loading: false,
            error: res.error ?? "Failed to fetch holdings",
            lastFetchedAt: prev.lastFetchedAt,
          }));
        }
      })
      .catch((err) => {
        if (seq !== inflight.current) return;
        setState((prev) => ({
          data: prev.data,
          loading: false,
          error: err instanceof Error ? err.message : "Request failed",
          lastFetchedAt: prev.lastFetchedAt,
        }));
      });
  }, [accountId, apiKey, accessToken, isExpired]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!accountId || pollMs <= 0 || !accessToken || isExpired) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      refresh();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [accountId, refresh, pollMs, accessToken, isExpired]);

  return { ...state, refresh };
}

export function useOrders(
  accountId: string | null,
  pollMs = 0,
): FetchState<KiteOrder[]> & { refresh: () => void } {
  const [state, setState] = useState<FetchState<KiteOrder[]>>({
    data: null,
    loading: false,
    error: null,
    lastFetchedAt: null,
  });

  const account = useKiteStore((s) =>
    accountId ? (s.accounts.find((a) => a.id === accountId) ?? null) : null,
  );

  const apiKey = account?.apiKey ?? "";
  const accessToken = account?.accessToken ?? "";
  const isExpired = account?.expired ?? false;

  const inflight = useRef(0);

  const refresh = useCallback(() => {
    const acc = accountId
      ? useKiteStore.getState().accounts.find((a) => a.id === accountId)
      : null;

    if (!acc || !acc.accessToken || acc.expired) {
      setState({ data: null, loading: false, error: null, lastFetchedAt: null });
      return;
    }

    const seq = ++inflight.current;
    setState((s) => ({ ...s, loading: true, error: null }));

    kiteClient
      .getOrders(acc)
      .then((res) => {
        if (seq !== inflight.current) return;
        if (res.ok && res.data) {
          setState({
            data: res.data,
            loading: false,
            error: null,
            lastFetchedAt: Date.now(),
          });
        } else {
          setState((prev) => ({
            data: prev.data,
            loading: false,
            error: res.error ?? "Failed to fetch orders",
            lastFetchedAt: prev.lastFetchedAt,
          }));
        }
      })
      .catch((err) => {
        if (seq !== inflight.current) return;
        setState((prev) => ({
          data: prev.data,
          loading: false,
          error: err instanceof Error ? err.message : "Request failed",
          lastFetchedAt: prev.lastFetchedAt,
        }));
      });
  }, [accountId, apiKey, accessToken, isExpired]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!accountId || pollMs <= 0 || !accessToken || isExpired) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      refresh();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [accountId, refresh, pollMs, accessToken, isExpired]);

  return { ...state, refresh };
}

export function useGtts(
  accountId: string | null,
  pollMs = 0,
): FetchState<KiteGtt[]> & { refresh: () => void } {
  const [state, setState] = useState<FetchState<KiteGtt[]>>({
    data: null,
    loading: false,
    error: null,
    lastFetchedAt: null,
  });

  const account = useKiteStore((s) =>
    accountId ? (s.accounts.find((a) => a.id === accountId) ?? null) : null,
  );

  const apiKey = account?.apiKey ?? "";
  const accessToken = account?.accessToken ?? "";
  const isExpired = account?.expired ?? false;

  const inflight = useRef(0);

  const refresh = useCallback(() => {
    const acc = accountId
      ? useKiteStore.getState().accounts.find((a) => a.id === accountId)
      : null;

    if (!acc || !acc.accessToken || acc.expired) {
      setState({ data: null, loading: false, error: null, lastFetchedAt: null });
      return;
    }

    const seq = ++inflight.current;
    setState((s) => ({ ...s, loading: true, error: null }));

    kiteClient
      .getGtts(acc)
      .then((res) => {
        if (seq !== inflight.current) return;
        if (res.ok && res.data) {
          setState({
            data: res.data,
            loading: false,
            error: null,
            lastFetchedAt: Date.now(),
          });
        } else {
          setState((prev) => ({
            data: prev.data,
            loading: false,
            error: res.error ?? "Failed to fetch GTT triggers",
            lastFetchedAt: prev.lastFetchedAt,
          }));
        }
      })
      .catch((err) => {
        if (seq !== inflight.current) return;
        setState((prev) => ({
          data: prev.data,
          loading: false,
          error: err instanceof Error ? err.message : "Request failed",
          lastFetchedAt: prev.lastFetchedAt,
        }));
      });
  }, [accountId, apiKey, accessToken, isExpired]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!accountId || pollMs <= 0 || !accessToken || isExpired) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      refresh();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [accountId, refresh, pollMs, accessToken, isExpired]);

  return { ...state, refresh };
}
