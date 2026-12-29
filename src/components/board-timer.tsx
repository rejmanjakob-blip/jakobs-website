import { useContext, useEffect, useRef, useState } from "react";
import { SoundContext } from "@/components/background-photos";
import { Button } from "@/components/ui/button";

const KEY = "glow-board:timer";
const MINUTE = 60_000, LONGEST = 24 * 60 * MINUTE, LONGEST_TITLE = 60;
const PRESETS = [5, 15, 25, 45, 60];

/** `end` is the moment a running timer is up; `left` is what remains of one that isn't running. */
type Count = { length: number; end: number | null; left: number; done: boolean };
export type Timer = Count & { title: string };
const ready = (length: number): Count => ({ length, end: null, left: length, done: false });

/** "25" is minutes, "1:30" minutes and seconds, "1:00:00" hours too. Null when it isn't a time. */
export function parseTime(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some(part => !/^\d{1,4}$/.test(part))) return null;
  const [a = 0, b = 0, c = 0] = parts.map(Number);
  const ms = (parts.length === 3 ? a * 3600 + b * 60 + c : a * 60 + b) * 1000;
  return ms > 0 && ms <= LONGEST ? ms : null;
}
export function timeText(ms: number) {
  const total = Math.ceil(Math.max(0, ms) / 1000), hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

/** Kept on this device only, so a running timer survives a reload and every tab of this browser shows the same one. */
function stored(): Timer | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? "null") as Timer | null;
    const time = (n: unknown) => typeof n === "number" && n >= 0 && Number.isFinite(n);
    return t && time(t.length) && t.length > 0 && t.length <= LONGEST && time(t.left) && (t.end === null || time(t.end)) ? { length: t.length, end: t.end, left: t.left, done: t.done === true, title: typeof t.title === "string" ? t.title.slice(0, LONGEST_TITLE) : "" } : null;
  } catch { return null; }
}

