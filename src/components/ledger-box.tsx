import { createContext, memo, useContext, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { ChecklistParagraph } from "@/components/checklist-paragraph";
import { Button } from "@/components/ui/button";
import { isArchive, liveTabs, type BoardState, type LedgerBoxState } from "@/lib/board-state";

type Line = { key: string; value: string };
/** Every dashboard-box line on the whole board, so a summary line (e.g. "A1") can add up its sub-lines (A1.1, A1.2 …). */
export const BoardLinesContext = createContext<Line[]>([]);

export function boardLines(board: BoardState): Line[] {
  return liveTabs(board.dashboards).flatMap(d => [d, ...d.subTabs]).flatMap(d => d.ledgers.flatMap(l => isCalendar(l) ? [] : l.rows));
}

/** A calendar box, also one saved before the calendar flag was kept (all its lines are dates). */
export function isCalendar(box: Pick<LedgerBoxState, "calendar" | "rows">) {
  return box.calendar ?? (box.rows.length > 0 && box.rows.every(r => /^\d{4}-\d{2}-\d{2}$/.test(r.key)));
}

/** How many days a calendar shows. Pages from before 8-day calendars drop `days` when they save, but keep the label. */
export function calendarDays(box: Pick<LedgerBoxState, "days" | "label">) {
  return box.days ?? (box.label === LONG_LABEL ? 8 : 4);
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Today and the following days: [{ key: "2026-12-17", label: "Thu Dec 17", number: 17, rest: "Thu Dec 2026" }, …]. */
export function nextDays(from: Date, count = 4) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const name = `${d.toLocaleDateString("en-US", { weekday: "short" })} ${d.toLocaleDateString("en-US", { month: "short" })}`;
    return { key: dayKey(d), label: `${name} ${d.getDate()}`, number: d.getDate(), rest: `${name} ${d.getFullYear()}` };
  });
}

/** Sets one day's text; days before today and empty days are dropped so the saved rows stay small. */
export function setCalendarDay(rows: LedgerBoxState["rows"], key: string, value: string, today: string) {
  const kept = rows.filter(r => r.key >= today && r.key !== key && r.value.trim());
  const existing = rows.find(r => r.key === key);
  return value.trim() ? [...kept, { id: existing?.id ?? uid(), key, value }].sort((a, b) => a.key.localeCompare(b.key)) : kept;
}

/** Text size and height of a calendar at text scale 1, in board pixels. */
const CALENDAR_FONT = 10, CALENDAR_HEIGHT = 170;
const LONG_LABEL = "Next 8 days";

export function newCalendarBox(at?: { x: number; y: number }, maxWidth = Infinity): LedgerBoxState {
  const width = Math.round(Math.min(380, maxWidth));
  return { id: uid(), label: "Next 4 days", x: (at?.x ?? 300) - width / 2, y: at?.y ?? 260, width, calendar: true, rows: [] };
}

/** An 8-day calendar. With a 4-day one on the page it goes below it: same lane width, right edges in line, and a gap as tall as each calendar. */
export function newLongCalendarBox(ledgers: LedgerBoxState[], at?: { x: number; y: number }, maxWidth = Infinity): LedgerBoxState {
  const long = { label: LONG_LABEL, days: 8 };
  const short = ledgers.find(l => isCalendar(l) && calendarDays(l) === 4);
  if (!short) {
    const width = Math.round(Math.min(760, maxWidth));
    return { ...newCalendarBox(at), ...long, x: (at?.x ?? 400) - width / 2, width };
  }
  const k = short.textScale ?? 1;
  return { ...newCalendarBox(), ...long, x: short.x - short.width, y: short.y + 2 * CALENDAR_HEIGHT * k, width: short.width * 2, textScale: short.textScale };
}

