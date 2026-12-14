import { describe, expect, it } from "vitest";
import { domainProgress } from "@/lib/domain-progress";
import type { BoardState, DashboardState } from "@/lib/board-state";

const page = (title: string, anchor: Partial<DashboardState["items"][number]>, bars: Partial<DashboardState["bars"][number]>[] = []): DashboardState => ({
  title, photos: [], graphs: [], notes: [], ledgers: [], view: { zoom: 1, x: 0, y: 0 },
  items: [{ label: "a", value: 0, text: "", ...anchor }],
  bars: bars.map((bar, i) => ({ id: `b${i}`, label: "b", value: 0, x: 0, y: 0, width: 100, ...bar })),
});
const board = (dashboards: BoardState["dashboards"]): BoardState => ({ active: null, activeSubtab: null, homePhotos: [], homeView: { zoom: 1, x: 0, y: 0 }, dashboards });

describe("domainProgress", () => {
  it("gives 0 with nothing counted for a tab without countable boxes", () => {
    const empty = { ...page("Rig", { boxMode: true }), subTabs: [] };
    expect(domainProgress(board([empty]))).toEqual([{ title: "Rig", percent: 0, counted: 0 }]);
  });

  it("averages the parent tab together with its subtabs", () => {
    const money = { ...page("Money", { value: 50 }, [{ value: 100 }]), subTabs: [page("Sub", { boxMode: true, boxTotal: 4, boxFilled: [true, false, false, false] })] };
    expect(domainProgress(board([money]))[0]).toEqual({ title: "Money", percent: (50 + 100 + 25) / 3, counted: 3 });
  });

  it("caps a box that is over its total at 100%", () => {
    const over = { ...page("Health", { boxMode: true, boxTotal: 2, boxFilled: [true, true, true, true] }), subTabs: [] };
    expect(domainProgress(board([over]))[0]?.percent).toBe(100);
  });

  it("skips a checkbox box with no total", () => {
    const shadow = { ...page("Shadow", { value: 40 }, [{ boxMode: true, boxFilled: [true] }]), subTabs: [] };
    expect(domainProgress(board([shadow]))[0]).toEqual({ title: "Shadow", percent: 40, counted: 1 });
  });
});
