import { archivesLast, withTabIds, type BoardState } from "@/lib/board-state";

/**
 * Merging edits from several open boards. Three-way: "base" is the version both sides started from.
 * Every field of every tab, box, picture and line is compared on its own, so whoever changed it wins and
 * nothing else is touched. When both changed the same thing, notes keep both lines; a single value keeps
 * "mine" (this browser). Something deleted on one side but edited on the other is kept.
 */
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Deep equality; a missing field equals an undefined one. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (isObj(a) && isObj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => same(a[key], b[key]));
  return false;
}
/** Same saved content; which tab is open does not count. */
export const sameBoard = (a: BoardState, b: BoardState) =>
  a === b || (same(a.dashboards, b.dashboards) && same(a.homePhotos, b.homePhotos) && same(a.homeView, b.homeView));

/** Parts that only make sense as a whole. */
const WHOLE = new Set(["view", "homeView", "crop", "reset"]);
type Keyed = Obj & { id: string };
const isKeyed = (list: unknown[]): list is Keyed[] => list.every(item => isObj(item) && typeof item["id"] === "string");

function merge3(base: unknown, mine: unknown, theirs: unknown, field = ""): unknown {
  if (same(mine, theirs) || same(mine, base)) return theirs;
  if (same(theirs, base) || WHOLE.has(field)) return mine;
  if (field === "text" && typeof mine === "string" && typeof theirs === "string") return mergeText(typeof base === "string" ? base : "", mine, theirs);
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const b = Array.isArray(base) ? base : [];
    if (isKeyed(mine) && isKeyed(theirs) && isKeyed(b)) return mergeKeyed(b, mine, theirs);
    return b.length === mine.length && b.length === theirs.length ? mine.map((item, i) => merge3(b[i], item, theirs[i])) : mine;
  }
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {};
    const out: Obj = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const value = merge3(b[key], mine[key], theirs[key], key);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  return mine;
}

/** Really edited: only panning or zooming a tab does not bring it back after it was deleted elsewhere. */
const edited = (base: Keyed, now: Keyed) => !same({ ...base, view: undefined }, { ...now, view: undefined });

function mergeKeyed(base: Keyed[], mine: Keyed[], theirs: Keyed[]): Keyed[] {
  const index = (list: Keyed[]) => new Map(list.map(item => [item.id, item]));
  const B = index(base), M = index(mine), T = index(theirs);
  // Follow the side that reordered; entries only the other side has go next to their old neighbour.
  const ids = (list: Keyed[]) => list.map(item => item.id);
  const reordered = !same(ids(mine).filter(id => B.has(id)), ids(base).filter(id => M.has(id)));
  const [lead, other] = reordered ? [ids(mine), ids(theirs)] : [ids(theirs), ids(mine)];
  const order = [...lead], seen = new Set(lead);
  other.forEach((id, i) => {
    if (seen.has(id)) return;
    order.splice(i === 0 ? 0 : order.indexOf(other[i - 1]!) + 1, 0, id);
    seen.add(id);
  });
  return order.flatMap(id => {
    const b = B.get(id), m = M.get(id), t = T.get(id);
    if (m && t) return [merge3(b, m, t) as Keyed];
    const left = m ?? t!;
    return b && !edited(b, left) ? [] : [left];
  });
}

/** For each base line, the matching line number in the other text (-1 when it was changed or removed). */
function matchLines(base: string[], other: string[]): number[] {
  const n = base.length, m = other.length;
  const lengths = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    lengths[i]![j] = base[i] === other[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
  const out = new Array<number>(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (base[i] === other[j]) out[i++] = j++;
    else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++; else j++;
  }
  return out;
}

/** Both sides changed this one line. */
function mergeLine(base: string, mine: string, theirs: string): string[] {
  if (mine === theirs || mine === base) return [theirs];
  if (theirs === base) return [mine];
  const box = /^[☐■☑] /;
  if (box.test(base) && box.test(mine) && box.test(theirs)) {
    // Ticking a box on one side and rewording it on the other are separate edits.
    const tick = mine.slice(0, 2) === base.slice(0, 2) ? theirs.slice(0, 2) : mine.slice(0, 2);
    return mergeLine(base.slice(2), mine.slice(2), theirs.slice(2)).map(text => tick + text);
  }
  if (mine.includes(theirs)) return [mine];
  if (theirs.includes(mine)) return [theirs];
  return [mine, theirs];
}

export function mergeText(base: string, mine: string, theirs: string): string {
  const b = base.split("\n"), m = mine.split("\n"), t = theirs.split("\n");
  if (b.length * Math.max(m.length, t.length) > 4_000_000) return mine;
  const inMine = matchLines(b, m), inTheirs = matchLines(b, t);
  const out: string[] = [];
  let bi = 0, mi = 0, ti = 0;
  const changed = (bEnd: number, mEnd: number, tEnd: number) => {
    const B = b.slice(bi, bEnd), M = m.slice(mi, mEnd), T = t.slice(ti, tEnd);
    if (same(M, B) || same(M, T)) out.push(...T);
    else if (same(T, B)) out.push(...M);
    else if (B.length === M.length && B.length === T.length) B.forEach((line, i) => out.push(...mergeLine(line, M[i]!, T[i]!)));
    else out.push(...M, ...T.filter(line => !B.includes(line) && !M.some(own => own.includes(line))));
  };
  for (let i = 0; i < b.length; i++) {
    if (inMine[i]! < 0 || inTheirs[i]! < 0) continue;
    changed(i, inMine[i]!, inTheirs[i]!);
    out.push(b[i]!);
    bi = i + 1; mi = inMine[i]! + 1; ti = inTheirs[i]! + 1;
  }
  changed(b.length, m.length, t.length);
  // A line both sides have is the same line, wherever each put it: never doubled by the merge.
  const count = (list: string[], line: string) => list.filter(item => item === line).length;
  const kept = new Map<string, number>();
  return out.filter(line => {
    if (!line.replace(/^[☐■☑] /, "").trim() || !m.includes(line) || !t.includes(line)) return true;
    const n = (kept.get(line) ?? 0) + 1;
    kept.set(line, n);
    return n <= Math.max(count(m, line), count(t, line));
  }).join("\n");
}

/** Combines this browser's board with another browser's save of the same slot. */
export function mergeBoards(baseBoard: BoardState, mineBoard: BoardState, theirsBoard: BoardState): BoardState {
  const base = withTabIds(baseBoard), mine = withTabIds(mineBoard), theirs = withTabIds(theirsBoard);
  const dashboards = archivesLast(merge3(base.dashboards, mine.dashboards, theirs.dashboards) as BoardState["dashboards"]);
  // Which tab is open stays per browser, even when tabs before it were added, moved or removed.
  const parent = mine.active === null ? undefined : mine.dashboards[mine.active];
  const child = mine.activeSubtab === null ? undefined : parent?.subTabs[mine.activeSubtab];
  const at = parent ? dashboards.findIndex(tab => tab.id === parent.id) : -1;
  const sub = child && at >= 0 ? dashboards[at]!.subTabs.findIndex(tab => tab.id === child.id) : -1;
  return {
    ...mine,
    active: at < 0 ? null : at,
    activeSubtab: sub < 0 ? null : sub,
    homePhotos: merge3(base.homePhotos, mine.homePhotos, theirs.homePhotos) as BoardState["homePhotos"],
    homeView: merge3(base.homeView, mine.homeView, theirs.homeView, "homeView") as BoardState["homeView"],
    dashboards,
  };
}
