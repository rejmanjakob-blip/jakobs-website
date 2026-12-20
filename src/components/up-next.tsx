import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { BoardState } from "@/lib/board-state";
import { setTask, taskGroups, type Task } from "@/lib/tasks";

const FIRST = 3;

/** The next open tasks of every domain in one list. Ticking one here ticks it in its note. */
export function UpNext({ board, edit, onOpen, onClose }: { board: BoardState; edit: (update: (state: BoardState) => BoardState) => boolean; onOpen: (parent: number, child: number | null) => void; onClose: () => void }) {
  const { today, domains } = useMemo(() => taskGroups(board, new Date()), [board]);
  // Tasks ticked while the list is open stay in view, so a slip can be undone with another tap.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const outside = (event: PointerEvent) => { if (event.target instanceof Element && !event.target.closest("[data-up-next], .subtab-prompt")) onClose(); };
    document.addEventListener("keydown", key); document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", outside); };
  }, [onClose]);
  const toggle = (task: Task) => { if (edit(state => setTask(state, task.id, !task.done))) setTicked(ids => new Set(ids).add(task.id)); };
  const section = (name: string, title: string, tasks: Task[], open?: () => void) => {
    const left = tasks.filter(task => !task.done || ticked.has(task.id)), count = tasks.filter(task => !task.done).length;
    if (!left.length) return null;
    const shown = whole.has(name) ? left : left.slice(0, FIRST);
    return <section key={name} className="next-group" aria-label={title}>
      <h3>{open ? <button type="button" onClick={open} title={`Open ${title}`}>{title}</button> : title}<span>{count} open</span></h3>
      <ul>{shown.map(task => <li key={task.id}>
        <button type="button" role="checkbox" aria-checked={task.done} className="next-task" onClick={() => toggle(task)}><span aria-hidden="true" className="next-box" /><span>{task.text}</span></button>
        <button type="button" className="next-place" aria-label={`Go to ${task.box || title}: ${task.text}`} title={`Go to ${task.box || title}`} onClick={() => onOpen(task.parent, task.child)}>→</button>
      </li>)}</ul>
      {left.length > FIRST && <button type="button" className="next-more" onClick={() => setWhole(names => { const next = new Set(names); if (!next.delete(name)) next.add(name); return next; })}>{whole.has(name) ? "show less" : `+ ${left.length - FIRST} more`}</button>}
    </section>;
  };
  const groups = [section("today", "Today", today), ...domains.map(group => section(`tab-${group.parent}`, group.title, group.tasks, () => onOpen(group.parent, null)))].filter(Boolean);
  return <div data-up-next data-no-subtab-prompt role="dialog" aria-labelledby="up-next-title" className="help-panel glow-box">
    <div className="flex items-center justify-between gap-2">
      <h2 id="up-next-title" className="text-sm font-semibold uppercase tracking-widest">Up next</h2>
      <Button variant="outline" className="glow-button h-7 px-2 text-[11px]" onClick={onClose}>Close</Button>
    </div>
    {groups.length ? groups : <p className="text-xs">Nothing open. Tap a line in a note 3 times to make it a checkbox.</p>}
  </div>;
}
