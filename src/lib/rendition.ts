import { dayKey, isCalendar } from "@/components/ledger-box";
import { isArchive, newDashboard, type BoardState, type DashboardState, type NoteBoxState } from "@/lib/board-state";

/**
 * Renditions: a completed tab is kept whole, and the tab itself starts over empty with a small box that opens the old one.
 * Old tabs are subtabs of hidden "Renditions" tabs (isArchive), so the save format is unchanged and older pages keep them.
 * The old tab and its box (a note) share one id, rendition-N-…
 */
const ID = /^rendition-(\d+)-/;
export const renditionNumber = (id: string | undefined) => Number(ID.exec(id ?? "")?.[1] ?? 0);
const PER_ARCHIVE = 20, MAX_TABS = 60; // what every saved board may hold (board-state's schema)
const WIDTH = 120, HEIGHT = 72, GAP = 12;

export const nextNumber = (page: DashboardState) => Math.max(0, ...page.notes.map(note => renditionNumber(note.id))) + 1;

/** Same boxes, titles, codes and pictures in the same places, with nothing filled in; boxes of earlier renditions stay. */
export function emptied<D extends DashboardState>(page: D): D {
  const zero = <M extends { value: number; boxFilled?: boolean[] | undefined }>(metric: M): M => ({ ...metric, value: 0, ...(metric.boxFilled ? { boxFilled: [] } : {}) });
  return { ...page, items: page.items.map(item => ({ ...zero(item), text: "" })), bars: page.bars.map(zero),
    notes: page.notes.map(note => renditionNumber(note.id) ? note : { ...note, text: "" }),
    graphs: page.graphs.map(graph => ({ ...graph, values: graph.values.map(() => 0) })),
    ledgers: page.ledgers.map(box => isCalendar(box) ? { ...box, calendar: true, rows: [] } : { ...box, rows: box.rows.map(row => ({ ...row, value: "" })) }) };
}

export function completeRendition(board: BoardState, parent: number, child: number | null, at: { x: number; y: number }, now = new Date()): BoardState {
  const tab = board.dashboards[parent], page = child === null ? tab : tab?.subTabs[child];
  if (!tab || !page || isArchive(tab)) return board;
  const archive = board.dashboards.find(d => isArchive(d) && d.subTabs.length < PER_ARCHIVE);
  if (!archive && board.dashboards.length >= MAX_TABS) return board;
  const number = nextNumber(page), id = `rendition-${number}-${crypto.randomUUID()}`;
  const { subTabs: _stay, ...content } = page as DashboardState & { subTabs?: DashboardState[] };
  const old: DashboardState = { ...content, id };
  const last = page.notes.filter(note => renditionNumber(note.id)).at(-1);
  const box: NoteBoxState = { id, label: `Rendition ${number}`, text: dayKey(now), x: last ? last.x + last.width + GAP : at.x - WIDTH / 2, y: last ? last.y : at.y, width: WIDTH, height: HEIGHT };
  const fresh = <D extends DashboardState>(d: D): D => { const empty = emptied(d); return { ...empty, notes: [...empty.notes, box] }; };
  const dashboards = board.dashboards.map((d, i) => i === parent ? child === null ? fresh(d) : { ...d, subTabs: d.subTabs.map((sub, j) => j === child ? fresh(sub) : sub) }
    : d === archive ? { ...d, subTabs: [...d.subTabs, old] } : d);
  const count = board.dashboards.filter(isArchive).length;
  return { ...board, dashboards: archive ? dashboards : [...dashboards, { ...newDashboard(), id: `renditions-${count + 1}`, title: "Renditions", bars: [], notes: [], subTabs: [old] }] };
}
