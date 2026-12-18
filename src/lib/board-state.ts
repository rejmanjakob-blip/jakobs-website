import { z } from "zod";
import { isDue, nextOccurrence, resetSchema, uncheckText } from "@/lib/reset-schedule";

const metricFields = { boxMode: z.boolean().optional(), boxTotal: z.number().int().min(1).max(10000).optional(), boxFilled: z.array(z.boolean()).max(10000).optional() };
const itemSchema = z.object({ label: z.string(), value: z.number().min(0).max(100), text: z.string(), ...metricFields });
/** spin: a round part of a picture (fractions of the full image; r of its width) that slowly rotates on its own. */
const spinBandSchema = z.object({ r0: z.number().min(0), r1: z.number().positive(), seconds: z.number() }); // seconds: 0 still, <0 the other way
const spinSchema = z.object({ cx: z.number(), cy: z.number(), r: z.number().positive(), seconds: z.number().positive(), bands: z.array(spinBandSchema).max(24).optional() });
/** Spinning is worked out from the image on Rig and Money, never saved: any saved spin data is dropped on load. */
const photoSchema = z.object({ spin: spinSchema.optional(), spins: z.array(spinSchema).max(16).optional(), id: z.string(), src: z.string(), x: z.number(), y: z.number(), width: z.number(), ratio: z.number().positive(), rotation: z.number(), flipped: z.boolean(), video: z.boolean().optional(), muted: z.boolean().optional(), volume: z.number().min(0).max(1).optional(), collapsed: z.boolean().optional(), title: z.string().optional(), titleX: z.number().optional(), titleY: z.number().optional(), locked: z.boolean().optional(), group: z.string().optional(), crop: z.object({ top: z.number(), right: z.number(), bottom: z.number(), left: z.number() }).optional() }).transform(({ spin: _spin, spins: _spins, ...photo }) => photo); // spin is not stored: older saves load as plain pictures
export const graphSchema = z.object({ id: z.string(), xTitle: z.string(), yTitle: z.string(), values: z.array(z.number().min(0).max(100)).min(1), x: z.number().default(40), y: z.number().default(260), width: z.number().default(260), height: z.number().default(240), mode: z.enum(["percent", "fraction"]).default("percent"), denominator: z.number().int().min(1).max(25).default(1) });
/** textScale zooms a box's text and controls together (corner resizing); older saves without it show at 1. */
const textScale = z.number().min(0.2).max(5).optional();
export const progressBoxSchema = z.object({ id: z.string(), label: z.string(), value: z.number().min(0).max(100), x: z.number(), y: z.number(), width: z.number(), height: z.number().positive().optional(), textScale, reset: resetSchema.optional(), ...metricFields });
export const noteBoxSchema = z.object({ id: z.string(), label: z.string(), text: z.string(), x: z.number(), y: z.number(), width: z.number(), height: z.number(), textScale, reset: resetSchema.optional(), centered: z.boolean().optional() });
/** Dashboard box: titled lines of a code (e.g. A1.1) and an amount (e.g. $150.00/m), each line optionally highlighted. */
const ledgerRowSchema = z.object({ id: z.string(), key: z.string(), value: z.string(), highlight: z.boolean().optional() });
export const ledgerBoxSchema = z.object({ id: z.string(), label: z.string(), x: z.number(), y: z.number(), width: z.number(), textScale, centered: z.boolean().optional(), total: z.boolean().optional(), calendar: z.boolean().optional(), days: z.number().int().min(1).max(31).optional(), rows: z.array(ledgerRowSchema).max(60) }); // total: false hides the sum; calendar: rows are days (key = YYYY-MM-DD), days: how many it shows (4 when unset)
export type LedgerBoxState = z.infer<typeof ledgerBoxSchema>;
export type ProgressBoxState = z.infer<typeof progressBoxSchema>;
export type NoteBoxState = z.infer<typeof noteBoxSchema>;
const viewSchema = z.object({ zoom: z.number().min(0.25).max(3), x: z.number(), y: z.number() });
export type ViewState = z.infer<typeof viewSchema>;
export type BarGraphState = z.infer<typeof graphSchema>;
type Item = z.infer<typeof itemSchema>;
const uid = () => crypto.randomUUID();
/** Original 7 bars/paragraphs become a movable template; only items[0] stays as the permanent anchor bar. */
export function templateBoxes(items: Item[], mini: Item[]) {
  const bars = [...items.slice(1), ...mini].map((it, i) => ({ id: uid(), label: it.label, value: it.value, x: 16, y: 70 + i * 54, width: 220 }));
  const notes = [...items.map(it => ({ it, w: 160, h: 150 })), ...mini.map(it => ({ it, w: 128, h: 120 }))]
    .map(({ it, w, h }, i) => ({ id: uid(), label: it.label, text: it.text, x: 16 + i * 170, y: 420, width: w, height: h }));
  return { bars, notes };
}
function migrate(raw: unknown) {
  if (!raw || typeof raw !== "object") return raw;
  const d = raw as { items?: Item[]; mini?: Item[]; bars?: unknown[]; notes?: unknown[] };
  if (!Array.isArray(d.items) || (d.items.length <= 1 && !d.mini)) return raw;
  const { bars, notes } = templateBoxes(d.items, d.mini ?? []);
  const { mini: _m, ...rest } = d;
  return { ...rest, items: d.items.slice(0, 1), bars: [...bars, ...(d.bars ?? [])], notes: [...notes, ...(d.notes ?? [])] };
}
const MAX_PARENTS_ = 30;
const dashboardContentObject = z.object({ title: z.string(), items: z.array(itemSchema).length(1), photos: z.array(photoSchema), graphs: z.array(graphSchema).default([]), bars: z.array(progressBoxSchema).default([]), notes: z.array(noteBoxSchema).default([]), ledgers: z.array(ledgerBoxSchema).default([]), view: viewSchema.default({ zoom: 1, x: 0, y: 0 }) });
const dashboardContentSchema = z.preprocess(migrate, dashboardContentObject);
/** Most subtabs a parent tab can hold (was 7). Older saves with fewer load unchanged. */
export const MAX_SUBTABS = 10;
export const dashboardSchema = z.preprocess(migrate, dashboardContentObject.extend({ subTabs: z.array(dashboardContentSchema).max(MAX_SUBTABS).default([]) }));
export const boardSchema = z.object({ active: z.number().int().min(0).max(29).nullable(), activeSubtab: z.number().int().min(0).max(MAX_SUBTABS - 1).nullable().default(null), homePhotos: z.array(photoSchema), homeView: z.object({ zoom: z.number().min(0.25).max(3), x: z.number(), y: z.number() }).default({ zoom: 1, x: 0, y: 0 }), dashboards: z.array(dashboardSchema).min(1).max(MAX_PARENTS_) });
export const MAX_PARENTS = 30;
/**
 * Version of the saved board's shape. Raise it whenever boards gain data that an older page would silently
 * drop when saving (e.g. 2 = dashboard boxes). The cloud refuses saves from pages built for an older format,
 * so a tab left open from before an update can never erase newer content.
 */
