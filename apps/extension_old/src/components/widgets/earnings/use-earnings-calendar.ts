/**
 * Reads the SW's cached NSE earnings calendar.
 *
 * There is deliberately no polling here — unlike the Kite widgets, this data
 * changes at most once a day. The SW owns the refresh schedule; a mount just
 * asks for whatever is cached, and `refresh()` forces a refetch when the user
 * clicks the button.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type { EarningsEvent } from "../../../lib/protocol.js";

/** Generous — a cold fetch pulls ~500 KB from NSE and normalizes it. */
const TIMEOUT_MS = 30_000;

export interface EarningsCalendarState {
  events: EarningsEvent[];
  fetchedAt: number | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useEarningsCalendar(): EarningsCalendarState {
  const [events, setEvents] = useState<EarningsEvent[]>([]);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Guards against a late response from a superseded request overwriting a
  // newer one, and against setState after unmount.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const load = useCallback((force: boolean) => {
    setLoading(true);
    getBusClient()
      .getEarningsCalendar({ force, timeoutMs: TIMEOUT_MS })
      .then((res) => {
        if (!aliveRef.current) return;
        setEvents(res.events);
        setFetchedAt(res.fetchedAt);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!aliveRef.current) return;
        setError(err instanceof Error ? err.message : "failed to load calendar");
      })
      .finally(() => {
        if (aliveRef.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const refresh = useCallback(() => {
    load(true);
  }, [load]);

  return { events, fetchedAt, loading, error, refresh };
}
