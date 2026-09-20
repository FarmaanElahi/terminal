/**
 * IndexedDB wrapper for @terminal/web.
 * Stores candle history, symbol universe metadata, and preferences.
 * Zero non-null assertions (!).
 */

const DB_NAME = "terminal";
const DB_VERSION = 2;

export const STORE_CANDLES = "candles";
export const STORE_SYMBOLS = "symbols";
export const STORE_PREFS = "prefs";

let openPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (openPromise !== null) return openPromise;

  openPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this environment"));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CANDLES)) {
        db.createObjectStore(STORE_CANDLES, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_SYMBOLS)) {
        db.createObjectStore(STORE_SYMBOLS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_PREFS)) {
        db.createObjectStore(STORE_PREFS, { keyPath: "key" });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      openPromise = null;
      reject(req.error);
    };
    req.onblocked = () => {
      console.warn("[terminal:idb] open blocked — close other tabs of the terminal");
    };
  });

  return openPromise;
}

export async function getOne<T>(
  storeName: string,
  key: string,
): Promise<T | null> {
  try {
    const db = await openDB();
    return new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[terminal:idb] getOne(${storeName}, ${key}) failed:`, err);
    return null;
  }
}

export async function putOne<T extends { key: string }>(
  storeName: string,
  value: T,
): Promise<void> {
  try {
    const db = await openDB();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`[terminal:idb] putOne(${storeName}) failed:`, err);
  }
}

export async function deleteOne(
  storeName: string,
  key: string,
): Promise<void> {
  try {
    const db = await openDB();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`[terminal:idb] deleteOne(${storeName}, ${key}) failed:`, err);
  }
}

export async function listKeys(storeName: string): Promise<string[]> {
  try {
    const db = await openDB();
    return new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAllKeys();
      req.onsuccess = () => resolve((req.result as IDBValidKey[]).map((k) => String(k)));
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[terminal:idb] listKeys(${storeName}) failed:`, err);
    return [];
  }
}

export async function clearStore(storeName: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`[terminal:idb] clearStore(${storeName}) failed:`, err);
  }
}
