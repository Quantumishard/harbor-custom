const DB_NAME = "harbor-local-library";
const DB_VERSION = 1;
const STORE = "library";
const ENTRIES_KEY = "entries";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    // A database that did not open now may open the next time it is asked for.
    const fail = () => {
      dbPromise = null;
      resolve(null);
    };
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = fail;
    request.onblocked = fail;
  });
  return dbPromise;
}

/** The stored entries, or null when they are out of reach. Not the same as none: a library written
 *  then would replace them all. */
export async function loadLocalLibraryStore<T>(): Promise<T[] | null> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(ENTRIES_KEY);
      request.onsuccess = () =>
        resolve(Array.isArray(request.result) ? (request.result as T[]) : []);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalLibraryStore<T>(entries: T[]): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(entries, ENTRIES_KEY);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
