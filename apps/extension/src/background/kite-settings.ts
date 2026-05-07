/**
 * SW-side reader for the Kite-related fields of `Settings`. The sidepanel's
 * Zustand prefs-store already syncs the full `Preferences` blob into
 * `chrome.storage.local["terminal:prefs"]` via `prefs-sync.ts` — the SW
 * just reads from there.
 *
 * Defaults match the prefs-store's `DEFAULT_SETTINGS`.
 */

import type { Preferences } from "@terminal/shared";

const DEFAULT_KITE_WORKER_URL = "https://kite-realtime.devfarmaan.workers.dev";
const PREFS_KEY = "terminal:prefs";

export interface KiteSwSettings {
  workerUrl: string;
  notifyOnOrderUpdate: boolean;
}

export async function readKiteSettings(): Promise<KiteSwSettings> {
  try {
    const raw = await chrome.storage.local.get(PREFS_KEY);
    const blob = raw[PREFS_KEY];
    if (typeof blob !== "string") return defaults();
    const prefs = JSON.parse(blob) as Preferences;
    const s = prefs.settings;
    return {
      workerUrl:
        typeof s.kiteWorkerUrl === "string" && s.kiteWorkerUrl !== ""
          ? s.kiteWorkerUrl
          : DEFAULT_KITE_WORKER_URL,
      notifyOnOrderUpdate: s.kiteNotifyOnOrderUpdate !== false,
    };
  } catch {
    return defaults();
  }
}

function defaults(): KiteSwSettings {
  return {
    workerUrl: DEFAULT_KITE_WORKER_URL,
    notifyOnOrderUpdate: true,
  };
}
