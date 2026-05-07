/**
 * `/user/margins` cache + hook. The endpoint isn't free (an extra REST
 * round-trip) and the value rarely changes mid-session, so we cache by
 * accountId for a configurable TTL and let the order dialog / account
 * picker share the same in-memory store.
 */

import { useEffect, useState } from "react";
import { create } from "zustand";

import { getBusClient } from "../../../lib/bus-client.js";

export interface KiteMarginsSnapshot {
  /** Cash + equivalents available to use right now. */
  available: number;
  /** Total equity margin. */
  net: number;
  /** Used margin (M2M / span / exposure / other). */
  used: number;
  /** Epoch ms when this snapshot was fetched. */
  fetchedAt: number;
}

interface KiteMarginsRaw {
  equity?: {
    enabled?: boolean;
    net?: number;
    available?: {
      adhoc_margin?: number;
      cash?: number;
      collateral?: number;
      intraday_payin?: number;
      live_balance?: number;
      opening_balance?: number;
    };
    utilised?: {
      debits?: number;
      exposure?: number;
      m2m_realised?: number;
      m2m_unrealised?: number;
      option_premium?: number;
      payout?: number;
      span?: number;
      holding_sales?: number;
      turnover?: number;
      liquid_collateral?: number;
      stock_collateral?: number;
    };
  };
}

const TTL_MS = 30_000;

interface MarginsState {
  cache: Map<string, KiteMarginsSnapshot>;
  inflight: Set<string>;
  /** Bump on every cache update so subscribers re-render. */
  rev: number;
  setSnapshot: (accountId: string, snapshot: KiteMarginsSnapshot) => void;
  setInflight: (accountId: string, inflight: boolean) => void;
}

const useMarginsStore = create<MarginsState>((set) => ({
  cache: new Map(),
  inflight: new Set(),
  rev: 0,
  setSnapshot: (accountId, snapshot) =>
    set((s) => {
      const cache = new Map(s.cache);
      cache.set(accountId, snapshot);
      return { cache, rev: s.rev + 1 };
    }),
  setInflight: (accountId, inflight) =>
    set((s) => {
      const next = new Set(s.inflight);
      if (inflight) next.add(accountId);
      else next.delete(accountId);
      return { inflight: next };
    }),
}));

/**
 * Fetch (or read from cache) the user/margins snapshot for an account.
 * `bumpKey` lets callers force a refresh — pass a number that changes
 * to invalidate.
 */
export function useKiteMargins(
  accountId: string | null,
  bumpKey = 0,
): {
  data: KiteMarginsSnapshot | null;
  loading: boolean;
} {
  const cache = useMarginsStore((s) => s.cache);
  const inflight = useMarginsStore((s) => s.inflight);
  // Re-render on any cache change. zustand's selector handles this.
  useMarginsStore((s) => s.rev);

  const data = accountId === null ? null : (cache.get(accountId) ?? null);
  const loading = accountId !== null && inflight.has(accountId);

  useEffect(() => {
    if (accountId === null) return;
    const existing = cache.get(accountId);
    const fresh =
      existing !== undefined && Date.now() - existing.fetchedAt < TTL_MS;
    if (fresh && bumpKey === 0) return;
    if (useMarginsStore.getState().inflight.has(accountId)) return;

    const store = useMarginsStore.getState();
    store.setInflight(accountId, true);
    getBusClient()
      .callKiteRest(accountId, "margins.get", {})
      .then((raw) => {
        const eq = (raw as KiteMarginsRaw)?.equity;
        const available =
          eq?.available?.live_balance ??
          eq?.available?.cash ??
          0;
        const net = eq?.net ?? 0;
        const used = sumOfNumbers(eq?.utilised);
        store.setSnapshot(accountId, {
          available,
          net,
          used,
          fetchedAt: Date.now(),
        });
      })
      .catch(() => {
        // Swallow — UI shows "—" when no snapshot is present.
      })
      .finally(() => {
        store.setInflight(accountId, false);
      });
    // We deliberately depend on `bumpKey`; re-running the inflight check
    // and TTL check above keeps redundant fetches out.
  }, [accountId, bumpKey, cache, inflight]);

  return { data, loading };
}

/** Sum every numeric leaf of an object — used to total `utilised`. */
function sumOfNumbers(obj: Record<string, number | undefined> | undefined): number {
  if (obj === undefined) return 0;
  let total = 0;
  for (const v of Object.values(obj)) {
    if (typeof v === "number" && Number.isFinite(v)) total += v;
  }
  return total;
}

/**
 * Imperative variant — useful for the AccountPicker which wants to
 * lazy-fetch on first open without a hook lifecycle.
 */
export function ensureMarginsFetched(accountId: string): void {
  const store = useMarginsStore.getState();
  const existing = store.cache.get(accountId);
  if (existing !== undefined && Date.now() - existing.fetchedAt < TTL_MS) return;
  if (store.inflight.has(accountId)) return;
  store.setInflight(accountId, true);
  getBusClient()
    .callKiteRest(accountId, "margins.get", {})
    .then((raw) => {
      const eq = (raw as KiteMarginsRaw)?.equity;
      const available =
        eq?.available?.live_balance ?? eq?.available?.cash ?? 0;
      const net = eq?.net ?? 0;
      const used = sumOfNumbers(eq?.utilised);
      store.setSnapshot(accountId, {
        available,
        net,
        used,
        fetchedAt: Date.now(),
      });
    })
    .catch(() => {})
    .finally(() => {
      store.setInflight(accountId, false);
    });
}

/** Synchronous cache read for components that don't want a hook. */
export function readMargins(accountId: string): KiteMarginsSnapshot | null {
  return useMarginsStore.getState().cache.get(accountId) ?? null;
}

/** Subscribe to cache updates — used by AccountPicker to re-render. */
export function useMarginsCacheRev(): number {
  return useMarginsStore((s) => s.rev);
}
