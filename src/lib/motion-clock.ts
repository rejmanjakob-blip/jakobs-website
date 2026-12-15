import { useEffect, useRef } from "react";

/**
 * One shared clock for every decorative spin (HUD rings, the home emblem sweep, the turning rings in
 * Rig and Money pictures). CSS animations each ask the browser for a fresh frame on every screen refresh
 * (165 a second on a fast laptop screen), and every frame redraws the whole board: that was most of the
 * board's idle CPU and GPU use. Here all spinners turn together in one update at a steady film-like rate:
 *
 * - 30 frames a second while you're using the board;
 * - "rest": after a quiet spell (no mouse, touch or keys) or while the window is in the background, slow
 *   spins tick at 10 a second and the fast HUD rings hold still (at 10 a second they'd only flicker);
 * - nothing at all while the page is hidden or a spinner is off screen (another tab, scrolled away).
 *
 * Angles come from elapsed time, so every spinner keeps its own speed whatever the frame rate.
 */
export const ACTIVE_FPS = 30;
export const REST_FPS = 10;
export const REST_AFTER_MS = 30_000;
/** Spinners faster than this hold still in rest mode. */
const FAST_SECONDS = 1;

type Spinner = { el: HTMLElement; seconds: number; shown: boolean };
const spinners = new Set<Spinner>();
const byElement = new Map<Element, Spinner>();
let observer: IntersectionObserver | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let frame = 0;
let lastInput = 0;
let started = false;
const start = typeof performance === "undefined" ? 0 : performance.now();

/** Angle in degrees for a spinner `seconds` per turn (negative turns backwards) at time `t` ms since start. */
export function spinAngle(seconds: number, t: number) {
  if (!seconds) return 0;
  const turns = (t / 1000 / Math.abs(seconds)) % 1;
  return Math.round((seconds < 0 ? -turns : turns) * 36000) / 100;
}

/** Frames per second the clock should run at, or 0 to stop. */
export function clockRate(state: { hidden: boolean; focused: boolean; idleMs: number; spinners: number }) {
  if (state.hidden || state.spinners === 0) return 0;
  return !state.focused || state.idleMs > REST_AFTER_MS ? REST_FPS : ACTIVE_FPS;
}

const resting = () => !document.hasFocus() || performance.now() - lastInput > REST_AFTER_MS;

function draw() {
  frame = 0;
  const t = performance.now() - start, rest = resting();
  for (const s of spinners) {
    if (!s.shown || (rest && Math.abs(s.seconds) < FAST_SECONDS)) continue;
    s.el.style.transform = `rotate(${spinAngle(s.seconds, t)}deg)`;
  }
}

function schedule() {
  clearTimeout(timer); timer = undefined;
  const fps = clockRate({ hidden: document.hidden, focused: document.hasFocus(), idleMs: performance.now() - lastInput, spinners: [...spinners].filter(s => s.shown).length });
  if (!fps) return;
  timer = setTimeout(() => { if (!frame) frame = requestAnimationFrame(draw); schedule(); }, 1000 / fps);
}

function wake() {
  const wasResting = resting();
  lastInput = performance.now();
  if (wasResting || timer === undefined) schedule();
}

function setup() {
  if (started || typeof window === "undefined") return;
  started = true;
  lastInput = performance.now();
  observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
    for (const entry of entries) { const s = byElement.get(entry.target); if (s) s.shown = entry.isIntersecting; }
    schedule();
  });
  // Any input wakes the clock (passive listeners: they never slow scrolling or typing).
  for (const name of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const) window.addEventListener(name, wake, { passive: true, capture: true });
  window.addEventListener("focus", wake);
  window.addEventListener("blur", schedule);
  document.addEventListener("visibilitychange", schedule);
}

/** Starts turning `el` once per `seconds` (negative: backwards). Returns a function that stops it. */
export function addSpinner(el: HTMLElement, seconds: number) {
  setup();
  const s: Spinner = { el, seconds, shown: observer === null };
  spinners.add(s); byElement.set(el, s);
  el.style.transform = `rotate(${spinAngle(seconds, performance.now() - start)}deg)`;
  observer?.observe(el);
  schedule();
  return () => { spinners.delete(s); byElement.delete(el); observer?.unobserve(el); schedule(); };
}

/** Ref for an element that turns once per `seconds` on the shared clock (0: still). */
export function useSpin<T extends HTMLElement>(seconds: number) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !seconds) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    return addSpinner(el, reduce ? Math.sign(seconds) * Math.max(Math.abs(seconds), 240) : seconds);
  }, [seconds]);
  return ref;
}
