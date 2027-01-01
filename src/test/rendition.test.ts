import { describe, expect, it } from "vitest";
import { boardLines, jumpPlaces } from "@/components/ledger-box";
import { addParent, applyResets, boardSchema, initialBoard, isArchive, newDashboard, type BoardState, type DashboardState } from "@/lib/board-state";
import { mergeBoards } from "@/lib/board-merge";
import { domainProgress } from "@/lib/domain-progress";
import { completeRendition } from "@/lib/rendition";
import { taskGroups } from "@/lib/tasks";

const now = new Date(2027, 0, 1, 12), at = { x: 300, y: 200 };
const size = { x: 5, y: 6, width: 100 };
const page = (title: string): DashboardState => ({ ...newDashboard(), id: title, title, items: [{ label: "Main", value: 40, text: "" }],
  photos: [{ id: "p", src: "data:image/png;base64,AA", x: 0, y: 0, width: 50, ratio: 1, rotation: 0, flipped: false }],
  graphs: [{ id: "g", xTitle: "x", yTitle: "y", values: [10, 90], x: 0, y: 0, width: 200, height: 200, mode: "percent", denominator: 1 }],
  bars: [{ ...size, id: "b", label: "Reps", value: 0, boxMode: true, boxTotal: 4, boxFilled: [true, false] }],
  notes: [{ ...size, id: "n", label: "Plan", text: "Aim high\n■ done\n☐ open", height: 100, reset: { every: "day", time: "08:00", last: "2026-12-01T00:00:00.000Z" } }],
  ledgers: [{ ...size, id: "l", label: "Cash", rows: [{ id: "r", key: "A1.1", value: "$150" }] }, { ...size, id: "k", label: "Days", calendar: true, rows: [{ id: "1", key: "2027-01-01", value: "☐ now" }] }] });
const start = (): BoardState => boardSchema.parse({ ...initialBoard(), active: 0, dashboards: [{ ...page("Rig"), subTabs: [page("Cell")] }] });
const reload = (board: BoardState) => boardSchema.parse(JSON.parse(JSON.stringify(board)));

describe("renditions", () => {
  it("keeps the whole old tab and leaves an empty one with a box that opens it", () => {
    const before = start(), after = reload(completeRendition(before, 0, null, at, now));
    const { subTabs, ...content } = before.dashboards[0]!, tab = after.dashboards[0]!, old = after.dashboards[1]!.subTabs[0]!;
    expect(old).toEqual({ ...content, id: old.id });
    expect(tab.subTabs).toEqual(subTabs);
    expect(tab.photos).toEqual(content.photos);
    expect([tab.items[0]!.value, tab.bars[0]!.boxFilled, tab.notes[0]!.text, tab.graphs[0]!.values, tab.ledgers[0]!.rows[0]!.value, tab.ledgers[1]!.rows]).toEqual([0, [], "", [0, 0], "", []]);
    expect(tab.notes[1]).toMatchObject({ id: old.id, label: "Rendition 1" });
    const { targets, homes } = jumpPlaces(after, boardLines(after));
    expect([targets.get(old.id!), homes.get(old.id!)]).toEqual([{ parent: 1, child: 0 }, { parent: 0, child: null }]);
  });
  it("gives the third version two boxes, for subtabs too, and fills new archives past 20", () => {
    let board = start();
    for (let i = 0; i < 45; i++) board = completeRendition(board, 0, 0, at, now);
    board = reload(board);
    expect(board.dashboards.map(d => d.subTabs.length)).toEqual([1, 20, 20, 5]);
    expect(board.dashboards[1]!.subTabs[2]!.notes.slice(1).map(n => n.label)).toEqual(["Rendition 1", "Rendition 2"]);
    expect(board.dashboards[0]!.subTabs[0]!.notes).toHaveLength(46);
  });
  it("keeps old tabs out of tasks, totals, home and scheduled unticking", () => {
    const after = completeRendition(start(), 0, null, at, now), one = { ...after, dashboards: after.dashboards.slice(0, 1) };
    expect(taskGroups(after, now)).toEqual(taskGroups(one, now));
    expect(boardLines(after)).toEqual(boardLines(one));
    expect(domainProgress(after)).toEqual(domainProgress(one));
    expect(applyResets(after, now)!.dashboards[1]).toBe(after.dashboards[1]);
  });
  it("merges with edits made elsewhere and stays behind new tabs", () => {
    const base = start(), mine = completeRendition(base, 0, null, at, now), merged = mergeBoards(base, mine, addParent(base));
    expect(merged.dashboards.map(isArchive)).toEqual([false, false, true]);
    expect(merged.dashboards[2]).toEqual(mine.dashboards[1]);
    const added = addParent(mine);
    expect([added.active, added.dashboards.map(isArchive)]).toEqual([1, [false, false, true]]);
    const shuffled = reload({ ...added, active: 1, dashboards: [added.dashboards[2]!, added.dashboards[0]!, added.dashboards[1]!] });
    expect([shuffled.active, shuffled.dashboards.map(isArchive)]).toEqual([0, [false, false, true]]);
  });
  it("is loaded whole by v1's rules: only fields and sizes it knows", () => {
    const after = completeRendition(start(), 0, null, at, now);
    expect(Object.keys(after.dashboards[1]!).sort()).toEqual(Object.keys({ ...newDashboard(), subTabs: [] }).sort());
  });
});
