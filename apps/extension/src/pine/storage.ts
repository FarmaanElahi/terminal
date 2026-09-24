/**
 * Pine Studio Storage Service (chrome.storage.local)
 *
 * Persists user Pine Scripts, active script selection, and compiled bundles.
 */

import type { UserPineScript } from "./types.js";

export const PINE_SCRIPTS_KEY = "terminal_pine_user_scripts_v1";
export const PINE_ACTIVE_SCRIPT_KEY = "terminal_pine_active_script_id_v1";

/**
 * Load all user-created Pine Scripts from chrome.storage.local
 */
export async function loadUserPineScripts(): Promise<UserPineScript[]> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return [];
  }
  const result = await chrome.storage.local.get([PINE_SCRIPTS_KEY]);
  const list = result[PINE_SCRIPTS_KEY];
  return Array.isArray(list) ? list : [];
}

/**
 * Save or update a single Pine Script in chrome.storage.local
 */
export async function saveUserPineScript(script: UserPineScript): Promise<UserPineScript[]> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return [script];
  }
  const existing = await loadUserPineScripts();
  const index = existing.findIndex((s) => s.id === script.id);

  let updatedList: UserPineScript[];
  if (index >= 0) {
    updatedList = [...existing];
    updatedList[index] = { ...script, updatedAt: Date.now() };
  } else {
    updatedList = [{ ...script, updatedAt: Date.now() }, ...existing];
  }

  await chrome.storage.local.set({
    [PINE_SCRIPTS_KEY]: updatedList,
    [PINE_ACTIVE_SCRIPT_KEY]: script.id,
  });

  return updatedList;
}

/**
 * Delete a script by ID
 */
export async function deleteUserPineScript(id: string): Promise<UserPineScript[]> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return [];
  }
  const existing = await loadUserPineScripts();
  const updatedList = existing.filter((s) => s.id !== id);
  await chrome.storage.local.set({ [PINE_SCRIPTS_KEY]: updatedList });
  return updatedList;
}

/**
 * Get active script ID
 */
export async function getActiveScriptId(): Promise<string | null> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return null;
  }
  const result = await chrome.storage.local.get([PINE_ACTIVE_SCRIPT_KEY]);
  return typeof result[PINE_ACTIVE_SCRIPT_KEY] === "string" ? result[PINE_ACTIVE_SCRIPT_KEY] : null;
}
