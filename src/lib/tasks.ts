import { dayKey, isCalendar } from "@/components/ledger-box";
import { liveTabs, type BoardState, type DashboardState } from "@/lib/board-state";

/**
 * "Up next": every checklist line on the board, gathered from where it was written. Nothing is stored here;
 * ticking a task ticks its line. The same words in several boxes of one page are one task, ticked together.
 */
export type Task = { id: string; text: string; done: boolean; box: string; parent: number; child: number | null };
export type TaskGroup = { title: string; parent: number; tasks: Task[] };

const LINE = /^(\s*)([☐■☑])\s*(.*\S)\s*$/;
type Box = { label: string; text: string; set: (page: DashboardState, text: string) => DashboardState };

function boxes(page: DashboardState, day: string | null): Box[] {
  if (day === null) return page.notes.map(note => ({ label: note.label, text: note.text,
    set: (p, text) => ({ ...p, notes: p.notes.map(n => n.id === note.id ? { ...n, text } : n) }) }));
  return page.ledgers.filter(isCalendar).flatMap(box => box.rows.filter(row => row.key === day).map(row => ({ label: box.label, text: row.value,
    set: (p: DashboardState, value: string) => ({ ...p, ledgers: p.ledgers.map(l => l.id === box.id ? { ...l, rows: l.rows.map(r => r.id === row.id ? { ...r, value } : r) } : l) }) })));
}

/** Calls `visit` for each task line. A line repeated inside one box is a separate task each time (three "$100" are three). */
function eachLine(text: string, visit: (key: string, words: string, done: boolean, line: number) => void) {
  const seen = new Map<string, number>();
  text.split("\n").forEach((line, i) => {
    const match = LINE.exec(line);
    if (!match) return;
    const words = match[3]!, plain = words.toLowerCase().replace(/\s+/g, " ");
    const n = seen.get(plain) ?? 0;
    seen.set(plain, n + 1);
    visit(`${n}:${plain}`, words, match[2] !== "☐", i);
  });
}

function pageTasks(page: DashboardState, parent: number, child: number | null, day: string | null): Task[] {
  const found = new Map<string, Task>();
  for (const box of boxes(page, day)) eachLine(box.text, (key, text, done) => {
    const known = found.get(key);
    // One copy still open keeps the task open.
    if (known) { known.done &&= done; return; }
    found.set(key, { id: JSON.stringify([parent, child, day, key]), text, done, box: box.label.trim(), parent, child });
  });
  return [...found.values()];
}

/** Today's calendar lines first, then each domain's tasks (its subtabs included). Groups without tasks are left out. */
export function taskGroups(board: BoardState, now: Date): { today: Task[]; domains: TaskGroup[] } {
  const all = (day: string | null) => liveTabs(board.dashboards).map((parent, i) =>
    [...pageTasks(parent, i, null, day), ...parent.subTabs.flatMap((sub, j) => pageTasks(sub, i, j, day))]);
  return {
    today: all(dayKey(now)).flat(),
    domains: all(null).map((tasks, i) => ({ title: board.dashboards[i]!.title || "Title", parent: i, tasks })).filter(group => group.tasks.length > 0),
  };
}

/** Ticks or unticks a task in every box of its page that has it. */
export function setTask(board: BoardState, id: string, done: boolean): BoardState {
  const [parent, child, day, key] = JSON.parse(id) as [number, number | null, string | null, string];
  const change = <D extends DashboardState>(page: D): D => boxes(page, day).reduce<DashboardState>((now, box) => {
    const lines = box.text.split("\n");
    let changed = false;
    eachLine(box.text, (k, _words, was, i) => {
      if (k !== key || was === done) return;
      lines[i] = lines[i]!.replace(/[☐■☑]/, done ? "■" : "☐");
      changed = true;
    });
    return changed ? box.set(now, lines.join("\n")) : now;
  }, page) as D;
  return { ...board, dashboards: board.dashboards.map((tab, i) => i !== parent ? tab : child === null ? change(tab) : { ...tab, subTabs: tab.subTabs.map((sub, j) => j === child ? change(sub) : sub) }) };
}
