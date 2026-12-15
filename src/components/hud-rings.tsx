import { useEffect, useRef } from "react";

/**
 * Eight small glowing rings drawn in the style of the circular HUD pictures on the board (segmented arcs,
 * tick rings, blocky bands, crosshair ticks). They sit in a row just left of the zoom buttons.
 * They always spin at full screen smoothness. Rings 1, 3, 5 and 6 "breathe", easing up to 2× their base speed
 * and back down (1 and 3 dip to half speed, 5 and 6 to base speed, 6 swings 1/3× to 3×). The breathing is
 * baked into CSS keyframes (breatheKeyframes), so the browser's compositor runs it with no script per frame.
 */
// Rings run left to right. Most turn in 0.234375 s; ring 3 in 0.46875 s; ring 6 at 5/6 that pace (0.28125 s);
// ring 8 twice as fast (0.1171875 s). "breathe" is the seconds for one slow-fast-slow cycle (0 = steady).
const FASTEST = 0.46875;
const RINGS = [
  { name: "one", seconds: FASTEST / 2, breathe: 3.2, slowest: 0.5, fastest: 2 },
  { name: "two", seconds: FASTEST / 2, breathe: 0, slowest: 1, fastest: 1 },
  { name: "three", seconds: FASTEST, breathe: 4.6, slowest: 0.5, fastest: 2 },
  { name: "four", seconds: FASTEST / 2, breathe: 0, slowest: 1, fastest: 1 },
  { name: "five", seconds: FASTEST / 2, breathe: 2.7, slowest: 1, fastest: 2 },
  { name: "six", seconds: (FASTEST / 2) * 6 / 5, breathe: 3.9, slowest: 1 / 3, fastest: 3 }, // 5/6 the speed of the others
  { name: "seven", seconds: FASTEST / 2, breathe: 0, slowest: 1, fastest: 1 },
  { name: "eight", seconds: FASTEST / 4, breathe: 0, slowest: 1, fastest: 1 }, // twice as fast as the others
] as const;

/**
 * One breathing cycle as keyframes: speed follows a smooth wave between slowest× and fastest× the base speed.
 * The cycle is stretched slightly so it ends on a whole number of turns and loops without a jump.
 */
export function breatheKeyframes(name: string, ring: { seconds: number; breathe: number; slowest: number; fastest: number }, steps = 48) {
  const mid = (ring.slowest + ring.fastest) / 2, amp = (ring.fastest - ring.slowest) / 2;
  const turns = Math.max(1, Math.round(mid * ring.breathe / ring.seconds));
  const period = turns * ring.seconds / mid; // seconds per cycle
  const w = 2 * Math.PI / period, rate = 360 / ring.seconds; // degrees per second at base speed
  const angle = (t: number) => rate * (mid * t + (amp / w) * (1 - Math.cos(w * t))); // speed starts at mid, swings up first
  const frames = Array.from({ length: steps + 1 }, (_, i) => `${(i / steps * 100).toFixed(3)}%{transform:rotate(${angle(i / steps * period).toFixed(2)}deg)}`);
  return { css: `@keyframes ${name}{${frames.join("")}}`, period };
}
const BREATHING = RINGS.map((ring, i) => ring.breathe ? breatheKeyframes(`hud-breathe-${i}`, ring) : null);
const BREATHE_CSS = BREATHING.map(k => k?.css ?? "").join("");

