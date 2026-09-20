/**
 * `chrome.storage.local` — the single source of truth for `prefs.json`.
 *
 * No permission lifecycle, no prompt, no banner. Available in every
 * extension context (sidepanel, SW, content scripts) so background
 * work (chrome.alarms, SW alert evaluators) reads the same blob the
 * sidepanel writes.
 *
 * 10 MB quota — prefs.json is typically tens of KB, even with
 * thousands of alerts and user lists.
 *
 * Cross-machine sharing is handled out-of-band by Settings → Export /
 * Import, which serialises the current blob to a JSON file the user
 * can email to themselves / drop into iCloud / etc.
 */

import type { Preferences } from "@terminal/shared";

export const PREFS_STORAGE_KEY = "terminal:prefs";
const KEY = PREFS_STORAGE_KEY;

/**
 * The last JSON string this realm wrote to chrome.storage. The cross-instance
 * sync listener compares incoming `chrome.storage.onChanged` payloads against
 * this value to skip its own echo. Module-scoped so each context (sidepanel,
 * tab, SW) gets its own — when the SW writes prefs, the UI realms see a value
 * that doesn't match their lastWritten and apply the update.
 */
let lastWrittenJson: string | null = null;

export function getLastWrittenPrefsJson(): string | null {
  return lastWrittenJson;
}

export async function readChromePrefs(): Promise<Preferences | null> {
  if (typeof chrome === "undefined" || chrome.storage === undefined) {
    return null;
  }
  try {
    const result = await chrome.storage.local.get(KEY);
    const raw = result[KEY];
    if (typeof raw !== "string" || raw.length === 0) return null;
    const prefs = JSON.parse(raw) as Preferences;
    const cs = prefs.chartStorage;
    console.log(
      `[chrome-prefs] read ok (total=${raw.length}B, ` +
        `charts=${cs?.charts?.length ?? 0}, ` +
        `studyTpls=${cs?.studyTemplates?.length ?? 0}, ` +
        `drawTpls=${cs?.drawingTemplates?.length ?? 0}, ` +
        `chartTpls=${cs?.chartTemplates?.length ?? 0}, ` +
        `drawings=${cs?.drawings ? Object.keys(cs.drawings).length : 0})`,
    );
    return prefs;
  } catch (err) {
    console.warn("[terminal:chrome-prefs] read failed:", err);
    return null;
  }
}

export async function writeChromePrefs(prefs: Preferences): Promise<void> {
  if (typeof chrome === "undefined" || chrome.storage === undefined) {
    return;
  }
  try {
    // Stringify rather than store the object directly — keeps the
    // chrome.storage entry as a single value (faster get/set, no
    // per-key quota math) and matches the on-disk JSON shape so the
    // two stores stay structurally identical.
    const json = JSON.stringify(prefs);
    lastWrittenJson = json;
    await chrome.storage.local.set({ [KEY]: json });
    const cs = prefs.chartStorage;
    console.log(
      `[chrome-prefs] write ok (total=${json.length}B, ` +
        `charts=${cs?.charts?.length ?? 0}, ` +
        `studyTpls=${cs?.studyTemplates?.length ?? 0}, ` +
        `drawTpls=${cs?.drawingTemplates?.length ?? 0}, ` +
        `chartTpls=${cs?.chartTemplates?.length ?? 0}, ` +
        `drawings=${cs?.drawings ? Object.keys(cs.drawings).length : 0})`,
    );
  } catch (err) {
    console.warn("[terminal:chrome-prefs] write failed:", err);
  }
}

export async function clearChromePrefs(): Promise<void> {
  if (typeof chrome === "undefined" || chrome.storage === undefined) {
    return;
  }
  try {
    await chrome.storage.local.remove(KEY);
  } catch (err) {
    console.warn("[terminal:chrome-prefs] clear failed:", err);
  }
}
