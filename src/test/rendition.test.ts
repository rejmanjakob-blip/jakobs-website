import { describe, expect, it } from "vitest";
import { boardSchema, initialBoard, newDashboard, type DashboardState } from "@/lib/board-state";
import { mergeBoards } from "@/lib/board-merge";
import { isRendition, nextRendition } from "@/lib/rendition";
import { taskGroups } from "@/lib/tasks";

const now = new Date(2027, 0, 1, 12), at = { x: 300, y: 200 };
const ledger = { x: 0, y: 0, width: 100 };
const page = (): DashboardState => ({ ...newDashboard(), id: "t", title: "Rig", items: [{ label: "Main", value: 40, text: "" }],
  bars: [{ id: "b", label: "Reps", value: 0, boxMode: true, boxTotal: 4, boxFilled: [true, false], x: 0, y: 0, width: 100 }, { id: "c", label: "metric 2", value: 0, x: 0, y: 0, width: 100 }],
  notes: [{ id: "n", label: "Plan", text: "Aim high\n■ done\n ☐ open\n☐ ", x: 0, y: 0, width: 100, height: 100 }],
  ledgers: [{ ...ledger, id: "l", label: "Cash", rows: [{ id: "r", key: "A1.1", value: "$150" }] },
    { ...ledger, id: "k", label: "Days", rows: [{ id: "1", key: "2026-12-31", value: "■ past" }, { id: "2", key: "2027-01-01", value: "■ now" }, { id: "3", key: "2027-01-02", value: "☐ later" }] }] });
const boardOf = (tab: DashboardState) => ({ ...initialBoard(), dashboards: [{ ...tab, subTabs: [] }] });

describe("renditions", () => {
  it("condenses the tab and starts the next version", () => {
    const next = nextRendition(page(), at, now), box = next.notes[1]!;
    expect(box.label).toBe("Rendition 1 · 2027-01-01");
    expect(box.text).toBe("Main: 40%\nReps: 25%\n\nCASH\nA1.1 $150\n\nDAYS\n2026-12-31\n✓ past\n2027-01-01\n✓ now\n\nPLAN\nAim high\n✓ done\n · open");
    expect(next.notes[0]!.text).toBe("Aim high\n☐ done\n ☐ open\n☐ ");
    expect(next.items[0]!.value).toBe(0);
    expect(next.bars[0]!.boxFilled).toEqual([false, false]);
    expect(next.ledgers[0]).toEqual(page().ledgers[0]);
    expect(next.ledgers[1]!.rows.map(row => row.value)).toEqual(["☐ now", "☐ later"]);
  });
  it("the third version holds two boxes, the first one untouched", () => {
    const second = nextRendition(page(), at, now), third = nextRendition(second, at, now);
    const boxes = third.notes.filter(isRendition);
    expect(boxes.map(box => box.label.slice(0, 11))).toEqual(["Rendition 1", "Rendition 2"]);
    expect(boxes[0]).toEqual(second.notes[1]);
    expect(boxes[1]!.text).not.toContain("RENDITION");
    expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x + boxes[0]!.width);
  });
  it("keeps checkboxes in titles out of Up next too", () => {
    const tab = { ...page(), items: [{ label: "Week\n☐ bank", value: 5, text: "" }] };
    expect(nextRendition(tab, at, now).notes[1]!.text).toContain("Week\n· bank: 5%");
  });
  it("does nothing on an untouched tab", () => {
    const blank = newDashboard();
    expect(nextRendition(blank, at, now)).toBe(blank);
  });
  it("survives saving and merging, and adds no tasks", () => {
    const base = boardSchema.parse(boardOf(page())), mine = boardSchema.parse(JSON.parse(JSON.stringify(boardOf(nextRendition(page(), at, now)))));
    const theirs = { ...base, dashboards: base.dashboards.map(tab => ({ ...tab, notes: tab.notes.map(note => ({ ...note, text: `${note.text}\nadded` })) })) };
    const notes = mergeBoards(base, mine, theirs).dashboards[0]!.notes;
    expect(notes[1]).toEqual(mine.dashboards[0]!.notes[1]);
    expect(notes[0]!.text).toContain("added");
    expect(taskGroups(mine, now).domains[0]!.tasks.map(task => task.text)).toEqual(["done", "open"]);
  });
});
