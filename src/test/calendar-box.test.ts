import { describe, expect, it } from "vitest";
import { boardLines, calendarDays, isCalendar, newCalendarBox, newLongCalendarBox, nextDays, setCalendarDay } from "@/components/ledger-box";
import { ledgerBoxSchema, type BoardState } from "@/lib/board-state";

describe("calendar box", () => {
  it("lists today and the next three days, or more when asked, across a month end", () => {
    expect(nextDays(new Date(2026, 11, 30)).map(d => d.key)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(nextDays(new Date(2026, 11, 30), 8).at(-1)!.key).toBe("2027-01-06");
    expect(nextDays(new Date(2026, 11, 17))[0]).toMatchObject({ label: "Thu Dec 17", number: 17, rest: "Thu Dec 2026" });
    expect(nextDays(new Date(2026, 11, 31))[1]).toMatchObject({ number: 1, rest: "Fri Jan 2027" });
  });
  it("keeps one row per day and drops past and empty days", () => {
    let rows = setCalendarDay([], "2026-12-18", "Gym", "2026-12-17");
    rows = setCalendarDay(rows, "2026-12-17", "Call bank", "2026-12-17");
    expect(rows.map(r => [r.key, r.value])).toEqual([["2026-12-17", "Call bank"], ["2026-12-18", "Gym"]]);
    const id = rows[1]!.id;
    rows = setCalendarDay(rows, "2026-12-18", "Gym 6pm", "2026-12-18");
    expect(rows.map(r => [r.key, r.value])).toEqual([["2026-12-18", "Gym 6pm"]]);
    expect(rows[0]!.id).toBe(id);
    expect(setCalendarDay(rows, "2026-12-18", "", "2026-12-18")).toEqual([]);
  });
  it("keeps calendar rows out of money sums", () => {
    const page = { ledgers: [{ calendar: true, rows: [{ key: "2026-12-17", value: "$5" }] }, { rows: [{ key: "A1.1", value: "$5" }] }], subTabs: [] };
    expect(boardLines({ dashboards: [page] } as unknown as BoardState).map(l => l.key)).toEqual(["A1.1"]);
  });
});

describe("8-day calendar", () => {
  it("goes below the 4-day one: right edges in line, the gap as tall as each calendar", () => {
    const short = { ...newCalendarBox({ x: 300, y: 100 }), textScale: 2 };
    const long = newLongCalendarBox([short]);
    expect(long.width).toBe(short.width * 2);
    expect(long.x + long.width).toBe(short.x + short.width);
    expect(long.y - short.y).toBe(2 * 170 * 2);
  });
  it("keeps its 8 days through a save", () => {
    expect(ledgerBoxSchema.parse(newLongCalendarBox([])).days).toBe(8);
  });
  it("still shows 8 days after an older page saved it without the day count", () => {
    const { days: _days, ...stripped } = newLongCalendarBox([]);
    expect(calendarDays(stripped)).toBe(8);
    expect(calendarDays(newCalendarBox())).toBe(4);
  });
});

describe("isCalendar", () => {
  it("knows a calendar saved without its flag by its date lines", () => {
    expect(isCalendar({ rows: [{ id: "1", key: "2026-12-18", value: "Gym" }] })).toBe(true);
    expect(isCalendar({ rows: [{ id: "1", key: "A1.1", value: "$5" }] })).toBe(false);
    expect(isCalendar({ rows: [] })).toBe(false);
    expect(isCalendar({ calendar: true, rows: [] })).toBe(true);
  });
});
