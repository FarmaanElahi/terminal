/**
 * Bridges the two Zustand stores (layout-store + prefs-store) ↔ FSA-backed
 * `prefs.json`. One bridge to rule them all — replaces the older layout-only
 * sync.
 *
 * Boot:
 *   1. `loadPreferences()` reads prefs.json from the user's directory.
 *   2. `hydrateStores(prefs)` applies the loaded blob to both stores.
 *   3. `subscribeStoresToPrefs(saver)` listens for changes and rebuilds the
 *      full Preferences object on every mutation, debounced by the saver.
 *
 * Transient state (layout's `maximizedPaneId`) is stripped at serialise time
 * so it doesn't survive reloads.
 */

import type { Preferences } from "@terminal/shared";

import { serializeWorkspace, useLayoutStore } from "../stores/layout-store.js";
import { serializePrefs, usePrefsStore } from "../stores/prefs-store.js";
import type { WorkspaceState } from "../types/layout.js";
import {
  getLastWrittenPrefsJson,
  PREFS_STORAGE_KEY,
} from "./storage/chrome-prefs.js";

/**
 * Set while a remote prefs payload is being applied to the local stores.
 * Read by `subscribeStoresToPrefs.push()` so the resulting Zustand mutations
 * don't loop back through the saver and cause a write echo.
 */
let isApplyingRemote = false;

function isWorkspaceState(v: unknown): v is WorkspaceState {
  if (typeof v !== "object" || v === null) return false;
  const ws = v as Partial<WorkspaceState>;
  return (
    Array.isArray(ws.layouts) &&
    ws.layouts.length > 0 &&
    typeof ws.activeLayoutId === "string"
  );
}

/** Apply the loaded prefs blob to both stores. */
export function hydrateStores(prefs: Preferences): void {
  // Order matters: settings must land before layout, since the layout store
  // mirrors `settings.theme` to <html class>. We don't actually rely on that
  // here, but it keeps the boot order predictable.
  usePrefsStore.getState().initialize(prefs);

  if (isWorkspaceState(prefs.layout)) {
    useLayoutStore.getState().initializeLayout(prefs.layout);
  } else {
    useLayoutStore.getState().setTheme(prefs.settings.theme);
  }
}

export interface PrefsSaver {
  save: (prefs: Preferences) => void;
}

/**
 * Subscribe both stores; on any change, assemble a fresh Preferences and push
 * it through the (already-debounced) saver. Returns an unsubscribe function.
 *
 * We dedupe via JSON.stringify — Zustand's subscribe fires on every set(),
 * but most ticks don't actually change persisted state, and we'd rather not
 * write the file every keystroke.
 */
export function subscribeStoresToPrefs(saver: PrefsSaver): () => void {
  let lastSerialized: string | null = null;

  const push = (): void => {
    // Mutations triggered by `applyRemotePrefs` shouldn't re-enter the
    // saver — that would write the just-received value straight back out.
    if (isApplyingRemote) return;
    const layoutSnapshot = serializeWorkspace(useLayoutStore.getState());
    const prefsSnapshot = serializePrefs(
      usePrefsStore.getState(),
      layoutSnapshot,
    );
    const serialized = JSON.stringify(prefsSnapshot);
    if (serialized === lastSerialized) return;
    lastSerialized = serialized;
    saver.save(prefsSnapshot);
  };

  const unsubLayout = useLayoutStore.subscribe(push);
  const unsubPrefs = usePrefsStore.subscribe(push);

  return () => {
    unsubLayout();
    unsubPrefs();
  };
}

/**
 * Live cross-instance sync.
 *
 * Two windows can render the Terminal UI at the same time (sidepanel + a
 * full-tab popout, or two tabs). Each writes prefs into the same
 * `chrome.storage.local` slot. Listening to `chrome.storage.onChanged`
 * lets us mirror remote writes into this realm's Zustand stores so users
 * don't have to reload to see the other window's edits.
 *
 * Echo guard: `chrome-prefs.ts` records the JSON it just wrote. When the
 * onChanged event for our own write fires, we see `newValue ===
 * lastWritten` and skip. Remote writes (different JSON) flow through
 * `applyRemotePrefs`, which sets `isApplyingRemote` so the resulting
 * store mutations don't trigger another save in this realm.
 */
export function subscribeToRemotePrefs(): () => void {
  if (typeof chrome === "undefined" || chrome.storage === undefined) {
    return () => {};
  }

  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: chrome.storage.AreaName,
  ): void => {
    if (area !== "local") return;
    const change = changes[PREFS_STORAGE_KEY];
    if (change === undefined) return;
    const newValue = change.newValue;
    if (typeof newValue !== "string" || newValue.length === 0) return;
    if (newValue === getLastWrittenPrefsJson()) return; // own echo

    let parsed: Preferences;
    try {
      parsed = JSON.parse(newValue) as Preferences;
    } catch (err) {
      console.warn("[terminal:prefs-sync] remote payload parse failed:", err);
      return;
    }
    applyRemotePrefs(parsed);
  };

  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

function applyRemotePrefs(prefs: Preferences): void {
  isApplyingRemote = true;
  try {
    hydrateStores(prefs);
  } finally {
    isApplyingRemote = false;
  }
}
