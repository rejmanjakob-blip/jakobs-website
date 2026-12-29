import { describe, expect, it } from "vitest";
import { DIMMED_LIGHT, sectionFocus, sectionsOf, type Piece } from "@/lib/section-focus";

const piece = (kind: Piece["kind"], x: number, y: number, w: number, h: number): Piece => ({ kind, x, y, w, h });
// Laid out like the Money tab: calendars, then thesis + summary, then the columns A1–A3, with pictures above.
const page = [
  piece("calendar", -1679, 243, 476, 170), piece("calendar", -2155, 583, 952, 170),
  piece("box", -1144, 583, 170, 73), piece("box", -1144, 679, 170, 214), piece("box", -954, 582, 217, 250),
  piece("box", -609, 348, 184, 144), piece("box", -618, 564, 200, 791), piece("box", -373, 348, 184, 144), piece("box", -370, 513, 173, 178),
  piece("box", -132, 365, 184, 144), piece("box", 108, 365, 184, 144),
  piece("picture", -1159, 102, 454, 445), piece("picture", -640, 118, 464, 222), piece("picture", -153, 117, 464, 226),
  piece("picture", 2000, 0, 40, 40),
];
const CALENDARS = [0, 1], THESIS = [2, 3, 4, 11], A1 = [5, 6, 12], A2 = [7, 8, 12], A3 = [9, 13];
const stage = { w: 1300, h: 800 };
const lookAt = (x: number, y: number, zoom: number, pieces = page) => sectionFocus(pieces, { zoom, x: stage.w / 2 - x * zoom, y: stage.h / 2 - y * zoom }, stage);
const lit = (focus: ReturnType<typeof sectionFocus>) => focus && [...focus.lit.keys()].sort((a, b) => a - b);

describe("sections", () => {
  it("makes each column a section, keeps calendars apart, and never joins sections through a picture", () => {
    const parts = sectionsOf(page), membersWith = (i: number) => { const id = parts.find(p => p.piece === i)!.section; return parts.flatMap(p => p.section === id ? [p.piece] : []).sort((a, b) => a - b); };
    expect(membersWith(0)).toEqual(CALENDARS);
    expect(membersWith(2)).toEqual(THESIS);
    expect(membersWith(5)).toEqual(A1);
    expect(membersWith(7)).toEqual(A2);
    expect(membersWith(9)).toEqual(A3);
    expect(membersWith(14)).toEqual([14]);
  });
  it("lights the section in the middle of the screen", () => {
    expect(lit(lookAt(-1500, 660, 1))).toEqual(CALENDARS);
    expect(lit(lookAt(-900, 700, 1))).toEqual(THESIS);
    expect(lit(lookAt(-500, 420, 1))).toEqual(A1);
    expect(lit(lookAt(-280, 420, 1))).toEqual(A2);
  });
  it("divides a picture between the columns under it, unless it is turned", () => {
    const left = lookAt(-500, 230, 1)!.lit.get(12)!, right = lookAt(-280, 230, 1)!.lit.get(12)!;
    expect(left.from).toBe(0); expect(right.to).toBe(1);
    expect(left.to).toBeCloseTo(right.from); expect(left.to).toBeCloseTo(0.5, 0);
    const turned = page.map((p, i) => i === 12 ? { ...p, turned: true } : p);
    expect(lookAt(-500, 230, 1, turned)!.lit.get(12)).toEqual({ from: 0, to: 1 });
  });
  it("dims the others gradually, down to two fifths, and not in an overview", () => {
    const lights = [0.425, 0.5, 0.55, 0.6, 0.8, 1, 2, 3].map(zoom => lookAt(-500, 420, zoom)?.light ?? 1);
    expect(lights[0]).toBe(1);
    expect([...lights].sort((a, b) => b - a)).toEqual(lights);
    expect(lights[2]).toBeLessThan(1); expect(lights[2]).toBeGreaterThan(DIMMED_LIGHT);
    expect(lights.at(-1)).toBe(DIMMED_LIGHT);
  });
  it("dims nothing when no section is on screen", () => { expect(lookAt(9000, 9000, 2)).toBeNull(); });
});
