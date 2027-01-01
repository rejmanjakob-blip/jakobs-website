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
export const ledgerBoxSchema = z.object({ id: z.string(), label: z.string(), x: z.number(), y: z.number(), width: z.number(), textScale, centered: z.boolean().optional(), total: z.boolean().optional(), calendar: z.boolean().optional(), days: z.number().int().min(1).max(31).optional(), rows: z.array(ledgerRowSchema).max(120) }); // total: false hides the sum; calendar: rows are days (key = YYYY-MM-DD), days: how many it shows (4 when unset)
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
// Saves may hold more tabs than the + buttons allow: two devices can each add the last one at the same time.
const MAX_PARENTS_ = 60;
/** id: tells tabs apart when several devices add, move or delete them; older saves get one from their position. */
const dashboardContentObject = z.object({ id: z.string().optional(), title: z.string(), items: z.array(itemSchema).length(1), photos: z.array(photoSchema), graphs: z.array(graphSchema).default([]), bars: z.array(progressBoxSchema).default([]), notes: z.array(noteBoxSchema).default([]), ledgers: z.array(ledgerBoxSchema).default([]), view: viewSchema.default({ zoom: 1, x: 0, y: 0 }) });
const dashboardContentSchema = z.preprocess(migrate, dashboardContentObject);
/** Most subtabs a parent tab can hold (was 7). Older saves with fewer load unchanged. */
export const MAX_SUBTABS = 10;
export const dashboardSchema = z.preprocess(migrate, dashboardContentObject.extend({ subTabs: z.array(dashboardContentSchema).max(MAX_SUBTABS * 2).default([]) }));
/** Gives every tab without an id one from its position, so every device reading the same save picks the same ids. */
export function withTabIds<S extends { id?: string | undefined }, B extends { dashboards: (S & { subTabs: S[] })[] }>(board: B): B {
  const all = board.dashboards.flatMap(d => [d, ...d.subTabs]);
  const used = new Set(all.map(d => d.id));
  if (used.size === all.length && !used.has(undefined)) return board;
  const taken = new Set<string>();
  const idFor = (current: string | undefined, fallback: string) => {
    let id = current && !taken.has(current) ? current : fallback;
    while (taken.has(id) || (id !== current && used.has(id))) id += "x";
    taken.add(id);
    return id;
  };
  return { ...board, dashboards: board.dashboards.map((d, i) => ({ ...d, id: idFor(d.id, `tab-${i}`), subTabs: d.subTabs.map((sub, j) => ({ ...sub, id: idFor(sub.id, `tab-${i}-${j}`) })) })) };
}
/** Hidden tabs that keep completed renditions (lib/rendition.ts) as their subtabs. They always come after the tabs in the top bar. */
export const isArchive = (tab: { id?: string | undefined }) => tab.id?.startsWith("renditions-") === true;
export const liveTabs = <D extends { id?: string | undefined }>(tabs: D[]): D[] => tabs.filter(tab => !isArchive(tab));
export const archivesLast = <D extends { id?: string | undefined }>(tabs: D[]): D[] => [...liveTabs(tabs), ...tabs.filter(isArchive)];
/** An older page shows archives as normal tabs and may add or move tabs after them. */
function sortArchives<B extends { active: number | null; dashboards: { id?: string | undefined }[] }>(board: B): B {
  const dashboards = archivesLast(board.dashboards);
  return { ...board, dashboards, active: board.active === null ? null : Math.max(0, dashboards.indexOf(board.dashboards[board.active]!)) };
}
export const boardSchema = z.object({ active: z.number().int().min(0).max(MAX_PARENTS_ - 1).nullable(), activeSubtab: z.number().int().min(0).max(MAX_SUBTABS * 2 - 1).nullable().default(null), homePhotos: z.array(photoSchema), homeView: z.object({ zoom: z.number().min(0.25).max(3), x: z.number(), y: z.number() }).default({ zoom: 1, x: 0, y: 0 }), dashboards: z.array(dashboardSchema).min(1).max(MAX_PARENTS_) }).transform(board => sortArchives(withTabIds(board)));
export const MAX_PARENTS = 30;
/**
 * Version of the saved board's shape. Raise it whenever boards gain data that an older page would silently
 * drop when saving (e.g. 2 = dashboard boxes). The cloud refuses saves from pages built for an older format,
 * so a tab left open from before an update can never erase newer content.
 */
export const BOARD_FORMAT = 5; // 3 = up to 10 subtabs per parent; 4 = dashboard boxes can hide their total; 5 = tabs have ids
export function addParent(board: BoardState): BoardState {
  const live = liveTabs(board.dashboards);
  if (live.length >= MAX_PARENTS) return board;
  return { ...board, active: live.length, activeSubtab: null, dashboards: [...live, { ...newDashboard(), subTabs: [] }, ...board.dashboards.filter(isArchive)] };
}
export type BoardState = z.infer<typeof boardSchema>;
export type DashboardState = z.infer<typeof dashboardContentSchema>;
export type SaveSlot = { slot: number; saved_at: string };
export const slotSchema = z.number().int().min(1).max(10);
export function initialBoard(): BoardState {
  return { active: null, activeSubtab: null, homePhotos: [], homeView: { zoom: 1, x: 0, y: 0 }, dashboards: Array.from({ length: 10 }, () => ({ ...newDashboard(), subTabs: [] })) };
}
/** The site always opens on this tab (the user's choice); without a tab of this name, on the one open at the last save. */
const START_TAB = "money";
export function openOnStart(board: BoardState): BoardState {
  const active = board.dashboards.findIndex(tab => tab.title.trim().toLowerCase() === START_TAB);
  return active < 0 || (board.active === active && board.activeSubtab === null) ? board : { ...board, active, activeSubtab: null };
}
/** Only which tab is open differs. Boards are immutable, so untouched parts are the same objects. */
export const onlyTabDiffers = (a: BoardState, b: BoardState) => a.dashboards === b.dashboards && a.homePhotos === b.homePhotos && a.homeView === b.homeView;
export function newDashboard(): DashboardState {
  const items = [{ label: "metric 1", value: 0, text: "" }];
  const bars = Array.from({ length: 6 }, (_, i) => ({ id: uid(), label: `metric ${i + 2}`, value: 0, x: 24, y: 80 + i * 64, width: 220 }));
  const notes = Array.from({ length: 7 }, (_, i) => ({ id: uid(), label: `note ${i + 1}`, text: "", x: 24 + (i % 4) * 184, y: 490 + Math.floor(i / 4) * 174, width: 160, height: 150 }));
  return { id: uid(), title: "", items, photos: [], graphs: [], bars, notes, ledgers: [], view: { zoom: 1, x: 0, y: 0 } };
}
export function addSubtab(board: BoardState): BoardState {
  const parent = board.active === null ? undefined : board.dashboards[board.active];
  if (!parent || isArchive(parent) || parent.subTabs.length >= MAX_SUBTABS) return board;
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
  if (liveTabs(board.dashboards).length <= 1 || !board.dashboards[index]) return board;
  const active = board.active === null ? null : board.active === index ? null : board.active > index ? board.active - 1 : board.active;
  return { ...board, active, activeSubtab: board.active === index ? null : board.activeSubtab, dashboards: board.dashboards.filter((_, i) => i !== index) };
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
  const dashboards = board.dashboards.map(tab => isArchive(tab) ? tab : resetDashboard(tab));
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
  liveTabs(board.dashboards).forEach(visit);
  return soonest;
}