export const BOARD_FORMAT = 4; // 3 = up to 10 subtabs per parent; 4 = dashboard boxes can hide their total
export function addParent(board: BoardState): BoardState {
  if (board.dashboards.length >= MAX_PARENTS) return board;
  return { ...board, active: board.dashboards.length, activeSubtab: null, dashboards: [...board.dashboards, { ...newDashboard(), subTabs: [] }] };
}
export type BoardState = z.infer<typeof boardSchema>;
export type DashboardState = z.infer<typeof dashboardContentSchema>;
export type SaveSlot = { slot: number; saved_at: string };
export const slotSchema = z.number().int().min(1).max(10);
export function initialBoard(): BoardState {
  return { active: null, activeSubtab: null, homePhotos: [], homeView: { zoom: 1, x: 0, y: 0 }, dashboards: Array.from({ length: 10 }, () => ({ ...newDashboard(), subTabs: [] })) };
}
export function newDashboard(): DashboardState {
  const items = [{ label: "metric 1", value: 0, text: "" }];
  const bars = Array.from({ length: 6 }, (_, i) => ({ id: uid(), label: `metric ${i + 2}`, value: 0, x: 24, y: 80 + i * 64, width: 220 }));
  const notes = Array.from({ length: 7 }, (_, i) => ({ id: uid(), label: `note ${i + 1}`, text: "", x: 24 + (i % 4) * 184, y: 490 + Math.floor(i / 4) * 174, width: 160, height: 150 }));
  return { title: "", items, photos: [], graphs: [], bars, notes, ledgers: [], view: { zoom: 1, x: 0, y: 0 } };
}
export function addSubtab(board: BoardState): BoardState {
  const parent = board.active === null ? undefined : board.dashboards[board.active];
  if (!parent || parent.subTabs.length >= MAX_SUBTABS) return board;
  return { ...board, activeSubtab: parent.subTabs.length, dashboards: board.dashboards.map((dashboard, index) => index === board.active ? { ...dashboard, subTabs: [...dashboard.subTabs, newDashboard()] } : dashboard) };
}

