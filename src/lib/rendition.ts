import { dayKey, isCalendar } from "@/components/ledger-box";
import type { DashboardState, NoteBoxState } from "@/lib/board-state";
import { metricPercent } from "@/lib/domain-progress";

/**
 * Renditions: a tab's data condensed into one small note box, after which the tab starts its next version.
 * The box is an ordinary note (told apart by its id), so saving, merging, undo and older pages need nothing new.
 * Its ticks are written ✓ and · rather than as checkboxes: past tasks must not show in Up next or be ticked from there.
 */
const ID = /^rendition-(\d+)-/;
export const isRendition = (note: Pick<NoteBoxState, "id">) => ID.test(note.id);
const WIDTH = 160, HEIGHT = 120, GAP = 12;

const pastTicks = (text: string) => text.replace(/^(\s*)[■☑]/gm, "$1✓").replace(/^(\s*)☐/gm, "$1·")
  .split("\n").filter(line => line.replace(/^\s*[✓·]/, "").trim()).join("\n");
const untick = (text: string) => text.replace(/^(\s*)[■☑]/gm, "$1☐");

/** Everything written on the tab as plain lines, one part per box; empty boxes, untouched bars and past renditions are left out. */
export function condense(page: DashboardState, today: string): string {
  const metrics = [...page.items, ...page.bars].flatMap(metric => {
    const percent = Math.round(metricPercent(metric) ?? 0);
    return percent === 0 && /^(metric \d+|progress)?$/i.test(metric.label.trim()) ? [] : [`${pastTicks(metric.label).trim() || "Progress"}: ${percent}%`];
  });
  const part = (label: string, text: string) => text ? [`${pastTicks(label).trim().toUpperCase()}\n${text}`.trim()] : [];
  return [
    ...(metrics.length ? [metrics.join("\n")] : []),
    ...page.ledgers.flatMap(box => part(box.label, box.rows
      .filter(row => row.value.trim() && (!isCalendar(box) || row.key <= today))
      .map(row => isCalendar(box) ? `${row.key}\n${pastTicks(row.value)}` : `${row.key} ${row.value}`.trim()).join("\n"))),
    ...page.notes.filter(note => !isRendition(note)).flatMap(note => part(note.label, pastTicks(note.text))),
    ...page.graphs.flatMap(graph => part(`${graph.yTitle} / ${graph.xTitle}`, graph.values.map(value => `${Math.round(value)}%`).join(" "))),
  ].join("\n\n");
}

/**
 * The tab's next version: same boxes, words, amounts, graphs and pictures, with ticks and progress back to zero and
 * calendar days before today dropped (they are in the new box). Unchanged when there is nothing to condense.
 */
export function nextRendition(page: DashboardState, at: { x: number; y: number }, now = new Date()): DashboardState {
  const today = dayKey(now), text = condense(page, today);
  if (!text) return page;
  const past = page.notes.filter(isRendition), last = past[past.length - 1];
  const number = Math.max(0, ...past.map(note => Number(ID.exec(note.id)![1]))) + 1;
  const box: NoteBoxState = { id: `rendition-${number}-${crypto.randomUUID()}`, label: `Rendition ${number} · ${today}`, text,
    x: last ? last.x + last.width + GAP : at.x - WIDTH / 2, y: last ? last.y : at.y, width: WIDTH, height: HEIGHT };
  const zero = <M extends { value: number; boxFilled?: boolean[] | undefined }>(metric: M): M =>
    ({ ...metric, value: 0, ...(metric.boxFilled ? { boxFilled: metric.boxFilled.map(() => false) } : {}) });
  return { ...page, items: page.items.map(zero), bars: page.bars.map(zero),
    notes: [...page.notes.map(note => isRendition(note) ? note : { ...note, text: untick(note.text) }), box],
    ledgers: page.ledgers.map(ledger => isCalendar(ledger)
      ? { ...ledger, calendar: true, rows: ledger.rows.filter(row => row.key >= today).map(row => ({ ...row, value: row.key === today ? untick(row.value) : row.value })) } : ledger) };
}
