/**
 * System-level Telegram bot configuration.
 *
 * Single `(botToken, chatId)` pair stored in
 * `chrome.storage.local["terminal:telegram"]` — intentionally OUTSIDE
 * the prefs.json blob so the bot token never leaks into the Settings
 * Export / Import round-trip (which writes prefs verbatim to disk).
 *
 * The store hydrates from chrome.storage at boot and listens to
 * `chrome.storage.onChanged` so updates from one window propagate to
 * the other (sidepanel + full-tab popout). The alert-runner reads
 * config via `useTelegramConfigStore.getState()` on each fire.
 */

import { create } from "zustand";

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

interface TelegramConfigState {
  config: TelegramConfig | null;
  loaded: boolean;
}

interface TelegramConfigActions {
  /** Persist + update. Empty strings clear the config entirely. */
  setConfig: (next: TelegramConfig | null) => Promise<void>;
  /** Read directly from storage (bypasses cache). */
  refresh: () => Promise<void>;
}

export type TelegramConfigStore = TelegramConfigState & TelegramConfigActions;

const STORAGE_KEY = "terminal:telegram";

function normalise(raw: unknown): TelegramConfig | null {
  if (raw === null || raw === undefined || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const botToken = typeof obj.botToken === "string" ? obj.botToken.trim() : "";
  const chatId = typeof obj.chatId === "string" ? obj.chatId.trim() : "";
  if (botToken === "" || chatId === "") return null;
  return { botToken, chatId };
}

export const useTelegramConfigStore = create<TelegramConfigStore>((set) => ({
  config: null,
  loaded: false,
  setConfig: async (next) => {
    if (typeof chrome === "undefined" || chrome.storage === undefined) {
      set({ config: next, loaded: true });
      return;
    }
    if (next === null) {
      await chrome.storage.local.remove(STORAGE_KEY);
    } else {
      await chrome.storage.local.set({ [STORAGE_KEY]: next });
    }
    set({ config: next, loaded: true });
  },
  refresh: async () => {
    if (typeof chrome === "undefined" || chrome.storage === undefined) {
      set({ loaded: true });
      return;
    }
    const r = await chrome.storage.local.get(STORAGE_KEY);
    set({ config: normalise(r[STORAGE_KEY]), loaded: true });
  },
}));

/**
 * Mount once at app boot — hydrates the store and wires the
 * `chrome.storage.onChanged` listener so cross-window edits stay in
 * sync. Idempotent: re-mounting (HMR) is safe because the listener
 * checks the changed key.
 */
export function startTelegramConfigSync(): () => void {
  void useTelegramConfigStore.getState().refresh();
  if (typeof chrome === "undefined" || chrome.storage === undefined) {
    return () => {};
  }
  const listener = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string,
  ): void => {
    if (areaName !== "local") return;
    if (!(STORAGE_KEY in changes)) return;
    const next = normalise(changes[STORAGE_KEY]?.newValue);
    useTelegramConfigStore.setState({ config: next, loaded: true });
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/** Convenience for non-React callers (alert-runner). */
export function isTelegramConfigured(): boolean {
  return useTelegramConfigStore.getState().config !== null;
}

export function getTelegramConfig(): TelegramConfig | null {
  return useTelegramConfigStore.getState().config;
}
