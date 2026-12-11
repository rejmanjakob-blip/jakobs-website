import { useEffect, useState } from "react";

/**
 * Every 10–20 seconds a small, skinny "?" drawn as a cyber-sigilism tattoo (thin glowing strokes with
 * sharp thorns, in the same white HUD look as the rings) glitches into an empty patch of background and
 * tears back out, 0.7 s in all. It is only placed where it overlaps no box, title, button, picture or
 * control; if no empty spot is found it skips that turn. It never blocks taps, skips while the page is
 * hidden, and is left out for people whose device asks for reduced motion.
 */
const SHOW_MS = 700;
const MARGIN = 10; // keep this much clear space around everything else on screen
const OCCUPIED = [
  ".board-navigation", ".board-subtabs", ".save-menu", ".save-status", ".help-panel", "[role=dialog]",
  ".dashboard-overlay > *", ".zoom-controls", ".hud-rings",
  ".floating-box", ".background-photo", ".bar-graph", ".photo-options", ".photo-toolbar",
  "header input", "header span", "button", "input", "textarea", "img", "video", "svg:not(.glitch-sigil)",
].join(",");

type Spot = { id: number; x: number; y: number; height: number; tilt: number; flip: boolean };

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
    const height = 26 + Math.random() * 22; // small: 26–48 px tall
    const width = height * 0.5;
    const x = shell.left + MARGIN + Math.random() * Math.max(0, shell.width - width - MARGIN * 2);
    const y = top + Math.random() * Math.max(0, shell.bottom - MARGIN - height - top);
    const clear = taken.every(r => x + width + MARGIN < r.left || x - MARGIN > r.right || y + height + MARGIN < r.top || y - MARGIN > r.bottom);
    if (clear) return { id: Date.now(), x: x - shell.left, y: y - shell.top, height, tilt: Math.random() * 14 - 7, flip: Math.random() < 0.5 };
  }
  return null;
}

export function GlitchMark() {
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let next = 0, hide = 0;
    const schedule = () => { next = window.setTimeout(show, 10_000 + Math.random() * 10_000); };
    const show = () => {
      const found = document.visibilityState === "visible" ? findEmptySpot() : null;
      if (found) { setSpot(found); hide = window.setTimeout(() => setSpot(null), SHOW_MS); }
      schedule();
    };
    schedule();
    return () => { window.clearTimeout(next); window.clearTimeout(hide); };
  }, []);
  if (!spot) return null;
  const style = { left: spot.x, top: spot.y, height: spot.height, width: spot.height * 0.5, "--tilt": `${spot.tilt}deg`, "--flip": spot.flip ? -1 : 1 } as React.CSSProperties;
  return <div key={spot.id} className="glitch-mark" aria-hidden="true" style={style}>
    <Sigil className="glitch-sigil glitch-main" />
    <Sigil className="glitch-sigil glitch-slice-a" />
    <Sigil className="glitch-sigil glitch-slice-b" />
  </div>;
}

/** A thin, thorned question mark in a cyber-sigilism tattoo style. */
function Sigil({ className }: { className: string }) {
  return <svg className={className} viewBox="0 0 40 84" preserveAspectRatio="xMidYMid meet">
    <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="miter">
      {/* main hook and stem */}
      <path d="M11 22 C10 9 19 4 25 6 C33 9 33 22 26 28 C21 32 20 36 20 46 L20 57" strokeWidth="1.4" />
      {/* inner echo line */}
      <path d="M14.5 20.5 C14.5 12.5 20 9.5 24 10.5 C29 12 29.5 19 25 23" strokeWidth="0.6" opacity="0.8" />
      {/* barbs flowing off the curve */}
      <path d="M11 22 L5 27 M25 6 L27.5 0.5 M31.6 13 L38 10.5 M29 24.5 L36 28.5 M22.4 32 L15 34 M20 44 L25.5 47.5 M20 50 L14.5 52.5" strokeWidth="0.8" />
      {/* forked tail */}
      <path d="M20 57 L16.5 61.5 M20 57 L23.5 61.5" strokeWidth="0.8" />
    </g>
    <g fill="currentColor">
      {/* thorns */}
      <polygon points="5,27 10.6,21 10.2,24.6" />
      <polygon points="38,10.5 31.4,11.6 32.4,14.2" />
      <polygon points="36,28.5 29.8,23.2 28.4,25.6" />
      <polygon points="15,34 22.6,30.8 21.8,33.4" />
      {/* the dot: a long diamond with side spikes */}
      <polygon points="20,65 22.6,71 20,83 17.4,71" />
      <polygon points="17.4,71 9.5,69.6 17.6,72.4" />
      <polygon points="22.6,71 30.5,69.6 22.4,72.4" />
    </g>
  </svg>;
}
