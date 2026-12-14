import { describe, expect, it } from "vitest";
import { jumpPlaces, netOf, plainMoney } from "@/components/ledger-box";
import { initialBoard, newDashboard } from "@/lib/board-state";

const lines = [
  { key: "A1", value: "Car earner ? · ?/h" }, { key: "A1.1", value: "$150.00/m" }, { key: "A1.2", value: "$0.00/m" }, { key: "A1.3", value: "???" },
  { key: "A2.1", value: "$2,,000.00/m" }, { key: "A3.1", value: "-$2,000" }, { key: "A3.2", value: "$500" }, { key: "A4.1", value: "" },
];

describe("summary lines", () => {
  it("adds up every sub-line of a code, skipping unknowns", () => {
    expect(netOf("A1", lines)).toEqual({ sum: 150, monthly: true });
    expect(netOf("A2", lines)).toEqual({ sum: 2000, monthly: true });
    expect(netOf("A3", lines)).toEqual({ sum: -1500, monthly: false });
    expect(netOf("A4", lines)).toEqual({ sum: 0, monthly: false });
  });
  it("is not a summary when the code has no sub-lines or is itself a sub-line", () => {
    expect(netOf("A9", lines)).toBeNull();
    expect(netOf("A1.1", lines)).toBeNull();
    expect(netOf("", lines)).toBeNull();
    expect(netOf("A1 Car earner", lines)).toEqual({ sum: 150, monthly: true });
  });
  it("shows plain whole dollars", () => {
    expect(plainMoney(150, true)).toBe("$150/m");
    expect(plainMoney(-1500.4)).toBe("-$1,500");
    expect(plainMoney(0)).toBe("$0");
  });
  it("links each summary code to its subtab and back to the summary tab", () => {
    const board = initialBoard();
    const money = board.dashboards[1]!;
    money.subTabs = [{ ...newDashboard(), title: "A1" }, { ...newDashboard(), title: "a2" }];
    money.subTabs[0]!.ledgers = [{ id: "l1", label: "A1", x: 0, y: 0, width: 184, rows: [{ id: "r1", key: "A1.1", value: "$150/m" }] }];
    money.subTabs[1]!.ledgers = [{ id: "l2", label: "A2", x: 0, y: 0, width: 184, rows: [{ id: "r2", key: "A2.1", value: "$5" }] }];
    money.ledgers = [{ id: "s", label: "Scoreboard", x: 0, y: 0, width: 184, rows: [{ id: "s1", key: "A1 Car", value: "" }, { id: "s2", key: "A2", value: "" }, { id: "s3", key: "A9", value: "" }] }];
    const lines = [...money.ledgers, ...money.subTabs[0]!.ledgers, ...money.subTabs[1]!.ledgers].flatMap(l => l.rows);
    const { targets, homes } = jumpPlaces(board, lines);
    expect(targets.get("A1")).toEqual({ parent: 1, child: 0 });
    expect(targets.get("A2")).toEqual({ parent: 1, child: 1 });
    expect(homes.get("A1")).toEqual({ parent: 1, child: null });
    expect(homes.get("A2")).toEqual({ parent: 1, child: null });
    expect(homes.has("A9")).toBe(false);
  });
});
