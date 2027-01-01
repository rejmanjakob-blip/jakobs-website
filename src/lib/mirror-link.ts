import { cloudMail } from "@/lib/cloud-saves.functions";
import { createRecorder, type Batch, type Recorder } from "@/lib/mirror-dom";
import { inTime, SHORT_MS } from "@/lib/in-time";
import type { PresenceStore } from "@/lib/presence";

/**
 * Carries the working screen to the screens that mirror it (what is in it: mirror-dom.ts).
 *
 * Tabs of the same browser use a BroadcastChannel. Other devices connect directly (WebRTC): only the introduction goes
 * through the cloud, so a mirror running all day costs nothing. Where a direct connection isn't possible (some office
 * and phone networks) the picture goes through the cloud too, a little slower.
 *
 * The working screen records nothing until someone mirrors it, and every link starts with the whole screen.
 */
type Message = { from: string; to: string; kind: "join" | "answer" | "data" | "alive" | "bye"; text?: string; relay?: boolean };
type Pipe = { send: (text: string) => void; ready: () => boolean; close: () => void };
export type MirrorState = { on: boolean; live: boolean };

const FRAME_MS = 33;
const PIECE = 60_000; // characters in one message
const ALIVE_MS = 10_000;
const LOST_MS = 45_000;
const RELAY_MS = 400;
const DIRECT_MS = 8_000; // to get a direct connection going once both sides know each other
const ANSWER_MS = 25_000; // an idle working screen only looks for messages every 15 s
const RETRY_MS = 1_500;
const FULL = 1_000_000;
const ICE: RTCConfiguration = { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] };

/** Long texts in numbered pieces; the other side notices when one is missing. */
export function cutter(send: (piece: string) => void) {
  let n = 0;
  return (text: string) => { for (let at = 0; at < text.length; at += PIECE) send(`${n++}${at + PIECE < text.length ? "+" : "."}${text.slice(at, at + PIECE)}`); };
}
export function joiner(whole: (text: string) => void, broken: () => void) {
  let next = 0, parts: string[] = [];
  return (piece: string) => {
    const at = piece.search(/[+.]/);
    if (Number(piece.slice(0, at)) !== next++) return broken();
    parts.push(piece.slice(at + 1));
    if (piece[at] === ".") { const text = parts.join(""); parts = []; whole(text); }
  };
}
/** Waits for the addresses this device can be reached at, but not for slow ones. */
const gathered = (pc: RTCPeerConnection) => new Promise<void>(resolve => {
  if (pc.iceGatheringState === "complete") return resolve();
  pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") resolve(); });
  setTimeout(resolve, 2_000);
});

