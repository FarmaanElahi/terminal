/**
 * Tiny IndexedDB wrapper that persists the user's `FileSystemDirectoryHandle`
 * across sessions. FSA handles are structured-cloneable which means they
 * survive an IDB round-trip — that's the whole reason IDB is here (instead of
 * chrome.storage, which only accepts JSON).
 *
 * Single key → single handle. No versioning beyond the db schema version.
 */

const DB_NAME = "terminal";
const DB_VERSION = 1;
const STORE = "handles";
const KEY = "data-directory";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB.open failed"));
  });
}

export async function saveDirectoryHandle(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IDB put failed"));
  });
  db.close();
}

export async function loadDirectoryHandle(): Promise<
  FileSystemDirectoryHandle | null
> {
  const db = await openDb();
  try {
    return await new Promise<FileSystemDirectoryHandle | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(KEY);
        req.onsuccess = () => {
          const v = req.result as FileSystemDirectoryHandle | undefined;
          resolve(v ?? null);
        };
        req.onerror = () =>
          reject(req.error ?? new Error("IDB get failed"));
      },
    );
  } finally {
    db.close();
  }
}

export async function clearDirectoryHandle(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IDB delete failed"));
  });
  db.close();
}