/** Calendar box: today plus the following days (4 in all, or box.days), each with room for plans and checkboxes (tap a line 3 times, as in notes). Rolls forward on its own each day. */
export const CalendarBox = memo(function CalendarBox({ box, n, gesture, onChange }: {
  box: LedgerBoxState; n: number;
  gesture: Record<string, (e: React.PointerEvent<HTMLElement>) => void>;
  onChange: (c: Partial<LedgerBoxState>) => void;
}) {
  const latest = useRef(box); latest.current = box;
  const [now, setNow] = useState(() => new Date());
  // Checked every minute, and at once on coming back to the page (timers stall while the device sleeps).
  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick); window.addEventListener("focus", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); window.removeEventListener("focus", tick); };
  }, []);
  const days = nextDays(now, calendarDays(box));
  const today = days[0]!.key;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const k = box.textScale ?? 1;
  // A T-chart with one lane per day and no outer frame: day names across the top, a line under them, lines between the days.
  // Drag on a day name to move it; the lanes themselves are for typing.
  return <div role="group" aria-label={`Calendar ${n}`} tabIndex={-1} className="floating-box calendar-box"
    style={{ left: box.x, top: box.y, width: box.width, fontSize: CALENDAR_FONT * k, height: CALENDAR_HEIGHT * k, gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }} {...gesture}>
    {days.map(day => <div key={day.key} className="calendar-lane" data-today={day.key === today ? "" : undefined}>
      <span className="calendar-day" title="Drag to move the calendar"><b className="calendar-number">{day.number}</b>{day.rest}</span>
      <div className="contents" onPointerDown={stop}>
        <ChecklistParagraph className="calendar-plan" label={`Plans for ${day.label}`} placeholder="" value={box.rows.find(r => r.key === day.key)?.value ?? ""}
          onChange={text => onChange({ calendar: true, rows: setCalendarDay(latest.current.rows, day.key, text, today) })} />
      </div>
    </div>)}
    <span className="outer-resize" aria-hidden="true" title="Drag to resize the calendar" />
  </div>;
}, (a, b) => a.box === b.box && a.n === b.n && a.gesture === b.gesture);

export type TabPlace = { parent: number; child: number | null };
/**
 * Jumps between a summary and its codes: `targets` maps a code (A1) to the subtab titled with it;
 * `homes` maps a code to the tab holding its summary line (e.g. the Scoreboard on Money).
 */
export function jumpPlaces(board: BoardState, lines: Line[]) {
  const targets = new Map<string, TabPlace>(), homes = new Map<string, TabPlace>();
  liveTabs(board.dashboards).forEach((d, parent) => {
    d.subTabs.forEach((s, child) => { const code = s.title.trim().toUpperCase(); if (code && !targets.has(code)) targets.set(code, { parent, child }); });
    [d, ...d.subTabs].forEach((page, i) => page.ledgers.forEach(l => l.rows.forEach(r => {
      const code = summaryCode(r.key).toUpperCase();
      if (code && !homes.has(code) && netOf(r.key, lines)) homes.set(code, { parent, child: i === 0 ? null : i - 1 });
    })));
  });
  // A rendition's box opens the old tab with the same id; its way back is the tab holding that box (the current one first).
  board.dashboards.forEach((d, parent) => {
    if (isArchive(d)) d.subTabs.forEach((old, child) => { if (old.id) targets.set(old.id, { parent, child }); });
    [d, ...d.subTabs].forEach((page, i) => page.notes.forEach(note => { if (note.id.startsWith("rendition-") && !homes.has(note.id)) homes.set(note.id, { parent, child: i === 0 ? null : i - 1 }); }));
  });
  return { targets, homes };
}
export const JumpContext = createContext<{ targets: Map<string, TabPlace>; open: (place: TabPlace) => void } | null>(null);

/** The code at the start of a line's code field: "A1 Car earner" → "A1". */
export function summaryCode(key: string) { return key.trim().split(/\s+/)[0] ?? ""; }

