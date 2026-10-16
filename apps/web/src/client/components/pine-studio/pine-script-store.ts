import { v4 as uuidv4 } from "uuid";

export interface PineScript {
  id: string;
  userId: string | null;
  name: string;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export const STORAGE_KEY = "pine-studio-scripts";

export const DEFAULT_SCRIPT_SOURCE = `//@version=6
indicator("My script", overlay=true)
plot(ta.sma(close, 14))`;

export function toServerPayload(script: PineScript): Record<string, unknown> {
  return {
    id: script.id,
    userId: script.userId,
    name: script.name,
    source: script.source,
    createdAt: script.createdAt,
    updatedAt: script.updatedAt,
  };
}

export interface PineScriptStore {
  getAll(): PineScript[];
  get(id: string): PineScript | undefined;
  create(name?: string, source?: string): PineScript;
  save(id: string, updates: Partial<Pick<PineScript, "name" | "source">>): PineScript;
  duplicate(id: string): PineScript;
  remove(id: string): boolean;
  subscribe(listener: () => void): () => void;
}

export function createPineScriptStore(storageKey: string = STORAGE_KEY): PineScriptStore {
  const listeners = new Set<() => void>();
  let cachedRaw: string | null = null;
  let cachedScripts: PineScript[] = [];

  const readStorage = (): PineScript[] => {
    if (typeof window === "undefined" || !window.localStorage) {
      return cachedScripts;
    }

    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw === null) {
        cachedRaw = null;
        cachedScripts = [];
        return cachedScripts;
      }

      if (raw === cachedRaw) {
        return cachedScripts;
      }

      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cachedRaw = raw;
        cachedScripts = parsed;
        return cachedScripts;
      }
    } catch {
      // Fallback to cached state on storage read error
    }

    return cachedScripts;
  };

  const writeStorage = (nextScripts: PineScript[]): void => {
    cachedScripts = nextScripts;
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const raw = JSON.stringify(nextScripts);
        cachedRaw = raw;
        window.localStorage.setItem(storageKey, raw);
      } catch {
        // Fallback when storage write is unavailable or quota exceeded
      }
    }
  };

  const notify = (): void => {
    listeners.forEach((listener) => {
      try {
        listener();
      } catch {
        // Prevent listener error from breaking store operations
      }
    });
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (event: StorageEvent) => {
      if (event.key === storageKey) {
        readStorage();
        notify();
      }
    });
  }

  const getAll = (): PineScript[] => {
    return readStorage().map((item) => ({ ...item }));
  };

  const get = (id: string): PineScript | undefined => {
    const found = readStorage().find((item) => item.id === id);
    return found ? { ...found } : undefined;
  };

  const create = (name?: string, source?: string): PineScript => {
    const current = readStorage();
    const now = new Date().toISOString();
    const script: PineScript = {
      id: uuidv4(),
      userId: null,
      name: name !== undefined && name.trim() !== "" ? name.trim() : "My script",
      source: source !== undefined ? source : DEFAULT_SCRIPT_SOURCE,
      createdAt: now,
      updatedAt: now,
    };

    writeStorage([...current, script]);
    notify();
    return { ...script };
  };

  const save = (
    id: string,
    updates: Partial<Pick<PineScript, "name" | "source">>
  ): PineScript => {
    const current = readStorage();
    const index = current.findIndex((item) => item.id === id);
    const existing = current[index];
    if (index === -1 || !existing) {
      throw new Error(`PineScript with id "${id}" not found`);
    }

    const updated: PineScript = {
      ...existing,
      name: updates.name !== undefined ? updates.name : existing.name,
      source: updates.source !== undefined ? updates.source : existing.source,
      updatedAt: new Date().toISOString(),
    };

    const next = [...current];
    next[index] = updated;

    writeStorage(next);
    notify();
    return { ...updated };
  };

  const duplicate = (id: string): PineScript => {
    const current = readStorage();
    const existing = current.find((item) => item.id === id);
    if (!existing) {
      throw new Error(`PineScript with id "${id}" not found`);
    }

    const now = new Date().toISOString();
    const clone: PineScript = {
      id: uuidv4(),
      userId: existing.userId,
      name: `${existing.name} (Copy)`,
      source: existing.source,
      createdAt: now,
      updatedAt: now,
    };

    writeStorage([...current, clone]);
    notify();
    return { ...clone };
  };

  const remove = (id: string): boolean => {
    const current = readStorage();
    const exists = current.some((item) => item.id === id);
    if (!exists) {
      return false;
    }

    writeStorage(current.filter((item) => item.id !== id));
    notify();
    return true;
  };

  const subscribe = (listener: () => void): () => void => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    getAll,
    get,
    create,
    save,
    duplicate,
    remove,
    subscribe,
  };
}

export const pineScriptStore = createPineScriptStore();
