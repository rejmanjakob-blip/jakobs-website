import { describe, expect, it } from "vitest";
import { amountOf, goalPercent, isGoalRow, ledgerTotal } from "@/components/ledger-box";
import { boardSchema, initialBoard, type BoardState } from "@/lib/board-state";
import { mergeBoards } from "@/lib/board-merge";

const row = (key: string, value: string) => ({ id: key, key, value });

describe("Dashboard boxes", () => {
  it("reads amounts and skips unknowns", () => {
    expect(amountOf("$150.00/m")).toBe(150);
    expect(amountOf("$2,,000.00/m")).toBe(2000);
    expect(amountOf("???")).toBeNull();
    expect(amountOf("")).toBeNull();
  });
  it("totals the amounts, keeping a shared /m", () => {
    expect(ledgerTotal([row("A1.1", "$150.00/m"), row("A1.2", "$0.00/m"), row("A1.3", "???")])).toBe("$150.00/m");
    expect(ledgerTotal([row("1.1", "100"), row("1.2", "$50/m")])).toBe("$150.00");
    expect(ledgerTotal([row("1.1", "")])).toBeNull();
  });
  it("treats a line coded Goal as the target", () => {
    expect(isGoalRow(row("Goal", "$10,000/m"))).toBe(true);
    expect(isGoalRow(row("goal monthly", "$10,000/m"))).toBe(true);
    expect(isGoalRow(row("A1", "$150/m"))).toBe(false);
    expect(goalPercent(2150, 10000)).toBe(22);
    expect(goalPercent(12000, 10000)).toBe(120);
  });
  it("saves with the board and older saves get an empty list", () => {
    const board = initialBoard();
    board.dashboards[1]!.ledgers.push({ id: "l1", label: "A1", x: 0, y: 0, width: 184, centered: true, rows: [{ ...row("A1.1", "$150.00/m"), highlight: true }] });
    expect(boardSchema.parse(JSON.parse(JSON.stringify(board)))).toEqual(board);
    const old = JSON.parse(JSON.stringify(initialBoard())) as { dashboards: Record<string, unknown>[] };
    old.dashboards.forEach(d => { delete d["ledgers"]; });
    expect(boardSchema.parse(old).dashboards[0]!.ledgers).toEqual([]);
  });
  it("merges dashboard boxes edited in two browsers", () => {
    const base = initialBoard();
    base.dashboards[1]!.ledgers = [{ id: "a", label: "A1", x: 0, y: 0, width: 184, rows: [] }, { id: "b", label: "A2", x: 0, y: 0, width: 184, rows: [] }];
    const clone = (b: BoardState): BoardState => JSON.parse(JSON.stringify(b));
    const mine = clone(base); mine.dashboards[1]!.ledgers[0]!.label = "A1 laptop";
    const theirs = clone(base); theirs.dashboards[1]!.ledgers[1]!.rows.push(row("A2.1", "$5/m"));
    const merged = mergeBoards(base, mine, theirs).dashboards[1]!.ledgers;
    expect(merged[0]!.label).toBe("A1 laptop");
    expect(merged[1]!.rows).toHaveLength(1);
  });
});