/** Net of all lines coded `${code}.…` (e.g. A1 → A1.1 + A1.2; "A1 Car earner" counts as A1), or null when the code has no sub-lines. Unknowns ("???") count as nothing. */
export function netOf(code: string, lines: Line[]): { sum: number; monthly: boolean } | null {
  const key = summaryCode(code);
  if (!key || key.includes(".")) return null;
  const subs = lines.filter(l => l.key.trim().startsWith(`${key}.`));
  if (!subs.length) return null;
  const counted = subs.filter(l => amountOf(l.value) !== null);
  return { sum: counted.reduce((a, l) => a + amountOf(l.value)!, 0), monthly: counted.length > 0 && counted.every(l => /\/\s*m(o|onth)?\b/i.test(l.value)) };
}

/** Very plain money: whole dollars, e.g. "$150/m" or "-$2,000". */
export function plainMoney(n: number, monthly = false) {
  return `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}${monthly ? "/m" : ""}`;
}

/**
 * "Dashboard box": a titled box of lines, each with its own small code field (e.g. A1.1) and amount field
 * (e.g. $150.00/m). Lines can be highlighted with the marker on their left, added with "+ line" and removed
 * with ×. Amounts that read as numbers are summed into a total at the bottom.
 */
const uid = () => crypto.randomUUID();

export function newLedgerBox(at?: { x: number; y: number }, label = "Dashboard", prefix = "1", maxWidth = Infinity): LedgerBoxState {
  const width = Math.round(Math.min(184, maxWidth));
  return { id: uid(), label, x: (at?.x ?? 300) - width / 2, y: at?.y ?? 260, width,
    rows: [1, 2, 3].map(n => ({ id: uid(), key: `${prefix}.${n}`, value: "" })) };
}

/** Reads "$2,000.00/m" or "1500" as a number; anything else (e.g. "???") is skipped. */
export function amountOf(value: string): number | null {
  const match = /-?\$?\s*(\d[\d,]*(?:\.\d+)?)/.exec(value);
  if (!match) return null;
  const n = Number(match[1]!.replace(/,/g, ""));
  return Number.isFinite(n) ? (value.trim().startsWith("-") ? -n : n) : null;
}

/** A line whose code is "Goal" holds a box's target amount (e.g. Goal $10,000/m). */
export function isGoalRow(row: { key: string }) { return summaryCode(row.key).toLowerCase() === "goal"; }

/** Whole-number percent of a goal reached, e.g. 2,150 of 10,000 → 22. */
export function goalPercent(sum: number, goal: number) { return Math.round((sum / goal) * 100); }

export function ledgerTotal(rows: LedgerBoxState["rows"]) {
  const amounts = rows.map(r => amountOf(r.value)).filter((n): n is number => n !== null);
  if (!amounts.length) return null;
  const sum = amounts.reduce((a, b) => a + b, 0);
  const suffix = rows.filter(r => amountOf(r.value) !== null).every(r => /\/\s*m(o|onth)?\b/i.test(r.value)) ? "/m" : "";
  return `$${sum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${suffix}`;
}

type EditTarget = { field: "label" } | { rowId: string; field: "key" | "value" };

