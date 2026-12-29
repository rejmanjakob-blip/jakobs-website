/** Light left on the other sections once one of them is fully zoomed in on: two fifths. */
export const DIMMED_LIGHT = 0.4;
/** Things at most this far apart on the page belong to one section (columns of one row sit about 50–60 apart). */
const SECTION_GAP = 80;
/** Calendars stack with a calendar's height between them, so theirs may be wider. */
const CALENDAR_GAP = 240;

export type Piece = { x: number; y: number; w: number; h: number; kind: "box" | "calendar" | "picture" };
type Rect = { x: number; y: number; w: number; h: number };
const gap = (a: Rect, b: Rect) => Math.hypot(Math.max(a.x - b.x - b.w, 0, b.x - a.x - a.w), Math.max(a.y - b.y - b.h, 0, b.y - a.y - a.h));

/**
 * Sorts a page into sections, e.g. the calendars, A1–A6, and the thesis with its summary: a number per piece, equal within one.
 * Neighbouring boxes form a section; calendars only join calendars, however close other boxes are. A picture goes with the
 * section nearest to it but never ties two together; pictures away from every box form sections of their own.
 */
export function sectionsOf(pieces: Piece[]): number[] {
  const section = pieces.map(() => -1);
  let count = 0;
  const spread = (from: number) => {
    const queue = [from], id = count++, kind = pieces[from]!.kind, reach = kind === "calendar" ? CALENDAR_GAP : SECTION_GAP;
    section[from] = id;
    for (let i = queue.pop(); i !== undefined; i = queue.pop())
      pieces.forEach((p, j) => { if (section[j] === -1 && p.kind === kind && gap(pieces[i!]!, p) <= reach) { section[j] = id; queue.push(j); } });
  };
  pieces.forEach((p, i) => { if (p.kind !== "picture" && section[i] === -1) spread(i); });
  const joined = pieces.map(p => {
    if (p.kind !== "picture") return -1;
    let near = -1, distance = SECTION_GAP;
    pieces.forEach((b, j) => { if (b.kind === "picture") return; const d = gap(p, b); if (d < distance) { distance = d; near = section[j]!; } });
    return near;
  });
  joined.forEach((id, i) => { if (id !== -1) section[i] = id; });
  pieces.forEach((_, i) => { if (section[i] === -1) spread(i); });
  return section;
}

/** 0 up to `from`, 1 from `to` on, easing in between. */
const ramp = (value: number, from: number, to: number) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/**
 * Which pieces are in the section being looked at (the one at, or nearest, the middle of the screen), and how much light the
 * others keep. The light follows how much of the screen that section fills, so it works alike on phones and laptops, and for
 * small sections how far in the zoom is. Overviews (up to 45% zoom, where Rig and Money open) keep everything fully lit.
 */
export function sectionFocus(pieces: Piece[], view: { zoom: number; x: number; y: number }, stage: { w: number; h: number }): { focused: boolean[]; light: number } | null {
  const { zoom } = view;
  if (zoom <= 0.45) return null;
  // The visible part of the page, and its middle, in page coordinates.
  const seen = { x: -view.x / zoom, y: -view.y / zoom, w: stage.w / zoom, h: stage.h / zoom };
  const middle = { x: seen.x + seen.w / 2, y: seen.y + seen.h / 2, w: 0, h: 0 };
  let nearest = -1, distance = Infinity;
  pieces.forEach((p, i) => {
    if (!p.w || !p.h || gap(p, seen) > 0) return;
    // On a tie (a box on top of a picture) the box wins.
    const d = gap(p, middle) + (p.kind === "picture" ? 0.01 : 0);
    if (d < distance) { distance = d; nearest = i; }
  });
  if (nearest === -1) return null;
  const sections = sectionsOf(pieces), focused = sections.map(id => id === sections[nearest]);
  const mine = pieces.filter((_, i) => focused[i]);
  const w = Math.max(...mine.map(p => p.x + p.w)) - Math.min(...mine.map(p => p.x)), h = Math.max(...mine.map(p => p.y + p.h)) - Math.min(...mine.map(p => p.y));
  const filled = Math.sqrt((w * h) / (seen.w * seen.h));
  const strength = Math.max(ramp(filled, 0.2, 0.4) * ramp(zoom, 0.45, 0.65), ramp(zoom, 1, 2));
  return strength > 0 ? { focused, light: Math.round((1 - (1 - DIMMED_LIGHT) * strength) * 100) / 100 } : null;
}