function movedIndex(index: number | null, from: number, to: number): number | null {
  if (index === null) return null;
  if (index === from) return to;
  if (from < to && index > from && index <= to) return index - 1;
  if (from > to && index >= to && index < from) return index + 1;
  return index;
}

function moveEntry<T>(entries: T[], from: number, to: number): T[] {
  const result = [...entries];
  const [entry] = result.splice(from, 1);
  if (entry === undefined) return entries;
  result.splice(to, 0, entry);
  return result;
}

export function reorderParent(board: BoardState, from: number, to: number): BoardState {
  if (from === to || !board.dashboards[from] || !board.dashboards[to]) return board;
  return { ...board, active: movedIndex(board.active, from, to), dashboards: moveEntry(board.dashboards, from, to) };
}

export function reorderSubtab(board: BoardState, parent: number, from: number, to: number): BoardState {
  const dashboard = board.dashboards[parent];
  if (from === to || !dashboard?.subTabs[from] || !dashboard.subTabs[to]) return board;
  return { ...board, activeSubtab: board.active === parent ? movedIndex(board.activeSubtab, from, to) : board.activeSubtab,
    dashboards: board.dashboards.map((entry, index) => index === parent ? { ...entry, subTabs: moveEntry(entry.subTabs, from, to) } : entry) };
}

export function removeSubtab(board: BoardState, parent: number, child: number): BoardState {
  const target = board.dashboards[parent];
  if (!target || !target.subTabs[child]) return board;
  let activeSubtab = board.activeSubtab;
  if (board.active === parent && activeSubtab !== null) activeSubtab = activeSubtab === child ? null : activeSubtab > child ? activeSubtab - 1 : activeSubtab;
  return { ...board, activeSubtab, dashboards: board.dashboards.map((d, i) => i === parent ? { ...d, subTabs: d.subTabs.filter((_, j) => j !== child) } : d) };
}

/** Delete a parent tab and its sub tabs; at least one tab always stays. Opening a later tab keeps it open. */
export function removeParent(board: BoardState, index: number): BoardState {
  if (board.dashboards.length <= 1 || !board.dashboards[index]) return board;
  const active = board.active === null ? null : board.active === index ? null : board.active > index ? board.active - 1 : board.active;
  return { ...board, active, activeSubtab: board.active === index ? null : board.activeSubtab, dashboards: board.dashboards.filter((_, i) => i !== index) };
}

// ---- Merging edits from two browsers ----
// Three-way merge: "base" is the version both started from. For every part of the board, whoever changed
// it wins; if both changed the very same part, "mine" (this browser) wins. Boxes, pictures and graphs are
// matched by id, so edits to different boxes on the same tab are both kept, and deletions stick.
const sameValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const pick = <T,>(base: T | undefined, mine: T, theirs: T): T => base !== undefined && sameValue(mine, base) ? theirs : mine;

