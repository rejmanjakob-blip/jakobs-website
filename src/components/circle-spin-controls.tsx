import { useEffect, useRef, useState } from "react";
import { findCircles, findRings, type SpinCircle } from "@/lib/find-circle";
import type { Photo } from "@/components/background-photos";
import { isCirclePiece, presetBands } from "@/lib/spin-presets";

export type Spin = NonNullable<Photo["spin"]>;
/** All spinning circles of a picture (older saves kept a single `spin`). */
export const spinsOf = (photo: Photo): Spin[] => photo.spins ?? (photo.spin ? [photo.spin] : []);

/**
 * Hover a round shape inside a picture and a small button appears on it: ◎ starts that circle spinning
 * in 4–7 layers moving to the screen's shared spin preset; pressing it again stops it.
 * On touch screens the buttons show on every circle of the selected picture.
 */
export function CircleSpinControls({ photo, selected, scale, onChange, preset }: {
  photo: Photo; selected: boolean; scale: number; preset: number;
  onChange: (spins: Spin[]) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [circles, setCircles] = useState<SpinCircle[] | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const touch = typeof window !== "undefined" && matchMedia("(hover: none)").matches;
  const crop = photo.crop ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const fw = photo.width / (1 - crop.left - crop.right), fh = photo.width / photo.ratio / (1 - crop.top - crop.bottom);
  const height = photo.width / photo.ratio;
  // Where a circle sits inside the visible picture box (after cropping and flipping), in pixels.
  const place = (c: SpinCircle) => {
    const x = c.cx * fw - crop.left * fw, y = c.cy * fh - crop.top * fh;
    return { x: photo.flipped ? photo.width - x : x, y, r: c.r * fw };
  };
  const visible = (c: SpinCircle) => { const p = place(c); return p.x > 0 && p.x < photo.width && p.y > 0 && p.y < height; };

  // Find the picture's circles the first time it's hovered or selected.
  const load = () => { if (!circles && !photo.video) void findCircles(photo.src).then(setCircles); };
  useEffect(() => { if (selected) load(); }, [selected]);
  useEffect(() => {
    const box = host.current?.parentElement;
    if (!box || photo.video) return;
    const move = (e: PointerEvent) => {
      load();
      if (!circles) return;
      const r = box.getBoundingClientRect();
      // Pointer position in the picture's own (unzoomed) pixels.
      const x = (e.clientX - r.left) * (photo.width / r.width), y = (e.clientY - r.top) * (height / r.height);
      const hit = circles.findIndex(c => { const p = place(c); return Math.hypot(x - p.x, y - p.y) <= p.r; });
      setHovered(hit >= 0 ? hit : null);
    };
    const leave = () => setHovered(null);
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerleave", leave);
    return () => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerleave", leave); };
  }, [circles, photo.width, height, photo.flipped, photo.crop, photo.src]);

  const spins = spinsOf(photo);
  const activeIndex = (c: SpinCircle) => spins.findIndex(s => Math.hypot((s.cx - c.cx) * fw, (s.cy - c.cy) * fh) < c.r * fw * 0.35);
  const toggle = async (c: SpinCircle) => {
    const i = activeIndex(c);
    if (i >= 0) return onChange(spins.filter((_, j) => j !== i));
    setBusy(true);
    try { const spin = { ...c, seconds: 60, bands: await findRings(photo.src, c) }; onChange([...spins, { ...spin, bands: presetBands(spin, preset, `${photo.id}:${spins.length}`) }]); } finally { setBusy(false); }
  };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (isCirclePiece(photo)) return null; // split-out circles spin by the side button only
  const shown = (circles ?? []).map((c, i) => ({ c, i })).filter(({ c, i }) => visible(c) && (touch ? selected : hovered === i || activeIndex(c) >= 0 && hovered === i));
  return <div ref={host} className="circle-controls" aria-hidden={shown.length ? undefined : true}>
    {shown.map(({ c, i }) => {
      const p = place(c), active = activeIndex(c);
      return <div key={i} className="circle-control" style={{ left: p.x, top: p.y, transform: `translate(-50%, -50%) scale(${1 / Math.max(0.25, scale)})` }}
        onPointerDown={stop} onPointerUp={stop} onClick={stop}>
        <button type="button" disabled={busy} aria-pressed={active >= 0} className={active >= 0 ? "is-on" : ""}
          aria-label={active >= 0 ? "Stop this circle spinning" : "Spin this circle"} title={active >= 0 ? "Stop spinning" : "Spin this circle"}
          onClick={() => void toggle(c)}>◎<span>{active >= 0 ? "Stop" : "Spin"}</span></button>
      </div>;
    })}
  </div>;
}
