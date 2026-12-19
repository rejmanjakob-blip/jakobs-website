import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addParent, boardSchema, initialBoard, type BoardState } from "@/lib/board-state";
import { sameBoard } from "@/lib/board-merge";
import { useBoardPersistence } from "@/hooks/use-board-persistence";

// A pretend cloud with the same version check as the real one, slow and sometimes unreachable.
const cloud = vi.hoisted(() => ({ json: "", version: 0, fail: 0, loseAnswer: 0, writes: 0 }));
vi.mock("@/lib/local-saves", () => {
  class SaveConflictError extends Error {}
  const lag = () => new Promise(resolve => setTimeout(resolve, 50 + Math.random() * 400));
  return {
    SaveConflictError, OutdatedPageError: class extends Error {}, lastSlot: () => 1, rememberSlot: () => {},
    slotVersion: async () => { await lag(); return cloud.version; },
    readSave: async () => { await lag(); return { board: boardSchema.parse(JSON.parse(cloud.json)), version: cloud.version }; },
    writeSave: async (slot: number, board: BoardState, _o: boolean, base: number | null) => {
      const json = JSON.stringify(board);
      await lag();
      if (cloud.fail > 0) { cloud.fail--; throw new Error("offline"); }
      if (base !== null && base !== cloud.version) throw new SaveConflictError();
      cloud.json = json; cloud.writes++;
      const version = ++cloud.version; // this write's own number, like the real storage script returns
      if (cloud.loseAnswer > 0) { cloud.loseAnswer--; throw new Error("connection lost"); }
      await lag();
      return { slot, saved_at: "now", version };
    },
  };
});

type Client = { board: BoardState; set: (update: (b: BoardState) => BoardState) => void; status: string };
function Tab({ client }: { client: Client }) {
  const [board, setBoard] = useState(initialBoard);
  const { status } = useBoardPersistence(board, setBoard, setBoard);
  client.board = board; client.set = setBoard; client.status = status;
  return null;
}
const open = () => { const client = {} as Client; render(<Tab client={client} />); return client; };
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const edit = (client: Client, update: (b: BoardState) => BoardState) => act(() => client.set(update));
const onTab = (i: number, change: (d: BoardState["dashboards"][number]) => Partial<BoardState["dashboards"][number]>) => (b: BoardState): BoardState =>
  ({ ...b, dashboards: b.dashboards.map((d, n) => n === i ? { ...d, ...change(d) } : d) });
const picture = (id: string) => ({ id, src: `data:image/png;base64,${id}`, x: 0, y: 0, width: 10, ratio: 1, rotation: 0, flipped: false });
const stored = () => boardSchema.parse(JSON.parse(cloud.json));

beforeEach(() => { vi.useFakeTimers(); Object.assign(cloud, { json: JSON.stringify(initialBoard()), version: 1, fail: 0, loseAnswer: 0, writes: 0 }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it.each(Array.from({ length: Number(process.env["RUNS"] ?? 3) }, (_, i) => i))("keeps every picture and note line from four tabs editing at once, with lost connections (%i)", async () => {
  const tabs = [open(), open(), open(), open()];
  await pass(3000);
  const pictures: string[] = [], lines: string[] = [];
  for (let round = 0; round < 25; round++) {
    const who = round % 4, id = `pic-${round}`, line = `line ${round} from tab ${who}.`;
    if (round % 6 === 2) cloud.fail = 2;
    if (round % 7 === 3) cloud.loseAnswer = 1;
    edit(tabs[who]!, onTab(0, d => ({ photos: [...d.photos, picture(id)] })));
    edit(tabs[(who + 1) % 4]!, onTab(0, d => ({ notes: d.notes.map((n, i) => i === 0 ? { ...n, text: n.text ? `${n.text}\n${line}` : line } : n) })));
    pictures.push(id); lines.push(line);
    await pass(Math.random() * 1500);
  }
  await pass(120_000);
  expect(stored().dashboards[0]!.photos.map(p => p.id).sort()).toEqual([...pictures].sort());
  expect(stored().dashboards[0]!.notes[0]!.text.split("\n").sort()).toEqual([...lines].sort());
  for (const tab of tabs) { expect(sameBoard(tab.board, stored())).toBe(true); expect(tab.status).toBe("saved"); }
  // Everyone agrees, so nobody keeps saving.
  const writes = cloud.writes;
  await pass(120_000);
  expect(cloud.writes).toBe(writes);
});

it("keeps the phone's picture when another device adds a tab at the same moment", async () => {
  const laptop = open(), phone = open();
  await pass(3000);
  edit(laptop, b => addParent(b));
  edit(phone, onTab(0, d => ({ photos: [...d.photos, picture("phone")] })));
  await pass(30_000);
  expect(stored().dashboards).toHaveLength(11);
  expect(stored().dashboards[0]!.photos.map(p => p.id)).toEqual(["phone"]);
});

it("saves while someone types without pausing, so other tabs follow along", async () => {
  const writer = open(), reader = open();
  await pass(3000);
  for (let i = 1; i <= 100; i++) { edit(writer, onTab(0, () => ({ title: "x".repeat(i) }))); await pass(200); }
  expect(cloud.writes).toBeGreaterThanOrEqual(3);
  expect(cloud.writes).toBeLessThanOrEqual(6);
  expect(reader.board.dashboards[0]!.title.length).toBeGreaterThan(20);
});

it("retries a failed save without needing another edit", async () => {
  const tab = open();
  await pass(3000);
  cloud.fail = 3;
  edit(tab, onTab(0, d => ({ photos: [...d.photos, picture("a")] })));
  await pass(2000);
  expect(tab.status).toBe("error");
  await pass(60_000);
  expect(tab.status).toBe("saved");
  expect(stored().dashboards[0]!.photos).toHaveLength(1);
});

it("does not switch the open tab or save again when another device's edit arrives", async () => {
  const a = open(), b = open();
  await pass(3000);
  edit(a, x => ({ ...x, active: 3 }));
  await pass(20_000);
  edit(b, x => ({ ...x, active: 5 }));
  await pass(20_000);
  const writes = cloud.writes;
  edit(b, onTab(5, () => ({ title: "Health" })));
  await pass(60_000);
  expect(a.board.active).toBe(3);
  expect(a.board.dashboards[5]!.title).toBe("Health");
  expect(cloud.writes).toBe(writes + 1);
});
