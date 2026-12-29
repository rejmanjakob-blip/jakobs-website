import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ViewState } from "@/lib/board-state";
import { sectionFocus } from "@/lib/section-focus";

const clampZoom = (z: number) => Math.max(0.25, Math.min(3, z));
const INTERACTIVE = "button, input, textarea, a, .background-photo, .bar-graph, .floating-box, .glow-box, [contenteditable]";

/** False in a view-only tab: panning and zooming still work there, but are only shown, not saved. */
export const CanEditContext = createContext(true);

/** How far in a tab with a spinning circle opens, wherever its zoom was left: a fixed level, so openings never add up. */
export const OPENING_ZOOM = 0.425;

type Point = { x: number; y: number };
/** The view that puts a page point in the middle of the stage (the area under the top bar). */
export const centeredView = (anchor: Point, zoom: number, stage: { w: number; h: number }, nav: number): ViewState =>
  ({ zoom, x: stage.w / 2 - anchor.x * zoom, y: (stage.h - nav) / 2 - anchor.y * zoom });

/**
 * Pans and zooms an entire dashboard page; everything inside moves together.
 * With an anchor (the big spinning circle) the page opens at OPENING_ZOOM with that point centre stage, and the zoom buttons
 * grow and shrink around it. Opening only changes what is shown; the view is saved once the user moves the page.
 */
