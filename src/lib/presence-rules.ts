/**
 * Who has the board open, and which one tab may edit it. Pure rules: the server runs them on the shared state
 * (cloud-saves.functions.ts), the tests run the very same ones.
 *
 * A tab asking to take over gets it at once when the editing tab has saved everything and nobody is typing there
 * (busy = false), or is gone. Otherwise the request waits: the editing tab stops, saves its last edits and yields.
 */
/** browser: tabs sharing it talk to each other directly; others go through the cloud. */
export type TabInfo = { id: string; browser?: string | undefined; label: string; hidden: boolean; opened: number; seen: number };
export type PresenceState = { tabs: TabInfo[]; editor: string; busy: boolean; want: string; wantAt: number };
export type CheckIn = { id: string; browser?: string | undefined; label: string; hidden: boolean; opened: number; busy: boolean; action: "" | "take" | "yield" | "cancel" | "leave" };

/** Tabs not heard from for this long are gone (hidden tabs only get about one timer a minute). */
export const GONE_MS = 150_000;
/** An editing tab with unsaved work checks in every few seconds; this much silence means it crashed or lost its connection. */
export const SILENT_MS = 20_000;
/** Longest a takeover waits. Later edits of the old tab are still merged in when they arrive. */
export const WAIT_MS = 20_000;
/** Longest live message, in characters; bigger changes (a new picture) arrive with the save instead. */
export const LIVE_LIMIT = 100_000;
/** A waiting tab asks every second; after this it has given up. */
const ASKING_MS = 8_000;

export const emptyPresence = (): PresenceState => ({ tabs: [], editor: "", busy: false, want: "", wantAt: 0 });

export function checkInTab(before: PresenceState, { action, busy, ...tab }: CheckIn, now: number): PresenceState {
  const { id } = tab;
  const tabs = before.tabs.filter(t => t.id !== id && now - t.seen < GONE_MS);
  if (action !== "leave") tabs.push({ ...tab, seen: now });
  tabs.sort((a, b) => a.opened - b.opened || (a.id < b.id ? -1 : 1));
  const open = (tabId: string) => tabs.some(t => t.id === tabId);
  const silentFor = (tabId: string) => now - (tabs.find(t => t.id === tabId)?.seen ?? 0);
  const state: PresenceState = { ...before, tabs };
  const give = (to: string) => { state.editor = to; state.busy = true; if (state.want === to) state.want = ""; };

  if (state.editor && !open(state.editor)) { state.editor = ""; state.busy = false; }
  if (state.want && (!open(state.want) || silentFor(state.want) > ASKING_MS)) state.want = "";
  if (action === "leave") return state;

  if (action === "cancel" && state.want === id) state.want = "";
  if (action === "yield" && state.editor === id && state.want) give(state.want);
  if (action === "take" && state.editor !== id) {
    const waited = state.want === id && now - state.wantAt > WAIT_MS;
    if (!state.editor || !state.busy || waited || silentFor(state.editor) > SILENT_MS) give(id);
    else if (!state.want) { state.want = id; state.wantAt = now; }
  }
  // Nobody is editing: the first tab someone is looking at takes it, so a single tab never has to ask.
  if (!state.editor && !tab.hidden) give(id);
  if (state.editor === id) state.busy = busy;
  return state;
}

/** Header on answers to a board whose session was ended by the login lock (site-password.ts). */
export const LOGGED_OUT = "x-glow-logged-out";
/** Answers 401 once the board's session is over, 404 when the site has no password. */
export const SESSION_PATH = "/__login/session";
