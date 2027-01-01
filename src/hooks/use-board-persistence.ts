import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { applyResets, BOARD_FORMAT, onlyTabDiffers, openOnStart, type BoardState } from "@/lib/board-state";
import { mergeBoards, sameBoard } from "@/lib/board-merge";
import { diffBoard, patchBoard, type PatchStep } from "@/lib/board-patch";
import { LIVE_LIMIT } from "@/lib/presence-rules";
import { deleteDraft, draftsKept, dropDraft, keepDraft, leftoverDrafts } from "@/lib/board-drafts";
import { cacheBoard, readCachedBoard, saveStamp } from "@/lib/board-cache";
import { fullPictures, lastSlot, lightPictures, OutdatedPageError, readSave, rememberSlot, SaveConflictError, slotVersion, writeSave } from "@/lib/local-saves";

/**
 * What the editing tab shows other screens between saves: its changes since save `base`. `prev` is the step from the
 * save before it, so a screen that followed along moves on to the new save without reading the whole board.
 */
type Live = { format: number; slot: number; base: number; patch: PatchStep[]; prev?: PatchStep[] };

export type SaveStatus = "loading" | "saving" | "saved" | "error" | "conflict";

/**
 * Opens the slot this browser last used (slot 1 the first time), then autosaves every
 * change to that slot. Writes are queued so manual saves and autosaves never overlap.
 *
 * Instant start: this device keeps a copy of the last board it saved or opened (board-cache). It is
 * shown as soon as the page starts; when the real save answers, a matching stamp means nothing changed,
 * a newer save replaces it (or is merged with edits made meanwhile). Autosave waits for the real save.
 *
 * Nothing typed is ever only in memory for long: unsaved edits are also kept on this device (board-drafts)
 * until the slot has them, failed saves retry by themselves, and edits left by a closed page are merged back in.
 *
 * With cloud saving, each write says which version it was based on. If another browser saved in between, its
 * save is merged into what's on screen (board-merge) and saving carries on; nobody is asked. Newer saves are
 * pulled in the same way: every few seconds while edits are happening somewhere, every 15 seconds otherwise,
 * and when the tab is shown again. Saving and pulling take turns, so neither works from a stale version.
 */
