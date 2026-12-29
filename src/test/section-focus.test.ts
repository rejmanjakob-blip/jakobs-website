import { describe, expect, it } from "vitest";
import { DIMMED_LIGHT, sectionFocus, sectionsOf, type Piece } from "@/lib/section-focus";

const piece = (kind: Piece["kind"], x: number, y: number, w: number, h: number): Piece => ({ kind, x, y, w, h });
// Laid out like the Money tab: calendars, then thesis + summary, then A1–A3, with pictures above.
const page = [
  piece("calendar", -1679, 243, 476, 170), piece("calendar", -2155, 583, 952, 170),
  piece("box", -1144, 583, 170, 73), piece("box", -1144, 679, 170, 214), piece("box", -954, 582, 217, 250),
  piece("box", -609, 348, 184, 150), piece("box", -373, 348, 184, 150), piece("box", -132, 365, 184, 150),
  piece("picture", -1159, 102, 454, 445), piece("picture", -640, 118, 464, 222),
  piece("picture", 2000, 0, 40, 40),
];
const CALENDARS = [0, 1], THESIS = [2, 3, 4, 8], CODES = [5, 6, 7, 9];
const stage = { w: 1300, h: 800 };
const lookAt = (x: number, y: number, zoom: number) => sectionFocus(page, { zoom, x: stage.w / 2 - x * zoom, y: stage.h / 2 - y * zoom }, stage);
const lit = (focus: ReturnType<typeof sectionFocus>) => focus?.focused.flatMap((on, i) => on ? [i] : []);

describe("sections", () => {
  it("groups neighbours, keeps calendars apart, and never joins sections through a picture", () => {
    const ids = sectionsOf(page), members = (id: number) => ids.flatMap((other, i) => other === id ? [i] : []);
    expect(members(ids[0]!)).toEqual(CALENDARS);
    expect(members(ids[2]!)).toEqual(THESIS);
    expect(members(ids[5]!)).toEqual(CODES);
    expect(members(ids[10]!)).toEqual([10]);
  });
  it("lights the whole section in the middle of the screen", () => {
    expect(lit(lookAt(-1500, 660, 1))).toEqual(CALENDARS);
    expect(lit(lookAt(-900, 700, 1))).toEqual(THESIS);
    expect(lit(lookAt(-300, 420, 1))).toEqual(CODES);
  });
  it("dims the others gradually, down to two fifths, and not in an overview", () => {
    const lights = [0.425, 0.5, 0.55, 0.6, 0.8, 1, 2, 3].map(zoom => lookAt(-300, 420, zoom)?.light ?? 1);
    expect(lights[0]).toBe(1);
    expect([...lights].sort((a, b) => b - a)).toEqual(lights);
    expect(lights[2]).toBeLessThan(1); expect(lights[2]).toBeGreaterThan(DIMMED_LIGHT);
    expect(lights.at(-1)).toBe(DIMMED_LIGHT);
  });
  it("dims nothing when no section is on screen", () => { expect(lookAt(9000, 9000, 2)).toBeNull(); });
});
