import { useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";

const unchecked = "☐ ";
const checked = "■ ";
export function paragraphLine(text: string, caret: number) {
  const start = text.lastIndexOf("\n", Math.max(0, caret) - 1) + 1;
  const next = text.indexOf("\n", caret);
  const end = next < 0 ? text.length : next;
  return { start, end, content: text.slice(start, end) };
}
const isChecklist = (line: string) => line.startsWith(unchecked) || line.startsWith(checked) || line.startsWith("☑ ");

export function startChecklist(text: string, caret: number) {
  const line = paragraphLine(text, caret);
  if (isChecklist(line.content)) return { text, caret };
  return { text: text.slice(0, line.start) + unchecked + text.slice(line.start), caret: caret + unchecked.length };
}

export function checklistEnter(text: string, start: number, end: number, consecutive: boolean) {
  const line = paragraphLine(text, start);
  if (!isChecklist(line.content)) return null;
  if (consecutive && !line.content.slice(2).trim()) {
    return { text: text.slice(0, line.start) + text.slice(line.end), caret: line.start };
  }
  const caret = Math.max(line.start + 2, start);
  return { text: text.slice(0, caret) + "\n" + unchecked + text.slice(Math.max(caret, end)), caret: caret + 3 };
}

type Props = { value: string; onChange: (value: string) => void; label: string; className: string; style?: React.CSSProperties; placeholder?: string };
const stop = (event: React.SyntheticEvent) => event.stopPropagation();

/**
 * A note's text. On touch screens it is tiny at board zoom, so tapping it opens the same text full size at the top
 * of the screen (like the dashboard boxes' edit bar); tapping a checkbox still only ticks it.
 */
export function ChecklistParagraph(props: Props) {
  const [big, setBig] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const enlarge = (at: number) => {
    if (!window.matchMedia?.("(pointer: coarse)").matches) return;
    // flushSync + focus inside the tap keeps the iPhone keyboard up while focus moves to the big field.
    flushSync(() => setBig(true));
    const field = sheet.current?.querySelector("textarea");
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(at, at);
  };
  return <>
    <ChecklistField {...props} onWrite={enlarge} />
    {big && createPortal(<div ref={sheet} data-no-subtab-prompt className="note-sheet glow-box" role="dialog" aria-label={`Edit ${props.label}`} onPointerDown={stop} onPointerUp={stop} onClick={stop}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setBig(false); }}>
      <div><span>{props.label.replace(/ paragraph$/, "")}</span><button type="button" onPointerDown={event => event.preventDefault()} onClick={() => setBig(false)}>Done</button></div>
      <ChecklistField {...props} label={`${props.label} full size`} className="" style={{}} />
    </div>, document.body)}
  </>;
}

function ChecklistField({ value, onChange, label, className, style, placeholder = "Write a paragraph…", onWrite }: Props & { onWrite?: (caret: number) => void }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const lastEnter = useRef(false);
  const taps = useRef<{ line: number; times: number[] } | null>(null);
  const apply = (change: { text: string; caret: number }) => {
    pendingCaret.current = change.caret;
    onChange(change.text);
  };
  // Where the caret was, and the text it was in: when another device's edit lands while typing, it stays by the same words.
  const caret = useRef({ text: value, at: 0 });
  useLayoutEffect(() => {
    const element = input.current, before = caret.current;
    if (pendingCaret.current !== null || !element || document.activeElement !== element || before.text === value) return;
    let same = 0;
    while (same < before.at && before.text[same] === value[same]) same++;
    const at = same === before.at ? before.at : Math.max(same, value.length - (before.text.length - before.at));
    element.setSelectionRange(at, at);
    caret.current = { text: value, at };
  }, [value]);
  useLayoutEffect(() => {
    if (pendingCaret.current === null || !input.current) return;
    input.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [value]);
  const enter = () => {
    const element = input.current;
    if (!element) return false;
    const change = checklistEnter(value, element.selectionStart, element.selectionEnd, lastEnter.current);
    lastEnter.current = Boolean(change);
    taps.current = null;
    if (!change) return false;
    apply(change);
    return true;
  };
  return <textarea ref={input} value={value} aria-label={label} placeholder={placeholder} className={className} style={style}
    onSelect={event => { caret.current = { text: event.currentTarget.value, at: event.currentTarget.selectionStart }; }}
    onChange={event => { caret.current = { text: event.target.value, at: event.target.selectionStart }; lastEnter.current = false; taps.current = null; onChange(event.target.value); }}
    onClick={event => {
      const element = event.currentTarget;
      const caret = element.selectionStart;
      const line = paragraphLine(value, caret);
      const now = event.timeStamp;
      const times = taps.current?.line === line.start ? taps.current.times.filter(time => now - time < 2000) : [];
      times.push(now);
      if (times.length === 3) {
        apply(startChecklist(value, caret));
        lastEnter.current = false;
        taps.current = null;
      } else {
        taps.current = { line: line.start, times };
        if (times.length === 1 && element.selectionStart === element.selectionEnd && caret <= line.start + 1 && isChecklist(line.content)) {
          apply({ text: value.slice(0, line.start) + (line.content.startsWith(unchecked) ? checked : unchecked) + value.slice(line.start + 2), caret });
        } else if (times.length === 1) onWrite?.(caret);
      }
    }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Enter" && !event.shiftKey) { if (enter()) event.preventDefault(); }
      else { lastEnter.current = false; }
    }}
    onBeforeInput={event => {
      const native = event.nativeEvent as InputEvent;
      if (!native.isComposing && (native.inputType === "insertLineBreak" || native.inputType === "insertParagraph")) {
        if (enter()) event.preventDefault();
      }
    }}
  />;
}