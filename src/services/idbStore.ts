export interface IdStore {
  getItem<T = any>(key: string): Promise<T | null>;
  setItem<T = any>(key: string, value: T): Promise<T>;
  removeItem(key: string): Promise<void>;
}

export function createIdbStore(dbName: string, storeName: string): IdStore {
  let dbPromise: Promise<IDBDatabase | null> | null = null;

  const getDb = (): Promise<IDBDatabase | null> => {
    if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const req = window.indexedDB.open(dbName, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName);
            }
          };
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(storeName)) {
              resolve(null);
              return;
            }
            resolve(db);
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return dbPromise;
  };

  return {
    async getItem<T = any>(key: string): Promise<T | null> {
      const db = await getDb();
      if (!db) {
        try {
          const raw = typeof window !== 'undefined' ? window.localStorage.getItem(`${dbName}:${key}`) : null;
          return raw ? (JSON.parse(raw) as T) : null;
        } catch {
          return null;
        }
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = () => resolve((req.result as T) ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    },
    async setItem<T = any>(key: string, value: T): Promise<T> {
      const db = await getDb();
      if (!db) {
        try {
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(`${dbName}:${key}`, JSON.stringify(value));
          }
        } catch {}
        return value;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          const req = tx.objectStore(storeName).put(value, key);
          req.onsuccess = () => resolve(value);
          req.onerror = () => resolve(value);
        } catch {
          resolve(value);
        }
      });
    },
    async removeItem(key: string): Promise<void> {
      const db = await getDb();
      if (!db) {
        try {
          if (typeof window !== 'undefined') window.localStorage.removeItem(`${dbName}:${key}`);
        } catch {}
        return;
      }
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          const req = tx.objectStore(storeName).delete(key);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    },
  };
}
