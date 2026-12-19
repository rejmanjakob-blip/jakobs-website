import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addParent, boardSchema, initialBoard, removeParent, reorderParent, type BoardState } from "@/lib/board-state";
import { sameBoard } from "@/lib/board-merge";
import { diffBoard, patchBoard } from "@/lib/board-patch";
import { useBoardPersistence } from "@/hooks/use-board-persistence";

const cloud = vi.hoisted(() => ({ json: "", version: 0, reads: 0, writers: [] as string[] }));
vi.mock("@/lib/local-saves", () => {
  class SaveConflictError extends Error {}
  const lag = () => new Promise(resolve => setTimeout(resolve, 150));
  return {
    SaveConflictError, OutdatedPageError: class extends Error {}, lastSlot: () => 1, rememberSlot: () => {},
    lightPictures: (value: unknown) => value, fullPictures: async (value: unknown) => value,
    slotVersion: async () => { await lag(); return cloud.version; },
    readSave: async () => { await lag(); cloud.reads++; return { board: boardSchema.parse(JSON.parse(cloud.json)), version: cloud.version }; },
    writeSave: async (slot: number, board: BoardState, _o: boolean, base: number | null) => {
      await lag();
      if (base !== null && base !== cloud.version) throw new SaveConflictError();
      cloud.json = JSON.stringify(board);
      cloud.writers.push(board.dashboards[1]!.title);
      return { slot, saved_at: "now", version: ++cloud.version };
    },
  };
});

type Client = { board: BoardState; set: (update: (b: BoardState) => BoardState) => void; viewing: boolean; save: ReturnType<typeof useBoardPersistence>; message: (() => string | null) | null };
function Tab({ client }: { client: Client }) {
  const [board, setBoard] = useState(initialBoard);
  client.save = useBoardPersistence(board, setBoard, setBoard, { viewing: () => client.viewing, onLive: message => { client.message = message; } });
  client.board = board; client.set = setBoard;
  return null;
}
const open = (viewing: boolean) => { const client = { viewing, message: null } as unknown as Client; const view = render(<Tab client={client} />); return Object.assign(client, { close: view.unmount }); };
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const title = (i: number, text: string) => (b: BoardState): BoardState => ({ ...b, dashboards: b.dashboards.map((d, n) => n === i ? { ...d, title: text } : d) });
const show = async (from: Client, to: Client) => { const message = from.message?.(); if (message) await act(async () => { void to.save.follow(message); await vi.advanceTimersByTimeAsync(1); }); };

beforeEach(() => { vi.useFakeTimers(); Object.assign(cloud, { json: JSON.stringify(initialBoard()), version: 1, reads: 0, writers: [] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("sends exactly what changed, for any mix of edits", () => {
  const pick = (n: number) => Math.floor(Math.random() * n);
  const edits: ((b: BoardState) => BoardState)[] = [
    b => title(pick(b.dashboards.length), `t${pick(99)}`)(b), addParent, b => removeParent(b, pick(b.dashboards.length)),
    b => reorderParent(b, pick(b.dashboards.length), pick(b.dashboards.length)), b => ({ ...b, homeView: { zoom: 1 + pick(2), x: pick(9), y: 0 } }),
    b => ({ ...b, dashboards: b.dashboards.map((d, i) => i ? d : { ...d, notes: d.notes.map((n, j) => j ? n : { ...n, text: `n${pick(99)}`, ...(pick(2) ? { centered: true } : { centered: undefined }) }) }) }),
    b => ({ ...b, dashboards: b.dashboards.map((d, i) => i ? d : { ...d, notes: d.notes.filter((_, j) => j !== pick(20)) }) }),
  ];
  for (let run = 0; run < 300; run++) {
    const from = boardSchema.parse(initialBoard());
    let to = from;
    for (let i = 0; i <= pick(6); i++) to = edits[pick(edits.length)]!(to);
    const sent = JSON.parse(JSON.stringify(diffBoard(from, to)));
    expect(sameBoard(patchBoard(from, sent), to)).toBe(true);
  }
  const from = boardSchema.parse(initialBoard()), small = diffBoard(from, title(0, "hi")(from));
  expect(JSON.stringify(small).length).toBeLessThan(80);
  expect(patchBoard(from, small).dashboards[1]).toBe(from.dashboards[1]);
});

it("follows typing across saves without reading the whole board again, and never saves it itself", async () => {
  const writer = open(false), reader = open(true);
  await pass(2000);
  act(() => reader.set(b => ({ ...b, active: 3 })));
  cloud.reads = 0;
  for (let i = 1; i <= 60; i++) {
    act(() => writer.set(title(0, "x".repeat(i))));
    await show(writer, reader);
    expect(reader.board.dashboards[0]!.title).toBe("x".repeat(i));
    expect(reader.save.clean()).toBe(true);
    await pass(i % 10 ? 200 : 1500);
    await show(writer, reader); // the news that it was saved
  }
  await pass(10_000);
  expect(cloud.version).toBeGreaterThan(5);
  expect(cloud.reads).toBeLessThan(3); // the regular check may get in just before the live news
  expect(reader.board.active).toBe(3);
  expect(reader.save.status).toBe("saved");
  expect(sameBoard(reader.board, writer.board)).toBe(true);
  const saves = cloud.version;
  await pass(60_000);
  expect(cloud.version).toBe(saves);
});

it("catches up from the save when it missed a step", async () => {
  const writer = open(false), reader = open(true);
  await pass(2000);
  for (const text of ["one", "two", "three"]) { act(() => writer.set(title(0, text))); await pass(1500); }
  act(() => writer.set(title(0, "four")));
  await show(writer, reader);
  await pass(1000);
  await show(writer, reader);
  await pass(1000);
  expect(reader.board.dashboards[0]!.title).toBe("four");
});

it("saves what it was following if the editing tab dies before saving", async () => {
  const writer = open(false), reader = open(true);
  await pass(2000);
  act(() => writer.set(title(0, "almost lost")));
  await show(writer, reader);
  act(() => writer.close());
  expect(JSON.parse(cloud.json).dashboards[0].title).toBe("");
  reader.viewing = false;
  act(() => reader.save.adopt());
  await pass(1000);
  expect(JSON.parse(cloud.json).dashboards[0].title).toBe("almost lost");
  expect(reader.save.clean()).toBe(true);
});
