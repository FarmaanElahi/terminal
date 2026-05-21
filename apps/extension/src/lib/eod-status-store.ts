/**
 * EOD background-refresh status — surfaced from the service worker to the
 * UI via `chrome.storage.local`.
 *
 * The SW writes `EOD_STATUS_KEY` at every state transition of the hourly
 * `terminal:eod-refresh` alarm; UI realms read it on mount and listen for
 * changes so the header badge / Settings block stay live without polling.
 *
 * Shape is intentionally a discriminated union over `state` so renderers
 * can switch on it without spelunking through optional fields.
 */

import { useEffect, useState } from "react";

export const EOD_STATUS_KEY = "terminal:eod-status";

export type EodStatus =
  | {
      state: "idle";
      lastRunAt?: number;
      lastOk?: number;
      lastFailed?: number;
      lastSkipped?: number;
      lastSymbols?: number;
      lastElapsedMs?: number;
      lastError?: string;
    }
  | {
      state: "discovering";
      startedAt: number;
    }
  | {
      state: "fetching";
      startedAt: number;
      done: number;
      total: number;
    };

const IDLE_DEFAULT: EodStatus = { state: "idle" };

export async function readEodStatus(): Promise<EodStatus> {
  if (typeof chrome === "undefined" || chrome.storage === undefined) {
    return IDLE_DEFAULT;
  }
  try {
    const raw = await chrome.storage.local.get(EOD_STATUS_KEY);
    const blob = raw[EOD_STATUS_KEY];
    if (typeof blob === "string") {
      return JSON.parse(blob) as EodStatus;
    }
  } catch {
    // fall through
  }
  return IDLE_DEFAULT;
}

export async function writeEodStatus(status: EodStatus): Promise<void> {
  if (typeof chrome === "undefined" || chrome.storage === undefined) return;
  try {
    await chrome.storage.local.set({ [EOD_STATUS_KEY]: JSON.stringify(status) });
  } catch {
    // best-effort — quota or extension-context-invalidated
  }
}

/**
 * React subscription. Initial-undefined → `undefined` until the first read
 * resolves, then re-renders on every `chrome.storage.onChanged` for our
 * key. Returning `undefined` (not the idle default) lets the caller
 * distinguish "still loading" from "no run yet".
 */
export function useEodStatus(): EodStatus | undefined {
  const [status, setStatus] = useState<EodStatus | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void readEodStatus().then((s) => {
      if (!cancelled) setStatus(s);
    });

    if (typeof chrome === "undefined" || chrome.storage === undefined) {
      return () => {
        cancelled = true;
      };
    }
    const handler = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: chrome.storage.AreaName,
    ): void => {
      if (area !== "local") return;
      const change = changes[EOD_STATUS_KEY];
      if (change === undefined) return;
      const blob = change.newValue;
      if (typeof blob !== "string") {
        setStatus(IDLE_DEFAULT);
        return;
      }
      try {
        setStatus(JSON.parse(blob) as EodStatus);
      } catch {
        // ignore malformed payloads
      }
    };
    chrome.storage.onChanged.addListener(handler);
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(handler);
    };
  }, []);

  return status;
}
