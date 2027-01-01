import { cloudLeave, cloudLivePull, cloudLivePush, cloudPresence } from "@/lib/cloud-saves.functions";
import { LOGGED_OUT, SESSION_PATH, type CheckIn, type TabInfo } from "@/lib/presence-rules";
import { inTime, SHORT_MS } from "@/lib/in-time";

/**
 * This tab's side of "one tab edits at a time" (rules: presence-rules.ts). Every open board checks in with the
 * cloud; tabs of the same browser also nudge each other directly, so a handover there doesn't wait for a timer.
 *
 * Handover: the old tab stops accepting edits, saves what it has, and only then yields; the new tab first loads
 * that save, then starts editing. Board merging stays underneath as a safety net and nothing ever gates saving.
 *
 * Edits show on the other screens as they happen: same browser directly, other devices through one small cloud
 * value that is written and read quickly only while someone edits. The saves behind it stay the truth.
 *
 * When the login locks (three wrong passwords), every open board saves, keeps on the device what could not be saved,
 * and reloads to the locked page.
 *
 * unknown: no answer yet, off: no cloud (both edit freely) · editor · handing: saving before giving it away ·
 * receiving: loading the other tab's last save · viewer.
 */
export type Role = "unknown" | "off" | "editor" | "handing" | "receiving" | "viewer";
export type Presence = { role: Role; tabs: TabInfo[] | null; editor: string; asking: "" | "prompt" | "waiting"; lostTo: string };
/** What the saving side offers (use-board-persistence.ts). */
export type SaveLink = { clean: () => boolean; saveNow: () => Promise<void>; pullLatest: () => Promise<void>;
  /** Shows the editing tab's newest changes. */ follow: (message: string) => Promise<void>;
  /** This tab now edits: changes that were only followed here and never saved become its own. */ adopt: () => void;
  /** The page closes now: keeps unsaved edits on this device. */ letGo: () => Promise<void> };
type Action = Exclude<CheckIn["action"], "leave">;

const IDLE_MS = 15_000;
const BUSY_MS = 2_000; // also how soon a device that just opened the board is noticed while editing
const HIDDEN_MS = 60_000; // browsers slow hidden tabs down to about one timer a minute anyway
const ASK_MS = 1_000;
const TYPING_MS = 10_000; // edits this recent count as still being made
const PULL_LIMIT_MS = 8_000;
const LAST_SAVE_MS = 10_000; // for the save before a logout
const KEEP_MS = 3_000;
const SESSION_MS = 3_000; // how often a board in use asks whether it is still logged in
const SESSION_HIDDEN_MS = 15_000;
const IN_USE_MS = 5 * 60_000; // after this the 15 s check-ins are enough (the host counts every request)
const NEAR_MS = 100; // between live updates to tabs of this browser
const FAR_MS = 300; // between live updates to other devices
/** How often a watching screen looks for news from another device: [time since the last change, pause]. */
const WATCH: [number, number][] = [[300_000, 300], [Infinity, 3_000]];
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function tabLabel(agent: string, host: string) {
  const browser = /Claude\//.test(agent) ? "Claude app" : /Edg/.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox|FxiOS/.test(agent) ? "Firefox"
    : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "Browser";
  const device = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows"
    : /Mac OS/.test(agent) ? "Mac" : /Linux/.test(agent) ? "Linux" : "";
  return `${browser}${device ? ` on ${device}` : ""}${/^(localhost|127\.)/.test(host) ? " (local copy)" : ""}`;
}

/** Ticks on time in background tabs too: browsers slow down a hidden page's timers, but not its worker's. */
function steadyTimer(ms: number, tick: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: "text/javascript" }));
    const worker = new Worker(url);
    worker.onmessage = tick;
    return () => { worker.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const timer = setInterval(tick, ms);
    return () => clearInterval(timer);
  }
}

/** Shared by the tabs of one browser. Without storage every tab counts as its own device and goes through the cloud. */
function browserId() {
  const made = Math.random().toString(36).slice(2, 12);
  try {
    const kept = localStorage.getItem("glow-board:browser");
    if (kept) return kept;
    localStorage.setItem("glow-board:browser", made);
    return made;
  } catch { return made; }
}

