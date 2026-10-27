/**
 * Storage contract for workspace state.
 *
 * Adapters may be synchronous or asynchronous. The workspace never assumes
 * that a write completed before the next interaction.
 */

export interface AtlasStorage {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string): void | Promise<void>;
  remove?(key: string): void | Promise<void>;
}

/** Documented namespace for the workspace index document. */
export const WORKSPACE_INDEX_STORAGE_KEY = "atlas.workspace.index.v1";

/** Documented namespace for an individual workspace document. */
export function workspaceStorageKey(id: string): string {
  return `atlas.workspace.${id}.v1`;
}

/** In-memory adapter for tests and ephemeral hosts. */
export function createMemoryStorage(): AtlasStorage {
  const values = new Map<string, string>();
  return {
    get(key: string): string | null {
      return values.get(key) ?? null;
    },
    set(key: string, value: string): void {
      values.set(key, value);
    },
    remove(key: string): void {
      values.delete(key);
    },
  };
}

/**
 * Resolve the default adapter. The documented default is localStorage; when no
 * storage is available the foundation falls back to memory so construction and
 * lifecycle remain deterministic. Storage fallback reporting belongs to the
 * state layer.
 */
export function createDefaultStorage(): AtlasStorage {
  const storage = browserLocalStorage();
  return storage ? createWebStorage(storage) : createMemoryStorage();
}

function browserLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    // Access to localStorage can throw (for example in sandboxed frames).
    return null;
  }
  return null;
}

function createWebStorage(storage: Storage): AtlasStorage {
  return {
    get(key: string): string | null {
      return storage.getItem(key);
    },
    set(key: string, value: string): void {
      storage.setItem(key, value);
    },
    remove(key: string): void {
      storage.removeItem(key);
    },
  };
}
