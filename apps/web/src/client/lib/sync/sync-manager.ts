/**
 * apps/web — Local-First Synchronization Manager.
 *
 * Coordinates:
 * 1. Zero-wait local boot from IndexedDB/localStorage.
 * 2. Background revalidation with Cloudflare KV / D1 via GET /api/user/sync with ETag support.
 * 3. Debounced write-through pushes for preferences and workspace layouts.
 * 4. Automatic migration of legacy local preferences and broker credentials to encrypted server vault.
 * 5. Purges plaintext broker secrets from localStorage once migrated.
 * Zero non-null assertions (!).
 */

import type { Preferences } from "@terminal/shared";
import type { WorkspaceState } from "../../types/layout.js";
import { usePrefsStore } from "../../stores/prefs-store.js";
import { useLayoutStore } from "../../stores/layout-store.js";
import { useSyncStore } from "../../stores/sync-store.js";
import { useKiteStore } from "../../stores/kite-store.js";
import { KITE_ACCOUNTS_STORAGE_KEY } from "../kite/kite-accounts.js";

class SyncManager {
  private prefDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private layoutDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPreferences: Preferences | null = null;
  private pendingLayout: WorkspaceState | null = null;
  private isRevalidating = false;
  private hasMigrated = false;
  private hasInitialSyncCompleted = false;

  /**
   * Initializes background synchronization. Called once when app loads.
   */
  async init(): Promise<void> {
    if (typeof window === "undefined") return;

    // Load initial state ONCE on page load/boot
    setTimeout(() => {
      void this.loadInitialState();
    }, 50);

    // Keep online/offline status updated without pulling from server mid-session
    window.addEventListener("online", () => {
      useSyncStore.getState().setStatus("idle");
    });

    window.addEventListener("offline", () => {
      useSyncStore.getState().setStatus("offline");
    });
  }

  /**
   * Loads initial preferences and layouts from server on page boot.
   * Runs ONCE per page lifecycle — never overwrites active session state mid-session.
   */
  async loadInitialState(): Promise<void> {
    if (this.hasInitialSyncCompleted || this.isRevalidating || typeof window === "undefined") return;
    if (!navigator.onLine) {
      useSyncStore.getState().setStatus("offline");
      return;
    }

    this.isRevalidating = true;
    const currentRev = useSyncStore.getState().revision;

    try {
      const headers: Record<string, string> = {};
      if (currentRev > 0) {
        headers["If-None-Match"] = `"${currentRev}"`;
      }

      const res = await fetch("/api/user/data", {
        method: "GET",
        headers,
      });

      if (res.status === 401) {
        // Not logged in — local-only mode
        useSyncStore.getState().setStatus("idle");
        return;
      }

      if (res.status === 304) {
        // Cache is fresh
        useSyncStore.getState().setSynced(currentRev);
        await this.checkAndMigrateLegacyData();
        return;
      }

      if (!res.ok) {
        throw new Error(`Sync error HTTP ${res.status}`);
      }

      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          preferences: Preferences | null;
          preferencesRevision: number;
          preferencesUpdatedAt: number;
          layouts: WorkspaceState | null;
          layoutsRevision: number;
          layoutsUpdatedAt: number;
          combinedRevision: number;
        };
      };

