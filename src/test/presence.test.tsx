import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HereNow, TakeoverPrompt } from "@/components/presence-bar";
import { GlowBoard } from "@/components/glow-board";
import { createPresence, tabLabel, type SaveLink } from "@/lib/presence";
import { checkInTab, emptyPresence, GONE_MS, LOGGED_OUT, SILENT_MS, WAIT_MS, type CheckIn } from "@/lib/presence-rules";

// The real rules on a pretend cloud that answers after a moment.
const cloud = vi.hoisted(() => ({ state: null as unknown, off: false, fail: false, calls: [] as string[], live: null as { key: string; message: string } | null, pulls: 0, lost: 0, answer: null as (() => Response) | null }));
vi.mock("@/lib/cloud-saves.functions", async () => {
  const rules = await import("@/lib/presence-rules");
  /** The next `lost` requests are never answered, like after the computer slept. */
  const noAnswer = async () => { if (cloud.lost > 0) { cloud.lost--; await new Promise(() => {}); } };
  return {
    cloudLeave: async () => {},
    cloudLivePush: async ({ data }: { data: { key: string; message: string } }) => { await new Promise(resolve => setTimeout(resolve, 100)); cloud.live = data; },
    cloudLivePull: async ({ data }: { data: string }) => { await noAnswer(); await new Promise(resolve => setTimeout(resolve, 100)); cloud.pulls++; return cloud.live?.key === data ? null : cloud.live; },
    cloudPresence: async ({ data, fetch }: { data: CheckIn; fetch?: (url: string) => Promise<Response> }) => {
      await noAnswer();
      if (cloud.answer) await fetch?.("/_serverFn/x");
      await new Promise(resolve => setTimeout(resolve, 100));
      cloud.calls.push(data.action);
      if (cloud.fail) throw new Error("offline");
      if (cloud.off) return null;
      cloud.state = rules.checkInTab((cloud.state as never) ?? rules.emptyPresence(), data, Date.now());
      return cloud.state;
    },
    cloudStatus: async () => ({ enabled: false, reason: "" }),
  };
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const req = (id: string, change: Partial<CheckIn> = {}): CheckIn => ({ id, label: id, hidden: false, opened: 1, busy: false, action: "", ...change });

describe("rules", () => {
  const two = (busy: boolean) => checkInTab(checkInTab(emptyPresence(), req("a", { busy }), 0), req("b", { opened: 2 }), 1);
  it("gives the first visible tab the editing and leaves later tabs viewing", () => {
    expect(checkInTab(emptyPresence(), req("a", { hidden: true }), 0).editor).toBe("");
    expect(two(true)).toMatchObject({ editor: "a", want: "" });
    expect(two(true).tabs.map(t => t.id)).toEqual(["a", "b"]);
  });
  it("moves editing at once when the old tab is saved and idle", () => {
    expect(checkInTab(two(false), req("b", { action: "take" }), 2).editor).toBe("b");
  });
  it("waits for a busy tab to save and yield", () => {
    const asked = checkInTab(two(true), req("b", { action: "take" }), 2);
    expect(asked).toMatchObject({ editor: "a", want: "b" });
    expect(checkInTab(asked, req("a", { busy: true }), 3).editor).toBe("a");
    expect(checkInTab(asked, req("a", { action: "yield" }), 4)).toMatchObject({ editor: "b", want: "" });
  });
  it("never waits forever for a tab that crashed or cannot save", () => {
    expect(checkInTab(two(true), req("b", { action: "take" }), SILENT_MS + 5).editor).toBe("b");
    let state = checkInTab(two(true), req("b", { action: "take" }), 2);
    for (let t = 1000; t <= WAIT_MS + 2000; t += 1000) state = checkInTab(checkInTab(state, req("a", { busy: true }), t), req("b", { action: "take" }), t);
    expect(state.editor).toBe("b");
  });
  it("frees editing when the tab closes, expires or the asking tab gives up", () => {
    expect(checkInTab(two(true), req("a", { action: "leave" }), 2).editor).toBe("");
    expect(checkInTab(two(true), req("b"), GONE_MS + 1).editor).toBe("b");
    const asked = checkInTab(two(true), req("b", { action: "take" }), 2);
    expect(checkInTab(asked, req("b", { action: "cancel" }), 3).want).toBe("");
    expect(checkInTab(asked, req("a", { action: "yield" }), 60_000)).toMatchObject({ editor: "a", want: "" });
  });
  it("lets only one of two tabs asking together in", () => {
    const asked = checkInTab(checkInTab(two(true), req("b", { action: "take" }), 2), req("c", { action: "take" }), 3);
    expect(asked).toMatchObject({ editor: "a", want: "b" });
  });
});

describe("tabs", () => {
  let stops: (() => void)[] = [];
  const open = (link?: Partial<SaveLink>, reload?: () => void) => {
    const tab = createPresence(reload);
    tab.attach({ clean: () => true, saveNow: async () => {}, pullLatest: async () => {}, follow: async () => {}, adopt: () => {}, letGo: async () => {}, ...link });
    stops.push(tab.start());
    return tab;
  };
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("BroadcastChannel", undefined); Object.assign(cloud, { state: null, off: false, fail: false, calls: [], live: null, pulls: 0, lost: 0, answer: null }); });
  afterEach(() => { stops.forEach(stop => stop()); stops = []; cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it.each([["saves", true], ["keeps on the device what it can't save", false]])("logs out when the login locks: %s, then reloads once", async (_, works) => {
    const log: string[] = [];
    vi.stubGlobal("fetch", async () => cloud.answer!());
    const tab = open({ clean: () => false, saveNow: async () => { log.push(`save, editing: ${tab.canEdit()}`); if (!works) await new Promise(() => {}); }, letGo: async () => { log.push("kept"); } }, () => log.push("reload"));
    cloud.answer = () => new Response("");
    await pass(20_000);
    expect(log).toEqual([]);
    cloud.answer = () => new Response("", { headers: { [LOGGED_OUT]: "1" } });
    await pass(60_000);
    expect(log).toEqual(["save, editing: false", "kept", "reload"]);
  });

  it("a board in use notices the lock within seconds, without waiting for a check-in", async () => {
    let status = 204, reloads = 0;
    const asked = vi.fn(async () => new Response(null, { status }));
    vi.stubGlobal("fetch", asked);
    open({}, () => reloads++);
    await pass(16_000);
    expect([asked.mock.calls.length, reloads]).toEqual([5, 0]);
    status = 401;
    await pass(3_100);
    expect(reloads).toBe(1);
  });

  it("an idle board shuts at the first touch after a lock", async () => {
    let status = 204, reloads = 0;
    vi.stubGlobal("fetch", async () => new Response(null, { status }));
    open({}, () => reloads++);
    await pass(10 * 60_000);
    status = 401;
    await pass(6_000);
    expect(reloads).toBe(0);
    window.dispatchEvent(new Event("pointermove"));
    await pass(50);
    expect(reloads).toBe(1);
  });

  it("saves the old tab before it yields, and loads that save before the new tab edits", async () => {
    const log: string[] = [];
    let dirty = true;
    const a = open({ clean: () => !dirty, saveNow: async () => {
      log.push(`a stops: ${!a.canEdit()}`);
      await new Promise(resolve => setTimeout(resolve, 2000));
      dirty = false; log.push("a saved");
    } });
    await pass(500);
    const b = open({ pullLatest: async () => { log.push(`b loads, editing: ${b.canEdit()}`); await new Promise(resolve => setTimeout(resolve, 300)); log.push("b loaded"); } });
    await pass(500);
    expect([a.get().role, b.get().role]).toEqual(["editor", "viewer"]);
    b.takeOver();
    for (let i = 0; i < 200; i++) { await pass(100); expect(a.canEdit() && b.canEdit()).toBe(false); }
    expect(log).toEqual(["a stops: true", "a saved", "b loads, editing: false", "b loaded"]);
    expect([a.get().role, b.get().role]).toEqual(["viewer", "editor"]);
    expect(b.get().asking).toBe("");
  });

  it("waits for an idle tab that just changed without a key or click (paste menu, dictation)", async () => {
    let dirty = false;
    const a = open({ clean: () => !dirty, saveNow: async () => { await new Promise(resolve => setTimeout(resolve, 1000)); dirty = false; } });
    await pass(500);
    const b = open();
    await pass(30_000);
    dirty = true; a.edited();
    await pass(150);
    b.takeOver();
    for (let i = 0; i < 150 && !(b.canEdit()); i++) await pass(100);
    expect([dirty, a.get().role, b.get().role]).toEqual([false, "viewer", "editor"]);
  });

  it("shows edits on another device within a second, and looks rarely when nothing happens", async () => {
    const a = open();
    await pass(500);
    // Without storage in the tests, every tab counts as another device.
    const got: [string, number][] = [];
    open({ follow: async message => { got.push([message, Date.now()]); } });
    await pass(30_000);
    for (let i = 0; i < 40; i++) {
      const made = Date.now(), message = `edit ${i}`;
      a.publish(() => message);
      await pass(1000);
      expect(got.at(-1)![0]).toBe(message);
      expect(got.at(-1)![1] - made).toBeLessThan(1000);
    }
    await pass(400_000);
    cloud.pulls = 0;
    await pass(60_000);
    expect(cloud.pulls).toBeLessThan(25);
  });

  it("shows edits again by itself after requests that were never answered", async () => {
    const a = open();
    await pass(500);
    const got: string[] = [];
    open({ follow: async message => { got.push(message); } });
    await pass(1000);
    cloud.lost = 2; // whatever either screen asks next
    await pass(16_000);
    expect(cloud.lost).toBe(0);
    await pass(11_000);
    a.publish(() => "after");
    await pass(4000);
    expect(got.at(-1)).toBe("after");
  });

  it("keeps trying to save before yielding", async () => {
    let failures = 2, dirty = true;
    const a = open({ clean: () => !dirty, saveNow: async () => { if (failures-- > 0) throw new Error("offline"); dirty = false; } });
    await pass(500);
    const b = open();
    await pass(500);
    b.takeOver();
    for (let i = 0; i < 60 && a.get().role !== "handing"; i++) await pass(100);
    await pass(500); // the first try has failed by now
    expect([dirty, a.get().role, b.canEdit()]).toEqual([true, "handing", false]);
    await pass(6000);
    expect([dirty, a.get().role, b.get().role]).toEqual([false, "viewer", "editor"]);
  });

  it("goes back to editing when the other tab cancels", async () => {
    const a = open({ clean: () => false, saveNow: () => new Promise(() => {}) });
    await pass(500);
    const b = open();
    await pass(500);
    b.takeOver();
    await pass(6000);
    expect(a.get().role).toBe("handing");
    b.cancel();
    await pass(16_000);
    expect([a.get().role, b.get().role]).toEqual(["editor", "viewer"]);
  });

  it("keeps its role through a lost connection, and edits freely without the cloud", async () => {
    const a = open();
    await pass(500);
    const b = open();
    await pass(500);
    cloud.fail = true;
    await pass(40_000);
    expect([a.get().role, b.get().role, a.get().tabs]).toEqual(["editor", "viewer", null]);
    cloud.fail = false; cloud.off = true;
    const c = open();
    await pass(500);
    const calls = cloud.calls.length;
    expect([c.get().role, c.canEdit()]).toEqual(["off", true]);
    stops.splice(0, 2).forEach(stop => stop());
    await pass(60_000);
    expect(cloud.calls.length).toBe(calls);
  });

  it("marks the editing tab in the browser's tab strip and lists every tab", async () => {
    document.title = "Vas Hermeticum";
    document.head.insertAdjacentHTML("beforeend", '<link rel="icon" href="/favicon.svg">');
    const icon = document.querySelector('link[rel="icon"]')!;
    const a = open();
    await pass(500);
    const b = open();
    await pass(16_000);
    const view = render(<HereNow presence={a} />);
    expect(document.title).toBe("● EDITING · Vas Hermeticum");
    expect(icon.getAttribute("href")).toMatch(/^data:image/);
    expect(screen.getByRole("button", { name: "2 open now, this tab: editing" })).toHaveTextContent("Editing window");
    fireEvent.click(screen.getByRole("button", { name: "1 window watching" }));
    expect(screen.getByRole("region", { name: "Open tabs" })).toHaveTextContent(/2 windows have.*● .*this window.*Editing.*○ .*View only/);
    view.unmount();
    render(<HereNow presence={b} />);
    expect(document.title).toBe("Vas Hermeticum");
    expect(icon.getAttribute("href")).toBe("/favicon.svg");
    icon.remove();
  });

  it("changes nothing in a view-only board and offers to take over", async () => {
    const a = open();
    await pass(500);
    render(<GlowBoard />);
    await pass(10_000);
    fireEvent.click(screen.getAllByRole("tab")[0]!);
    const title = () => screen.getAllByPlaceholderText("Title").find(el => el.closest('[role="tabpanel"]:not([hidden])'))! as HTMLInputElement;
    expect(screen.queryByRole("alertdialog")).toBeNull(); // looking around is free
    fireEvent.change(title(), { target: { value: "sneaky" } });
    expect(title()).toHaveValue("");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("another tab is editing. take over?");
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await pass(20_000);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.change(title(), { target: { value: "mine now" } });
    expect(title()).toHaveValue("mine now");
    expect(a.get().role).toBe("viewer");
  });

  it("closes the question without taking over", async () => {
    open();
    await pass(500);
    const b = open();
    await pass(500);
    render(<TakeoverPrompt presence={b} />);
    act(() => b.ask());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(b.get().role).toBe("viewer");
  });
});

it("names the browser and device", () => {
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
  expect(tabLabel(chrome, "board.example")).toBe("Chrome on Windows");
  expect(tabLabel(`${chrome} Edg/140.0`, "localhost")).toBe("Edge on Windows (local copy)");
  expect(tabLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604.1", "board.example")).toBe("Safari on iPhone");
});
