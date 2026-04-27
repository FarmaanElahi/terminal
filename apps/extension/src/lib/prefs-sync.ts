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
