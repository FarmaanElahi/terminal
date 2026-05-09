/**
 * `prefs.json` round-trip — single JSON blob holding watchlists, column
 * sets, condition sets, formulas, alerts, and layout state.
 *
 * **Storage**: `chrome.storage.local`. No FSA, no permission lifecycle,
 * no "data folder" prompt. The user can still manually export the blob
 * to a JSON file (Settings → Export) or restore from one (Settings →
 * Import) for cross-machine sharing or backup.
 */

import type { Preferences, Settings } from "@terminal/shared";

import { DEFAULT_WS_URL } from "../protocol.js";
import { readChromePrefs, writeChromePrefs } from "./chrome-prefs.js";

const DEFAULT_SETTINGS: Settings = {
  wsUrl: DEFAULT_WS_URL,
  theme: "dark",
  alertsEnabled: true,
  alertDefaultChannels: ["in_app", "chrome_notification", "sound"],
  screenerSortRefreshMs: 5_000,
  screenerAutoSort: false,
  enableEodRefresh: true,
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

/**
 * Load prefs from `chrome.storage.local`. Returns defaults on a fresh
 * install (no key written yet) or when the stored blob is corrupt.
 *
 * The chrome.storage API is always available in extension contexts —
 * no permission, no async grant, no banner. Sidepanel close → reopen
 * gets the same data instantly.
 */
export async function loadPreferences(): Promise<Preferences> {
  try {
    const fromChrome = await readChromePrefs();
    if (fromChrome === null) return defaultPreferences();
    return normalize(fromChrome);
  } catch (err) {
    console.error("[terminal:prefs] load failed, starting fresh:", err);
    return defaultPreferences();
  }
}

/** Persist prefs. Single chrome.storage write — fast, atomic per-key. */
export async function savePreferences(prefs: Preferences): Promise<void> {
  await writeChromePrefs(prefs);
}

/**
 * Coalesce rapid-fire saves into a single write every `delayMs`.
 * Call `save(prefs)` freely; at most one pending write exists at a time.
 */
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
      console.error("[terminal:prefs] save failed:", err);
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

// ─── Export / Import ──────────────────────────────────────────────────

/**
 * Trigger a download of the current prefs as a JSON file. Used by
 * Settings → Export — a one-shot snapshot the user can stash for
 * backup or copy to another machine.
 */
export async function exportPreferencesAsFile(): Promise<void> {
  const prefs = await loadPreferences();
  const json = JSON.stringify(prefs, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const date = new Date().toISOString().slice(0, 10);
  const a = document.createElement("a");
  a.href = url;
  a.download = `terminal-prefs-${date}.json`;
  a.click();
  // Revoke after the click so the browser has time to consume the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Read a user-chosen JSON file and replace the current prefs with its
 * contents. Returns the loaded Preferences (already validated /
 * normalised) so the caller can re-hydrate the in-memory stores
 * immediately without a reload.
 */
export async function importPreferencesFromFile(
  file: File,
): Promise<Preferences> {
  const text = await file.text();
  const parsed = JSON.parse(text) as unknown;
  const normalized = normalize(parsed);
  await savePreferences(normalized);
  return normalized;
}

// ─── Normaliser ───────────────────────────────────────────────────────

/**
 * Coerce a freshly-read prefs blob into the shape the rest of the app
 * expects. Defensive against legacy versions: missing slices fall back
 * to defaults; the `settings` block is shallow-merged so newly-added
 * keys (`alertDefaultChannels`, `theme`, …) keep their default value
 * if the persisted blob predates them.
 */
function normalize(parsed: unknown): Preferences {
  if (parsed === null || typeof parsed !== "object") {
    return defaultPreferences();
  }
  const p = parsed as Partial<Preferences> & Record<string, unknown>;
  const settings = (p.settings ?? {}) as Partial<Settings>;
  return {
    version: 1,
    lists: Array.isArray(p.lists) ? (p.lists as Preferences["lists"]) : [],
    columnSets: Array.isArray(p.columnSets)
      ? (p.columnSets as Preferences["columnSets"])
      : [],
    conditionSets: Array.isArray(p.conditionSets)
      ? (p.conditionSets as Preferences["conditionSets"])
      : [],
    formulas: Array.isArray(p.formulas)
      ? (p.formulas as Preferences["formulas"])
      : [],
    alerts: Array.isArray(p.alerts)
      ? (p.alerts as Preferences["alerts"])
      : [],
    settings: { ...DEFAULT_SETTINGS, ...settings },
    layout: p.layout as Preferences["layout"],
    // chartStorage is opaque-ish (5 sub-arrays of TV save/load adapter
    // payloads). Pass it through verbatim — initialize() in prefs-store
    // applies defensive `?? []` per slice so a malformed entry just
    // shows up as an empty list, not a crash.
    chartStorage: p.chartStorage as Preferences["chartStorage"],
  };
}
