import { describe, expect, it } from "vitest";
import { ACTIVE_FPS, REST_AFTER_MS, REST_FPS, clockRate, spinAngle } from "@/lib/motion-clock";

describe("Motion clock", () => {
  it("turns each spinner at its own speed and direction, whatever the frame rate", () => {
    expect(spinAngle(10, 0)).toBe(0);
    expect(spinAngle(10, 2500)).toBe(90);
    expect(spinAngle(-10, 2500)).toBe(-90);
    expect(spinAngle(0.25, 125)).toBe(180);
    expect(spinAngle(10, 12_500)).toBe(90); // wraps each turn
    expect(spinAngle(0, 1000)).toBe(0);
  });
  it("runs at 30 fps while in use, rests at 10 fps, and stops when hidden or empty", () => {
    const base = { hidden: false, focused: true, idleMs: 0, spinners: 3 };
    expect(clockRate(base)).toBe(ACTIVE_FPS);
    expect(clockRate({ ...base, idleMs: REST_AFTER_MS + 1 })).toBe(REST_FPS);
    expect(clockRate({ ...base, focused: false })).toBe(REST_FPS);
    expect(clockRate({ ...base, hidden: true })).toBe(0);
    expect(clockRate({ ...base, spinners: 0 })).toBe(0);
  });
});
