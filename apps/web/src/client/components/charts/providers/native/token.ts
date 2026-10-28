/**
 * Temporary local token source for the native chart provider.
 *
 * The access token is personal and read-only. For now it is read from a
 * localStorage key so the local engine can be tested before the Worker token
 * hand-off is designed. Replace this module with the real token provider once
 * the server flow is settled.
 */

export const UPSTOX_TOKEN_STORAGE_KEY = "terminal:upstox:access-token";

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredUpstoxToken(storage: Storage | null = browserStorage()): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(UPSTOX_TOKEN_STORAGE_KEY);
    const token = raw?.trim();
    return token ? token : null;
  } catch {
    return null;
  }
}

export function writeStoredUpstoxToken(
  token: string | null,
  storage: Storage | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    const clean = token?.trim();
    if (clean) storage.setItem(UPSTOX_TOKEN_STORAGE_KEY, clean);
    else storage.removeItem(UPSTOX_TOKEN_STORAGE_KEY);
  } catch {
    // Storage may be unavailable in private mode; the caller can still inject a token.
  }
}

export function clearStoredUpstoxToken(storage: Storage | null = browserStorage()): void {
  writeStoredUpstoxToken(null, storage);
}
