import { same } from "@/lib/board-merge";
import type { BoardState } from "@/lib/board-state";

/**
 * Only what changed between two versions of a board, so edits can be shown on other screens as they happen
 * without sending the whole board. A list whose entries were added, removed or moved is sent whole.
 */
export type PatchStep = { path: (string | number)[]; value?: unknown };
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => isObj(v) ? v["id"] : undefined;

function collect(from: unknown, to: unknown, path: PatchStep["path"], out: PatchStep[]) {
  if (same(from, to)) return;
  if (Array.isArray(from) && Array.isArray(to) && from.length === to.length && from.every((item, i) => idOf(item) === idOf(to[i]))) {
    to.forEach((item, i) => collect(from[i], item, [...path, i], out));
  } else if (isObj(from) && isObj(to)) {
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) collect(from[key], to[key], [...path, key], out);
  } else out.push(to === undefined ? { path } : { path, value: to });
}

/** Which tab is open is each screen's own business and never part of a patch. */
export function diffBoard(from: BoardState, to: BoardState): PatchStep[] {
  const out: PatchStep[] = [];
  for (const key of ["homePhotos", "homeView", "dashboards"] as const) collect(from[key], to[key], [key], out);
  return out;
}

function place(target: unknown, path: PatchStep["path"], step: PatchStep): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return step.value;
  if (Array.isArray(target) && typeof key === "number" && key < target.length) return target.map((item, i) => i === key ? place(item, rest, step) : item);
  if (!isObj(target) || typeof key !== "string" || (rest.length > 0 && target[key] === undefined)) throw new Error("This change does not fit the board on screen.");
  const out = { ...target };
  if (!rest.length && !("value" in step)) delete out[key]; else out[key] = place(target[key], rest, step);
  return out;
}

/** Untouched parts keep their identity, so only what changed is drawn again. */
export const patchBoard = (board: BoardState, patch: PatchStep[]) => patch.reduce((now, step) => place(now, step.path, step) as BoardState, board);
