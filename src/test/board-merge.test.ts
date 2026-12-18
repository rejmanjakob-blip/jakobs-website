import { describe, expect, it } from "vitest";
import { boardSchema, initialBoard, removeParent, reorderParent, type BoardState } from "@/lib/board-state";
import { mergeBoards, mergeText } from "@/lib/board-merge";

const clone = (b: BoardState): BoardState => JSON.parse(JSON.stringify(b));

describe("Merging edits from two browsers", () => {
  it("keeps edits to different notes on the same tab", () => {
    const base = initialBoard();
    const mine = clone(base); mine.dashboards[0]!.notes[0]!.text = "from laptop";
    const theirs = clone(base); theirs.dashboards[0]!.notes[1]!.text = "from phone";
    const merged = mergeBoards(base, mine, theirs);
    expect(merged.dashboards[0]!.notes[0]!.text).toBe("from laptop");
    expect(merged.dashboards[0]!.notes[1]!.text).toBe("from phone");
  });
  it("keeps edits on different tabs and the home screen", () => {
    const base = initialBoard();
    const mine = clone(base); mine.dashboards[2]!.title = "Money";
    const theirs = clone(base); theirs.dashboards[5]!.title = "Health";
    theirs.homePhotos.push({ id: "p1", src: "data:image/png;base64,x", x: 0, y: 0, width: 10, ratio: 1, rotation: 0, flipped: false });
    const merged = mergeBoards(base, mine, theirs);
    expect(merged.dashboards[2]!.title).toBe("Money");
    expect(merged.dashboards[5]!.title).toBe("Health");
    expect(merged.homePhotos.map(p => p.id)).toEqual(["p1"]);
  });
  it("keeps both when two browsers wrote in the same empty note", () => {
    const base = initialBoard();
    const mine = clone(base); mine.dashboards[0]!.notes[0]!.text = "mine";
    const theirs = clone(base); theirs.dashboards[0]!.notes[0]!.text = "theirs";
    expect(mergeBoards(base, mine, theirs).dashboards[0]!.notes[0]!.text).toBe("mine\ntheirs");
  });
  it("respects deletions and additions from either side", () => {
    const base = initialBoard();
    const removedId = base.dashboards[0]!.notes[2]!.id;
    const mine = clone(base); mine.dashboards[0]!.notes = mine.dashboards[0]!.notes.filter(n => n.id !== removedId);
    const theirs = clone(base); theirs.dashboards[0]!.notes.push({ id: "new", label: "Note", text: "added on phone", x: 0, y: 0, width: 100, height: 100 });
    const ids = mergeBoards(base, mine, theirs).dashboards[0]!.notes.map(n => n.id);
    expect(ids).not.toContain(removedId);
    expect(ids).toContain("new");
  });
  it("keeps edits to different lines and checkboxes of one note", () => {
    expect(mergeText("☐ milk\n☐ eggs\n☐ tea", "■ milk\n☐ eggs\n☐ tea", "☐ oat milk\n☐ eggs\n■ tea\n☐ rice")).toBe("■ oat milk\n☐ eggs\n■ tea\n☐ rice");
    expect(mergeText("a\nb\nc", "a\nc", "a\nb\nc\nd")).toBe("a\nc\nd");
  });
  it("keeps a move on one side and a resize on the other", () => {
    const base = initialBoard();
    const mine = clone(base); mine.dashboards[0]!.notes[0]!.x = 500;
    const theirs = clone(base); theirs.dashboards[0]!.notes[0]!.width = 300;
    expect(mergeBoards(base, mine, theirs).dashboards[0]!.notes[0]).toMatchObject({ x: 500, width: 300 });
  });
  it("matches tabs by id when one side reorders or deletes them", () => {
    const base = initialBoard();
    const mine = { ...reorderParent(clone(base), 0, 4), active: 4 };
    const theirs = removeParent(clone(base), 2); theirs.dashboards[0]!.title = "Rig";
    const merged = mergeBoards(base, mine, theirs);
    expect(merged.dashboards).toHaveLength(9);
    expect(merged.dashboards[merged.active!]!.title).toBe("Rig");
  });
  it("gives older saves the same tab ids on every device", () => {
    const old = clone(initialBoard()); old.dashboards.forEach(d => { delete d.id; });
    const ids = boardSchema.parse(old).dashboards.map(d => d.id);
    expect(boardSchema.parse(clone(old)).dashboards.map(d => d.id)).toEqual(ids);
    expect(new Set(ids).size).toBe(10);
  });
  it("keeps which tab is open per browser", () => {
    const base = initialBoard();
    const mine = { ...clone(base), active: 3 };
    const theirs = { ...clone(base), active: 7 };
    expect(mergeBoards(base, mine, theirs).active).toBe(3);
  });
});
