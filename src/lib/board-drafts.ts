import { boardSchema, type BoardState } from "@/lib/board-state";
import { fullPictures, lightPictures } from "@/lib/local-saves";

/**
 * Edits that have not reached the save slot yet, kept on this device so closing the tab, a locked phone
 * or a lost connection never loses them. Each open page has its own draft: the board on screen plus the
 * saved board it started from, so the next page to open can merge exactly those edits in.
 * A page holds a Web Lock while it is alive; a draft whose lock is free was left behind.
 */
type Draft = { id: string; slot: number; base: BoardState; board: BoardState };
const DB = "glow-board-drafts";
const STORE = "drafts";
const lockName = (id: string) => `glow-draft:${id}`;
let own = "";

async function store<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result as T);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// One write at a time; while one runs only the newest request is kept.
let next: (() => Promise<unknown>) | null = null;
let running = false;
let writing: Promise<void> = Promise.resolve();
/** Resolves once every draft asked for so far is on this device. */
export const draftsKept = () => writing;
function enqueue(job: () => Promise<unknown>) {
  next = job;
  if (running) return;
  running = true;
  writing = (async () => {
    while (next) { const now = next; next = null; try { await now(); } catch { /* Storage blocked or full: the cloud save still runs. */ } }
    running = false;
  })();
}

export function keepDraft(slot: number, base: BoardState, board: BoardState) {
  if (typeof indexedDB === "undefined") return;
  if (!own) {
    own = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    void navigator.locks?.request(lockName(own), () => new Promise(() => {})).catch(() => {});
  }
  const id = own;
  enqueue(() => store("readwrite", s => s.put({ id, slot, base: lightPictures(base), board: lightPictures(board) })));
}
export function dropDraft() {
  if (!own || typeof indexedDB === "undefined") return;
  const id = own;
  enqueue(() => store("readwrite", s => s.delete(id)));
}
export async function deleteDraft(id: string) {
  try { await store("readwrite", s => s.delete(id)); } catch { /* Merging it again later changes nothing. */ }
}

/** Drafts for this slot left by pages that are gone. */
export async function leftoverDrafts(slot: number): Promise<Draft[]> {
  if (typeof indexedDB === "undefined") return [];
  const out: Draft[] = [];
  try {
    for (const row of await store<Draft[]>("readonly", s => s.getAll())) {
      if (row.slot !== slot || row.id === own) continue;
      const free = navigator.locks ? await navigator.locks.request(lockName(row.id), { ifAvailable: true }, lock => lock !== null) : true;
      if (!free) continue;
      try {
        out.push({ id: row.id, slot, base: boardSchema.parse(await fullPictures(row.base)), board: boardSchema.parse(await fullPictures(row.board)) });
      } catch { /* Unreadable right now (offline?): left in place for the next visit. */ }
    }
  } catch { /* No drafts to bring back. */ }
  return out;
}
