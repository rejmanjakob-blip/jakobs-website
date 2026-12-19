import { cloudLeave, cloudPresence } from "@/lib/cloud-saves.functions";
import type { CheckIn, TabInfo } from "@/lib/presence-rules";

/**
 * This tab's side of "one tab edits at a time" (rules: presence-rules.ts). Every open board checks in with the
 * cloud; tabs of the same browser also nudge each other directly, so a handover there doesn't wait for a timer.
 *
 * Handover: the old tab stops accepting edits, saves what it has, and only then yields; the new tab first loads
 * that save, then starts editing. Board merging stays underneath as a safety net and nothing ever gates saving.
 *
 * unknown: no answer yet, off: no cloud (both edit freely) · editor · handing: saving before giving it away ·
 * receiving: loading the other tab's last save · viewer.
 */
export type Role = "unknown" | "off" | "editor" | "handing" | "receiving" | "viewer";
export type Presence = { role: Role; tabs: TabInfo[] | null; editor: string; asking: "" | "prompt" | "waiting"; lostTo: string };
/** What the saving side offers (use-board-persistence.ts). */
export type SaveLink = { clean: () => boolean; saveNow: () => Promise<void>; pullLatest: () => Promise<void> };
type Action = Exclude<CheckIn["action"], "leave">;

const IDLE_MS = 15_000;
const BUSY_MS = 5_000;
const HIDDEN_MS = 60_000; // browsers slow hidden tabs down to about one timer a minute anyway
const ASK_MS = 1_000;
const TYPING_MS = 10_000; // edits this recent count as still being made
const PULL_LIMIT_MS = 8_000;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function tabLabel(agent: string, host: string) {
  const browser = /Claude\//.test(agent) ? "Claude app" : /Edg/.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox|FxiOS/.test(agent) ? "Firefox"
    : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "Browser";
  const device = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows"
    : /Mac OS/.test(agent) ? "Mac" : /Linux/.test(agent) ? "Linux" : "";
  return `${browser}${device ? ` on ${device}` : ""}${/^(localhost|127\.)/.test(host) ? " (local copy)" : ""}`;
}

export function createPresence() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  let state: Presence = { role: "unknown", tabs: null, editor: "", asking: "", lostTo: "" };
  const listeners = new Set<() => void>();
  const set = (change: Partial<Presence>) => { state = { ...state, ...change }; listeners.forEach(listener => listener()); };

  let link: SaveLink | null = null;
  let channel: BroadcastChannel | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = true, running = false, again = false, next: Action = "";
  let opened = 0, lastInput = -Infinity, reportedBusy = false;
  const tell = (message: "want" | "changed" | "left" | "saved") => { try { channel?.postMessage(message); } catch { /* Closed: the timers still do it. */ } };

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

  const receive = async () => {
    set({ role: "receiving" });
    // The old tab's last save goes on screen before the first edit here.
    await Promise.race([link?.pullLatest().catch(() => {}), sleep(PULL_LIMIT_MS)]);
    if (state.role !== "receiving") return;
    set({ role: "editor", asking: "", lostTo: "" });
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

  const apply = (answer: { editor: string; want: string; tabs: TabInfo[] }, sent: Action) => {
    const mine = answer.editor === id, { role } = state;
    set({ tabs: answer.tabs, editor: answer.editor });
    if (mine) {
      if (role === "unknown") { set({ role: "editor" }); tell("changed"); }
      else if (role === "viewer") void receive();
      else if (role === "handing" && (!answer.want || sent === "yield")) set({ role: "editor" }); // the other tab gave up
      else if (role === "editor" && answer.want) void hand();
      return;
    }
    if (role !== "viewer") set({ role: "viewer", lostTo: role === "unknown" ? "" : answer.tabs.find(tab => tab.id === answer.editor)?.label ?? "Another tab" });
    if (sent === "yield") tell("changed");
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
        const answer = await cloudPresence({ data: { id, label: tabLabel(navigator.userAgent, location.hostname), hidden: document.hidden, opened, busy: reportedBusy, action: sent } });
        if (stopped) break;
        if (!answer) set({ role: "off", tabs: null, asking: "" }); else apply(answer, sent);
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
    stopped = false; opened ||= Date.now();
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
      if (event.type === "pointermove" && !(event as PointerEvent).buttons) return;
      active();
    };
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("glow-presence");
      channel.onmessage = ({ data }) => {
        if (data === "saved") void link?.pullLatest().catch(() => {});
        else if (data === "left") setTimeout(() => void checkIn(), 700); // its goodbye reaches the cloud first
        else if (data === "changed" || state.role === "editor") void checkIn();
      };
    }
    const inputs = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    inputs.forEach(name => window.addEventListener(name, input, { capture: true, passive: true }));
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    void checkIn();
    return () => {
      leave(); stopped = true; again = false;
      inputs.forEach(name => window.removeEventListener(name, input, { capture: true }));
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
      channel?.close(); channel = null;
    };
  };

  return {
    id, start,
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
    saved: () => tell("saved"),
  };
}
export type PresenceStore = ReturnType<typeof createPresence>;
