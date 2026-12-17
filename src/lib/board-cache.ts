import { boardSchema, type BoardState } from "@/lib/board-state";

/**
 * This device's copy of the last board it saved or opened, so the site can show it the moment the page
 * starts, before the real save (cloud, folder or browser slot) has answered. The real save is still the
 * truth: the persistence hook compares stamps and folds in anything newer once it arrives.
 *
 * Kept in its own IndexedDB database so it never touches the browser save slots' database.
 */
export type CachedBoard = { slot: number; board: BoardState; stamp: string };

/** Identifies one stored version of a slot: the cloud version number, or else the time it was saved. */
export function saveStamp(version: number, savedAt: string | undefined): string {
  return version > 0 ? `v${version}` : savedAt ? `t${savedAt}` : "";
}

const DB = "glow-board-cache";
const STORE = "boards";
const KEY = "last";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no IndexedDB"));
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function readCachedBoard(): Promise<CachedBoard | null> {
  try {
    const db = await open();
    const row = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).finally(() => db.close());
    if (!row || typeof row !== "object") return null;
    const { slot, board, stamp } = row as Record<string, unknown>;
    if (typeof slot !== "number" || typeof stamp !== "string" || !stamp) return null;
    // Older copies are migrated like any save; a copy that no longer fits is ignored.
    return { slot, board: boardSchema.parse(board), stamp };
  } catch { return null; }
}

// Writes are coalesced: while one is running only the newest pending board is kept, then written.
let pending: CachedBoard | null = null;
let running = false;
export function cacheBoard(entry: CachedBoard) {
  if (!entry.stamp) return;
  pending = entry;
  if (running) return;
  running = true;
  void (async () => {
    try {
      while (pending) {
        const next = pending; pending = null;
        const db = await open();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).put(next, KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }).finally(() => db.close());
      }
    } catch { pending = null; /* Not caching only means the next visit waits for the save. */ }
    finally { running = false; }
  })();
}
