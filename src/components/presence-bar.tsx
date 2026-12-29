import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Eye } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { PresenceStore } from "@/lib/presence";

const usePresence = (store: PresenceStore) => useSyncExternalStore(store.subscribe, store.get, store.get);

/** The moon icon inverted (black on white), so the editing tab stands out in the browser's tab strip. */
const EDITING_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#fff"/><path d="M 64 5 A 46 46 0 1 0 95 66 C 53 79 25 42 64 5 Z" transform="translate(10 10) scale(0.8)" fill="#000"/></svg>')}`;
function useEditingMark(editing: boolean) {
  useEffect(() => {
    if (!editing) return;
    const title = document.title;
    const icons = [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')].map(icon => [icon, icon.getAttribute("href") ?? ""] as const);
    document.title = `● EDITING · ${title}`;
    icons.forEach(([icon]) => icon.setAttribute("href", EDITING_ICON));
    return () => { document.title = title; icons.forEach(([icon, href]) => icon.setAttribute("href", href)); };
  }, [editing]);
}

/** Top bar: whether this window is the editing one, and how many others are watching; click either for the list. Its own component, so news never re-renders the board. */
export function HereNow({ presence, onFollow }: { presence: PresenceStore; onFollow?: () => void }) {
  const { tabs, role, editor, lostTo } = usePresence(presence);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const editing = role === "editor" || role === "handing";
  useEditingMark(editing);
  useEffect(() => { if (lostTo) toast(`${lostTo} is editing now. This tab is view only.`); }, [lostTo]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", dismiss); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [open]);
  if (!tabs) return null;
  const mode = editing ? "editing" : role === "receiving" ? "taking over…" : "view only";
  const watching = tabs.filter(tab => tab.id !== editor).length;
  return <><div ref={root} data-here-now data-no-subtab-prompt className="board-save flex items-center gap-1">
    <Button variant="outline" className={`glow-button h-6 gap-1 px-1.5 text-[11px] font-normal ${editing ? "" : "hidden sm:inline-flex"}`} aria-expanded={open} aria-label={`${tabs.length} open now, this tab: ${mode}`}
      title={editing ? "This is the editing window. Click to see every open window." : "This window only watches. Click to see every open window."} onClick={() => setOpen(v => !v)}>
      <span aria-hidden="true" className={`size-1.5 rounded-full border border-current ${editing ? "bg-current" : ""}`} /><span>{editing ? <>Editing<span className="sr-only sm:not-sr-only"> window</span></> : role === "receiving" ? "Taking over…" : "View only"}</span>
    </Button>
    <Button variant="outline" data-watching className="glow-button h-6 gap-1 px-1.5 text-[11px] font-normal [&_svg]:size-3.5" aria-expanded={open} aria-label={`${watching} ${watching === 1 ? "window" : "windows"} watching`}
      title="Other windows and devices watching the editing window. Click to see them." onClick={() => setOpen(v => !v)}>
      <Eye aria-hidden="true" strokeWidth={1.5} />{watching}<span className="sr-only sm:not-sr-only">watching</span>
    </Button>
    {open && <section aria-label="Open tabs" className="save-menu glow-box">
      <p className="save-help">{tabs.length === 1 ? "1 window has" : `${tabs.length} windows have`} the board open. One edits at a time; the others watch.</p>
      {tabs.map(tab => <div key={tab.id} className="save-slot" data-current={tab.id === editor || undefined}>
        <div className="min-w-0"><span>{tab.id === editor ? "● " : "○ "}{tab.label}{tab.id === presence.id ? " · this window" : ""}</span>
          <span className="save-time">{tab.id === editor ? "Editing" : "View only"}{tab.hidden ? " · in the background" : ""} · opened {new Date(tab.opened).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span></div>
      </div>)}
      {role === "viewer" && <div className="save-confirm">
        <Button variant="outline" className="glow-button h-6 px-1.5 text-[10px]" onClick={() => { setOpen(false); presence.takeOver(); }}>Edit in this tab</Button>
      </div>}
    </section>}
  </div>
  {role === "viewer" && onFollow && <Button variant="outline" data-no-subtab-prompt className="glow-button h-6 shrink-0 px-1.5 text-[11px] font-normal"
    title="Show exactly what is on the screen you are working on" onClick={onFollow}>Follow</Button>}</>;
}

/** Asks before moving editing to this tab, and shows the wait while the other tab saves. */
export function TakeoverPrompt({ presence }: { presence: PresenceStore }) {
  const { asking, role, tabs, editor } = usePresence(presence);
  const box = useRef<HTMLDivElement>(null);
  // The box itself is focused, not its button, so someone still typing can't press it by accident.
  useEffect(() => { if (asking) box.current?.focus(); }, [asking]);
  if (!asking) return null;
  const who = tabs?.find(tab => tab.id === editor)?.label;
  return <div ref={box} tabIndex={-1} data-no-subtab-prompt role="alertdialog" aria-labelledby="takeover-title" className="subtab-prompt glow-box outline-none"
    onKeyDown={event => { if (event.key === "Escape") presence.cancel(); }}>
    <p id="takeover-title">{asking === "prompt" ? "another tab is editing. take over?" : role === "receiving" ? "loading its last edits…" : "saving the other tab's last edits…"}</p>
    {asking === "prompt" && who && <p className="text-[10px]">{who}</p>}
    <div className="flex justify-center gap-3">
      {asking === "prompt" && <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={presence.takeOver}>Take over</Button>}
      {role !== "receiving" && <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={presence.cancel}>Cancel</Button>}
    </div>
  </div>;
}
