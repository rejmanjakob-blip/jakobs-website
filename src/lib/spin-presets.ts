import type { Photo } from "@/components/background-photos";

type Band = { r0: number; r1: number; seconds: number };
type Spin = NonNullable<Photo["spins"]>[number];

/**
 * Spin presets: instead of tuning every circle, all circles on a screen share one of three looks.
 * Each circle has 4–7 layers; a preset gives the layers their speeds (seconds per turn, negative = the other
 * way, 0 = still). Still layers cost nothing to draw, so every preset keeps a couple of them.
 * Each circle starts the pattern at a different layer, so neighbours don't move in lockstep.
 */
export const SPIN_PRESETS = [
  { name: "Drift", seconds: [20, -28, 0, 24, -18, 0, 32] },
  { name: "Clockwork", seconds: [10, -10, 14, 0, -14, 12, 0] },
  { name: "Surge", seconds: [5, -7, 0, 6, -9, 0, 4] },
] as const;
export const MIN_LAYERS = 4, MAX_LAYERS = 7;

/** Normalise a circle's rings to 4–7 layers: merge the thinnest neighbours, or halve the widest ring. */
export function layersOf(bands: { r0: number; r1: number }[] | undefined, r: number): { r0: number; r1: number }[] {
  let layers = (bands?.length ? bands : [{ r0: 0, r1: r }]).map(b => ({ r0: b.r0, r1: b.r1 })).sort((a, b) => a.r0 - b.r0);
  while (layers.length > MAX_LAYERS) {
    let best = 0;
    for (let i = 1; i < layers.length - 1; i++) if (layers[i + 1]!.r1 - layers[i]!.r0 < layers[best + 1]!.r1 - layers[best]!.r0) best = i;
    layers = [...layers.slice(0, best), { r0: layers[best]!.r0, r1: layers[best + 1]!.r1 }, ...layers.slice(best + 2)];
  }
  while (layers.length < MIN_LAYERS) {
    let widest = 0;
    layers.forEach((l, i) => { if (l.r1 - l.r0 > layers[widest]!.r1 - layers[widest]!.r0) widest = i; });
    const l = layers[widest]!, mid = (l.r0 + l.r1) / 2;
    layers = [...layers.slice(0, widest), { r0: l.r0, r1: mid }, { r0: mid, r1: l.r1 }, ...layers.slice(widest + 1)];
  }
  return layers;
}

/** Preset -1 = every layer still (spinning off; the layers are kept). */
export const SPIN_OFF = -1;
/** The circle's layers with the preset's speeds, starting the pattern at `offset`. */
export function presetBands(spin: Spin, preset: number, offset: number): Band[] {
  const pattern = preset === SPIN_OFF ? [0] : SPIN_PRESETS[preset % SPIN_PRESETS.length]!.seconds;
  return layersOf(spin.bands, spin.r).map((layer, i) => ({ ...layer, seconds: pattern[(i + offset) % pattern.length]! }));
}

/** Give every spinning circle in these pictures the preset's layer speeds. */
export function applyPreset(photos: Photo[], preset: number): Photo[] {
  let n = 0;
  return photos.map(photo => {
    const spins = photo.spins ?? (photo.spin ? [photo.spin] : []);
    if (!spins.length) return photo;
    return { ...photo, spin: undefined, spins: spins.map(spin => ({ ...spin, bands: presetBands(spin, preset, n++) })) };
  });
}

/** Which preset these pictures use (the first whose speeds cover every layer), SPIN_OFF if all are still, or 0. */
export function currentPreset(photos: Photo[]): number {
  const speeds = photos.flatMap(p => (p.spins ?? []).flatMap(s => (s.bands ?? []).map(b => b.seconds)));
  if (speeds.length && speeds.every(s => s === 0)) return SPIN_OFF;
  const found = SPIN_PRESETS.findIndex(p => speeds.length > 0 && speeds.every(s => (p.seconds as readonly number[]).includes(s)));
  return Math.max(0, found);
}

/** The one-button cycle: Drift → Clockwork → Surge → off → Drift. */
export const nextPreset = (preset: number) => preset === SPIN_OFF ? 0 : preset + 1 >= SPIN_PRESETS.length ? SPIN_OFF : preset + 1;
export const presetName = (preset: number) => preset === SPIN_OFF ? "Off" : SPIN_PRESETS[preset]!.name;

/** A picture made by splitting: one circle that fills its whole (cropped) picture. Its spin is run by the side button. */
export function isCirclePiece(photo: Photo): boolean {
  const spins = photo.spins ?? [];
  if (spins.length !== 1 || !photo.crop) return false;
  const fw = photo.width / (1 - photo.crop.left - photo.crop.right);
  return Math.abs(2 * spins[0]!.r * fw - photo.width) < 2;
}

/**
 * Cut every spinning circle out of a picture as its own small picture, placed exactly where it was (crop,
 * flip and rotation included), keeping its spin. The original picture stays behind without spinning.
 */
export function splitCircles(photo: Photo, preset: number, newId: () => string): Photo[] {
  const spins = photo.spins ?? (photo.spin ? [photo.spin] : []);
  if (photo.video || !spins.length) return [photo];
  const c = photo.crop ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const fw = photo.width / (1 - c.left - c.right), H = photo.width / photo.ratio, fh = H / (1 - c.top - c.bottom);
  const angle = (photo.rotation * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const pieces = spins.map((spin, i): Photo => {
    const rh = (spin.r * fw) / fh; // the circle's radius as a fraction of the image height
    const crop = { left: Math.max(0, spin.cx - spin.r), right: Math.max(0, 1 - spin.cx - spin.r), top: Math.max(0, spin.cy - rh), bottom: Math.max(0, 1 - spin.cy - rh) };
    const w = (1 - crop.left - crop.right) * fw, h = (1 - crop.top - crop.bottom) * fh;
    // The piece's window inside the original's visible box, mirrored when flipped, then turned with the picture.
    const relX = (crop.left - c.left) * fw, relY = (crop.top - c.top) * fh;
    const visX = photo.flipped ? photo.width - relX - w : relX;
    const dx = visX + w / 2 - photo.width / 2, dy = relY + h / 2 - H / 2;
    const cx = photo.x + photo.width / 2 + dx * cos - dy * sin, cy = photo.y + H / 2 + dx * sin + dy * cos;
    return { id: newId(), src: photo.src, x: cx - w / 2, y: cy - h / 2, width: w, ratio: w / h, rotation: photo.rotation, flipped: photo.flipped, crop,
      spins: [{ cx: spin.cx, cy: spin.cy, r: spin.r, seconds: spin.seconds, bands: presetBands(spin, preset, i) }] };
  });
  return [{ ...photo, spin: undefined, spins: [] }, ...pieces];
}
