import { describe, expect, it } from "vitest";
import { circleCenter, type Photo } from "@/components/background-photos";
import { centeredView } from "@/components/dashboard-view";

const photo: Photo = { id: "p", src: "p.png", x: 100, y: 50, width: 200, ratio: 2, rotation: 0, flipped: false };
describe("circle anchor", () => {
  it("finds the circle's page position through crop, flip and rotation", () => {
    const circle = { cx: 0.75, cy: 0.5 };
    expect(circleCenter(photo, circle)).toEqual({ x: 250, y: 100 });
    expect(circleCenter({ ...photo, flipped: true }, circle)).toEqual({ x: 150, y: 100 });
    expect(circleCenter({ ...photo, crop: { left: 0.5, right: 0, top: 0, bottom: 0 } }, circle)).toEqual({ x: 200, y: 100 });
    const turned = circleCenter({ ...photo, rotation: 90 }, circle);
    expect(turned.x).toBeCloseTo(200); expect(turned.y).toBeCloseTo(150);
  });
  it("puts that point in the middle of the area under the top bar", () => {
    const view = centeredView({ x: 250, y: 100 }, 0.5, { w: 1000, h: 850 }, 50);
    expect(view.x + 250 * view.zoom).toBe(500);
    expect(view.y + 100 * view.zoom).toBe(400);
  });
});
