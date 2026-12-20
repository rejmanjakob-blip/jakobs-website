import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpNext } from "@/components/up-next";
import { dayKey } from "@/components/ledger-box";
import { initialBoard, newDashboard, type BoardState, type DashboardState } from "@/lib/board-state";
import { setTask, taskGroups } from "@/lib/tasks";

afterEach(cleanup);
const now = new Date(2026, 11, 20, 12);
const note = (id: string, text: string) => ({ id, label: id, text, x: 0, y: 0, width: 100, height: 100 });
const page = (title: string, notes: DashboardState["notes"]): DashboardState => ({ ...newDashboard(), title, notes });
const calendar = (day: string, value: string): DashboardState["ledgers"] => [{ id: "cal", label: "Next 4 days", x: 0, y: 0, width: 100, calendar: true, rows: [{ id: "r", key: day, value }] }];
function board(day = dayKey(now)): BoardState {
  return { ...initialBoard(), dashboards: [
    { ...page("Rig", [note("hub", "plain line\n ☐ A2 wrap up\n■ old\n☐ \n☐ same words"), note("copy", "☐ A2  Wrap up\n☐ only here")]), subTabs: [page("Cell", [note("cell", "☐ call back")])] },
    { ...page("Money", [note("m", "☐ same words")]), ledgers: calendar(day, "☐ $100\n☐ $100\nlunch"), subTabs: [] },
    { ...page("Health", []), subTabs: [] },
  ] };
}

describe("Up next", () => {
  it("gathers open tasks per domain, merging copies on one page only", () => {
    const { today, domains } = taskGroups(board(), now);
    expect(domains.map(d => [d.title, d.tasks.filter(t => !t.done).map(t => t.text)])).toEqual([["Rig", ["A2 wrap up", "same words", "only here", "call back"]], ["Money", ["same words"]]]);
    expect(today.map(t => t.text)).toEqual(["$100", "$100"]); // two lines of one box stay two tasks
    expect(new Set(today.map(t => t.id)).size).toBe(2);
    expect(taskGroups(board("2026-12-25"), now).today).toEqual([]);
  });

  it("ticks every copy on the page, nothing else, and can untick", () => {
    const before = board(), id = taskGroups(before, now).domains[0]!.tasks[0]!.id;
    const after = setTask(before, id, true);
    expect(after.dashboards[0]!.notes.map(n => n.text)).toEqual(["plain line\n ■ A2 wrap up\n■ old\n☐ \n☐ same words", "■ A2  Wrap up\n☐ only here"]);
    expect(after.dashboards[1]).toBe(before.dashboards[1]);
    expect(setTask(after, id, false)).toEqual(before);
  });

  it("ticks subtab lines and one of two equal calendar lines", () => {
    const b = board(), groups = taskGroups(b, now);
    expect(setTask(b, groups.domains[0]!.tasks.find(t => t.text === "call back")!.id, true).dashboards[0]!.subTabs[0]!.notes[0]!.text).toBe("■ call back");
    expect(setTask(b, groups.today[1]!.id, true).dashboards[1]!.ledgers[0]!.rows[0]!.value).toBe("☐ $100\n■ $100\nlunch");
  });

  it("shows three per tab, keeps a ticked task in view, and changes nothing when editing is refused", () => {
    const open = vi.fn();
    let allowed = true;
    function Page() {
      const [state, setState] = useState(() => board("2000-01-01"));
      return <UpNext board={state} onOpen={open} onClose={() => {}} edit={update => { if (allowed) setState(update); return allowed; }} />;
    }
    render(<Page />);
    expect(screen.queryByText("call back")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+ 1 more" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "call back" }));
    expect(screen.getByRole("checkbox", { name: "call back" })).toBeChecked();
    expect(screen.getByText("3 open")).toBeVisible();
    allowed = false;
    fireEvent.click(screen.getByRole("checkbox", { name: "only here" }));
    expect(screen.getByRole("checkbox", { name: "only here" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Go to cell: call back" }));
    expect(open).toHaveBeenCalledWith(0, 0);
  });
});
