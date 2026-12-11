/**
 * Finds the main round shape in a picture so it can be cut out and spun, and splits it into its separate
 * rings (bright bands with darker gaps between them) so each ring can stay still or spin at its own speed.
 * Circle values are fractions of the image (cx of width, cy of height, radii of width).
 */
export type SpinCircle = { cx: number; cy: number; r: number };
export type SpinBand = { r0: number; r1: number; seconds: number }; // seconds: 0 = still, negative = turns the other way

/** Speeds handed out to detected rings, inner to outer (cycled if there are more rings). */
export const BAND_PATTERN = [0, 40, -60, 20, 0, -40, 90]; // all on the 1–6 speed levels (seconds per turn)

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => resolve(null); image.src = src; });
}

function pixels(image: HTMLImageElement, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * scale)), h = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, w, h);
  return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

export async function findCircle(src: string): Promise<SpinCircle> {
  const image = await load(src);
  const px = image && pixels(image, 320);
  if (!px) return { cx: 0.5, cy: 0.5, r: 0.48 };
  const { w, h, data } = px;
  const fallback = { cx: 0.5, cy: 0.5, r: Math.min(1, h / w) * 0.48 };
  // Background brightness = average of the border pixels; "bright" = clearly above it.
  let border = 0, count = 0;
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = (y * w + x) * 4; border += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; count++; }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = (y * w + x) * 4; border += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; count++; }
  const threshold = border / count + 45;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if ((data[i]! + data[i + 1]! + data[i + 2]!) / 3 > threshold) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < 0 || maxX - minX < w * 0.1 || maxY - minY < h * 0.1) return fallback;
  const cx = (minX + maxX + 1) / 2, cy = (minY + maxY + 1) / 2;
  const radius = Math.max(maxX - minX + 1, maxY - minY + 1) / 2 + 1.5;
  return { cx: cx / w, cy: cy / h, r: radius / w };
}

/**
 * Splits the circle into rings: averages brightness at each distance from the centre, treats dark stretches
 * as gaps, and cuts each gap in the middle. Rings thinner than ~3% of the radius are merged into a neighbour.
 */
export async function findRings(src: string, circle: SpinCircle): Promise<SpinBand[]> {
  const whole = [{ r0: 0, r1: circle.r, seconds: 60 }];
  const image = await load(src);
  const px = image && pixels(image, 900);
  if (!px) return whole;
  const { w, h, data } = px;
  const cx = circle.cx * w, cy = circle.cy * h, R = circle.r * w;
  const bins = Math.max(8, Math.ceil(R));
  const sum = new Array<number>(bins).fill(0), cnt = new Array<number>(bins).fill(0);
  for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(h, Math.ceil(cy + R)); y++) {
    for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(w, Math.ceil(cx + R)); x++) {
      const r = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (r >= R) continue;
      const i = (y * w + x) * 4, b = Math.min(bins - 1, Math.floor(r / R * bins));
      sum[b]! += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; cnt[b]!++;
    }
  }
  const profile = sum.map((s, i) => s / (cnt[i] || 1));
  const peak = Math.max(...profile);
  if (peak <= 0) return whole;
  const dark = profile.map(v => v < peak * 0.12);
  // Cut points: the middle of every dark run that has bright on both sides.
  const cuts: number[] = [];
  for (let i = 0; i < bins; i++) {
    if (!dark[i]) continue;
    let j = i; while (j + 1 < bins && dark[j + 1]) j++;
    if (i > 0 && j < bins - 1) cuts.push((i + j + 1) / 2);
    i = j;
  }
  const edges = [0, ...cuts, bins];
  const minWidth = bins * 0.03;
  const merged: number[] = [0];
  for (let k = 1; k < edges.length; k++) {
    if (edges[k]! - merged[merged.length - 1]! < minWidth && k < edges.length - 1) continue;
    merged.push(edges[k]!);
  }
  if (merged.length < 3) return whole;
  return merged.slice(1).map((edge, k) => ({
    r0: (merged[k]! / bins) * circle.r,
    r1: (edge / bins) * circle.r,
    seconds: BAND_PATTERN[k % BAND_PATTERN.length]!,
  }));
}

