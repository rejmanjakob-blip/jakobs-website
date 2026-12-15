import { useEffect, useRef } from "react";
import { useSpin } from "@/lib/motion-clock";

/**
 * Eight small glowing rings drawn in the style of the circular HUD pictures on the board (segmented arcs,
 * tick rings, blocky bands, crosshair ticks). They sit in a row just left of the zoom buttons.
 * Each spins at its own steady speed on the shared motion clock (src/lib/motion-clock.ts).
 */
// Rings run left to right. Most turn in 0.234375 s; ring 3 in 0.46875 s; ring 6 at 5/6 that pace (0.28125 s);
// ring 8 twice as fast (0.1171875 s).
const FASTEST = 0.46875;
const RINGS = [
  { name: "one", seconds: FASTEST / 2 },
  { name: "two", seconds: FASTEST / 2 },
  { name: "three", seconds: FASTEST },
  { name: "four", seconds: FASTEST / 2 },
  { name: "five", seconds: FASTEST / 2 },
  { name: "six", seconds: (FASTEST / 2) * 6 / 5 }, // 5/6 the speed of the others
  { name: "seven", seconds: FASTEST / 2 },
  { name: "eight", seconds: FASTEST / 4 },          // twice as fast as the others
] as const;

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
    {RINGS.map((ring, i) => <SpinningRing key={ring.name} seconds={ring.seconds} variant={i % 3} />)}
  </div>;
}

function SpinningRing({ seconds, variant }: { seconds: number; variant: number }) {
  const ref = useSpin<HTMLSpanElement>(seconds);
  return <span ref={ref} className="hud-ring"><svg viewBox="0 0 100 100" className="hud-ring-art"><HudRing variant={variant} /></svg></span>;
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
