import { useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BackgroundPhotos, InsertPhoto, type useBackgroundPhotos } from "@/components/background-photos";
import { HomeEmblem } from "@/components/home-emblem";
import type { BoardState } from "@/lib/board-state";

export function HomePhotoScene({ editor, view, onViewChange }: { editor: ReturnType<typeof useBackgroundPhotos>; view?: BoardState["homeView"]; onViewChange?: (view: BoardState["homeView"]) => void }) {
  const [localView, setLocalView] = useState({ zoom: 1, x: 0, y: 0 });
  const current = view ?? localView;
  const zoom = current.zoom;
  const offset = current;
  const updateView = (next: BoardState["homeView"]) => { if (onViewChange) onViewChange(next); else setLocalView(next); };
  const setZoom = (value: number | ((value: number) => number)) => updateView({ ...current, zoom: typeof value === "number" ? value : value(zoom) });
  const setOffset = (offset: { x: number; y: number }) => updateView({ ...current, ...offset });
  const drag = useRef<{ pointerId: number; x: number; y: number; originX: number; originY: number } | null>(null);
  const changeZoom = (delta: number) => setZoom(value => clampZoom(value + delta));
  // Two-finger pinch: zooms around the point between the fingers (and pans as they move together).
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number; anchorX: number; anchorY: number } | null>(null);
  const latest = useRef(current); latest.current = current;
  // At most one view update per screen frame, so pinching and dragging stay smooth on phones.
  const frame = useRef<{ id: number; view: BoardState["homeView"] } | null>(null);
  const queueView = (view: BoardState["homeView"]) => {
    if (frame.current) { frame.current.view = view; return; }
    frame.current = { view, id: requestAnimationFrame(() => { const next = frame.current!.view; frame.current = null; updateView(next); }) };
  };
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current.id); }, []);
  const pinchState = (rect: DOMRect) => {
    const [a, b] = [...touches.current.values()];
    if (!a || !b) return null;
    return { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), midX: (a.x + b.x) / 2 - rect.left - rect.width / 2, midY: (a.y + b.y) / 2 - rect.top - rect.height / 2 };
  };
  const startPinch = (rect: DOMRect) => {
    const p = pinchState(rect), view = frame.current?.view ?? latest.current;
    if (!p) return;
    drag.current = null;
    // The frame point under the fingers, in unzoomed frame coordinates; it stays under the fingers while pinching.
    pinch.current = { distance: p.distance, zoom: view.zoom, anchorX: (p.midX - view.x) / view.zoom, anchorY: (p.midY - view.y) / view.zoom };
  };
  const endTouch = (event: React.PointerEvent<HTMLDivElement>) => {
    touches.current.delete(event.pointerId);
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
    if (pinch.current) { pinch.current = null; if (touches.current.size >= 2) startPinch(event.currentTarget.getBoundingClientRect()); }
  };
  const sceneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Safari's own page-zoom gesture would fight the pinch above; the board handles it instead.
    const el = sceneRef.current;
    const stop = (e: Event) => e.preventDefault();
    el?.addEventListener("gesturestart", stop);
    el?.addEventListener("gesturechange", stop);
    // A finger lifted somewhere this scene never hears it is forgotten too, so the next touch isn't taken for a pinch.
    const lift = (e: PointerEvent) => { touches.current.delete(e.pointerId); if (touches.current.size < 2) pinch.current = null; };
    const reset = () => { touches.current.clear(); pinch.current = null; drag.current = null; };
    window.addEventListener("pointerup", lift, true); window.addEventListener("pointercancel", lift, true);
    window.addEventListener("blur", reset); document.addEventListener("visibilitychange", reset);
    return () => {
      el?.removeEventListener("gesturestart", stop); el?.removeEventListener("gesturechange", stop);
      window.removeEventListener("pointerup", lift, true); window.removeEventListener("pointercancel", lift, true);
      window.removeEventListener("blur", reset); document.removeEventListener("visibilitychange", reset);
    };
  }, []);
  return <>
    <div ref={sceneRef} aria-label="Home scene" className="absolute inset-0 touch-none" onPointerDown={event => {
      if (event.target instanceof Element && event.target.closest("button, .background-photo, input, .photo-options")) return;
      if (event.pointerType === "touch") {
        touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.current.size === 2 && !editor.selected) { event.currentTarget.setPointerCapture(event.pointerId); startPinch(event.currentTarget.getBoundingClientRect()); return; }
      }
      if (event.button !== 0 || touches.current.size > 1) return;
      editor.select(null);
      drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, originX: offset.x, originY: offset.y };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }} onPointerMove={event => {
      if (touches.current.has(event.pointerId)) touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const start = pinch.current;
      if (start) {
        const p = pinchState(event.currentTarget.getBoundingClientRect());
        if (!p) return;
        const zoom = clampZoom(start.zoom * p.distance / start.distance);
        queueView({ zoom, x: Math.round(p.midX - start.anchorX * zoom), y: Math.round(p.midY - start.anchorY * zoom) });
        return;
      }
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      queueView({ ...(frame.current?.view ?? latest.current), x: current.originX + event.clientX - current.x, y: current.originY + event.clientY - current.y });
    }} onPointerUp={endTouch} onPointerCancel={endTouch} onLostPointerCapture={endTouch} onWheel={event => {
      if (editor.selected || (event.target instanceof Element && event.target.closest("button, .background-photo, input"))) return;
      // Gentle and proportional: a mouse-wheel notch is about 8%, a trackpad swipe glides instead of jumping 10% per event.
      // Trackpad pinch arrives as ctrl+wheel with small deltas, so it gets a stronger factor.
      const step = Math.max(-100, Math.min(100, event.deltaY * (event.deltaMode === 1 ? 33 : 1)));
      const view = frame.current?.view ?? latest.current;
      queueView({ ...view, zoom: clampZoom(view.zoom * Math.exp(-step * (event.ctrlKey ? 0.01 : 0.0008))) });
    }}>
      <div aria-label="Home frame" className="absolute inset-0 flex items-center justify-center" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}>
        <BackgroundPhotos editor={editor} centered scale={zoom} />
        <div className="photo-options relative z-10"><InsertPhoto editor={editor} className="home-moon border-0 bg-transparent text-foreground hover:bg-transparent hover:text-foreground p-0"><HomeEmblem /></InsertPhoto></div>
      </div>
    </div>
    {!editor.selected && <div role="group" aria-label="Home zoom" className="zoom-controls absolute z-10 flex items-center gap-2 bg-background">
      <Button variant="outline" size="icon" className="glow-button h-7 w-7" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.25} onClick={() => changeZoom(-0.1)}><Minus /></Button>
      <output aria-label="Zoom level" className="w-10 text-center text-xs">{Math.round(zoom * 100)}%</output>
      <Button variant="outline" size="icon" className="glow-button h-7 w-7" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 3} onClick={() => changeZoom(0.1)}><Plus /></Button>
      <Button variant="outline" size="icon" className="glow-button h-7 w-7" aria-label="Reset zoom" title="Reset zoom" onClick={() => setZoom(1)}><RotateCcw /></Button>
    </div>}
  </>;
}
/** Home zoom stays between 25% and 300%, kept to three decimals in saves. */
export function clampZoom(value: number) { return Math.max(0.25, Math.min(3, Math.round(value * 1000) / 1000)); }