/** CSS clip path for a ring (annulus) between radii r0 and r1, centred at (x, y), all in pixels. */
export function ringClip(x: number, y: number, r0: number, r1: number) {
  const circle = (r: number) => `M ${x - r} ${y} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
  return r0 <= 0.5 ? `path("${circle(r1)}")` : `path(evenodd, "${circle(r1)} ${circle(r0)}")`;
}

/**
 * Finds every separate round shape in a picture (e.g. a sheet of eight HUD circles). Bright pixels are
 * grouped into blobs (slightly thickened so the gaps between a circle's rings don't split it), overlapping
 * blobs are merged, and roughly square blobs of a reasonable size are returned as circles.
 * Results are cached per picture.
 */
const circlesCache = new Map<string, Promise<SpinCircle[]>>();
export function findCircles(src: string): Promise<SpinCircle[]> {
  let found = circlesCache.get(src);
  if (!found) { found = detectCircles(src); circlesCache.set(src, found); }
  return found;
}

async function detectCircles(src: string): Promise<SpinCircle[]> {
  const image = await load(src);
  const px = image && pixels(image, 360);
  if (!px) return [];
  const { w, h, data } = px;
  let border = 0, count = 0;
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = (y * w + x) * 4; border += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; count++; }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = (y * w + x) * 4; border += (data[i]! + data[i + 1]! + data[i + 2]!) / 3; count++; }
  const threshold = border / count + 45;
  const bright = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) bright[p] = (data[p * 4]! + data[p * 4 + 1]! + data[p * 4 + 2]!) / 3 > threshold ? 1 : 0;
  // Thicken bright areas a little so broken arcs join (rings of one circle merge anyway: their boxes overlap).
  const k = Math.max(1, Math.round(Math.max(w, h) * 0.006));
  const rows = new Uint8Array(w * h), grown = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { let run = -1e9; for (let x = 0; x < w; x++) { if (bright[y * w + x]) run = x; if (x - run <= k) rows[y * w + x] = 1; } run = 1e9; for (let x = w - 1; x >= 0; x--) { if (bright[y * w + x]) run = x; if (run - x <= k) rows[y * w + x] = 1; } }
  for (let x = 0; x < w; x++) { let run = -1e9; for (let y = 0; y < h; y++) { if (rows[y * w + x]) run = y; if (y - run <= k) grown[y * w + x] = 1; } run = 1e9; for (let y = h - 1; y >= 0; y--) { if (rows[y * w + x]) run = y; if (run - y <= k) grown[y * w + x] = 1; } }
  // Label blobs; each blob's box covers only its truly bright pixels.
  const label = new Int32Array(w * h).fill(-1);
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!grown[start] || label[start] !== -1) continue;
    const id = boxes.length, box = { x0: w, y0: h, x1: -1, y1: -1 };
    label[start] = id; stack.push(start);
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      if (bright[p]) { if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x; if (y < box.y0) box.y0 = y; if (y > box.y1) box.y1 = y; }
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && grown[q] && label[q] === -1) { label[q] = id; stack.push(q); }
      }
    }
    if (box.x1 >= 0) boxes.push(box);
  }
  // Merge boxes that overlap (pieces of the same circle).
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a]!, B = boxes[b]!;
      if (A.x0 <= B.x1 && B.x0 <= A.x1 && A.y0 <= B.y1 && B.y0 <= A.y1) {
        boxes[a] = { x0: Math.min(A.x0, B.x0), y0: Math.min(A.y0, B.y0), x1: Math.max(A.x1, B.x1), y1: Math.max(A.y1, B.y1) };
        boxes.splice(b, 1); merged = true; break outer;
      }
    }
  }
  const minSide = Math.min(w, h) * 0.12;
  return boxes
    .map(b => ({ bw: b.x1 - b.x0 + 1, bh: b.y1 - b.y0 + 1, b }))
    .filter(({ bw, bh }) => Math.max(bw, bh) >= minSide && bw / bh > 0.7 && bw / bh < 1.4)
    .map(({ bw, bh, b }) => ({ cx: (b.x0 + b.x1 + 1) / 2 / w, cy: (b.y0 + b.y1 + 1) / 2 / h, r: (Math.max(bw, bh) / 2 + 1.5) / w }))
    .sort((p, q) => p.cy - q.cy || p.cx - q.cx);
}