export const LedgerBox = memo(function LedgerBox({ box, n, gesture, onChange }: {
  box: LedgerBoxState; n: number;
  gesture: Record<string, (e: React.PointerEvent<HTMLElement>) => void>;
  onChange: (c: Partial<LedgerBoxState>) => void;
}) {
  const latest = useRef(box); latest.current = box;
  const setRow = (id: string, change: Partial<LedgerBoxState["rows"][number]>) => onChange({ rows: latest.current.rows.map(r => r.id === id ? { ...r, ...change } : r) });
  const addRow = () => {
    const rows = latest.current.rows;
    const last = rows.at(-1)?.key ?? "";
    const m = /^(.*?)(\d+)$/.exec(last);
    const key = m ? `${m[1]}${Number(m[2]) + 1}` : "";
    onChange({ rows: [...rows, { id: uid(), key, value: "" }] });
  };
  const lines = useContext(BoardLinesContext);
  const nets = new Map(box.rows.map(r => [r.id, netOf(r.key, lines)] as const));
  // A line coded "Goal" is the target: it is not added to the total, it sits last, and the footer shows progress toward it.
  const goalRow = box.rows.find(isGoalRow), counted = box.rows.filter(r => !isGoalRow(r));
  // Summary lines show their live net instead of typed text (the typed text stays saved); an all-summary box lists A1, A2 … in order.
  const shown = counted.map(r => { const net = nets.get(r.id); return net ? { ...r, key: summaryCode(r.key), value: plainMoney(net.sum, net.monthly) } : r; });
  const summary = counted.length > 0 && counted.every(r => nets.get(r.id));
  const rows = [...(summary ? [...shown].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true })) : shown), ...box.rows.filter(isGoalRow)];
  const all = counted.map(r => nets.get(r.id)!);
  // A summary box gets one circle per code that has its own subtab (A1 … A6), opening that subtab.
  const jump = useContext(JumpContext);
  const jumps = summary && jump ? rows.flatMap(r => { const code = summaryCode(r.key).toUpperCase(), place = jump.targets.get(code); return place ? [{ code, place }] : []; }).filter((j, i, a) => a.findIndex(x => x.code === j.code) === i) : [];
  // A one-line box (e.g. a bank balance) already shows its only amount, so it skips the total.
  const sum = summary ? all.reduce((a, n) => a + n.sum, 0) : shown.reduce((a, r) => a + (amountOf(r.value) ?? 0), 0);
  const total = box.total === false || counted.length < 2 ? null : summary ? plainMoney(sum, all.every(n => n.monthly)) : ledgerTotal(shown);
  const goal = goalRow ? amountOf(goalRow.value) : null;
  const percent = goal && goal > 0 ? goalPercent(sum, goal) : null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const k = box.textScale ?? 1;
  // Touch screens: the fields are tiny at board zoom, so tapping one opens a full-size edit bar at the top of the screen.
  // flushSync + focus inside the tap keeps the iPhone keyboard up while focus moves to the big field.
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const sheetInput = useRef<HTMLInputElement>(null);
  const openSheet = (target: EditTarget) => (e: React.FocusEvent<HTMLInputElement>) => {
    if (typeof window === "undefined" || !window.matchMedia("(pointer: coarse)").matches) return;
    flushSync(() => setEdit(target));
    if (sheetInput.current) { sheetInput.current.focus({ preventScroll: true }); sheetInput.current.select(); } else e.target.blur();
  };
  const editRow = edit && edit.field !== "label" ? box.rows.find(r => r.id === edit.rowId) : undefined;
  const sheetValue = !edit ? "" : edit.field === "label" ? box.label : editRow ? editRow[edit.field] : "";
  const sheetName = !edit ? "" : edit.field === "label" ? "Box title" : edit.field === "key" ? "Code" : `${editRow?.key || "Line"} amount`;
  const setSheet = (value: string) => { if (!edit) return; if (edit.field === "label") onChange({ label: value }); else setRow(edit.rowId, { [edit.field]: value }); };
  return <div role="group" aria-label={`Dashboard box ${n}`} tabIndex={-1} className="floating-box glow-box ledger-box flex flex-col gap-1.5 p-3"
    style={{ left: box.x, top: box.y, width: box.width }} {...gesture}>
    <TitleAlignButton centered={box.centered === true} label={box.label || `Dashboard box ${n}`} onToggle={() => onChange({ centered: !box.centered })} />
    <input aria-label={`Dashboard box ${n} title`} value={box.label} onChange={e => onChange({ label: e.target.value })} placeholder="Title" onFocus={openSheet({ field: "label" })}
      style={{ fontSize: 9 * k, textAlign: box.centered ? "center" : "left" }} className="box-title bg-transparent font-semibold uppercase leading-tight tracking-widest outline-none" />
    {jumps.length > 0 && <div className="ledger-jumps" role="group" aria-label="Open a tab" style={{ fontSize: 9 * k }} onPointerDown={stop}>
      {jumps.map(({ code, place }) => <button key={code} type="button" className="ledger-jump" aria-label={`Open ${code}`} title={`Open ${code}`}
        onPointerUp={stop} onClick={e => { stop(e); jump!.open(place); }}><span>{code}</span></button>)}
    </div>}
    <div className="ledger-rows" style={{ fontSize: 10 * k }} onPointerDown={stop}>
      {rows.map(row => <div key={row.id} className="ledger-row" data-highlight={row.highlight ? "" : undefined}>
        <button type="button" className="ledger-mark" aria-pressed={row.highlight === true} aria-label={`${row.highlight ? "Unhighlight" : "Highlight"} ${row.key || "line"}`}
          title={row.highlight ? "Remove highlight" : "Highlight this line"} onClick={() => setRow(row.id, { highlight: !row.highlight })} />
        <input className="ledger-key" aria-label="Code" value={row.key} placeholder="1.1" size={Math.max(3, row.key.length)} onChange={e => setRow(row.id, { key: e.target.value })} onFocus={openSheet({ rowId: row.id, field: "key" })} />
        {nets.get(row.id)
          ? <output className="ledger-value ledger-net" aria-label={`${row.key} net`} title={`Net of every ${row.key}.… line`}>{row.value}</output>
          : <input className="ledger-value" aria-label={`${row.key || "Line"} amount`} value={row.value} placeholder="$0.00/m" onChange={e => setRow(row.id, { value: e.target.value })} onFocus={openSheet({ rowId: row.id, field: "value" })} />}
        <button type="button" className="ledger-remove" aria-label={`Remove ${row.key || "line"}`} title="Remove this line"
          onClick={() => onChange({ rows: latest.current.rows.filter(r => r.id !== row.id) })}>×</button>
      </div>)}
    </div>
    <div className="ledger-footer" style={{ fontSize: 9 * k }} onPointerDown={stop}>
      <Button variant="outline" className="glow-button ledger-add h-auto px-1.5 py-0.5" onClick={addRow}>+ line</Button>
      {total && <span className="ledger-total" aria-label={`Total ${total}`}>Total <b>{total}</b></span>}
    </div>
    {percent !== null && <div className="ledger-goal" style={{ fontSize: 9 * k }} role="meter" aria-label={`${percent}% of goal`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <span className="ledger-goal-bar"><span style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} /></span>
      <b>{percent}%</b>
    </div>}
    <span className="outer-resize" aria-hidden="true" title="Drag to resize the box" />
    {edit && createPortal(<div data-no-subtab-prompt className="ledger-sheet glow-box" role="dialog" aria-label={`Edit ${sheetName}`}
      onPointerDown={stop} onPointerUp={stop} onClick={stop}>
      <label>
        <span>{sheetName}</span>
        <input ref={sheetInput} value={sheetValue} onChange={e => setSheet(e.target.value)} onBlur={() => setEdit(null)}
          onKeyDown={e => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }}
          enterKeyHint="done" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={edit.field === "value" ? "$0.00/m" : edit.field === "key" ? "A1.1" : "Title"} />
      </label>
      <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => setEdit(null)}>Done</button>
    </div>, document.body)}
  </div>;
}, (a, b) => a.box === b.box && a.n === b.n && a.gesture === b.gesture);

/** Small round button on a box's top-left corner that centers or left-aligns its title. */
export function TitleAlignButton({ centered, label, onToggle }: { centered: boolean; label: string; onToggle: () => void }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return <button type="button" className="align-button" data-active={centered ? "" : undefined} aria-pressed={centered}
    aria-label={`${label}: ${centered ? "align title left" : "center the title"}`} title={centered ? "Align title left" : "Center the title"}
    onPointerDown={stop} onPointerUp={stop} onClick={e => { stop(e); onToggle(); }}>
    <svg viewBox="0 0 12 12" aria-hidden="true"><path d={centered ? "M2 3h8M3.5 6h5M2 9h8" : "M2 3h8M2 6h5M2 9h8"} stroke="currentColor" strokeWidth="1.3" fill="none" /></svg>
  </button>;
}
