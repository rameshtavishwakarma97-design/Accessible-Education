import { useEffect, useState } from "react";
import type { OfflineStudyBundle } from "@shared/lessonContract";

export interface StoredOfflineBundle {
  key: string;
  contentId: string;
  language: string;
  savedAt: string;
  bundle: OfflineStudyBundle;
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return isOnline;
}

const DB_NAME = "accessed-offline-packs";
const STORE_NAME = "bundles";
const DB_VERSION = 1;

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Offline storage (IndexedDB) is unavailable in this browser."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open offline storage."));
  });
}

function makeKey(contentId: string, language: string): string {
  return `${contentId}:${language}`;
}

export async function saveOfflineBundle(bundle: OfflineStudyBundle): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put({
      key: makeKey(bundle.contentId, bundle.language),
      contentId: bundle.contentId,
      language: bundle.language,
      savedAt: new Date().toISOString(),
      bundle,
    });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Could not save offline bundle."));
    };
  });
}

export async function loadOfflineBundle(
  contentId: string,
  language?: string
): Promise<{ bundle: OfflineStudyBundle; savedAt: string } | null> {
  try {
    const db = await openOfflineDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);

      if (language) {
        const req = store.get(makeKey(contentId, language));
        req.onsuccess = () => {
          db.close();
          const row = req.result;
          resolve(row ? { bundle: row.bundle, savedAt: row.savedAt } : null);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
        return;
      }

      const allReq = store.getAll();
      allReq.onsuccess = () => {
        db.close();
        const rows: any[] = allReq.result || [];
        const match = rows
          .filter((r) => r.contentId === contentId)
          .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
        resolve(match ? { bundle: match.bundle, savedAt: match.savedAt } : null);
      };
      allReq.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function listOfflineBundles(): Promise<StoredOfflineBundle[]> {
  try {
    const db = await openOfflineDb();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const rows: StoredOfflineBundle[] = (req.result || []).sort((a: any, b: any) =>
          String(b.savedAt || "").localeCompare(String(a.savedAt || ""))
        );
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function removeOfflineBundle(contentId: string, language: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(makeKey(contentId, language));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Could not remove offline bundle."));
    };
  });
}
