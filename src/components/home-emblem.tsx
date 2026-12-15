import { useEffect, useId, useRef } from "react";
import { useSpin } from "@/lib/motion-clock";

const SWEEP_SECONDS = 10;

/**
 * Home emblem ("ring, moon and seven"): a tally ring with a sweeping light, a true crescent
 * (two circles, so the inner edge is round and the tips sharp), and seven trailing lights
 * orbiting it. The sweep is a composited rotation; only the seven lights animate in SVG.
 * The black disc is the click target that opens the picture picker (see .emblem-hit).
 */
const C = 100;
const at = (r: number, deg: number) => { const a = (deg * Math.PI) / 180; return [C + r * Math.sin(a), C - r * Math.cos(a)] as const; };
const f = (n: number) => n.toFixed(2);

/** Crescent cut from a circle of radius R by a circle of radius r offset d toward dirDeg (0 = up, clockwise). */
export function crescentPath(R: number, r: number, d: number, dirDeg: number, steps = 96) {
  const u = (dirDeg * Math.PI) / 180, ux = Math.sin(u), uy = -Math.cos(u), base = Math.atan2(uy, ux);
  const phi = Math.acos((R * R + d * d - r * r) / (2 * R * d)), psi = Math.acos((R * R - d * d - r * r) / (2 * d * r));
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) { const a = base + phi + (2 * Math.PI - 2 * phi) * (i / steps); points.push(`${f(C + R * Math.cos(a))} ${f(C + R * Math.sin(a))}`); }
  for (let i = 0; i <= steps; i++) { const a = base + (2 * Math.PI - psi) - (2 * Math.PI - 2 * psi) * (i / steps); points.push(`${f(C + d * ux + r * Math.cos(a))} ${f(C + d * uy + r * Math.sin(a))}`); }
  return `M${points.join("L")}Z`;
}

const MOON = crescentPath(92, 76, 42, 50);
const MOON_SCALE = 0.52;
const RING = 94;
const TICKS = Array.from({ length: 160 }, (_, i) => {
  const deg = (i * 360) / 160, [x1, y1] = at(RING - 8, deg), [x2, y2] = at(i % 10 === 0 ? 77 : 82, deg);
  return `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
}).join("");
const TILT = -18, RX = 70, RY = 14, ORBIT_SECONDS = 14, LIGHTS = 7, TAIL = 10, TAIL_GAP = 0.008;
const ORBIT = `M${C - RX} ${C}a${RX} ${RY} 0 1 0 ${2 * RX} 0a${RX} ${RY} 0 1 0 ${-2 * RX} 0`;
/** The seven orbiting lights are hidden for now; set to true to bring them (and their orbit) back. */
const SHOW_LIGHTS = false;

function Moon() {
  return <path d={MOON} fill="var(--background)" stroke="currentColor" strokeWidth={3.6 / MOON_SCALE} strokeLinejoin="miter" strokeMiterlimit={14}
    transform={`translate(100 100) scale(${MOON_SCALE}) translate(-100 -100)`} />;
}

export function HomeEmblem() {
  const clip = useId().replace(/:/g, "");
  const orbit = useRef<SVGSVGElement>(null);
  // The sweep turns its conic mask while the ticks inside turn back, so the ticks hold still and only the light moves.
  const sweep = useSpin<HTMLSpanElement>(SWEEP_SECONDS);
  const sweepArt = useSpin<HTMLSpanElement>(-SWEEP_SECONDS);
  useEffect(() => {
    // Respect "reduce motion": freeze the orbiting lights (the CSS sweep stops via a media query).
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) orbit.current?.pauseAnimations?.();
  }, []);
  return <span className="home-emblem" role="img" aria-label={SHOW_LIGHTS ? "Emblem: ring, moon and seven" : "Emblem: ring and moon"}>
    <svg className="emblem-layer emblem-base" viewBox="0 0 200 200" fill="none" stroke="currentColor" aria-hidden="true">
      <circle className="emblem-hit" cx={C} cy={C} r={RING} fill="var(--background)" strokeWidth={4.4} />
      <path d={TICKS} strokeWidth={0.7} opacity={0.18} />
      <Moon />
    </svg>
    <span ref={sweep} className="emblem-layer emblem-sweep" aria-hidden="true">
      <span ref={sweepArt} className="emblem-sweep-art"><svg viewBox="0 0 200 200" fill="none" stroke="currentColor" width="100%" height="100%"><path d={TICKS} strokeWidth={0.7} /></svg></span>
    </span>
    {SHOW_LIGHTS && <svg ref={orbit} className="emblem-layer emblem-orbit" viewBox="0 0 200 200" fill="none" stroke="currentColor" aria-hidden="true">
      <defs><clipPath id={clip}><rect x={0} y={0} width={200} height={C} /></clipPath></defs>
      <g transform={`rotate(${TILT} 100 100)`}>
        <path d={ORBIT} strokeWidth={0.5} strokeDasharray="1 3" opacity={0.55} />
        {Array.from({ length: LIGHTS * TAIL }, (_, n) => {
          const light = Math.floor(n / TAIL), j = n % TAIL;
          const begin = -(light / LIGHTS) * ORBIT_SECONDS - ORBIT_SECONDS + j * TAIL_GAP * ORBIT_SECONDS;
          return <circle key={n} r={2 * (1 - j * (0.8 / TAIL))} fill="currentColor" stroke="none" opacity={1 - j * (0.9 / TAIL)}>
            <animateMotion dur={`${ORBIT_SECONDS}s`} repeatCount="indefinite" path={ORBIT} begin={`${begin.toFixed(2)}s`} />
          </circle>;
        })}
      </g>
      {/* The far half of the orbit passes behind the moon: redraw the moon over it. */}
      <g transform={`rotate(${TILT} 100 100)`} clipPath={`url(#${clip})`}><g transform={`rotate(${-TILT} 100 100)`}><Moon /></g></g>
    </svg>}
  </span>;
}