      if (json.ok && json.data) {
        const bundle = json.data;

        // If server is completely empty but local has data, migrate local to server
        if (!bundle.preferences && !bundle.layouts) {
          await this.migrateLocalToServer();
          return;
        }

        // Hydrate preferences from server on initial boot only if no local changes pending
        if (this.pendingPreferences === null && bundle.preferences) {
          usePrefsStore.getState().initialize(bundle.preferences);
        }

        // Hydrate layouts from server on initial boot only if no local changes pending
        if (this.pendingLayout === null && bundle.layouts && Array.isArray(bundle.layouts.layouts) && bundle.layouts.layouts.length > 0) {
          useLayoutStore.getState().initializeLayout(bundle.layouts);
        }

        useSyncStore.getState().setSynced(bundle.combinedRevision);
        await this.checkAndMigrateLegacyData();
      }
    } catch (err) {
      console.warn("[sync-manager] initial state load warning:", err);
      useSyncStore.getState().setError(err instanceof Error ? err.message : "Sync error");
    } finally {
      this.isRevalidating = false;
      this.hasInitialSyncCompleted = true;
    }
  }

  /**
   * For backwards compatibility or manual refresh: only runs if initial load hasn't completed.
   */
  async revalidate(): Promise<void> {
    if (!this.hasInitialSyncCompleted) {
      await this.loadInitialState();
    }
  }

  /**
   * Pushes initial local state to a fresh cloud account.
   */
  private async migrateLocalToServer(): Promise<void> {
    const prefsState = usePrefsStore.getState();
    const layoutState = useLayoutStore.getState();
    useSyncStore.getState().setStatus("syncing");

    try {
      // NOTE: chartStorage (TradingView drawings & indicator templates) is kept strictly local
      // in IndexedDB/localStorage for now until realtime charts are integrated. We omit it from the
      // cloud sync payload to keep payloads sub-5KB. We will add it back when needed.
      const prefsPayload: Preferences = {
        version: 1,
        lists: prefsState.lists,
        columnSets: prefsState.columnSets,
        conditionSets: prefsState.conditionSets,
        formulas: prefsState.formulas,
        alerts: prefsState.alerts,
        settings: prefsState.settings,
      };

      const layoutPayload: WorkspaceState = {
        layouts: layoutState.layouts,
        activeLayoutId: layoutState.activeLayoutId,
        maximizedPaneId: null,
        channelContexts: layoutState.channelContexts,
        globalContext: layoutState.globalContext,
        theme: layoutState.theme,
      };

      await Promise.all([
        fetch("/api/user/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: prefsPayload }),
        }),
        fetch("/api/user/layouts", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: layoutPayload }),
        }),
      ]);

      await this.checkAndMigrateLegacyData();
      useSyncStore.getState().setSynced(1);
    } catch (err) {
      console.warn("[sync-manager] initial migration push failed:", err);
    }
  }

  /**
   * Migrates legacy broker accounts from localStorage to encrypted server vault.
   * Once successfully migrated, removes plaintext tokens from localStorage.
   */
  async checkAndMigrateLegacyData(): Promise<void> {
    if (this.hasMigrated || typeof window === "undefined" || !window.localStorage) return;
    this.hasMigrated = true;

    try {
      const rawAccounts = localStorage.getItem(KITE_ACCOUNTS_STORAGE_KEY);
      if (!rawAccounts) {
        // Load cloud accounts into store
        await useKiteStore.getState().fetchAccounts();
        return;
      }

      const parsed = JSON.parse(rawAccounts);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const res = await fetch("/api/broker/accounts/migrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accounts: parsed }),
        });

        if (res.ok) {
          // Migration succeeded! Purge plaintext accounts from localStorage
          localStorage.removeItem(KITE_ACCOUNTS_STORAGE_KEY);
          // Fetch sanitized cloud accounts into memory store
          await useKiteStore.getState().fetchAccounts();
        }
      } else {
        await useKiteStore.getState().fetchAccounts();
      }
    } catch (err) {
      console.warn("[sync-manager] broker accounts migration error:", err);
      try {
        await useKiteStore.getState().fetchAccounts();
      } catch {}
    }
  }

  /**
   * Schedules a debounced push of preferences to /api/user/preferences.
   */
  schedulePreferencesPush(prefs: Preferences, delayMs = 1000): void {
    if (typeof window === "undefined") return;
    this.pendingPreferences = prefs;
    useSyncStore.getState().setStatus("syncing");

    if (this.prefDebounceTimer !== null) {
      clearTimeout(this.prefDebounceTimer);
    }

    this.prefDebounceTimer = setTimeout(async () => {
      this.prefDebounceTimer = null;
      if (!this.pendingPreferences) return;

      const snapshot = this.pendingPreferences;
      this.pendingPreferences = null;

      try {
        const res = await fetch("/api/user/preferences", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: snapshot }),
        });

        if (res.ok) {
          const json = (await res.json()) as { ok: boolean; revision: number; combinedRevision?: number; updatedAt: number };
          useSyncStore.getState().setSynced(json.combinedRevision ?? json.revision, json.updatedAt);
        } else if (res.status === 401) {
          useSyncStore.getState().setStatus("idle");
        } else {
          useSyncStore.getState().setError(`Save failed (HTTP ${res.status})`);
        }
      } catch (err) {
        useSyncStore.getState().setError(err instanceof Error ? err.message : "Save failed");
      }
    }, delayMs);
  }

  /**
   * Schedules a debounced push of workspace layouts to /api/user/layouts.
   */
  scheduleLayoutPush(layout: WorkspaceState, delayMs = 1000): void {
    if (typeof window === "undefined") return;
    this.pendingLayout = layout;
    useSyncStore.getState().setStatus("syncing");

    if (this.layoutDebounceTimer !== null) {
      clearTimeout(this.layoutDebounceTimer);
    }

    this.layoutDebounceTimer = setTimeout(async () => {
      this.layoutDebounceTimer = null;
      if (!this.pendingLayout) return;

      const snapshot = this.pendingLayout;
      this.pendingLayout = null;

      try {
        const res = await fetch("/api/user/layouts", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: snapshot }),
        });

        if (res.ok) {
          const json = (await res.json()) as { ok: boolean; revision: number; combinedRevision?: number; updatedAt: number };
          useSyncStore.getState().setSynced(json.combinedRevision ?? json.revision, json.updatedAt);
        } else if (res.status === 401) {
          useSyncStore.getState().setStatus("idle");
        } else {
          useSyncStore.getState().setError(`Layout save failed (HTTP ${res.status})`);
        }
      } catch (err) {
        useSyncStore.getState().setError(err instanceof Error ? err.message : "Layout save failed");
      }
    }, delayMs);
  }

  /**
   * Forces an immediate flush of any pending changes and revalidates with server.
   */
  async forceSyncNow(): Promise<void> {
    useSyncStore.getState().setStatus("syncing");

    if (this.pendingPreferences) {
      const p = this.pendingPreferences;
      this.pendingPreferences = null;
      await fetch("/api/user/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: p }),
      });
    }

    if (this.pendingLayout) {
      const l = this.pendingLayout;
      this.pendingLayout = null;
      await fetch("/api/user/layouts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: l }),
      });
    }

    useSyncStore.getState().setStatus("synced");
  }
}

export const syncManager = new SyncManager();

// Automatically initialize on browser start
if (typeof window !== "undefined") {
  void syncManager.init();
}