/** Calls back after `ms`. Browsers slow the timers of a hidden page by up to a minute, but not those of a worker. */
function onTime(ms: number, call: () => void) {
  const id = setTimeout(call, ms);
  let worker: Worker | undefined, url: string | undefined;
  try {
    url = URL.createObjectURL(new Blob(["onmessage=e=>setTimeout(()=>postMessage(0),e.data)"], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = call;
    worker.postMessage(ms);
  } catch { /* No workers here: the page's own timer does it. */ }
  return () => { clearTimeout(id); worker?.terminate(); if (url) URL.revokeObjectURL(url); };
}

let audio: AudioContext | undefined;
/** Browsers allow sound only after a press, so pressing Start readies it. */
function readySound() {
  try { audio ??= new AudioContext(); if (audio.state !== "running") return audio.resume(); } catch { /* No sound here: the ring still flashes. */ }
  return Promise.resolve();
}
async function chime() {
  const asked = Date.now();
  await readySound().catch(() => {});
  if (!audio || audio.state !== "running" || Date.now() - asked > 3000) return; // sound allowed too late to mean anything
  for (let i = 0; i < 6; i++) {
    const at = audio.currentTime + Math.floor(i / 2) * 0.9 + (i % 2) * 0.18;
    const tone = audio.createOscillator(), volume = audio.createGain();
    tone.type = "sine"; tone.frequency.value = i % 2 ? 1318.5 : 880;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.25, at + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
    tone.connect(volume).connect(audio.destination);
    tone.start(at); tone.stop(at + 0.75);
  }
}

/** Countdown in the bottom left corner: a HUD ring that empties, with its settings in a small panel above it. */
export function BoardTimer() {
  const { allMuted } = useContext(SoundContext);
  const muted = useRef(allMuted); muted.current = allMuted;
  const [timer, setTimer] = useState<Timer>(() => ({ ...ready(25 * MINUTE), title: "" }));
  const title = useRef(timer.title); title.current = timer.title;
  const [now, setNow] = useState(0);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null); // the time while it is being typed
  /** The title stays through starts, resets and new times, until it is changed itself. */
  const save = (count: Count, name = title.current) => {
    const next: Timer = { length: count.length, end: count.end, left: count.left, done: count.done, title: name };
    setNow(Date.now()); setTimer(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* still runs for this visit */ }
  };

  useEffect(() => {
    const read = () => { const saved = stored(); if (saved) { setNow(Date.now()); setTimer(saved); } };
    const changed = (event: StorageEvent) => { if (event.key === KEY) read(); };
    read();
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  const { end, length } = timer;
  useEffect(() => {
    if (end === null) return;
    const late = Date.now() - end;
    const finish = () => {
      if (Date.now() < end) return;
      const saved = stored();
      const heard = saved?.done && saved.end === null; // another tab of this browser got there first
      save({ length, end: null, left: 0, done: true });
      if (!heard && !muted.current && late < 0) void chime(); // silent when it ran out while the page was closed
    };
    if (late >= 0) return finish();
    let tick: ReturnType<typeof setTimeout>;
    const show = () => {
      clearTimeout(tick);
      const at = Date.now();
      setNow(at);
      if (at >= end) finish(); else tick = setTimeout(show, (end - at) % 1000 + 5); // just past the next full second
    };
    show();
    const stop = onTime(end - Date.now() + 5, finish);
    document.addEventListener("visibilitychange", show);
    return () => { clearTimeout(tick); stop(); document.removeEventListener("visibilitychange", show); };
  }, [end, length]);

  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest("[data-board-timer]")) setOpen(false); };
    document.addEventListener("keydown", key); document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", outside); };
  }, [open]);

  const running = end !== null;
  const left = running ? Math.min(length, Math.max(0, end - now)) : timer.left;
  const paused = !running && !timer.done && left < length;
  const text = timeText(left);
  const typed = () => { const ms = draft === null ? null : parseTime(draft); setDraft(null); return ms; };
  const start = () => {
    const ms = typed(), from = ms ? ready(ms) : timer.done ? ready(length) : timer;
    void readySound().catch(() => {});
    save({ ...from, end: Date.now() + from.left });
  };
  const pause = () => save({ length, end: null, left: Math.max(1, end! - Date.now()), done: false });
  const name = timer.title.trim(), named = name ? `, ${name}` : "";
  const around = 2 * Math.PI * 40, part = left / length;

  return <div data-board-timer data-no-subtab-prompt className="board-timer">
    {open && <div role="dialog" aria-labelledby="timer-title" className="timer-panel glow-box">
      <div className="flex items-center justify-between gap-2">
        <h2 id="timer-title" className="text-sm font-semibold uppercase tracking-widest">Timer</h2>
        <Button variant="outline" className="glow-button h-7 px-2 text-[11px]" onClick={() => setOpen(false)}>Close</Button>
      </div>
      <input aria-label="Time" title="25 is minutes, 1:30 is minutes and seconds" className="timer-time" autoComplete="off" readOnly={running} value={draft ?? text}
        onFocus={event => { if (!running) event.currentTarget.select(); }} onChange={event => setDraft(event.target.value)}
        onBlur={() => { const ms = typed(); if (ms) save(ready(ms)); }} onKeyDown={event => { if (event.key === "Enter" && !running) { event.currentTarget.blur(); start(); /* leaving the field saves the time unstarted, so start last */ } }} />
      <input aria-label="Title" placeholder="Title" className="timer-name" autoComplete="off" maxLength={LONGEST_TITLE} value={timer.title}
        onChange={event => save(timer, event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
      <div className="timer-presets" role="group" aria-label="Minutes">
        {PRESETS.map(minutes => <button key={minutes} type="button" aria-label={`${minutes} minutes`} aria-pressed={length === minutes * MINUTE} onClick={() => { setDraft(null); save(ready(minutes * MINUTE)); }}>{minutes}</button>)}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" className="glow-button h-9 flex-1 text-xs" onClick={running ? pause : start}>{running ? "Pause" : paused ? "Resume" : "Start"}</Button>
        <Button variant="outline" className="glow-button h-9 flex-1 text-xs" disabled={!running && !paused && !timer.done} onClick={() => { setDraft(null); save(ready(length)); }}>Reset</Button>
      </div>
    </div>}
    <button type="button" className="timer-ring" data-running={running || undefined} data-done={timer.done || undefined} aria-expanded={open} title={timer.done ? "Time is up: click to clear" : "Timer"}
      aria-label={(timer.done ? "Time is up, clear the timer" : running ? `Timer, ${text} left` : paused ? `Timer, paused at ${text}` : "Timer") + named}
      onClick={() => { if (timer.done) save(ready(length)); else setOpen(value => !value); }}>
      <svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke="currentColor">
        <circle cx="50" cy="50" r="40" strokeWidth="2" opacity="0.3" />
        <circle cx="50" cy="50" r="40" strokeWidth="6" strokeDasharray={`${part * around} ${around}`} transform="rotate(-90 50 50)" />
        <circle className="timer-ticks" cx="50" cy="50" r="31" strokeWidth="4" strokeDasharray="1.2 3.67" opacity="0.8" />
        <path d="M50 50V29" strokeWidth="4" transform={`rotate(${part * 360} 50 50)`} />
        <circle cx="50" cy="50" r="4" fill="currentColor" stroke="none" />
      </svg>
      <span className="timer-label">{timer.done ? "Time's up" : running || paused || name ? <><span className="timer-left">{text}</span>{paused && <span>Paused</span>}</> : "Timer"}</span>
      {name && <span className="timer-title">{name}</span>}
    </button>
    <span role="status" className="sr-only">{timer.done ? "Time is up" : ""}</span>
  </div>;
}