const POLL_MS = 15_000;
const BUSY_POLL_MS = 4_000;
const BUSY_FOR_MS = 120_000;
const DRAFT_MS = 250;
const PAUSE_MS = 700;
const STEADY_MS = 4_000; // typing without a pause is still saved this often, so other tabs can follow
const RETRY_MS = [2_000, 5_000, 15_000, 30_000];
export function useBoardPersistence(snapshot: BoardState, onRestore: (board: BoardState) => void, onMerge: (update: (board: BoardState) => BoardState) => void = () => {},
  /** viewing: this tab is view only. onLive: there is something new to show on other screens. */
  options: { viewing?: () => boolean; onLive?: (message: () => string | null) => void } = {}) {
  const hooks = useRef(options);
  hooks.current = options;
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
  /** Boards whose save failed without an answer: one may have arrived anyway, and is then our own edit, not someone else's. */
  const unsure = useRef<BoardState[]>([]);
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef<Promise<void> | null>(null);
  const failures = useRef(0);
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busyUntil = useRef(0);
  /** The last save made here: from which board to which. */
  const lastStep = useRef<{ version: number; from: BoardState; to: BoardState } | null>(null);
  /** While following another tab: the board as saved in the slot, without the live changes on screen. */
  const followed = useRef<BoardState | null>(null);
  const incoming = useRef<string | null>(null);
  const unsavedSince = useRef<number | null>(null);
  const leaving = useRef(false);
  /** Drafts of closed pages that were merged in here; removed from this device once the slot has them. */
  const recovered = useRef<string[]>([]);
  /** The cached board shown before the real save answered (null once reconciled, or if none was shown). */
  const early = useRef<{ board: BoardState; stamp: string } | null>(null);
  const [ready, setReady] = useState(false);
  /** Keeps this device's copy in step with a board that is now stored in the slot. */
  const remember = (target: number, board: BoardState, version: number, savedAt?: string | undefined) => cacheBoard({ slot: target, board, stamp: saveStamp(version, savedAt) });

  const applyLoaded = (target: number, loaded: { board: BoardState; version: number; saved_at?: string | undefined } | null, show = loaded?.board) => {
    early.current = null; followed.current = null;
    if (loaded && show) {
      remember(target, loaded.board, loaded.version, loaded.saved_at);
      // Overdue scheduled resets are applied before the board is shown; autosave then stores them.
      const board = applyResets(show, new Date()) ?? show;
      latest.current = board; restore.current(board); version.current = loaded.version;
      saved.current = show;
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
    if (latest.current === early.current?.board || latest.current === shown.board) {
      // Newer content and nothing touched here yet: still the start tab (or, without one, the tab on screen).
      applyLoaded(target, loaded, openOnStart(mergeBoards(shown.board, shown.board, loaded.board)));
      return;
    }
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
      const start = openOnStart(copy.board);
      shown = { board: start, stamp: copy.stamp };
      const board = applyResets(start, new Date()) ?? start;
      early.current = { board, stamp: copy.stamp };
      latest.current = board; restore.current(board); setReady(true);
    });
    const real = readSave(target);
    // The cached copy goes up first whenever it is ready first; the real save is applied after it either way.
    void cached.then(() => real).then(loaded => {
      if (cancelled) return;
      if (shown) reconcile(target, shown, loaded); else applyLoaded(target, loaded, loaded ? openOnStart(loaded.board) : undefined);
      return recover(target, () => cancelled);
    }, () => {
      // Never autosave over a slot that could not be read; the person picks a slot instead.
      if (cancelled) return;
      setReady(true);
      // Edits made on this device's copy stay in its draft and are merged in on the next visit.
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
  /** Runs saving and pulling one after the other. */
  const exclusive = <T,>(job: () => Promise<T>): Promise<T> => {
    const task = turn.current.then(job, job);
    turn.current = task.catch(() => {});
    return task;
  };
  /** After a save or merge: nothing left to store when the screen matches the slot. */
  const settle = () => {
    if (!saved.current || !sameBoard(latest.current, saved.current)) return false;
    saved.current = latest.current;
    dropDraft();
    recovered.current.splice(0).forEach(id => void deleteDraft(id));
    setStatus("saved"); setError("");
    return true;
  };
  /** Reads the newest save of the slot and merges it into what's on screen. */
  const pullRemote = async (target: number) => {
    const loaded = await readSave(target);
    if (!loaded || activeSlot.current !== target) return;
    const theirs = loaded.board;
    const base = unsure.current.find(board => sameBoard(board, theirs)) ?? saved.current ?? theirs;
    unsure.current = []; followed.current = null;
    saved.current = theirs; version.current = loaded.version; conflict.current = false;
    remember(target, theirs, loaded.version, loaded.saved_at);
    // Rendered right away, so the next save can never send a board without these edits.
    flushSync(() => merge.current(board => mergeBoards(base, board, theirs)));
    if (!settle()) { setStatus("saving"); setError(""); }
  };
  /** Stores what's on screen; on a conflict merges first and tries again. Calls made meanwhile share one follow-up run. */
  const sync = (): Promise<void> => waiting.current ??= exclusive(async () => {
    waiting.current = null;
    clearTimeout(retry.current);
    let board = latest.current;
    const target = activeSlot.current;
    try {
      for (let attempt = 0; attempt < 6; attempt++) {
        board = latest.current;
        if (target === null || activeSlot.current !== target || conflict.current || board === saved.current) return;
        if (settle()) return; // only another tab was opened, or an edit was undone again
        try {
          const result = await write({ slot: target, snapshot: board, overwrite: true, baseVersion: version.current });
          if (activeSlot.current !== target) return;
          lastStep.current = saved.current && result.version === version.current + 1 ? { version: result.version, from: saved.current, to: board } : null;
          saved.current = board; version.current = result.version; followed.current = null; failures.current = 0; unsure.current = [];
          remember(target, board, result.version, result.saved_at);
          hooks.current.onLive?.(liveMessage);
          setError("");
          if (!settle()) setStatus("saving"); // newer edits have their own timer
          return;
        } catch (err) {
          if (!(err instanceof SaveConflictError)) throw err;
          await pullRemote(target);
        }
      }
      throw new Error("Other devices kept saving first.");
    } catch (err) {
      if (activeSlot.current !== target) return;
      if (err instanceof OutdatedPageError) { conflict.current = true; setStatus("error"); setError(err.message); return; }
      unsure.current = [...unsure.current, board].slice(-4);
      setStatus("error"); setError("Not saved yet. Your edits are kept on this device; trying again…");
      retry.current = setTimeout(() => void sync(), RETRY_MS[Math.min(failures.current++, RETRY_MS.length - 1)]);
    }
  });
  /** Puts a newer save from another tab or device on screen, if there is one. */
  const pullLatest = async () => {
    const target = activeSlot.current;
    if (target === null || conflict.current || (await slotVersion(target)) <= version.current) return;
    await exclusive(async () => {
      // A save of our own may have finished while waiting for the turn.
      if (activeSlot.current !== target || conflict.current || (await slotVersion(target)) <= version.current) return;
      busyUntil.current = Date.now() + BUSY_FOR_MS;
      await pullRemote(target);
    });
  };
  /** The newest changes for other screens, or null when they have to wait for the save. */
  const liveMessage = () => {
    const slot = activeSlot.current, base = version.current, step = lastStep.current;
    if (slot === null || !saved.current || base === 0 || conflict.current) return null;
    const live: Live = { format: BOARD_FORMAT, slot, base, patch: diffBoard(saved.current, latest.current) };
    const pack = (value: Live) => JSON.stringify(lightPictures(value));
    const full = step?.version === base ? pack({ ...live, prev: diffBoard(step.from, step.to) }) : pack(live);
    const text = full.length > LIVE_LIMIT ? pack(live) : full;
    return text.length > LIVE_LIMIT ? null : text;
  };
  /** Shows another tab's newest changes in this view-only one. They count as saved here: saving them is that tab's job. */
  const follow = async (message: string) => {
    const queued = incoming.current !== null;
    incoming.current = message;
    if (queued) return; // the one already waiting takes the newest
    const behind = await exclusive(async () => {
      const text = incoming.current!;
      incoming.current = null;
      const live = await fullPictures(JSON.parse(text)) as Live;
      if (!hooks.current.viewing?.() || activeSlot.current !== live.slot || live.format !== BOARD_FORMAT || conflict.current || !saved.current || !clean()) return false;
      if (live.base < version.current) return false;
      let base = followed.current ?? saved.current, next: BoardState;
      try {
        if (live.base !== version.current) {
          if (live.base !== version.current + 1 || !live.prev) return true;
          base = patchBoard(base, live.prev);
        }
        next = patchBoard(base, live.patch);
      } catch { return true; }
      version.current = live.base; followed.current = base;
      const before = saved.current;
      busyUntil.current = Date.now() + BUSY_FOR_MS;
      if (!sameBoard(before, next)) flushSync(() => merge.current(board => saved.current = mergeBoards(before, board, next)));
      saved.current = latest.current;
      return false;
    });
    if (behind) await pullLatest();
  };
  const adopt = () => {
    const stored = followed.current;
    followed.current = null;
    if (!stored || sameBoard(stored, latest.current)) return;
    saved.current = stored; setStatus("saving");
    void sync();
  };
  /** Whether the slot has everything that is on screen. */
  const clean = () => {
    const stored = activeSlot.current === null ? early.current?.board : saved.current;
    return !stored || sameBoard(latest.current, stored);
  };
  /** Keeps unsaved edits on this device, together with the saved board they were made on. */
  const draft = () => {
    const board = latest.current;
    if (activeSlot.current !== null) { if (saved.current && board !== saved.current) keepDraft(activeSlot.current, saved.current, board); }
    else if (early.current && board !== early.current.board) keepDraft(lastSlot(), early.current.board, board);
  };
  /** Merges in edits that a closed page on this device never got to save. */
  const recover = async (target: number, cancelled: () => boolean) => {
    const drafts = await leftoverDrafts(target);
    if (!drafts.length) return;
    await exclusive(async () => {
      if (cancelled() || activeSlot.current !== target) return;
      for (const left of drafts) {
        flushSync(() => merge.current(board => mergeBoards(left.base, board, left.board)));
        recovered.current.push(left.id);
      }
      settle();
    });
  };
  // Every change is kept on this device at once and autosaves (debounced) to the active slot.
  useEffect(() => {
    const board = latest.current;
    if (board === (slot === null ? early.current?.board : saved.current)) { if (slot !== null) setStatus(s => s === "saving" ? "saved" : s); return; }
    const stored = slot === null ? early.current?.board : saved.current;
    if (stored && onlyTabDiffers(board, stored)) {
      // Opening another tab is not an edit. sync() still looks, in case an undone edit is being saved right now.
      if (slot === null) return;
      const timer = setTimeout(() => void sync(), PAUSE_MS);
      return () => clearTimeout(timer);
    }
    const keep = setTimeout(draft, DRAFT_MS);
    if (slot === null || conflict.current) return () => clearTimeout(keep);
    busyUntil.current = Date.now() + BUSY_FOR_MS;
    setStatus("saving");
    hooks.current.onLive?.(liveMessage);
    unsavedSince.current ??= Date.now();
    const timer = setTimeout(() => { unsavedSince.current = null; void sync(); }, Math.max(0, Math.min(PAUSE_MS, unsavedSince.current + STEADY_MS - Date.now())));
    return () => { clearTimeout(keep); clearTimeout(timer); };
  }, [snapshot, slot]);

  // Leaving the page (or locking the phone): don't wait for the timers. Back online: save right away.
  useEffect(() => {
    const leave = () => { if (document.visibilityState === "hidden") { draft(); void sync(); } };
    const online = () => void sync();
    const hide = () => draft();
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", hide);
    window.addEventListener("online", online);
    return () => { clearTimeout(retry.current); document.removeEventListener("visibilitychange", leave); window.removeEventListener("pagehide", hide); window.removeEventListener("online", online); };
  }, []);

  // While visible, and when the tab is shown again: pull in newer saves from other browsers.
  useEffect(() => {
    let checking = false, last = 0;
    const check = async () => {
      const target = activeSlot.current;
      if (document.visibilityState !== "visible" || checking || target === null || conflict.current) return;
      checking = true; last = Date.now();
      try {
        await pullLatest();
      } catch { /* Offline or unavailable: keep working with what's on screen. */ }
      finally { checking = false; }
    };
    const timer = window.setInterval(() => { if (Date.now() - last >= (Date.now() < busyUntil.current ? BUSY_POLL_MS : POLL_MS) - 50) void check(); }, BUSY_POLL_MS);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); window.removeEventListener("online", check); };
  }, []);

  // Warn before closing the page while a change has not been saved yet.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (!leaving.current && activeSlot.current !== null && !clean()) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const flush = async () => { await turn.current; await queue.current.catch(() => {}); };
  const selectSlot = (target: number, board: BoardState, loadedVersion = 0, savedAt?: string | undefined) => {
    remember(target, board, loadedVersion, savedAt);
    followed.current = null; lastStep.current = null;
    activeSlot.current = target;
    saved.current = board;
    version.current = loadedVersion;
    conflict.current = false;
    clearTimeout(retry.current); failures.current = 0; unsure.current = []; recovered.current = [];
    dropDraft();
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
  const saveNow = async () => {
    if (activeSlot.current === null || conflict.current || latest.current === saved.current) return;
    await sync();
    if (latest.current !== saved.current) throw new Error("Could not save your latest edits yet. Try again in a moment.");
  };
  /** The page is about to be closed for the user: what is still unsaved goes in its draft, and nothing asks to stay. */
  const letGo = async () => { leaving.current = true; if (!clean()) draft(); await draftsKept(); };
  return { slot, status, ready, selectSlot, write, flush, error, resolveConflict, saveNow, pullLatest, clean, follow, adopt, letGo };
}
