/**
 * apps/web — Cloud Synchronization Zustand Store.
 *
 * Tracks background synchronization status, revision counters, and timestamps.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";

export type SyncStatus = "idle" | "syncing" | "synced" | "error" | "offline";

interface SyncState {
  status: SyncStatus;
  lastSyncedAt: number | null;
  revision: number;
  isCloudEnabled: boolean;
  error: string | null;

  // Actions
  setStatus: (status: SyncStatus) => void;
  setSynced: (revision: number, timestamp?: number) => void;
  setError: (error: string) => void;
  setCloudEnabled: (enabled: boolean) => void;
}

export const useSyncStore = create<SyncState>((set) => ({
  status: "idle",
  lastSyncedAt: null,
  revision: 0,
  isCloudEnabled: true,
  error: null,

  setStatus: (status) => set({ status, error: status === "error" ? undefined : null }),
  setSynced: (revision, timestamp = Date.now()) =>
    set({
      status: "synced",
      revision,
      lastSyncedAt: timestamp,
      error: null,
    }),
  setError: (error) => set({ status: "error", error }),
  setCloudEnabled: (isCloudEnabled) => set({ isCloudEnabled }),
}));