export function createMirror(presence: PresenceStore, { rtc = typeof RTCPeerConnection !== "undefined" } = {}) {
  const me = presence.id;
  let channel: BroadcastChannel | null = null;
  let state: MirrorState = { on: false, live: false };
  const listeners = new Set<() => void>();
  const set = (change: Partial<MirrorState>) => { state = { ...state, ...change }; listeners.forEach(listener => listener()); };
  const near = (message: Message) => { try { channel?.postMessage(message); } catch { /* Closed. */ } };
  const mail = (message: Message) => cloudMail({ data: { to: message.to, messages: [JSON.stringify(message)] } });
  const post = (message: Message) => { if (presence.sameBrowser(message.to)) near(message); else void mail(message).catch(() => {}); };

  // ---- The working screen ----
  const watchers = new Map<string, { pipe: Pipe; heard: number; send: (text: string) => void }>();
  let recorder: Recorder | null = null;
  let ticking: ReturnType<typeof setInterval> | undefined;
  const leave = (id: string) => {
    const watcher = watchers.get(id);
    if (!watcher) return;
    watchers.delete(id);
    watcher.pipe.close();
    if (!watchers.size) { clearInterval(ticking); recorder?.stop(); recorder = null; }
  };
  const share = (batch: Batch | null) => { if (!batch) return; const text = JSON.stringify(batch); watchers.forEach(watcher => watcher.send(text)); };
  const frame = () => {
    const now = Date.now();
    for (const [id, watcher] of watchers) if (now - watcher.heard > LOST_MS) leave(id);
    // A slow connection gets fewer, bigger steps rather than a growing delay.
    if ([...watchers.values()].every(watcher => watcher.pipe.ready())) share(recorder?.changes() ?? null);
  };
  const welcome = (id: string, pipe: Pipe) => {
    leave(id);
    if (!recorder) { recorder = createRecorder(); ticking = setInterval(frame, FRAME_MS); }
    share(recorder.changes()); // everyone is level before the newcomer gets the whole screen
    const send = cutter(pipe.send);
    watchers.set(id, { pipe, send, heard: Date.now() });
    send(JSON.stringify(recorder.everything()));
  };
  /** From a mirroring screen: still there, or a picture it doesn't have. */
  const heard = (id: string, text: string) => {
    const watcher = watchers.get(id);
    if (!watcher) return;
    watcher.heard = Date.now();
    if (!text) return;
    const data = recorder?.picture(text);
    if (data) watcher.send(JSON.stringify({ picture: [text, data] } satisfies Batch));
  };
  const relayPipe = (to: string): Pipe => {
    let queue: string[] = [], sending = false;
    const run = async () => {
      if (sending) return;
      sending = true;
      while (queue.length) {
        // As many as fit in one request.
        let size = 0, count = 0;
        while (count < queue.length && count < 40 && (count === 0 || size + queue[count]!.length < 1_200_000)) size += queue[count++]!.length;
        const messages = queue.splice(0, count).map(text => JSON.stringify({ from: me, to, kind: "data", text } satisfies Message));
        try { await inTime(SHORT_MS, signal => cloudMail({ data: { to, messages }, signal })); } catch { queue = []; leave(to); break; }
        await new Promise(resolve => setTimeout(resolve, RELAY_MS));
      }
      sending = false;
    };
    return { send: text => { queue.push(text); void run(); }, ready: () => !sending, close: () => { queue = []; } };
  };
  const join = async ({ from, text, relay }: Message, direct: boolean) => {
    if (direct) return welcome(from, { send: piece => near({ from: me, to: from, kind: "data", text: piece }), ready: () => true, close: () => {} });
    if (relay || !text || !rtc) return welcome(from, relayPipe(from));
    const pc = new RTCPeerConnection(ICE);
    pc.ondatachannel = ({ channel: line }) => {
      const open = () => welcome(from, { send: piece => { if (line.readyState === "open") line.send(piece); }, ready: () => line.bufferedAmount < FULL, close: () => pc.close() });
      line.onmessage = ({ data }) => heard(from, String(data));
      line.onclose = () => { pc.close(); if (watchers.get(from)) leave(from); };
      if (line.readyState === "open") open(); else line.onopen = open;
    };
    setTimeout(() => { if (pc.connectionState !== "connected") pc.close(); }, DIRECT_MS * 2);
    try {
      await pc.setRemoteDescription({ type: "offer", sdp: text });
      await pc.setLocalDescription();
      await gathered(pc);
      await mail({ from: me, to: from, kind: "answer", text: pc.localDescription!.sdp });
    } catch { pc.close(); }
  };

  // ---- The mirroring screen ----
  let link: { to: string; say: (text: string) => void; close: () => void } | null = null;
  let show: ((batch: Batch) => void) | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  let direct = rtc;
  const unlink = () => { clearTimeout(again); const old = link; link = null; old?.close(); };
  const retry = (wait = RETRY_MS) => { unlink(); if (!state.on) return; set({ live: false }); again = setTimeout(connect, wait); };
  let deliver: (message: Message) => void = () => {};
  function connect() {
    clearTimeout(again);
    const to = presence.get().editor;
    if (!state.on || !show || document.hidden) return;
    if (!to || to === me || presence.get().role !== "viewer") { again = setTimeout(connect, RETRY_MS); return; }
    unlink();
    let done = false, taking = false, pc: RTCPeerConnection | null = null, line: RTCDataChannel | null = null, last = Date.now();
    const sameBrowser = presence.sameBrowser(to), relay = !sameBrowser && !direct;
    const say = (text: string) => { if (line) { if (line.readyState === "open") line.send(text); } else post({ from: me, to, kind: "alive", text }); };
    const got = joiner(text => {
      last = Date.now();
      try { show?.(JSON.parse(text) as Batch); } catch { return retry(); }
      if (!state.live) set({ live: true });
    }, () => retry());
    const alive = setInterval(() => { say(""); if (state.live && Date.now() - last > LOST_MS) checkEditor(); }, ALIVE_MS);
    const checkEditor = () => { last = Date.now(); if (presence.get().editor !== to) retry(0); };
    // The answer, and in relay mode the picture itself, arrive as mail.
    const take = async () => {
      if (taking) return;
      taking = true;
      while (!done && (relay || (pc && !pc.remoteDescription))) {
        try { (await inTime(SHORT_MS, signal => cloudMail({ data: { take: me }, signal }))).forEach(item => { if (!done) deliver(JSON.parse(item) as Message); }); } catch { /* Offline: the next look tries again. */ }
        await new Promise(resolve => setTimeout(resolve, relay && state.live ? RELAY_MS : 1_000));
      }
      taking = false;
    };
    deliver = message => {
      if (message.from !== to) return;
      if (message.kind === "data") got(message.text ?? "");
      else if (message.kind === "bye") retry();
      else if (message.kind === "answer" && pc && !pc.remoteDescription && message.text) {
        void pc.setRemoteDescription({ type: "answer", sdp: message.text }).catch(() => {});
        setTimeout(() => { if (!done && line?.readyState !== "open") { direct = false; retry(0); } }, DIRECT_MS);
      }
    };
    link = { to, say, close: () => {
      done = true; clearInterval(alive); clearTimeout(patience);
      deliver = () => {};
      if (line) { line.onclose = null; line.close(); } else post({ from: me, to, kind: "bye" });
      pc?.close();
    } };
    const patience = setTimeout(() => { if (state.live) return; direct = rtc && !direct; retry(0); }, sameBrowser ? 4_000 : ANSWER_MS + (relay ? 0 : DIRECT_MS));
    if (sameBrowser || relay) { post({ from: me, to, kind: "join", relay }); if (relay) void take(); return; }
    try { pc = new RTCPeerConnection(ICE); } catch { direct = false; return retry(0); } // switched off in this browser
    line = pc.createDataChannel("mirror");
    line.onmessage = ({ data }) => got(String(data));
    line.onclose = () => { if (!done) retry(); };
    const mine = pc;
    void (async () => {
      try {
        await mine.setLocalDescription();
        await gathered(mine);
        if (done) return;
        await mail({ from: me, to, kind: "join", text: mine.localDescription!.sdp });
        void take();
      } catch { if (!done) { direct = false; retry(); } }
    })();
  }

  const read = (message: Message, direct: boolean) => {
    if (message.to !== me) return;
    if (message.kind === "join") { if (presence.canEdit()) void join(message, direct); else if (direct) near({ from: me, to: message.from, kind: "bye" }); }
    else if (message.kind === "alive") heard(message.from, message.text ?? "");
    else if (message.kind === "bye" && watchers.has(message.from)) leave(message.from);
    else deliver(message);
  };
  const stop = () => { unlink(); show = null; if (state.on) set({ on: false, live: false }); };

  return {
    start: () => {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("glow-mirror");
        channel.onmessage = ({ data }) => read(data as Message, true);
      }
      presence.mail(messages => messages.forEach(text => { try { read(JSON.parse(text) as Message, false); } catch { /* Not for us. */ } }));
      const end = () => { [...watchers.keys()].forEach(id => { near({ from: me, to: id, kind: "bye" }); leave(id); }); unlink(); };
      // In the background nothing is shown, so nothing is sent; coming back starts with the whole screen again.
      const turned = () => { if (!state.on) return; if (document.hidden) { unlink(); set({ live: false }); } else { direct = rtc; connect(); } };
      const role = presence.subscribe(() => {
        const now = presence.get();
        if (watchers.size && now.role === "viewer") [...watchers.keys()].forEach(id => { near({ from: me, to: id, kind: "bye" }); leave(id); });
        if (!state.on) return;
        if (now.role === "editor" || now.role === "receiving") stop();
        else if (link && now.editor && now.editor !== link.to) retry(0);
      });
      window.addEventListener("pagehide", end);
      document.addEventListener("visibilitychange", turned);
      return () => { role(); end(); window.removeEventListener("pagehide", end); document.removeEventListener("visibilitychange", turned); channel?.close(); channel = null; };
    },
    get: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** Starts mirroring the working screen; the view (mirror-view.tsx) then says where to show it. */
    follow: () => { if (presence.get().role === "viewer") { direct = rtc; set({ on: true, live: false }); } },
    attach: (player: (batch: Batch) => void) => { show = player; connect(); return () => { if (show === player) { show = null; unlink(); } }; },
    /** Asks the working screen for a picture this device doesn't have. */
    ask: (key: string) => link?.say(key),
    stop,
    watched: () => watchers.size,
  };
}
export type MirrorStore = ReturnType<typeof createMirror>;
