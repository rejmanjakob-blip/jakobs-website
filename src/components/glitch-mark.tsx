import { useEffect, useState } from "react";

/**
 * Every 5–10 seconds a small, solid "?" in the board's own style (bold white stroke with a soft glow,
 * a thin HUD arc like the rings, a square dot) appears in an empty patch of background with a brief,
 * subtle glitch flicker on the way in and out, 0.25 s in all. It is only placed where it overlaps no box, title, button, picture or
 * control; if no empty spot is found it skips that turn. It never blocks taps, skips while the page is
 * hidden, and is left out for people whose device asks for reduced motion.
 */
const SHOW_MS = 250;
const MARGIN = 10; // keep this much clear space around everything else on screen
const OCCUPIED = [
  ".board-navigation", ".board-subtabs", ".save-menu", ".save-status", ".help-panel", "[role=dialog]",
  ".dashboard-overlay > *", ".zoom-controls", ".hud-rings",
  ".floating-box", ".background-photo", ".bar-graph", ".photo-options", ".photo-toolbar",
  "header input", "header span", "button", "input", "textarea", "img", "video", "svg:not(.glitch-sigil)",
].join(",");

type Spot = { id: number; x: number; y: number; height: number; tilt: number };

/** Finds a random spot whose box (plus a margin) touches nothing visible on screen. */
function findEmptySpot(): Spot | null {
  const shell = document.querySelector(".board-shell")?.getBoundingClientRect();
  const nav = document.querySelector(".board-navigation")?.getBoundingClientRect();
  if (!shell) return null;
  const taken = [...document.querySelectorAll<HTMLElement>(OCCUPIED)]
    .map(el => el.getBoundingClientRect())
    .filter(r => r.width > 0 && r.height > 0 && r.bottom > shell.top && r.top < shell.bottom && r.right > shell.left && r.left < shell.right);
  const top = Math.max(shell.top, nav?.bottom ?? shell.top) + MARGIN;
  for (let attempt = 0; attempt < 40; attempt++) {
    const height = 9 + Math.random() * 7; // tiny: 9–16 px tall (a third of the earlier 26–48)
    const width = height * 0.6;
    const x = shell.left + MARGIN + Math.random() * Math.max(0, shell.width - width - MARGIN * 2);
    const y = top + Math.random() * Math.max(0, shell.bottom - MARGIN - height - top);
    const clear = taken.every(r => x + width + MARGIN < r.left || x - MARGIN > r.right || y + height + MARGIN < r.top || y - MARGIN > r.bottom);
    if (clear) return { id: Date.now(), x: x - shell.left, y: y - shell.top, height, tilt: Math.random() * 8 - 4 };
  }
  return null;
}

export function GlitchMark() {
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let next = 0, hide = 0;
    const schedule = () => { next = window.setTimeout(show, 5_000 + Math.random() * 5_000); };
    const show = () => {
      const found = document.visibilityState === "visible" ? findEmptySpot() : null;
      if (found) { setSpot(found); hide = window.setTimeout(() => setSpot(null), SHOW_MS); }
      schedule();
    };
    schedule();
    return () => { window.clearTimeout(next); window.clearTimeout(hide); };
  }, []);
  if (!spot) return null;
  const style = { left: spot.x, top: spot.y, height: spot.height, width: spot.height * 0.6, "--tilt": `${spot.tilt}deg` } as React.CSSProperties;
  return <div key={spot.id} className="glitch-mark" aria-hidden="true" style={style}>
    <Mark className="glitch-sigil glitch-main" />
    <Mark className="glitch-sigil glitch-echo" />
  </div>;
}

/** A solid question mark in the board's style: bold hook, thin HUD arc echoing the rings, square dot. */
function Mark({ className }: { className: string }) {
  return <svg className={className} viewBox="0 0 40 68" preserveAspectRatio="xMidYMid meet">
    <g fill="none" stroke="currentColor">
      <path d="M8.5 20 A11.5 11.5 0 1 1 27 29.5 C22.5 32.5 20 35 20 41 L20 47" strokeWidth="6" strokeLinecap="square" strokeLinejoin="miter" />
      <path d="M5 12 A17 17 0 0 1 33 9" strokeWidth="1" strokeDasharray="3 2" opacity="0.7" />
    </g>
    <rect x="16" y="54" width="8" height="8" fill="currentColor" />
  </svg>;
}
