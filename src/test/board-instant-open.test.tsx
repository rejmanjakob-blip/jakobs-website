import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initialBoard, type BoardState } from "@/lib/board-state";
import { useBoardPersistence } from "@/hooks/use-board-persistence";

const api = vi.hoisted(() => ({ write: vi.fn(), read: vi.fn(), cached: vi.fn(), cache: vi.fn() }));
vi.mock("@/lib/local-saves", () => ({ writeSave: api.write, readSave: api.read, lastSlot: () => 1, rememberSlot: () => {}, slotVersion: async () => 0, SaveConflictError: class extends Error {}, OutdatedPageError: class extends Error {} }));
vi.mock("@/lib/board-cache", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/board-cache")>()), readCachedBoard: api.cached, cacheBoard: api.cache }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

const board = initialBoard();
const titled = (title: string): BoardState => { return { ...board, dashboards: board.dashboards.map((d, i) => i === 0 ? { ...d, title } : d) }; };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

describe("Opening from this device's copy", () => {
  it("shows the cached board before the save answers, and keeps it when the save is the same", async () => {
    const cachedBoard = titled("Rig");
    api.cached.mockResolvedValue({ slot: 1, board: cachedBoard, stamp: "v7" });
    const real = deferred<{ board: BoardState; version: number }>();
    api.read.mockReturnValue(real.promise);
    const restore = vi.fn();
    const { result } = renderHook(() => useBoardPersistence(initialBoard(), restore));
    await act(async () => {});
    expect(restore).toHaveBeenCalledWith(cachedBoard);
    expect(result.current.ready).toBe(true);
    expect(result.current.slot).toBeNull(); // no autosave until the real save answers
    await act(async () => { real.resolve({ board: titled("Rig"), version: 7 }); });
    expect(restore).toHaveBeenCalledTimes(1);
    expect(result.current.slot).toBe(1);
  });

  it("replaces the cached board with a newer save when nothing was edited", async () => {
    api.cached.mockResolvedValue({ slot: 1, board: titled("Old"), stamp: "v3" });
    const newer = titled("New");
    api.read.mockResolvedValue({ board: newer, version: 4 });
    // Like the real page: what restore puts on screen comes back as the next snapshot.
    let show: (board: BoardState) => void = () => {};
    const restore = vi.fn((board: BoardState) => show(board));
    const { rerender } = renderHook(({ board }) => useBoardPersistence(board, restore), { initialProps: { board: initialBoard() } });
    show = board => rerender({ board });
    await act(async () => {});
    expect(restore).toHaveBeenLastCalledWith(newer);
    expect(api.cache).toHaveBeenCalledWith({ slot: 1, board: newer, stamp: "v4" });
  });

  it("merges edits made meanwhile with a newer save, then autosaves", async () => {
    vi.useFakeTimers();
    const shown = titled("Old");
    api.cached.mockResolvedValue({ slot: 1, board: shown, stamp: "v3" });
    const real = deferred<{ board: BoardState; version: number }>();
    api.read.mockReturnValue(real.promise);
    api.write.mockResolvedValue({ slot: 1, saved_at: "x", version: 5 });
    const merge = vi.fn();
    const { rerender } = renderHook(({ board }) => useBoardPersistence(board, vi.fn(), merge), { initialProps: { board: initialBoard() } });
    await act(async () => {});
    const edited = { ...shown, active: 2, homeView: { zoom: 2, x: 0, y: 0 } };
    rerender({ board: edited });
    const theirs = { ...titled("Theirs") };
    await act(async () => { real.resolve({ board: theirs, version: 4 }); });
    expect(merge).toHaveBeenCalledTimes(1);
    const merged = merge.mock.calls[0]![0](edited) as BoardState;
    expect(merged.dashboards[0]!.title).toBe("Theirs");
    expect(merged.active).toBe(2);
    rerender({ board: merged });
    await act(async () => { vi.advanceTimersByTime(700); });
    expect(api.write).toHaveBeenCalledWith(1, merged, true, 4);
  });

  it("ignores a copy that belongs to another slot", async () => {
    api.cached.mockResolvedValue({ slot: 2, board: titled("Other"), stamp: "v1" });
    api.read.mockResolvedValue(null);
    const restore = vi.fn();
    renderHook(() => useBoardPersistence(initialBoard(), restore));
    await act(async () => {});
    expect(restore).not.toHaveBeenCalled();
  });
});
