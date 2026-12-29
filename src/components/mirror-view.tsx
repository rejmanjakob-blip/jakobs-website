import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPlayer, mirrorStyles, pictureKey, type Batch, type Pointer } from "@/lib/mirror-dom";
import type { MirrorStore } from "@/lib/mirror-link";
import type { PresenceStore } from "@/lib/presence";
import type { BoardState } from "@/lib/board-state";

/** The page's own stylesheets as text, so the mirror's frame draws with exactly the same rules. */
async function pageStyles(): Promise<string> {
  const sheets = await Promise.all([...document.styleSheets].map(async sheet => {
    const owner = sheet.ownerNode;
    if (owner instanceof HTMLStyleElement) return document.body.contains(owner) ? "" : owner.textContent ?? "";
    try {
      const answer = await fetch(sheet.href!, { headers: { accept: "text/css" } });
      if (answer.ok && answer.headers.get("content-type")?.includes("text/css")) return await answer.text();
    } catch { /* The browser's own copy will do. */ }
    try { return [...sheet.cssRules].map(rule => rule.cssText).join("\n"); } catch { return ""; }
  }));
  return sheets.join("\n");
}

/** Finds a board picture by the key the working screen uses for it. */
function pictureFinder(board: () => BoardState) {
  const found = new Map<string, string>(), seen = new Set<string>();
  let looked: BoardState | null = null;
  return (key: string) => {
    if (!found.has(key) && looked !== board()) {
      looked = board();
      for (const { src } of [looked.homePhotos, ...looked.dashboards.flatMap(tab => [tab.photos, ...tab.subTabs.map(sub => sub.photos)])].flat()) {
        if (!src.startsWith("data:") || seen.has(src)) continue;
        seen.add(src); found.set(pictureKey(src), src);
      }
    }
    return found.get(key);
  };
}

/** Covers this screen with an exact copy of the one being worked on, until it is tapped or a key is pressed. */
export function MirrorView({ mirror, presence, board }: { mirror: MirrorStore; presence: PresenceStore; board: BoardState }) {
  const { on } = useSyncExternalStore(mirror.subscribe, mirror.get, mirror.get);
  return on ? <Mirror mirror={mirror} presence={presence} board={board} /> : null;
}

function Mirror({ mirror, presence, board }: { mirror: MirrorStore; presence: PresenceStore; board: BoardState }) {
  const { live } = useSyncExternalStore(mirror.subscribe, mirror.get, mirror.get);
  const { tabs, editor } = useSyncExternalStore(presence.subscribe, presence.get, presence.get);
  const root = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(board);
  latest.current = board;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [own, setOwn] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [pointer, setPointer] = useState<Pointer | null>(null);
  const [hint, setHint] = useState(true);

  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    doc.open(); doc.write("<!doctype html><html><head></head><body></body></html>"); doc.close();
    const style = doc.head.appendChild(doc.createElement("style"));
    const player = createPlayer(doc, pictureFinder(() => latest.current), mirror.ask);
    let detach = () => {}, closed = false, abilities = "";
    void pageStyles().then(css => {
      if (closed) return;
      detach = mirror.attach((batch: Batch) => {
        if (batch.size) {
          const { w, h, hover, coarse } = batch.size;
          setSize({ w, h });
          if (abilities !== `${hover} ${coarse}`) { abilities = `${hover} ${coarse}`; style.textContent = mirrorStyles(css, { hover, coarse }); }
        }
        player.apply(batch);
        if (batch.pointer) setPointer(batch.pointer);
      });
    });
    return () => { closed = true; detach(); };
  }, [mirror]);

  useEffect(() => {
    const el = root.current!;
    const resized = () => setOwn({ w: window.innerWidth, h: window.innerHeight });
    // Only a finished tap ends it, so nothing underneath is pressed by the same tap.
    const end = (event: Event) => { event.preventDefault(); event.stopPropagation(); mirror.stop(); };
    const key = (event: KeyboardEvent) => { if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) end(event); };
    const keep = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
    let quiet = setTimeout(() => setHint(false), 4000);
    const moved = () => { setHint(true); clearTimeout(quiet); quiet = setTimeout(() => setHint(false), 2500); };
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.addEventListener("resize", resized);
    window.addEventListener("keydown", key, true);
    el.addEventListener("click", end);
    el.addEventListener("wheel", keep, { passive: false });
    el.addEventListener("pointermove", moved);
    return () => {
      clearTimeout(quiet);
      window.removeEventListener("resize", resized); window.removeEventListener("keydown", key, true);
      el.removeEventListener("click", end); el.removeEventListener("wheel", keep); el.removeEventListener("pointermove", moved);
    };
  }, [mirror]);

  const scale = size ? Math.min(own.w / size.w, own.h / size.h) : 1;
  const who = tabs?.find(tab => tab.id === editor)?.label ?? "the other screen";
  return <div ref={root} role="dialog" aria-label="Mirror of the working screen" className="mirror-view">
    <div className="mirror-stage" style={size ? { width: size.w, height: size.h, transform: `translate(${(own.w - size.w * scale) / 2}px, ${(own.h - size.h * scale) / 2}px) scale(${scale})` } : { width: "100%", height: "100%" }}>
      <iframe ref={frame} title="The working screen" tabIndex={-1} sandbox="allow-same-origin" />
      {pointer && pointer.kind > 0 && (pointer.kind === 1 || pointer.down) && <div aria-hidden="true" className="mirror-pointer" data-finger={pointer.kind === 2 || undefined} data-down={pointer.down || undefined}
        style={{ transform: `translate(${pointer.x}px, ${pointer.y}px)` }}>{pointer.kind === 1 && <svg viewBox="0 0 16 22"><path d="M1 1v17l4.5-4 3 7 3-1.300-3-6.700H15z" fill="#000" stroke="#fff" strokeWidth="1.200" /></svg>}</div>}
    </div>
    {(!live || hint) && <p role="status" className="mirror-note">{live ? `Mirroring ${who} · tap or press a key to stop` : `Connecting to ${who}… · tap to cancel`}</p>}
  </div>;
}
