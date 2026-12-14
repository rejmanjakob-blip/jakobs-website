import { describe, expect, it } from "vitest";
import { applyPreset, currentPreset, layersOf, splitCircles, SPIN_PRESETS } from "@/lib/spin-presets";
import type { Photo } from "@/components/background-photos";

const photo = (over: Partial<Photo> = {}): Photo => ({ id: "p", src: "s.png", x: 10, y: 20, width: 200, ratio: 2, rotation: 0, flipped: false,
  spins: [{ cx: 0.25, cy: 0.5, r: 0.1, seconds: 60, bands: [{ r0: 0, r1: 0.1, seconds: 60 }] }, { cx: 0.75, cy: 0.5, r: 0.1, seconds: 60 }], ...over });

describe("spin presets", () => {
  it("keeps every circle between 4 and 7 layers", () => {
    expect(layersOf(undefined, 1)).toHaveLength(4);
    const many = Array.from({ length: 12 }, (_, i) => ({ r0: i, r1: i + 1 }));
    const merged = layersOf(many, 12);
    expect(merged).toHaveLength(7);
    expect(merged[0]!.r0).toBe(0);
    expect(merged.at(-1)!.r1).toBe(12);
  });
  it("moves every layer within the setting's speed range, differently per circle, and recognises the setting", () => {
    const styled = applyPreset([photo()], 2);
    const [a, b] = styled[0]!.spins!.map(s => s.bands!.map(band => band.seconds));
    for (const t of [...a!, ...b!]) { expect(Math.abs(t)).toBeGreaterThanOrEqual(SPIN_PRESETS[2].min); expect(Math.abs(t)).toBeLessThanOrEqual(SPIN_PRESETS[2].max); }
    expect(a).not.toEqual(b);
    expect(currentPreset(styled)).toBe(2);
    expect(applyPreset([photo()], 2)).toEqual(styled); // the same every time
    expect(currentPreset(applyPreset([photo()], 1))).toBe(1);
  });
  it("splits a picture into one piece per circle, each placed where its circle was", () => {
    const [rest, a, b] = splitCircles(photo(), 0, () => "new");
    expect(rest!.spins).toEqual([]);
    // Image is 200 × 100; the first circle is centred at (50, 50) with radius 20, so its piece is 40 × 40 at (40, 50).
    expect(a).toMatchObject({ x: 40, y: 50, crop: { left: 0.15, right: 0.65, top: 0.3, bottom: 0.3 } });
    expect(a!.width).toBeCloseTo(40);
    expect(a!.ratio).toBeCloseTo(1);
    expect(a!.spins![0]!.bands!.length).toBeGreaterThanOrEqual(4);
    expect(b!.x).toBeCloseTo(140);
  });
  it("mirrors pieces of a flipped picture", () => {
    const [, a] = splitCircles(photo({ flipped: true }), 0, () => "new");
    expect(a!.x).toBeCloseTo(140); // the left circle shows on the right when flipped
  });
});

import { isCirclePiece, nextPreset, SPIN_OFF } from "@/lib/spin-presets";
describe("one-button spin", () => {
  it("cycles Drift → Clockwork → Surge → off → Drift, and recognises off", () => {
    expect([0, 1, 2, SPIN_OFF].map(nextPreset)).toEqual([1, 2, SPIN_OFF, 0]);
    expect(currentPreset(applyPreset([photo()], SPIN_OFF))).toBe(SPIN_OFF);
  });
  it("knows a split-out circle from a whole picture", () => {
    const [rest, piece] = splitCircles(photo(), 0, () => "new");
    expect(isCirclePiece(piece!)).toBe(true);
    expect(isCirclePiece(rest!)).toBe(false);
  });
});
