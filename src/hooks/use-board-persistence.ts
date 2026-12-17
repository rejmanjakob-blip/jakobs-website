import { useEffect, useRef, useState } from "react";
import { applyResets, mergeBoards, type BoardState } from "@/lib/board-state";
import { cacheBoard, readCachedBoard, saveStamp } from "@/lib/board-cache";
import { lastSlot, OutdatedPageError, readSave, rememberSlot, SaveConflictError, slotVersion, writeSave } from "@/lib/local-saves";

export type SaveStatus = "loading" | "saving" | "saved" | "error" | "conflict";

/**
 * Opens the slot this browser last used (slot 1 the first time), then autosaves every
 * change to that slot. Writes are queued so manual saves and autosaves never overlap.
 *
 * Instant start: this device keeps a copy of the last board it saved or opened (board-cache). It is
 * shown as soon as the page starts; when the real save answers, a matching stamp means nothing changed,
 * a newer save replaces it (or is merged with edits made meanwhile). Autosave waits for the real save.
 *
 * With cloud saving, each write says which version it was based on. If another browser saved in
 * between, its newer save is merged into what's on screen (see mergeBoards) and saving carries on;
 * nobody is asked. Every 15 seconds, and when the tab is shown again, newer saves from other
 * browsers are pulled in the same way. The "which version?" prompt is only a fallback if merging fails.
 */
