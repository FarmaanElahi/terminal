/**
 * Preferences persistence for @terminal/web.
 * Backed by IndexedDB (STORE_PREFS) with localStorage fallback.
 * Zero non-null assertions (!).
 */

import type { Preferences, Settings } from "@terminal/shared";
import { getOne, putOne, STORE_PREFS } from "./idb.js";

const PREFS_KEY = "terminal:prefs";
const LOCAL_STORAGE_KEY = "@terminal/prefs";

const DEFAULT_SETTINGS: Settings = {
  wsUrl: typeof window !== "undefined"
    ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/feed`
    : "ws://localhost:5175/feed",
  theme: "dark",
  alertsEnabled: true,
  alertDefaultChannels: ["in_app", "sound"],
  alertVolume: 0.8,
  alertDefaultSound: "glass",
  alertNotifyInApp: true,
  screenerSortRefreshMs: 5_000,
  enableEodRefresh: true,
  tvEarningsOverlay: true,
  eodRefreshHourLocal: 16,
  screenerSnapshotRefreshSeconds: 10,
  favouriteListIds: [],
};

const DEFAULT_PREFS: Preferences = {
  version: 1,
  lists: [],
  columnSets: [],
  conditionSets: [],
  formulas: [],
  alerts: [],
  settings: DEFAULT_SETTINGS,
};

export function defaultPreferences(): Preferences {
  return JSON.parse(JSON.stringify(DEFAULT_PREFS)) as Preferences;
}

function normalize(raw: Partial<Preferences>): Preferences {
  return {
    version: 1,
    lists: Array.isArray(raw.lists) ? raw.lists : [],
    columnSets: Array.isArray(raw.columnSets) ? raw.columnSets : [],
    conditionSets: Array.isArray(raw.conditionSets) ? raw.conditionSets : [],
    formulas: Array.isArray(raw.formulas) ? raw.formulas : [],
    alerts: Array.isArray(raw.alerts) ? raw.alerts : [],
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) },
    layout: raw.layout,
    chartStorage: raw.chartStorage,
  };
}

export async function loadPreferences(): Promise<Preferences> {
  // 1. Try IndexedDB first
  try {
    const record = await getOne<{ key: string; prefs: Preferences }>(
      STORE_PREFS,
      PREFS_KEY,
    );
    if (record?.prefs) {
      return normalize(record.prefs);
    }
  } catch (err) {
    console.warn("[terminal:prefs] IDB read failed:", err);
  }

  // 2. Try localStorage fallback
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Preferences>;
        return normalize(parsed);
      }
    }
  } catch (err) {
    console.warn("[terminal:prefs] localStorage read failed:", err);
  }

  return defaultPreferences();
}

export async function savePreferences(prefs: Preferences): Promise<void> {
  // 1. Save to IndexedDB
  try {
    await putOne(STORE_PREFS, { key: PREFS_KEY, prefs });
  } catch (err) {
    console.warn("[terminal:prefs] IDB save failed:", err);
  }

  // 2. Save backup to localStorage
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch (err) {
    console.warn("[terminal:prefs] localStorage save failed:", err);
  }
}

export function createDebouncedSaver(delayMs = 500): {
  save: (prefs: Preferences) => void;
  flush: () => Promise<void>;
} {
  let pending: Preferences | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = async (): Promise<void> => {
    if (pending === null) return;
    const snapshot = pending;
    pending = null;
    timer = null;
    try {
      await savePreferences(snapshot);
    } catch (err) {
      console.error("[terminal:prefs] debounced save failed:", err);
    }
  };

  return {
    save: (prefs) => {
      pending = prefs;
      if (timer === null) {
        timer = setTimeout(() => void run(), delayMs);
      }
    },
    flush: async () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      await run();
    },
  };
}