export function DashboardView({ view: saved, onChange: save, anchor = null, onShow, children, overlay, controls }: { view: ViewState; onChange: (view: ViewState) => void; anchor?: Point | null; onShow?: (view: ViewState) => void; children: ReactNode; overlay?: ReactNode; controls?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 }); // 0 while this tab is closed
  const [arrival, setArrival] = useState<ViewState | null>(null);
  const moved = useRef(false); // the user has moved the page since opening it
  const view = arrival ?? saved;
  const canEdit = useContext(CanEditContext);
  const onChange = (next: ViewState) => { moved.current = true; if (!canEdit) return setArrival(next); setArrival(null); save(next); };
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = 0;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      // A phone keyboard only changes the height: the box being typed in must not jump.
      if (w === width && document.activeElement?.matches("input, textarea, [contenteditable='true']")) return;
      width = w;
      if (!w) { moved.current = false; setArrival(null); }
      flushSync(() => setStage({ w, h })); // centred before the opened tab is first painted
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Centred on opening, on a window resize, and once the circle is found, but not while its picture is dragged.
  const hasAnchor = anchor !== null;
  useLayoutEffect(() => {
    if (anchor && stage.w && !moved.current) setArrival(centeredView(anchor, OPENING_ZOOM, stage, navOffset()));
  }, [hasAnchor, stage]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { onShow?.(view); });
  // Zooming in on one section dims the others (styles.css, data-dimming). Set on the elements directly: shown only, never saved.
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el || !stage.w) return;
    const pieces = [...el.querySelectorAll<HTMLElement>(".floating-box, .bar-graph, .background-photo")];
    const focus = sectionFocus(pieces.map(p => ({ x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight,
      kind: p.matches(".calendar-box") ? "calendar" : p.matches(".background-photo") ? "picture" : "box", turned: !/^(rotate\(0deg\))?$/.test(p.style.transform) })), view, { w: stage.w, h: stage.h - navOffset() });
    pieces.forEach((p, i) => {
      const lit = focus?.lit.get(i);
      p.toggleAttribute("data-in-focus", lit !== undefined);
      // A picture over several sections (the rings above A1 and A2) keeps only the looked-at part lit.
      const partly = lit !== undefined && (lit.from > 0 || lit.to < 1);
      if (partly) {
        p.setAttribute("data-divided", "");
        p.style.setProperty("--lit-from", `${lit.from > 0 ? lit.from * 100 : -5}%`);
        p.style.setProperty("--lit-to", `${lit.to < 1 ? lit.to * 100 : 105}%`);
      }
      if (p.hasAttribute("data-divided")) p.style.setProperty("--side-light", String(partly ? focus!.light : 1));
    });
    el.toggleAttribute("data-dimming", focus !== null);
    if (focus) el.style.setProperty("--others-light", String(focus.light));
  });
  const latest = useRef({ view, onChange }); latest.current = { view, onChange };
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number } | null>(null);
  // Touch pinch: every finger on the page is tracked (also over boxes); two fingers zoom around their midpoint.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number; bx: number; by: number } | null>(null);
  const local = (x: number, y: number) => { const r = ref.current?.getBoundingClientRect(); return { x: x - (r?.left ?? 0), y: y - (r?.top ?? 0) - navOffset() }; };
  const startPinch = () => {
    const [a, b] = [...fingers.current.values()];
    if (!a || !b) return;
    const v = latest.current.view, m = local((a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch.current = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: v.zoom, bx: (m.x - v.x) / v.zoom, by: (m.y - v.y) / v.zoom };
    drag.current = null;
    window.dispatchEvent(new Event("board-pinch")); // boxes and pictures stop dragging
  };
  const movePinch = () => {
    const p = pinch.current, [a, b] = [...fingers.current.values()];
    if (!p || !a || !b) return;
    const z = clampZoom(p.zoom * Math.hypot(a.x - b.x, a.y - b.y) / p.dist), m = local((a.x + b.x) / 2, (a.y + b.y) / 2);
    latest.current.onChange({ zoom: z, x: m.x - p.bx * z, y: m.y - p.by * z });
  };
  const fingerUp = (e: React.PointerEvent) => { fingers.current.delete(e.pointerId); if (fingers.current.size < 2) pinch.current = null; };
  // The page starts below the top bar (offset --nav-h), so zoom-at-point subtracts that offset.
  const navOffset = () => ref.current ? parseFloat(getComputedStyle(ref.current).getPropertyValue("--nav-h")) || 0 : 0;
  const zoomAt = (next: number, px: number, rawPy: number) => {
    const py = rawPy - navOffset();
    const { view: v, onChange: set } = latest.current;
    const z = clampZoom(next); const k = z / v.zoom;
    set({ zoom: z, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
  };
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest("textarea, .bar-graph, .floating-box") && !e.ctrlKey) return;
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const r = el.getBoundingClientRect();
      zoomAt(latest.current.view.zoom * Math.exp(-dy * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    // A finger lifted where this page never hears it (another tab opened mid-touch, a portal, the keyboard) is
    // forgotten here too; otherwise the next single touch counts as a second finger and pans turn into pinches.
    const lift = (e: PointerEvent) => { fingers.current.delete(e.pointerId); if (fingers.current.size < 2) pinch.current = null; };
    const reset = () => { fingers.current.clear(); pinch.current = null; drag.current = null; };
    window.addEventListener("pointerup", lift, true);
    window.addEventListener("pointercancel", lift, true);
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("pointerup", lift, true); window.removeEventListener("pointercancel", lift, true);
      window.removeEventListener("blur", reset); document.removeEventListener("visibilitychange", reset);
    };
  }, []);
  const center = (z: number) => {
    const w = ref.current?.clientWidth ?? 0, h = ref.current?.clientHeight ?? 0;
    const at = anchor && { x: view.x + anchor.x * view.zoom, y: view.y + anchor.y * view.zoom + navOffset() };
    if (at && at.x > 0 && at.x < w && at.y > 0 && at.y < h) zoomAt(z, at.x, at.y); // the circle stays put
    else zoomAt(z, w / 2, h / 2);
  };
  const reset = () => onChange(anchor ? centeredView(anchor, 1, { w: ref.current?.clientWidth ?? 0, h: ref.current?.clientHeight ?? 0 }, navOffset()) : { zoom: 1, x: 0, y: 0 });
  return <div ref={ref} data-tab-background aria-label="Dashboard page" className="relative isolate flex-1 overflow-hidden touch-none"
    onPointerDownCapture={e => { if (e.pointerType !== "touch") return; fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.current.size === 2) startPinch(); }}
    onPointerMoveCapture={e => { if (!fingers.current.has(e.pointerId)) return; fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pinch.current) { e.preventDefault(); movePinch(); } }}
    onPointerUpCapture={fingerUp} onPointerCancelCapture={fingerUp}
    onPointerDown={e => {
      if (pinch.current || e.button !== 0 || (e.target instanceof Element && e.target.closest(INTERACTIVE))) return;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: view.x, oy: view.y };
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e => {
      if (drag.current && e.pointerType === "mouse" && e.buttons === 0) drag.current = null; // a release the page never saw
      const d = drag.current; if (d && d.id === e.pointerId) onChange({ ...view, x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y });
    }}
    onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
    <div ref={frame} data-tab-background aria-label="Dashboard frame" className="absolute inset-0 flex flex-col" style={{ transformOrigin: "0 0", transform: `translate(${view.x}px, calc(${view.y}px + var(--nav-h, 0px))) scale(${view.zoom})`, "--board-zoom": view.zoom } as React.CSSProperties}>
      {children}
    </div>
    {/* Pinned controls: stay on the right edge while the page pans and zooms. */}
    {overlay && <div className="dashboard-overlay" data-no-subtab-prompt>{overlay}</div>}
    <div role="group" aria-label="Page zoom" className="zoom-controls absolute z-30 flex items-center gap-2 bg-background">
      {controls}
      <Button variant="outline" size="icon" className="glow-button h-7 w-7" aria-label="Zoom out" disabled={view.zoom <= 0.25} onClick={() => center(view.zoom - 0.1)}><Minus /></Button>
      <output aria-label="Zoom level" className="w-10 text-center text-xs">{Math.round(view.zoom * 100)}%</output>
      <Button variant="outline" size="icon" className="glow-button h-7 w-7" aria-label="Zoom in" disabled={view.zoom >= 3} onClick={() => center(view.zoom + 0.1)}><Plus /></Button>
      <Button variant="outline" size="icon" className="glow-button h-7 w-7" aria-label="Reset zoom" onClick={reset}><RotateCcw /></Button>
    </div>
  </div>;
}