export function createPresence(reload = () => window.location.reload()) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  let state: Presence = { role: "unknown", tabs: null, editor: "", asking: "", lostTo: "" };
  const listeners = new Set<() => void>();
  const set = (change: Partial<Presence>) => { state = { ...state, ...change }; listeners.forEach(listener => listener()); };

  let link: SaveLink | null = null;
  let channel: BroadcastChannel | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = true, running = false, again = false, next: Action = "";
  let browser = "";
  let opened = 0, lastInput = -Infinity, reportedBusy = false;
  const tell = (message: "want" | "changed" | "left" | "logout" | { live: string }) => { try { channel?.postMessage(message); } catch { /* Closed: the timers still do it. */ } };

  const busy = () => (link ? !link.clean() : false) || (!document.hidden && Date.now() - lastInput < TYPING_MS);
  const schedule = () => {
    clearTimeout(timer);
    if (stopped || state.role === "off") return;
    const wait = next || state.asking === "waiting" ? ASK_MS : document.hidden ? HIDDEN_MS : state.role === "editor" && reportedBusy ? BUSY_MS : IDLE_MS;
    timer = setTimeout(() => void checkIn(), wait);
  };

  /** Someone is working here: an editing tab that last said "idle" corrects that right away, so a takeover waits for its save. */
  const active = () => {
    lastInput = Date.now();
    if (state.role === "editor" && !reportedBusy) { reportedBusy = true; void checkIn(); }
  };

  // ---- Live edits, sending ----
  let make: (() => string | null) | null = null;
  const faraway = () => state.tabs?.some(tab => tab.id !== id && tab.browser !== browser) ?? false;
  /** Sends at once, then at most every `gap` ms, always ending with the newest. */
  const sender = (gap: number, wanted: () => boolean, send: (message: string) => unknown) => {
    let due = false, sending = false;
    const run = async () => {
      if (sending) return;
      sending = true;
      while (due && !stopped && wanted()) {
        due = false;
        const message = make?.();
        if (message) { try { await send(message); } catch { /* The save still brings it. */ } }
        await sleep(gap);
      }
      sending = false;
    };
    return { news: () => { due = true; void run(); }, retry: () => { if (due) void run(); } };
  };
  let sent = 0, seen = "";
  const near = sender(NEAR_MS, () => channel !== null, message => tell({ live: message }));
  const far = sender(FAR_MS, faraway, message => inTime(SHORT_MS, signal => cloudLivePush({ data: { key: `${id}:${++sent}`, message }, signal })));

  // ---- Live edits, watching another device ----
  let watching = false, lastNews = 0;
  const watch = async () => {
    if (watching) return;
    watching = true;
    lastNews = Date.now();
    while (!stopped && state.role === "viewer" && !document.hidden && state.tabs?.find(tab => tab.id === state.editor)?.browser !== browser) {
      try {
        const news = await inTime(SHORT_MS, signal => cloudLivePull({ data: seen, signal }));
        if (news) { seen = news.key; lastNews = Date.now(); if (news.key.startsWith(state.editor)) await link?.follow(news.message); }
      } catch { /* Offline: the next look tries again. */ }
      await sleep(WATCH.find(([since]) => Date.now() - lastNews < since)![1]);
    }
    watching = false;
  };

  // ---- Logged out by the lock ----
  let loggedOut = false;
  const logOut = async () => {
    if (loggedOut || stopped) return;
    loggedOut = true;
    tell("logout");
    const field = document.activeElement;
    if (field instanceof HTMLElement && field.matches("input, textarea, [contenteditable='true']")) field.blur();
    await sleep(0); // the last keystroke reaches the board first
    stopped = true; again = false;
    clearTimeout(timer);
    set({ role: "handing" }); // no more edits here
    await Promise.race([link?.saveNow().catch(() => {}), sleep(LAST_SAVE_MS)]);
    await Promise.race([link?.letGo().catch(() => {}), sleep(KEEP_MS)]);
    reload();
  };
  const sessionFetch = async (url: RequestInfo | URL, init?: RequestInit) => {
    const answer = await fetch(url, init);
    if (answer.status === 401 || answer.headers.has(LOGGED_OUT)) void logOut();
    return answer;
  };

  let asked = 0, noPassword = false;
  /** `touched`: someone is doing something here, so an idle board asks at once instead of at its next check-in. */
  const askSession = async (touched = false) => {
    const now = Date.now();
    if (stopped || noPassword || now - asked < (document.hidden ? SESSION_HIDDEN_MS : SESSION_MS) - 500) return;
    if (!touched && !document.hidden && now - Math.max(lastInput, opened) > IN_USE_MS) return;
    asked = now;
    try { noPassword = (await sessionFetch(SESSION_PATH, { cache: "no-store" })).status === 404; } catch { /* Offline: asked again. */ }
  };

  const receive = async () => {
    set({ role: "receiving" });
    // The old tab's last save goes on screen before the first edit here.
    await Promise.race([link?.pullLatest().catch(() => {}), sleep(PULL_LIMIT_MS)]);
    if (state.role !== "receiving") return;
    set({ role: "editor", asking: "", lostTo: "" });
    link?.adopt();
    tell("changed");
  };
  const hand = async () => {
    const field = document.activeElement;
    if (field instanceof HTMLElement && field.matches("input, textarea, [contenteditable='true']")) field.blur();
    set({ role: "handing" });
    window.dispatchEvent(new Event("board-pinch")); // boxes and pictures stop dragging
    await sleep(0); // the last keystroke reaches the board first
    while (!stopped && state.role === "handing") {
      try { await link?.saveNow(); void checkIn("yield"); return; } catch { await sleep(ASK_MS); }
    }
  };

  let onMail: (messages: string[]) => void = () => {};
  const apply = (answer: { editor: string; want: string; tabs: TabInfo[] }, sent: Action) => {
    const mine = answer.editor === id, { role } = state;
    set({ tabs: answer.tabs, editor: answer.editor });
    far.retry(); // someone started watching since the last edit
    if (mine) {
      if (role === "unknown") { set({ role: "editor" }); tell("changed"); }
      else if (role === "viewer") void receive();
      else if (role === "handing" && (!answer.want || sent === "yield")) set({ role: "editor" }); // the other tab gave up
      else if (role === "editor" && answer.want) void hand();
      return;
    }
    if (role !== "viewer") set({ role: "viewer", lostTo: role === "unknown" ? "" : answer.tabs.find(tab => tab.id === answer.editor)?.label ?? "Another tab" });
    if (sent === "yield") tell("changed");
    void watch();
    if (sent === "take" && answer.want === id) tell("want");
  };

  /** One at a time, so answers are never applied out of order. */
  const checkIn = async (action: Action = "") => {
    if (action) next = action;
    if (stopped || state.role === "off") return;
    if (running) { again = true; return; }
    running = true;
    clearTimeout(timer);
    do {
      again = false;
      const sent: Action = next || (state.asking === "waiting" ? "take" : "");
      next = "";
      try {
        reportedBusy = busy();
        const answer = await inTime(SHORT_MS, signal => cloudPresence({ signal, data: { id, browser, label: tabLabel(navigator.userAgent, location.hostname), hidden: document.hidden, opened, busy: reportedBusy, action: sent }, fetch: sessionFetch }));
        if (stopped) break;
        if (!answer) set({ role: "off", tabs: null, asking: "" });
        else { apply(answer, sent); if (answer.mail?.length) onMail(answer.mail); }
      } catch {
        if (stopped) break;
        if (!next && (sent === "yield" || sent === "cancel")) next = sent;
        set({ tabs: null });
      }
      // A retry after a failure waits for the timer; only news that came in meanwhile goes out at once.
    } while (again && !stopped);
    running = false;
    schedule();
  };

  const start = () => {
    stopped = false; opened ||= Date.now(); browser = browserId();
    // Built ahead of time: a closing page only gets to send a request that is ready to go.
    let goodbye: (() => Promise<unknown>) | null = null;
    void cloudLeave({ data: id, fetch: async (url, init) => {
      goodbye = () => fetch(url, { ...init, keepalive: true });
      throw new Error("kept for later");
    } }).catch(() => {});
    const leave = () => {
      clearTimeout(timer);
      if (state.role === "off") return;
      // If it is cut off anyway, the tab expires by itself.
      void goodbye?.().catch(() => {});
      tell("left");
    };
    const shown = () => {
      void checkIn();
      // Put away: once everything is saved, another tab can take over without waiting for this one.
      if (document.hidden && state.role === "editor" && link) void link.saveNow().catch(() => {}).then(() => checkIn());
    };
    const back = (event: PageTransitionEvent) => { if (event.persisted) void checkIn(); };
    const input = (event: Event) => {
      void askSession(true);
      if (event.type === "pointermove" && !(event as PointerEvent).buttons) return;
      active();
    };
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("glow-presence");
      channel.onmessage = ({ data }) => {
        if (typeof data === "object") { if (state.role === "viewer" && !document.hidden) void link?.follow(data.live).catch(() => {}); }
        else if (data === "logout") void logOut();
        else if (data === "left") setTimeout(() => void checkIn(), 700); // its goodbye reaches the cloud first
        else if (data === "changed" || state.role === "editor") void checkIn();
      };
    }
    const inputs = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    inputs.forEach(name => window.addEventListener(name, input, { capture: true, passive: true }));
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    const stopAsking = steadyTimer(SESSION_MS, () => void askSession());
    void checkIn();
    return () => {
      stopAsking(); leave(); stopped = true; again = false;
      inputs.forEach(name => window.removeEventListener(name, input, { capture: true }));
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
      channel?.close(); channel = null;
    };
  };

  return {
    id, start,
    /** Messages other tabs left for this one, brought by its check-ins (mirror-link.ts). */
    mail: (listener: typeof onMail) => { onMail = listener; },
    sameBrowser: (tab: string) => state.tabs?.find(t => t.id === tab)?.browser === browser,
    get: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    canEdit: () => state.role === "editor" || state.role === "unknown" || state.role === "off",
    /** The board was changed here, however it happened (typing, paste, dictation, a picture that finished loading). */
    edited: active,
    /** An edit was tried in a view-only tab. */
    ask: () => {
      if (state.role !== "viewer" || state.asking) return;
      (document.activeElement as HTMLElement | null)?.blur?.();
      set({ asking: "prompt" });
    },
    takeOver: () => { if (state.role !== "viewer") return; set({ asking: "waiting" }); void checkIn("take"); },
    cancel: () => { const waiting = state.asking === "waiting"; set({ asking: "" }); if (waiting) void checkIn("cancel"); },
    attach: (save: SaveLink) => { link = save; return () => { if (link === save) link = null; }; },
    /** The board or its save changed here: shows it on the other screens. `message` is asked for when it is sent. */
    publish: (message: () => string | null) => { if (state.role !== "editor" && state.role !== "handing") return; make = message; near.news(); far.news(); },
  };
}
export type PresenceStore = ReturnType<typeof createPresence>;
