/** Light left on the other sections once one of them is fully zoomed in on: two fifths. */
export const DIMMED_LIGHT = 0.4;
/** How far apart things of one section may be. Sideways is strict: the columns A1 … A6 sit about 45–60 apart and are a section each. */
const SIDE_GAP = 36, STACK_GAP = 80;
/** Calendars stack with a calendar's height between them, so theirs may be wider. */
const CALENDAR_GAP = 240;

type Rect = { x: number; y: number; w: number; h: number };
/** `turned`: a rotated picture, which is never divided between sections. */
export type Piece = Rect & { kind: "box" | "calendar" | "picture"; turned?: boolean };
/** (The part of) a piece that belongs to a section. */
export type Part = Rect & { piece: number; section: number };
const sideGap = (a: Rect, b: Rect) => Math.max(a.x - b.x - b.w, 0, b.x - a.x - a.w);
const stackGap = (a: Rect, b: Rect) => Math.max(a.y - b.y - b.h, 0, b.y - a.y - a.h);
const gap = (a: Rect, b: Rect) => Math.hypot(sideGap(a, b), stackGap(a, b));

/**
 * Sorts a page into sections, e.g. the calendars, each of A1 … A6, and the thesis with its summary. Boxes stacked in a column or
 * nearly touching form a section; calendars only join calendars, however close other boxes are. A picture goes with the section
 * under or over it (else the nearest) but never ties two together: one spanning several columns is divided between them.
 * Pictures away from every box form sections of their own.
 */
export function sectionsOf(pieces: Piece[]): Part[] {
  const section = pieces.map(() => -1);
  let count = 0;
  const together = (a: Piece, b: Piece) => a.kind === b.kind && (a.kind === "calendar" ? gap(a, b) <= CALENDAR_GAP : sideGap(a, b) <= SIDE_GAP && stackGap(a, b) <= STACK_GAP);
  const spread = (from: number) => {
    const queue = [from], id = count++;
    section[from] = id;
    for (let i = queue.pop(); i !== undefined; i = queue.pop())
      pieces.forEach((p, j) => { if (section[j] === -1 && together(pieces[i!]!, p)) { section[j] = id; queue.push(j); } });
  };
  pieces.forEach((p, i) => { if (p.kind !== "picture") { if (section[i] === -1) spread(i); } });
  const parts: Part[] = [];
  const alone: number[] = [];
  pieces.forEach((p, i) => {
    const whole = { x: p.x, y: p.y, w: p.w, h: p.h, piece: i };
    if (p.kind !== "picture") { parts.push({ ...whole, section: section[i]! }); return; }
    const near = pieces.flatMap((b, j) => b.kind !== "picture" && gap(p, b) <= STACK_GAP ? [{ b, id: section[j]!, distance: gap(p, b) }] : []).sort((a, b) => a.distance - b.distance);
    if (!near.length) { alone.push(i); return; }
    // The columns under or over it, from left to right.
    const columns = new Map<number, { id: number; left: number; right: number }>();
    if (!p.turned) for (const { b, id } of near) {
      if (sideGap(p, b) > 0) continue;
      const c = columns.get(id);
      columns.set(id, { id, left: Math.min(b.x, c?.left ?? b.x), right: Math.max(b.x + b.w, c?.right ?? b.x + b.w) });
    }
    if (columns.size < 2) { parts.push({ ...whole, section: [...columns.keys()][0] ?? near[0]!.id }); return; }
    const row = [...columns.values()].sort((a, b) => a.left + a.right - b.left - b.right);
    let x = p.x;
    row.forEach((c, k) => {
      const next = row[k + 1], end = next ? Math.max(x, Math.min(p.x + p.w, (c.right + next.left) / 2)) : p.x + p.w;
      parts.push({ x, y: p.y, w: end - x, h: p.h, piece: i, section: c.id });
      x = end;
    });
  });
  alone.forEach(i => { if (section[i] === -1) spread(i); const p = pieces[i]!; parts.push({ x: p.x, y: p.y, w: p.w, h: p.h, piece: i, section: section[i]! }); });
  return parts;
}

/** 0 up to `from`, 1 from `to` on, easing in between. */
const ramp = (value: number, from: number, to: number) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/**
 * Which pieces are in the section being looked at (the one at, or nearest, the middle of the screen), and how much light the
 * others keep. `lit` maps a piece to its part in that section, from left (0) to right (1). The light follows how much of the
 * screen the section fills, so it works alike on phones and laptops, and for small sections how far in the zoom is.
 * Overviews (up to 45% zoom, where Rig and Money open) keep everything fully lit.
 */
export function sectionFocus(pieces: Piece[], view: { zoom: number; x: number; y: number }, stage: { w: number; h: number }): { lit: Map<number, { from: number; to: number }>; light: number } | null {
  const { zoom } = view;
  if (zoom <= 0.45) return null;
  // The visible part of the page, and its middle, in page coordinates.
  const seen = { x: -view.x / zoom, y: -view.y / zoom, w: stage.w / zoom, h: stage.h / zoom };
  const middle = { x: seen.x + seen.w / 2, y: seen.y + seen.h / 2, w: 0, h: 0 };
  const parts = sectionsOf(pieces);
  let looked = -1, distance = Infinity;
  for (const p of parts) {
    if (!p.w || !p.h || gap(p, seen) > 0) continue;
    // On a tie (a box on top of a picture) the box wins.
    const d = gap(p, middle) + (pieces[p.piece]!.kind === "picture" ? 0.01 : 0);
    if (d < distance) { distance = d; looked = p.section; }
  }
  if (looked === -1) return null;
  const mine = parts.filter(p => p.section === looked);
  const w = Math.max(...mine.map(p => p.x + p.w)) - Math.min(...mine.map(p => p.x)), h = Math.max(...mine.map(p => p.y + p.h)) - Math.min(...mine.map(p => p.y));
  const filled = Math.max(Math.sqrt((w * h) / (seen.w * seen.h)), 0.75 * w / seen.w, 0.75 * h / seen.h); // a slim column counts by its height
  const strength = Math.max(ramp(filled, 0.15, 0.32) * ramp(zoom, 0.45, 0.65), ramp(zoom, 1, 2));
  if (strength <= 0) return null;
  const lit = new Map(mine.map(p => { const whole = pieces[p.piece]!; return [p.piece, { from: whole.w ? (p.x - whole.x) / whole.w : 0, to: whole.w ? (p.x + p.w - whole.x) / whole.w : 1 }] as const; }));
  return { lit, light: Math.round((1 - (1 - DIMMED_LIGHT) * strength) * 100) / 100 };
}
