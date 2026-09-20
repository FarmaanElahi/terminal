/**
 * Tiny IndexedDB wrapper — single-database, three object stores, single
 * version. Replaces the FSA layer for the data that the extension needs
 * to read/write itself: candle history (bulk OHLCV), symbol-universe
 * metadata (sector, market cap, indexes, …), and the NSE earnings
 * calendar.
 *
 * Why IDB?
 *
 *   - **No permission lifecycle.** FSA permission dies when the
 *     sidepanel closes; IDB is always available.
 *   - **Multi-GB quota.** The browser's per-origin pool typically
 *     allocates 50% of free disk, so a few hundred MB of candles + a
 *     few MB of symbols is comfortable.
 *   - **Cross-context.** Both sidepanel and SW open the same database
 *     by name; the same data is visible to both. Lets us run
 *     chrome.alarms / SW alert evaluators against historical bars
 *     without round-tripping the proxy on every fire.
 *
 * Schema:
 *
 *   ```
 *   db: "terminal", version: 2
 *
 *   ├── candles   — keyPath "key" (`${symbol}|${timeframe}`)
 *   │     value   { key, bars: Bar[], updatedAt: number }
 *   │
 *   ├── symbols   — keyPath "key" (`${market}_${exchange}` etc.)
 *   │     value   { key, refreshedAt: string, symbols: SymbolMeta[] }
 *   │
 *   └── earnings  — keyPath "key" (`nse:v1`)
 *         value   { key, version, fetchedAt, fetchedDay, events }
 *   ```
 *
 * Versioning: bump `DB_VERSION` and add an upgrade branch to
 * `onupgradeneeded` if the schema changes. We store unmigrated values
 * verbatim — the load path tolerates older shapes by returning `null`
 * when validation fails (callers refetch from network).
 */

const DB_NAME = "terminal";
const DB_VERSION = 2;

export const STORE_CANDLES = "candles";
export const STORE_SYMBOLS = "symbols";
/** v2 — NSE earnings calendar, one record holding the whole cached window. */
export const STORE_EARNINGS = "earnings";

let openPromise: Promise<IDBDatabase> | null = null;

/**
 * Open (or upgrade) the shared database. Cached — subsequent calls
 * return the same connection. Both sidepanel and SW call this; IDB
 * itself handles the cross-context coordination.
 */
export function openDB(): Promise<IDBDatabase> {
  if (openPromise !== null) return openPromise;
  openPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CANDLES)) {
        db.createObjectStore(STORE_CANDLES, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_SYMBOLS)) {
        db.createObjectStore(STORE_SYMBOLS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_EARNINGS)) {
        db.createObjectStore(STORE_EARNINGS, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => {
      console.warn("[terminal:idb] open blocked — close other tabs of the extension");
    };
  });
  return openPromise;
}

/**
 * Get one record by primary key. Returns the stored value (with its
 * `key`) or `null` when missing. Errors propagate so callers can decide
 * whether to retry / fall through.
 */
export async function getOne<T>(
  storeName: string,
  key: string,
): Promise<T | null> {
  const db = await openDB();
  return new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Put a record (insert or replace). The store has a keyPath of `"key"`,
 * so any value with a `key: string` field is acceptable. The generic
 * lets each call site pass its own typed record without juggling
 * `Record<string, unknown>` constraints.
 */
export async function putOne<T extends { key: string }>(
  storeName: string,
  value: T,
): Promise<void> {
  const db = await openDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Delete one record by primary key. Idempotent — deleting a missing
 * key is a no-op. Used when the user resets the cache or migrates to
 * a different schema.
 */
export async function deleteOne(
  storeName: string,
  key: string,
): Promise<void> {
  const db = await openDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * List every primary key in a store. Used by the end-of-day refresher
 * to enumerate which `(symbol, timeframe)` pairs are currently cached
 * — those are the ones we re-fetch after market close to keep the
 * dataset fresh for the next session.
 */
export async function listKeys(storeName: string): Promise<string[]> {
  const db = await openDB();
  return new Promise<string[]>((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAllKeys();
    req.onsuccess = () => resolve((req.result as IDBValidKey[]).map((k) => String(k)));
    req.onerror = () => reject(req.error);
  });
}

/** Wipe one store entirely. Used by the "Clear cache" affordance. */
export async function clearStore(storeName: string): Promise<void> {
  const db = await openDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
