import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSiteUpdate } from "@/lib/site-update";

let live = "a", visible = "visible";
const pass = (minutes: number) => act(() => vi.advanceTimersByTimeAsync(minutes * 60_000));
const turn = (state: string) => act(async () => { visible = state; document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(0); });
beforeEach(() => {
  vi.useFakeTimers(); live = "a"; visible = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible as DocumentVisibilityState);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ build: live }) })));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("offers a newer version but never reloads a page in use", async () => {
  const reload = vi.fn();
  const { result } = renderHook(() => useSiteUpdate(() => true, { build: "a", reload }));
  await pass(11);
  expect(result.current).toBe(false);
  live = "b";
  await pass(60);
  expect(result.current).toBe(true);
  expect(reload).not.toHaveBeenCalled();
});

it("reloads a page left in the background only once everything is saved", async () => {
  const reload = vi.fn();
  let clean = false;
  renderHook(() => useSiteUpdate(() => clean, { build: "a", reload }));
  await pass(1);
  live = "b";
  await turn("hidden");
  await pass(30);
  expect(reload).not.toHaveBeenCalled();
  clean = true;
  await pass(5);
  expect(reload).toHaveBeenCalled();
});

it("does not reload after a short look at another tab, when offline, or while developing", async () => {
  const reload = vi.fn();
  const { result } = renderHook(() => useSiteUpdate(() => true, { build: "a", reload }));
  live = "b";
  await turn("hidden"); await pass(6); await turn("visible"); await pass(30);
  expect(reload).not.toHaveBeenCalled();
  expect(result.current).toBe(true);
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  expect(renderHook(() => useSiteUpdate(() => true, { build: "a", reload })).result.current).toBe(false);
  const fetched = vi.fn(); vi.stubGlobal("fetch", fetched);
  renderHook(() => useSiteUpdate(() => true, { build: "", reload }));
  await pass(30);
  expect(reload).not.toHaveBeenCalled();
});
