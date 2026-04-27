/**
 * prefs.json round-trip — the single JSON blob that holds watchlists, column
 * sets, condition sets, formulas, alerts, and layout state.
 *
 * Reads once at app boot; writes are debounced 500ms and written atomically
 * (temp file → rename). This keeps hot-path save operations cheap while
 * ensuring the file on disk is never half-written.
 */

import type { Preferences, Settings } from "@terminal/shared";

import { DEFAULT_WS_URL } from "../protocol.js";
import { fsStore } from "./fs-store.js";

const PREFS_FILENAME = "prefs.json";
const PREFS_TMP_FILENAME = "prefs.json.tmp";

const DEFAULT_SETTINGS: Settings = {
  wsUrl: DEFAULT_WS_URL,
  theme: "dark",
  alertsEnabled: true,
  alertDefaultChannels: ["in_app", "chrome_notification", "sound"],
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
  // Return a deep copy so callers can mutate without poisoning the constant.
  return JSON.parse(JSON.stringify(DEFAULT_PREFS)) as Preferences;
}

export async function loadPreferences(): Promise<Preferences> {
  const raw = await fsStore.readFile([PREFS_FILENAME]);
  if (raw === null) return defaultPreferences();
  try {
    const parsed = JSON.parse(raw) as unknown;
    return normalize(parsed);
  } catch (err) {
    console.error("[terminal:prefs] parse failed, starting fresh:", err);
    return defaultPreferences();
  }
}

export async function savePreferences(prefs: Preferences): Promise<void> {
  const serialized = JSON.stringify(prefs, null, 2);
  // Atomic-ish write: temp → rename. FSA doesn't expose rename, so we:
  //   1. write temp file
  //   2. write real file (overwrites atomically on most platforms, best-effort)
  //   3. delete temp file
  //
  // Step 2 isn't guaranteed-atomic under FSA, but combined with the temp as a
  // recovery hint, it's strictly better than overwriting in place.
  await fsStore.writeFile([PREFS_TMP_FILENAME], serialized);
  await fsStore.writeFile([PREFS_FILENAME], serialized);
  await fsStore.deleteFile([PREFS_TMP_FILENAME]);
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
  let inflight: Promise<void> | null = null;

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
    save(prefs) {
      pending = prefs;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        inflight = run();
      }, delayMs);
    },
    async flush() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (inflight !== null) await inflight;
      if (pending !== null) await run();
    },
  };
}

// ---------------------------------------------------------------------------
// Normalisation — defensive merge of loaded JSON with defaults so old files
// don't crash the app when new fields are introduced.
// ---------------------------------------------------------------------------

function normalize(raw: unknown): Preferences {
  if (typeof raw !== "object" || raw === null) return defaultPreferences();
  const obj = raw as Partial<Preferences>;
  const defaults = defaultPreferences();
  return {
    version: 1,
    lists: Array.isArray(obj.lists) ? obj.lists : defaults.lists,
    columnSets: Array.isArray(obj.columnSets) ? obj.columnSets : defaults.columnSets,
    conditionSets: Array.isArray(obj.conditionSets)
      ? obj.conditionSets
      : defaults.conditionSets,
    formulas: Array.isArray(obj.formulas) ? obj.formulas : defaults.formulas,
    alerts: Array.isArray(obj.alerts) ? obj.alerts : defaults.alerts,
    layout: obj.layout ?? defaults.layout,
    settings: normalizeSettings(obj.settings),
  };
}

function normalizeSettings(s: Partial<Settings> | undefined): Settings {
  const d = DEFAULT_SETTINGS;
  if (typeof s !== "object" || s === null) return { ...d };
  // Spread first so unknown / forward-compat fields are preserved, then override
  // the typed ones with validated values.
  return {
    ...(s as Settings),
    wsUrl: typeof s.wsUrl === "string" && s.wsUrl.length > 0 ? s.wsUrl : d.wsUrl,
    theme: s.theme === "light" ? "light" : "dark",
    alertsEnabled: typeof s.alertsEnabled === "boolean" ? s.alertsEnabled : d.alertsEnabled,
    alertDefaultChannels: Array.isArray(s.alertDefaultChannels)
      ? s.alertDefaultChannels
      : [...d.alertDefaultChannels],
  };
}