function mergeById<T extends { id: string }>(base: T[] = [], mine: T[] = [], theirs: T[] = []): T[] {
  const index = (list: T[]) => new Map(list.map(item => [item.id, item]));
  const B = index(base), M = index(mine), T_ = index(theirs);
  const ids = [...mine.map(item => item.id), ...theirs.map(item => item.id).filter(id => !M.has(id))];
  const out: T[] = [];
  for (const id of ids) {
    const b = B.get(id), m = M.get(id), t = T_.get(id);
    if (m && t) out.push(pick(b, m, t));
    else if (m) { if (!(b && sameValue(b, m))) out.push(m); }       // they deleted it, unless I changed it
    else if (t) { if (!(b && sameValue(b, t))) out.push(t); }       // I deleted it, unless they changed it
  }
  return out;
}

function mergeDashboard<D extends DashboardState & { subTabs?: DashboardState[] }>(base: D | undefined, mine: D, theirs: D): D {
  if (!base) return mine;
  const merged = {
    ...mine,
    title: pick(base.title, mine.title, theirs.title),
    items: pick(base.items, mine.items, theirs.items),
    view: pick(base.view, mine.view, theirs.view),
    photos: mergeById(base.photos, mine.photos, theirs.photos),
    graphs: mergeById(base.graphs, mine.graphs, theirs.graphs),
    bars: mergeById(base.bars, mine.bars, theirs.bars),
    notes: mergeById(base.notes, mine.notes, theirs.notes),
    ledgers: mergeById(base.ledgers, mine.ledgers, theirs.ledgers),
  } as D;
  if (mine.subTabs && theirs.subTabs) {
    const b = base.subTabs ?? [];
    merged.subTabs = b.length === mine.subTabs.length && b.length === theirs.subTabs.length
      ? mine.subTabs.map((sub, i) => mergeDashboard(b[i], sub, theirs.subTabs![i]!))
      : pick(base.subTabs, mine.subTabs, theirs.subTabs);
  }
  return merged;
}

/** Combines this browser's board with another browser's newer save of the same slot. */
export function mergeBoards(base: BoardState, mine: BoardState, theirs: BoardState): BoardState {
  const b = base.dashboards, m = mine.dashboards, t = theirs.dashboards;
  const dashboards = b.length === m.length && b.length === t.length
    ? m.map((dashboard, i) => mergeDashboard(b[i], dashboard, t[i]!))
    : pick(b, m, t); // tabs added, removed or reordered on one side: keep that side's tab list
  return {
    ...mine, // which tab is open stays per browser
    homePhotos: mergeById(base.homePhotos, mine.homePhotos, theirs.homePhotos),
    homeView: pick(base.homeView, mine.homeView, theirs.homeView),
    dashboards,
  };
}

// ---- Scheduled unchecking ----
/** Unchecks every box whose reset time has passed. Returns null when nothing was due. */
export function applyResets(board: BoardState, now: Date): BoardState | null {
  let changed = false;
  const stamp = now.toISOString();
  const resetDashboard = <D extends DashboardState & { subTabs?: DashboardState[] }>(d: D): D => {
    const notes = d.notes.map(note => {
      if (!note.reset || !isDue(note.reset, now)) return note;
      changed = true;
      return { ...note, text: uncheckText(note.text), reset: { ...note.reset, last: stamp } };
    });
    const bars = d.bars.map(bar => {
      if (!bar.reset || !isDue(bar.reset, now)) return bar;
      changed = true;
      return { ...bar, boxFilled: (bar.boxFilled ?? []).map(() => false), reset: { ...bar.reset, last: stamp } };
    });
    const subTabs = d.subTabs?.map(resetDashboard);
    return { ...d, notes, bars, ...(subTabs ? { subTabs } : {}) };
  };
  const dashboards = board.dashboards.map(resetDashboard);
  return changed ? { ...board, dashboards } : null;
}

/** The soonest upcoming scheduled reset across the whole board (null when there are no schedules). */
export function nextResetTime(board: BoardState, now: Date): Date | null {
  let soonest: Date | null = null;
  const visit = (d: DashboardState & { subTabs?: DashboardState[] }) => {
    for (const box of [...d.notes, ...d.bars]) {
      if (!box.reset) continue;
      const next = nextOccurrence(box.reset, now);
      if (!soonest || next < soonest) soonest = next;
    }
    d.subTabs?.forEach(visit);
  };
  board.dashboards.forEach(visit);
  return soonest;
}