const POLL_MS = 15_000;
export function useBoardPersistence(snapshot: BoardState, onRestore: (board: BoardState) => void, onMerge: (update: (board: BoardState) => BoardState) => void = () => {}) {
  const [slot, setSlot] = useState<number | null>(null);
  const [status, setStatus] = useState<SaveStatus>("loading");
  const [error, setError] = useState("");
  const latest = useRef(snapshot);
  latest.current = snapshot;
  const activeSlot = useRef<number | null>(null);
  // The board object last written or loaded. Boards are immutable, so comparing references is enough
  // and avoids serializing megabytes of photos on every keystroke.
  const saved = useRef<BoardState | null>(null);
  const version = useRef(0);
  const conflict = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const restore = useRef(onRestore);
  restore.current = onRestore;
  const merge = useRef(onMerge);
  merge.current = onMerge;
  const merging = useRef(false);
  /** The cached board shown before the real save answered (null once reconciled, or if none was shown). */
  const early = useRef<{ board: BoardState; stamp: string } | null>(null);
  const [ready, setReady] = useState(false);
  /** Keeps this device's copy in step with a board that is now stored in the slot. */
  const remember = (target: number, board: BoardState, version: number, savedAt?: string | undefined) => cacheBoard({ slot: target, board, stamp: saveStamp(version, savedAt) });

  const applyLoaded = (target: number, loaded: { board: BoardState; version: number; saved_at?: string | undefined } | null) => {
    early.current = null;
    if (loaded) {
      remember(target, loaded.board, loaded.version, loaded.saved_at);
      // Overdue scheduled resets are applied before the board is shown; autosave then stores them.
      const board = applyResets(loaded.board, new Date()) ?? loaded.board;
      latest.current = board; restore.current(board); version.current = loaded.version;
      saved.current = loaded.board;
    } else { version.current = 0; saved.current = latest.current; }
    conflict.current = false;
    activeSlot.current = target; setSlot(target); setStatus("saved"); setError(""); setReady(true);
  };
  /** The real save answered after the cached copy was shown. */
  const reconcile = (target: number, shown: { board: BoardState; stamp: string }, loaded: { board: BoardState; version: number; saved_at?: string | undefined } | null) => {
    const stamp = loaded ? saveStamp(loaded.version, loaded.saved_at) : "";
    if (!loaded || (stamp && stamp === shown.stamp)) {
      // Same save as the copy on screen: keep the screen as it is (with any edits made meanwhile).
      early.current = null;
      saved.current = loaded ? shown.board : latest.current; version.current = loaded?.version ?? 0; conflict.current = false;
      activeSlot.current = target; setSlot(target); setStatus("saved"); setError("");
      return;
    }
    if (latest.current === early.current?.board || latest.current === shown.board) { applyLoaded(target, loaded); return; }
    // Edited while a newer save was on its way: fold both together; autosave then stores the result.
    early.current = null;
    remember(target, loaded.board, loaded.version, loaded.saved_at);
    saved.current = loaded.board; version.current = loaded.version; conflict.current = false;
    merge.current(board => mergeBoards(shown.board, board, loaded.board));
    activeSlot.current = target; setSlot(target); setStatus("saving"); setError("");
  };

  useEffect(() => {
    let cancelled = false;
    const target = lastSlot();
    let shown: { board: BoardState; stamp: string } | null = null;
    const cached = readCachedBoard().then(copy => {
      if (cancelled || !copy || copy.slot !== target) return;
      shown = { board: copy.board, stamp: copy.stamp };
      const board = applyResets(copy.board, new Date()) ?? copy.board;
      early.current = { board, stamp: copy.stamp };
      latest.current = board; restore.current(board); setReady(true);
    });
    const real = readSave(target);
    // The cached copy goes up first whenever it is ready first; the real save is applied after it either way.
    void cached.then(() => real).then(loaded => {
      if (cancelled) return;
      if (shown) reconcile(target, shown, loaded); else applyLoaded(target, loaded);
    }, () => {
      // Never autosave over a slot that could not be read; the person picks a slot instead.
      if (cancelled) return;
      setReady(true);
      setStatus("error"); setError(`Could not open slot ${target}. Pick a slot to keep saving.`);
    });
    // Never leave the board hidden for long if the save is slow to answer.
    const fallback = window.setTimeout(() => setReady(true), 8000);
    return () => { cancelled = true; window.clearTimeout(fallback); };
  }, []);

  const write = (data: { slot: number; snapshot: BoardState; overwrite: boolean; baseVersion?: number | null }) => {
    const task = queue.current.catch(() => {}).then(() => writeSave(data.slot, data.snapshot, data.overwrite, data.baseVersion ?? null));
    queue.current = task;
    return task;
  };
  /** Pulls the newest save of the active slot and folds it into what's on screen. */
  const pullRemote = async (target: number) => {
    if (merging.current) return;
    merging.current = true;
    try {
      const loaded = await readSave(target);
      if (!loaded || activeSlot.current !== target) return;
      if (latest.current === saved.current) { applyLoaded(target, loaded); return; }
      // Unsaved edits here: merge them with the other browser's save; autosave then writes the result.
      const base = saved.current ?? loaded.board;
      const theirs = loaded.board;
      saved.current = theirs; version.current = loaded.version; conflict.current = false;
      remember(target, theirs, loaded.version, loaded.saved_at);
      merge.current(board => mergeBoards(base, board, theirs));
      setStatus("saving"); setError("");
    } finally { merging.current = false; }
  };
  const autosave = (board: BoardState) => {
    const target = activeSlot.current;
    if (target === null || conflict.current) return;
    write({ slot: target, snapshot: board, overwrite: true, baseVersion: version.current })
      .then(result => {
        if (activeSlot.current !== target) return;
        saved.current = board; version.current = result.version; setError("");
        remember(target, board, result.version, result.saved_at);
        setStatus(latest.current === board ? "saved" : "saving");
      })
      .catch(err => {
        if (err instanceof OutdatedPageError) { conflict.current = true; setStatus("error"); setError(err.message); }
        else if (err instanceof SaveConflictError) {
          pullRemote(target).catch(() => { conflict.current = true; setStatus("conflict"); setError("This board was changed on another device."); });
        }
        else { setStatus("error"); setError("Autosave failed. Your edits are still here."); }
      });
  };
  // Every change autosaves (debounced) to the active slot.
  useEffect(() => {
    if (slot === null || conflict.current) return;
    const board = latest.current;
    if (board === saved.current) { setStatus(s => s === "saving" ? "saved" : s); return; }
    setStatus("saving");
    const timer = setTimeout(() => autosave(board), 700);
    return () => clearTimeout(timer);
  }, [snapshot, slot]);

  // Every 15 seconds while visible, and when the tab is shown again: pull in newer saves from other browsers.
  useEffect(() => {
    let checking = false;
    const check = async () => {
      const target = activeSlot.current;
      if (document.visibilityState !== "visible" || checking || target === null || conflict.current) return;
      checking = true;
      try {
        if ((await slotVersion(target)) > version.current && activeSlot.current === target) await pullRemote(target);
      } catch { /* Offline or unavailable: keep working with what's on screen. */ }
      finally { checking = false; }
    };
    const timer = window.setInterval(check, POLL_MS);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, []);

  // Warn before closing the page while a change has not been saved yet.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (activeSlot.current !== null && latest.current !== saved.current) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const flush = async () => { await queue.current.catch(() => {}); };
  const selectSlot = (target: number, board: BoardState, loadedVersion = 0, savedAt?: string | undefined) => {
    remember(target, board, loadedVersion, savedAt);
    activeSlot.current = target;
    saved.current = board;
    version.current = loadedVersion;
    conflict.current = false;
    rememberSlot(target);
    setSlot(target); setStatus("saved"); setError("");
  };
  /** After a conflict: load the other device's latest board, or overwrite it with what's on screen. */
  const resolveConflict = async (choice: "theirs" | "mine") => {
    const target = activeSlot.current;
    if (target === null) return;
    if (choice === "theirs") { applyLoaded(target, await readSave(target)); return; }
    conflict.current = false; setStatus("saving");
    const board = latest.current;
    const result = await write({ slot: target, snapshot: board, overwrite: true, baseVersion: null });
    saved.current = board; version.current = result.version; setStatus("saved"); setError("");
    remember(target, board, result.version, result.saved_at);
  };
  /** Saves what's on screen to the active slot right away (used before switching slots). */
  const saveNow = async (board: BoardState) => {
    const target = activeSlot.current;
    if (target === null || conflict.current || board === saved.current) return;
    const result = await write({ slot: target, snapshot: board, overwrite: true, baseVersion: version.current });
    saved.current = board; version.current = result.version;
    remember(target, board, result.version, result.saved_at);
  };
  return { slot, status, ready, selectSlot, write, flush, error, resolveConflict, saveNow };
}
