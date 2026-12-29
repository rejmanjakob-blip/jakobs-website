import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MirrorView } from "@/components/mirror-view";
import { initialBoard } from "@/lib/board-state";
import { createPlayer, createRecorder, mirrorStyles, pictureKey, type Batch } from "@/lib/mirror-dom";
import { createMirror, cutter, joiner } from "@/lib/mirror-link";
import type { Presence, PresenceStore } from "@/lib/presence";

const cloud = vi.hoisted(() => ({ mail: new Map<string, string[]>() }));
vi.mock("@/lib/cloud-saves.functions", () => ({
  cloudMail: async ({ data }: { data: { to?: string; messages?: string[]; take?: string } }) => {
    await new Promise(resolve => setTimeout(resolve, 50));
    if (data.to) cloud.mail.set(data.to, [...cloud.mail.get(data.to) ?? [], ...data.messages ?? []]);
    return data.take ? cloud.mail.get(data.take)?.splice(0, 20) ?? [] : [];
  },
}));

const PICTURE = `data:image/png;base64,${"QUJD".repeat(2000)}`;
const frame = () => document.implementation.createHTMLDocument("");
/** Marks are the player's own; everything else has to be equal. */
const look = (body: HTMLElement) => body.outerHTML.replace(/ data-m-[a-z-]+=""/g, "");
let recorder: ReturnType<typeof createRecorder> | null = null;
afterEach(() => { recorder?.stop(); recorder = null; cleanup(); document.body.innerHTML = ""; cloud.mail.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the picture", () => {
  it("stays equal through hundreds of random changes, also after a message round trip", async () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    document.body.innerHTML = "<div><p>one</p><svg viewBox='0 0 1 1'><path d='M0 0'/></svg></div>";
    recorder = createRecorder();
    const doc = frame(), player = createPlayer(doc, () => undefined, () => {});
    player.apply(JSON.parse(JSON.stringify(recorder.everything())) as Batch);
    expect(look(doc.body)).toBe(look(document.body));
    const pool: Element[] = [];
    for (let round = 0; round < 400; round++) {
      for (let step = random(6); step >= 0; step--) {
        const all = [...document.body.querySelectorAll("*")], some = () => all[random(all.length)] ?? document.body;
        const el = some();
        switch (random(8)) {
          case 0: { const made = document.createElement(["div", "p", "span"][random(3)]!); made.append(`t${random(99)}`, document.createElement("i")); el.append(made); break; }
          case 1: if (all.length > 8) { el.remove(); if (random(2)) pool.push(el); } break;
          case 2: el.setAttribute("style", `left: ${random(500)}px`); break;
          case 3: el.toggleAttribute("data-x"); break;
          case 4: { const to = some(); if (!el.contains(to)) to.insertBefore(el, to.firstChild); break; }
          case 5: { const text = [...el.childNodes].find(n => n.nodeType === 3) as Text | undefined; if (text) text.data = `w${random(999)}`; break; }
          case 6: { const back = pool.pop(); if (back && !back.contains(el)) el.append(back); break; }
          default: el.append(`more${random(9)}`);
        }
      }
      if (random(3) === 0) await Promise.resolve();
      const batch = recorder.changes();
      if (batch) player.apply(JSON.parse(JSON.stringify(batch)) as Batch);
      expect(look(doc.body)).toBe(look(document.body));
    }
  });

  it("carries typing, ticks, focus and the pointer, and nothing when nothing changed", () => {
    document.body.innerHTML = "<label><textarea></textarea></label><input type='checkbox'><input type='password'><script>1</script>";
    recorder = createRecorder();
    const doc = frame(), player = createPlayer(doc, () => undefined, () => {});
    player.apply(recorder.everything());
    expect(doc.querySelector("script")).toBeNull();
    const [area, box, secret] = [...document.querySelectorAll<HTMLInputElement>("textarea, input")];
    area!.value = "typed"; box!.checked = true; secret!.value = "hidden"; area!.focus();
    fireEvent(area!, new MouseEvent("pointermove", { bubbles: true, clientX: 12, clientY: 34 }));
    player.apply(recorder.changes()!);
    const [area2, box2, secret2] = [...doc.querySelectorAll<HTMLInputElement>("textarea, input")];
    expect([area2!.value, box2!.checked, secret2!.value]).toEqual(["typed", true, ""]);
    expect(area2!.hasAttribute("data-m-focus") && area2!.parentElement!.hasAttribute("data-m-focus-within")).toBe(true);
    expect(recorder.changes()).toBeNull();
  });

  it("sends a picture's key only; the other screen uses its own copy or asks for it", () => {
    document.body.innerHTML = `<img src="${PICTURE}">`;
    recorder = createRecorder();
    const whole = recorder.everything();
    expect(JSON.stringify(whole).length).toBeLessThan(1500);
    const has = frame();
    createPlayer(has, key => key === pictureKey(PICTURE) ? PICTURE : undefined, () => {}).apply(whole);
    expect(has.querySelector("img")!.getAttribute("src")).toBe(PICTURE);
    const lacks = frame(), asked: string[] = [], player = createPlayer(lacks, () => undefined, key => asked.push(key));
    player.apply(whole);
    expect(lacks.querySelector("img")!.hasAttribute("src")).toBe(false);
    player.apply({ picture: [asked[0]!, recorder.picture(asked[0]!)!] });
    expect(lacks.querySelector("img")!.getAttribute("src")).toBe(PICTURE);
  });

  it("draws hover, focus and touch rules as on the working screen", () => {
    const css = ".a:hover>.b,.c:focus-within .d:not(:focus),.hover\\:x:hover{}@media (hover:hover){}@media (pointer: coarse){}p::before{}a:focus-visible{}";
    expect(mirrorStyles(css, { hover: true, coarse: false })).toBe(".a[data-m-hover]>.b,.c[data-m-focus-within] .d:not([data-m-focus]),.hover\\:x[data-m-hover]{}@media (min-width:0px){}@media (max-width:0px){}p::before{}a[data-m-focus-visible]{}");
  });
});

