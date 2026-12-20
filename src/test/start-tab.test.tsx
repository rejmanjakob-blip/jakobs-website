import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlowBoard } from "@/components/glow-board";
import { useBoardPersistence } from "@/hooks/use-board-persistence";
import { initialBoard, openOnStart, type BoardState } from "@/lib/board-state";

const api = vi.hoisted(() => ({ write: vi.fn(), read: vi.fn(), cached: vi.fn() }));
vi.mock("@/lib/local-saves", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/local-saves")>()), writeSave: api.write, readSave: api.read, lastSlot: () => 1, slotVersion: async () => 0 }));
vi.mock("@/lib/board-cache", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/board-cache")>()), readCachedBoard: api.cached, cacheBoard: vi.fn() }));
beforeEach(() => { vi.useFakeTimers(); api.cached.mockResolvedValue(null); api.write.mockResolvedValue({ slot: 1, saved_at: "x", version: 8 }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

const named = (titles: string[], active: number | null): BoardState => { const b = initialBoard(); return { ...b, active, activeSubtab: null, dashboards: b.dashboards.map((d, i) => ({ ...d, title: titles[i] ?? "" })) }; };
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Like the real page: what is restored or merged comes back as the next snapshot. */
function page() {
  let screenBoard = initialBoard();
  const set = (board: BoardState) => { screenBoard = board; hook.rerender({ board }); };
  const hook = renderHook(({ board }) => useBoardPersistence(board, set, update => set(update(screenBoard))), { initialProps: { board: screenBoard } });
  return { hook, set, get board() { return screenBoard; } };
}

describe("Opening on Money", () => {
  it("finds the tab by name, wherever it is, and leaves boards without it alone", () => {
    expect(openOnStart({ ...named(["Rig", "Health", " MONEY "], 1), activeSubtab: 0 })).toMatchObject({ active: 2, activeSubtab: null });
    const other = named(["Rig"], 0);
    expect(openOnStart(other)).toBe(other);
  });

  it("opens a save on Money without writing it back", async () => {
    api.read.mockResolvedValue({ board: named(["Rig", "Money"], 0), version: 7 });
    const p = page();
    await pass(3000);
    expect(p.board.active).toBe(1);
    expect(p.hook.result.current.status).toBe("saved");
    expect(api.write).not.toHaveBeenCalled();
  });

  it("stays on Money when a newer save replaces this device's copy", async () => {
    api.cached.mockResolvedValue({ slot: 1, board: named(["Rig", "Money"], 0), stamp: "v3" });
    api.read.mockResolvedValue({ board: named(["Rig", "Money", "New"], 2), version: 7 });
    const p = page();
    await pass(3000);
    expect(p.board.dashboards[2]!.title).toBe("New");
    expect(p.board.active).toBe(1);
    expect(api.write).not.toHaveBeenCalled();
  });
});

describe("Switching tabs", () => {
  it("is not saved, but the next edit is", async () => {
    api.read.mockResolvedValue({ board: named(["Rig", "Money"], 0), version: 7 });
    const p = page();
    await pass(1000);
    act(() => p.set({ ...p.board, active: 0 }));
    expect(p.hook.result.current.status).toBe("saved");
    await pass(3000);
    expect(api.write).not.toHaveBeenCalled();
    act(() => p.set({ ...p.board, homeView: { zoom: 2, x: 0, y: 0 } }));
    await pass(1000);
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(p.hook.result.current.status).toBe("saved");
  });

  it("still saves an edit when the tab is switched straight after it", async () => {
    api.read.mockResolvedValue({ board: named(["Rig", "Money"], 0), version: 7 });
    const p = page();
    await pass(1000);
    act(() => p.set({ ...p.board, homeView: { zoom: 2, x: 0, y: 0 } }));
    act(() => p.set({ ...p.board, active: 0 }));
    await pass(1000);
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(api.write.mock.calls[0]![1].homeView.zoom).toBe(2);
  });

  it("stores the undone board when an edit is undone while it is being saved", async () => {
    api.read.mockResolvedValue({ board: named(["Rig", "Money"], 0), version: 7 });
    let finish!: (value: unknown) => void;
    api.write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const p = page();
    await pass(1000);
    const before = p.board;
    act(() => p.set({ ...before, homeView: { zoom: 2, x: 0, y: 0 } }));
    await pass(1000);
    act(() => p.set({ ...before, active: 0 }));
    await act(async () => finish({ slot: 1, saved_at: "x", version: 8 }));
    await pass(1000);
    expect(api.write).toHaveBeenCalledTimes(2);
    expect(api.write.mock.calls[1]![1].homeView.zoom).toBe(1);
    expect(p.hook.result.current.status).toBe("saved");
  });

  it("does not use up an undo step", async () => {
    api.read.mockResolvedValue({ board: named(["Rig", "Money"], 0), version: 7 });
    render(<GlowBoard />);
    await pass(1000);
    expect(screen.getByRole("tab", { name: "Dashboard 2: Money" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Dashboard 1: Rig" }));
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });
});