export function HudRings() {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const place = () => {
      // Line up just left of whichever zoom buttons are showing (home or dashboard).
      const zoom = [...document.querySelectorAll<HTMLElement>(".zoom-controls")].find(z => z.offsetParent);
      const shell = el.offsetParent?.getBoundingClientRect();
      if (!zoom || !shell) return;
      const z = zoom.getBoundingClientRect();
      el.style.right = `${Math.round(shell.right - z.left + 10)}px`;
      el.style.bottom = `${Math.round(shell.bottom - z.bottom + (z.height - el.offsetHeight) / 2)}px`;
      el.style.opacity = "1";
    };
    // Only the row's position is checked (once a second, for tab changes); the spinning is pure CSS, so no
    // script runs per frame. The old per-ring "breathing" speed changes were dropped: they cost the most.
    const tick = () => { if (!document.hidden) place(); };
    tick();
    const timer = window.setInterval(tick, 1000);
    window.addEventListener("resize", place);
    return () => { window.clearInterval(timer); window.removeEventListener("resize", place); };
  }, []);
  return <div ref={row} className="hud-rings" aria-hidden="true">
    <style>{BREATHE_CSS}</style>
    {RINGS.map((ring, i) => <span key={ring.name} className="hud-ring" style={BREATHING[i] ? { animationName: `hud-breathe-${i}`, animationDuration: `${BREATHING[i]!.period}s`, animationDelay: `${-i * 0.7}s` } : { animationDuration: `${ring.seconds}s` }}><svg viewBox="0 0 100 100" className="hud-ring-art"><HudRing variant={i % 3} /></svg></span>)}
  </div>;
}

function HudRing({ variant }: { variant: number }) {
  const ticks = [0, 90, 180, 270];
  return <g fill="none" stroke="currentColor" strokeLinecap="butt">
    {/* broken outer arcs */}
    <circle cx="50" cy="50" r="47" strokeWidth="1.4" strokeDasharray={variant === 1 ? "60 14 22 14 70 15" : "48 10 90 12 30 12"} />
    {/* fine tick ring */}
    <circle cx="50" cy="50" r="42.5" strokeWidth="3.2" strokeDasharray="0.7 2.1" opacity="0.85" />
    {/* blocky band with a gap */}
    <circle cx="50" cy="50" r="35.5" strokeWidth="7" strokeDasharray={variant === 2 ? "5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 5 2.5 30" : "6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 6 2.6 50"} />
    {/* thin inner rings */}
    <circle cx="50" cy="50" r="27" strokeWidth="0.9" />
    <circle cx="50" cy="50" r="22" strokeWidth="1.6" strokeDasharray="1.2 3" opacity="0.8" />
    <circle cx="50" cy="50" r="13" strokeWidth="2.4" strokeDasharray="58 24" />
    {/* crosshair ticks and spokes */}
    {ticks.map(angle => <line key={angle} x1="50" y1="25" x2="50" y2="30" strokeWidth="1.6" transform={`rotate(${angle + (variant === 1 ? 45 : 0)} 50 50)`} />)}
    {variant === 0 && [30, 75, 120, 200, 250, 310].map(angle => <line key={angle} x1="50" y1="16" x2="50" y2="22" strokeWidth="2.4" transform={`rotate(${angle} 50 50)`} />)}
    <circle cx="50" cy="50" r="1.8" fill="currentColor" stroke="none" />
  </g>;
}

/** Home-only overview: one thin ring per parent tab, its arc showing that domain's average completion. Tap opens the tab. */
export function DomainRings({ domains, onOpen }: { domains: { title: string; percent: number; counted: number }[]; onOpen: (index: number) => void }) {
  const length = 2 * Math.PI * 40;
  return <nav aria-label="Domains" className="domain-rings">
    {domains.map((domain, index) => {
      const percent = Math.round(domain.percent), name = domain.title || `Title ${index + 1}`;
      return <button key={index} type="button" className="domain-ring" title={`${name}: ${percent}% (${domain.counted} boxes)`} aria-label={`Open ${name}, ${percent}% complete`} onClick={() => onOpen(index)}>
        <svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke="currentColor">
          <circle cx="50" cy="50" r="40" strokeWidth="2" opacity="0.3" />
          <circle cx="50" cy="50" r="40" strokeWidth="6" strokeDasharray={`${(percent / 100) * length} ${length}`} transform="rotate(-90 50 50)" />
          <circle cx="50" cy="50" r="31" strokeWidth="2.4" strokeDasharray="0.7 2.4" opacity="0.7" />
        </svg>
        <span className="domain-ring-label"><span className="truncate">{name}</span><span>{percent}%</span></span>
      </button>;
    })}
  </nav>;
}
