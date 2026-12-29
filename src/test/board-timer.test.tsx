import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardTimer, parseTime, timeText } from "@/components/board-timer";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } });
  vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("Timer", () => {
  it("reads and writes times", () => {
    expect(["25", "1:30", "1:00:00", "0", "abc", "", "-5", "25:00:00"].map(parseTime)).toEqual([1_500_000, 90_000, 3_600_000, null, null, null, null, null]);
    expect([90_000, 3_600_000, 0, 59_001].map(timeText)).toEqual(["1:30", "1:00:00", "0:00", "1:00"]);
  });

  it("counts down, pauses, resumes, and flashes until cleared", () => {
    render(<BoardTimer />);
    press("Timer"); press("5 minutes"); press("Start");
    pass(60_010);
    expect(screen.getByRole("button", { name: "Timer, 4:00 left" })).toBeInTheDocument();
    press("Pause"); pass(600_000);
    expect(screen.getByRole("button", { name: "Timer, paused at 4:00" })).toBeInTheDocument();
    press("Resume"); pass(240_100);
    expect(screen.getByRole("status")).toHaveTextContent("Time is up");
    press(/Time is up/);
    expect(screen.getByRole("textbox", { name: "Time" })).toHaveValue("5:00");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("starts a typed time with Enter and keeps counting through a reload", () => {
    const page = render(<BoardTimer />);
    press("Timer");
    const field = screen.getByRole("textbox", { name: "Time" });
    act(() => field.focus()); // as when typing for real, so that Enter also leaves the field
    fireEvent.change(field, { target: { value: "1:30" } }); fireEvent.keyDown(field, { key: "Enter" });
    pass(10_000); page.unmount(); pass(20_000);
    const again = render(<BoardTimer />);
    expect(screen.getByRole("button", { name: "Timer, 1:00 left" })).toBeInTheDocument();
    again.unmount(); pass(90_000);
    render(<BoardTimer />);
    expect(screen.getByRole("status")).toHaveTextContent("Time is up");
  });

  it("shows its title beside the time and keeps it through a run, a reset and a reload", () => {
    const page = render(<BoardTimer />);
    press("Timer");
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Deep work" } });
    press("5 minutes"); press("Start"); pass(60_010);
    expect(screen.getByRole("button", { name: "Timer, 4:00 left, Deep work" })).toHaveTextContent("4:00Deep work");
    pass(240_100);
    press("Time is up, clear the timer, Deep work");
    page.unmount();
    render(<BoardTimer />);
    expect(screen.getByRole("button", { name: "Timer, Deep work" })).toHaveTextContent("5:00Deep work");
  });
});
