/**
 * Eight small glowing rings in the bottom-right corner, drawn in the style of the circular HUD pictures on
 * the board (segmented arcs, tick rings, blocky bands, crosshair ticks). Each spins at its own speed (seconds per turn below).
 * Pure CSS rotation, so it costs almost nothing to run.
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
  return <div className="hud-rings" aria-hidden="true">
    {RINGS.map((ring, i) => <svg key={ring.name} viewBox="0 0 100 100" className="hud-ring" style={{ animationDuration: `${ring.seconds}s` }}>
      <HudRing variant={i % 3} />
    </svg>)}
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