it("puts long messages back together and notices a missing piece", () => {
  const whole: string[] = [], broken = vi.fn(), pieces: string[] = [];
  const send = cutter(piece => pieces.push(piece)), text = "a.+1".repeat(50_000);
  send(text); send("short");
  expect(pieces.length).toBe(5);
  pieces.forEach(joiner(got => whole.push(got), broken));
  expect(whole).toEqual([text, "short"]);
  pieces.filter((_, i) => i !== 1).forEach(joiner(() => {}, broken));
  expect(broken).toHaveBeenCalled();
});

describe("two screens", () => {
  const A = "a".repeat(32), B = "b".repeat(32);
  const tab = (id: string, near: boolean) => {
    let state = { role: id === A ? "editor" : "viewer", editor: A, tabs: [{ id: A, label: "Chrome on Mac" }, { id: B, label: "Edge on Windows" }], asking: "", lostTo: "" } as unknown as Presence;
    const listeners = new Set<() => void>();
    let mail: (messages: string[]) => void = () => {};
    return { id, get: () => state, canEdit: () => state.role === "editor", sameBrowser: () => near, mail: (f: typeof mail) => { mail = f; }, bring: () => mail(cloud.mail.get(id)?.splice(0) ?? []),
      subscribe: (f: () => void) => { listeners.add(f); return () => listeners.delete(f); }, become: (change: Partial<Presence>) => { state = { ...state, ...change }; listeners.forEach(f => f()); } } as unknown as PresenceStore & { bring: () => void; become: (change: Partial<Presence>) => void };
  };
  class Channel {
    static all = new Set<Channel>(); onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { Channel.all.add(this); }
    postMessage(data: unknown) { for (const other of Channel.all) if (other !== this) setTimeout(() => other.onmessage?.({ data }), 1); }
    close() { Channel.all.delete(this); }
  }
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it.each([["in the same browser", true], ["through the cloud when devices can't connect directly", false]])("mirrors %s, live, and records only while watched", async (_, near) => {
    vi.useFakeTimers(); Channel.all.clear(); vi.stubGlobal("BroadcastChannel", Channel);
    const a = tab(A, near), b = tab(B, near), work = createMirror(a, { rtc: false }), watch = createMirror(b, { rtc: false });
    const ends = [work.start(), watch.start()], checkIns = setInterval(a.bring, 1000);
    document.body.innerHTML = "<p>first</p>";
    const doc = frame(), player = createPlayer(doc, () => undefined, () => {});
    expect(work.watched()).toBe(0);
    watch.follow();
    watch.attach(batch => player.apply(batch));
    await pass(3000);
    expect([watch.get().live, work.watched(), doc.body.textContent]).toEqual([true, 1, "first"]);
    for (let i = 0; i < 20; i++) { document.querySelector("p")!.textContent = `edit ${i}`; await pass(50); }
    await pass(1500);
    expect(doc.body.textContent).toBe("edit 19");
    await pass(120_000); // quiet for long: still linked
    document.querySelector("p")!.textContent = "later";
    await pass(1500);
    expect([watch.get().live, doc.body.textContent]).toEqual([true, "later"]);
    watch.stop();
    await pass(2000);
    expect([watch.get().on, work.watched()]).toEqual([false, 0]);
    clearInterval(checkIns); ends.forEach(end => end());
  });

  it("stops by itself when this screen starts editing", async () => {
    vi.useFakeTimers(); Channel.all.clear(); vi.stubGlobal("BroadcastChannel", Channel);
    const b = tab(B, true), watch = createMirror(b, { rtc: false }), end = watch.start();
    watch.follow();
    expect(watch.get().on).toBe(true);
    b.become({ role: "receiving" });
    expect(watch.get().on).toBe(false);
    end();
  });

  it("covers the screen until a tap or key, which does nothing else", async () => {
    const b = tab(B, true), watch = createMirror(b, { rtc: false }), pressed = vi.fn();
    window.addEventListener("keydown", pressed);
    render(<MirrorView mirror={watch} presence={b} board={initialBoard()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => watch.follow());
    expect(screen.getByRole("status")).toHaveTextContent("Connecting to Chrome on Mac");
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => watch.follow());
    fireEvent.keyDown(document.body, { key: "a" });
    expect(screen.queryByRole("dialog")).toBeNull();
    window.removeEventListener("keydown", pressed);
    expect(pressed).not.toHaveBeenCalled();
  });
});
