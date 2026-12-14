import type { Photo } from "@/components/background-photos";

type Band = { r0: number; r1: number; seconds: number };
type Spin = NonNullable<Photo["spins"]>[number];

/**
 * Spin presets: three saved random settings for every circle on a screen. In each one, every layer of every
 * circle turns (none stand still) at its own scattered speed and direction. The speeds come from a fixed seed
 * (setting + circle id + layer), so a setting is the same on every visit and device and nothing extra is stored;
 * switching is one button and costs only CSS rotations, the cheapest kind of animation for the browser.
 * min/max: seconds per full turn; lower is faster.
 */
export const SPIN_PRESETS = [
  { name: "Drift", seed: 0x9e3779b1, min: 6, max: 16 },
  { name: "Clockwork", seed: 0x85ebca6b, min: 4, max: 11 },
  { name: "Surge", seed: 0xc2b2ae35, min: 2, max: 7 },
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
/** A repeatable random number in [0, 1) from a text key (FNV-1a hash, then a mix). */
function seeded(key: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** The circle's 4–7 layers with this setting's speeds; `key` names the circle (picture id + circle number). */
export function presetBands(spin: Spin, preset: number, key: string): Band[] {
  const layers = layersOf(spin.bands, spin.r);
  if (preset === SPIN_OFF) return layers.map(l => ({ ...l, seconds: 0 }));
  const p = SPIN_PRESETS[preset % SPIN_PRESETS.length]!;
  return layers.map((layer, i) => {
    const turn = p.min + seeded(`${key}:${i}`, p.seed) * (p.max - p.min);
    const way = seeded(`${key}:${i}:way`, p.seed) < 0.5 ? -1 : 1;
    return { ...layer, seconds: way * Math.round(turn * 10) / 10 };
  });
}

/** Give every spinning circle in these pictures the preset's layer speeds. */
export function applyPreset(photos: Photo[], preset: number): Photo[] {
  return photos.map(photo => {
    const spins = photo.spins ?? (photo.spin ? [photo.spin] : []);
    if (!spins.length) return photo;
    return { ...photo, spin: undefined, spins: spins.map((spin, i) => ({ ...spin, bands: presetBands(spin, preset, `${photo.id}:${i}`) })) };
  });
}

/** Which preset these pictures use (the first whose speeds cover every layer), SPIN_OFF if all are still, or 0. */
export function currentPreset(photos: Photo[]): number {
  const speeds = photos.flatMap(p => (p.spins ?? []).flatMap(s => (s.bands ?? []).map(b => b.seconds)));
  if (speeds.length && speeds.every(s => s === 0)) return SPIN_OFF;
  const same = (a: Photo[], b: Photo[]) => a.every((p, i) => JSON.stringify(p.spins ?? []) === JSON.stringify(b[i]!.spins ?? []));
  const found = SPIN_PRESETS.findIndex((_, i) => same(photos, applyPreset(photos, i)));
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
    const id = newId();
    return { id, src: photo.src, x: cx - w / 2, y: cy - h / 2, width: w, ratio: w / h, rotation: photo.rotation, flipped: photo.flipped, crop,
      spins: [{ cx: spin.cx, cy: spin.cy, r: spin.r, seconds: spin.seconds, bands: presetBands(spin, preset, `${id}:0`) }] };
  });
  return [{ ...photo, spin: undefined, spins: [] }, ...pieces];
}
