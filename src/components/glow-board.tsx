import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { CircleHelp, Layers, ListChecks, Moon, Plus, Undo2, Volume2, VolumeX } from "lucide-react";
import { MediaHiddenContext, SoundContext } from "@/components/background-photos";
import { Button } from "@/components/ui/button";
import { BackgroundPhotos, PhotoOptions, InsertVideo, circleCenter, useBackgroundPhotos, useBiggestCircle } from "@/components/background-photos";
import { BoardSaveMenu } from "@/components/board-save-menu";
import { HereNow, TakeoverPrompt } from "@/components/presence-bar";
import { createPresence } from "@/lib/presence";
import { createMirror } from "@/lib/mirror-link";
import { MirrorView } from "@/components/mirror-view";
import { BarGraphs, InsertGraph, newBarGraph } from "@/components/bar-graphs";
import { MAX_SUBTABS, isArchive, liveTabs, applyResets, nextResetTime, addParent, MAX_PARENTS, addSubtab, removeParent, removeSubtab, reorderParent, reorderSubtab, initialBoard, newDashboard, onlyTabDiffers, type BoardState, type DashboardState } from "@/lib/board-state";
import { useTabDrag } from "@/hooks/use-tab-drag";
import { useSubtabPrompt } from "@/hooks/use-subtab-prompt";
import { HomePhotoScene } from "@/components/home-photo-scene";
import { MetricEditor, type MetricState } from "@/components/metric-editor";
import { FloatingBoxes, InsertCalendar, InsertLedger, InsertNote, InsertProgress, newNoteBox, newProgressBox } from "@/components/floating-boxes";
import { BoardLinesContext, JumpContext, boardLines, jumpPlaces, newCalendarBox, newLedgerBox, newLongCalendarBox, type TabPlace } from "@/components/ledger-box";
import { CanEditContext, DashboardView } from "@/components/dashboard-view";
import { completeRendition, nextNumber, renditionNumber } from "@/lib/rendition";
import { DomainRings, HudRings } from "@/components/hud-rings";
import { domainProgress } from "@/lib/domain-progress";
import { BoardTimer } from "@/components/board-timer";
import { BorderClock } from "@/components/border-clock";
import { GlitchMark } from "@/components/glitch-mark";
import { UpNext } from "@/components/up-next";
import horusEye from "@/assets/horus-eye.png";

export function GlowBoard() {
  const [board, setBoard] = useState(initialBoard);
  const active = board.active;
  // One tab edits at a time (lib/presence.ts). Every change a person makes goes through edit(); in a view-only tab
  // it changes nothing and offers to take over. Loading, merging and switching tabs use setBoard directly.
  const [presence] = useState(createPresence);
  const [mirror] = useState(() => createMirror(presence));
  useEffect(() => { const leave = presence.start(), end = mirror.start(); return () => { end(); leave(); }; }, [presence, mirror]);
  const canEdit = useSyncExternalStore(presence.subscribe, presence.canEdit, presence.canEdit);
  const edit = useCallback((update: (state: BoardState) => BoardState) => {
    if (!presence.canEdit()) { presence.ask(); return false; }
    setBoard(update);
    presence.edited();
    return true;
  }, [presence]);
  // Pages are built when first opened and then kept, so a phone never holds every tab's boxes and pictures at once.
  // Home is on screen for a moment before the save arrives; that does not count as opening it.
  const loaded = useRef(false);
  const opened = useRef(new Set<string>());
  const pageKey = (parent: number, child: number | null) => {
    const tab = board.dashboards[parent], sub = child === null ? null : tab?.subTabs[child];
    return `${tab?.id ?? parent}/${child === null ? "" : sub?.id ?? child}`;
  };
  const showPage = (key: string, open: boolean) => { if (open && (loaded.current || key !== "home")) opened.current.add(key); return open || opened.current.has(key); };
  // Undo history: keeps the 3 most recent board states; rapid changes (typing, dragging) within 500ms count as one action.
  const history = useRef<ReturnType<typeof initialBoard>[]>([]);
  const lastBoard = useRef(board);
  const lastChange = useRef(0);
  const undoing = useRef(false);
  const folded = useRef(new WeakSet<BoardState>());
  const [canUndo, setCanUndo] = useState(false);
  useEffect(() => {
    if (lastBoard.current === board) return;
    if (folded.current.has(board)) { /* Another device's edits arriving is not something to undo here. */ }
    else if (undoing.current) undoing.current = false;
    else if (onlyTabDiffers(board, lastBoard.current)) { /* Opening a tab is not an edit; undo goes back to the tab that was edited. */ }
    else {
      const now = Date.now();
      if (now - lastChange.current > 500) history.current = [...history.current, lastBoard.current].slice(-3);
      lastChange.current = now;
    }
    lastBoard.current = board;
    setCanUndo(history.current.length > 0);
  }, [board]);
  // Loading saved data is not an undoable action: start fresh history so undo never returns to the blank start board.
  const restoreBoard = (restored: ReturnType<typeof initialBoard>) => {
    loaded.current = true;
    history.current = []; undoing.current = true; lastChange.current = 0; setCanUndo(false);
    setBoard(restored);
  };
  // Edits from another device also go into the undo steps, so undoing here never removes them.
  const mergeBoard = (update: (state: BoardState) => BoardState) => {
    history.current = history.current.map(update);
    setBoard(previous => { const next = update(previous); folded.current.add(next); return next; });
  };
  const undo = () => {
    if (!presence.canEdit()) return presence.ask();
    const previous = history.current.pop();
    if (!previous) return;
    undoing.current = true; lastChange.current = 0;
    setBoard(previous);
    presence.edited();
  };
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== "z") return;
      if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]")) return;
      event.preventDefault(); undoRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useNoAccidentalSelection();
  useVisibleScreen();
  // The see-through top bar floats over the page; its height is shared as --nav-h so content starts below it.
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".board-navigation");
    if (!nav) return;
    const set = () => document.documentElement.style.setProperty("--nav-h", `${nav.offsetHeight}px`);
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(nav);
    return () => ro.disconnect();
  }, []);
  // Scheduled unchecking. Overdue resets are already applied when a save loads (see the persistence hook);
  // here a timer fires at the exact next scheduled moment, and checks also run every 30 s (even in a
  // background tab) and whenever the page is shown, focused, restored or back online.
  const runResets = useCallback(() => setBoard(previous => applyResets(previous, new Date()) ?? previous), []);
  const nextReset = nextResetTime(board, new Date())?.getTime() ?? null;
  useEffect(() => {
    runResets();
    if (nextReset === null) return;
    // Long waits are re-checked daily; browsers may also pause timers while a phone sleeps.
    const timer = window.setTimeout(runResets, Math.min(Math.max(0, nextReset - Date.now()) + 250, 24 * 60 * 60 * 1000));
    return () => window.clearTimeout(timer);
  }, [nextReset, runResets]);
  useEffect(() => {
    const timer = window.setInterval(runResets, 30_000);
    const events = ["visibilitychange", "focus", "pageshow", "online"] as const;
    events.forEach(name => (name === "visibilitychange" ? document : window).addEventListener(name, runResets));
    return () => { window.clearInterval(timer); events.forEach(name => (name === "visibilitychange" ? document : window).removeEventListener(name, runResets)); };
  }, [runResets]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [nextOpen, setNextOpen] = useState(false);
  const closeNext = useCallback(() => setNextOpen(false), []);
  // One stable updater for every dashboard, so unchanged tabs can skip re-rendering.
  const updateDashboard = useCallback((index: number, child: number | null, update: (state: DashboardState) => DashboardState) => edit(previous => ({
    ...previous,
    dashboards: previous.dashboards.map((item, i) => i !== index ? item : child === null ? { ...item, ...update(item) } : { ...item, subTabs: item.subTabs.map((entry, j) => j === child ? update(entry) : entry) }),
  })), [edit]);
  const setActive = (active: number | null, activeSubtab: number | null = null) => setBoard(previous => ({ ...previous, active, activeSubtab }));
  const subtabPrompt = useSubtabPrompt(active !== null && !isArchive(board.dashboards[active] ?? {}));
  const [renditionPrompt, setRenditionPrompt] = useState<{ parent: number; child: number | null; at: { x: number; y: number } } | null>(null);
  const askRendition = useCallback((parent: number, child: number | null, at: { x: number; y: number }) => setRenditionPrompt({ parent, child, at }), []);
  const [hoveredParent, setHoveredParent] = useState<number | null>(null);
  const [pinnedParent, setPinnedParent] = useState<number | null>(null);
  const menuParent = pinnedParent ?? hoveredParent;
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(`[data-parent-tab="${pinnedParent}"]`)) return;
      setPinnedParent(null);
      setHoveredParent(null);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [pinnedParent]);
  const [parentSize, setParentSize] = useState({ width: 0, height: 24, left: 0, top: 0 });
  const revealSubtabs = (index: number, element: HTMLElement) => {
    const bounds = element.querySelector(':scope > [role="tab"]')?.getBoundingClientRect();
    if (bounds) setParentSize({ width: Math.max(0, window.innerWidth - bounds.left - 16), height: bounds.height, left: bounds.left, top: bounds.bottom });
    setHoveredParent(index);
  };
  const [deletePrompt, setDeletePrompt] = useState<{ parent: number; child: number; stage: 1 | 2 } | null>(null);
  const deleteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelDeleteHold = () => { if (deleteTimer.current) clearTimeout(deleteTimer.current); deleteTimer.current = null; };
  const tabDrag = useTabDrag((parent, child, target) => {
    if (!edit(previous => child === null ? reorderParent(previous, parent, target) : reorderSubtab(previous, parent, child, target))) return;
    setPinnedParent(child === null ? target : parent);
    setHoveredParent(null);
  }, () => { cancelDeleteHold(); cancelParentHold(); setHoveredParent(null); });
  // Holding a parent tab for 3 s asks to delete it (twice, like sub tabs); the last tab also offers to add one.
  const [parentPrompt, setParentPrompt] = useState<{ index: number; stage: 1 | 2 } | null>(null);
  const [hideMedia, setHideMedia] = useState(false);
  // Device-wide sound switch, remembered in this browser (e.g. keep a phone silent in public).
  const [allMuted, setAllMuted] = useState(false);
  useEffect(() => { try { setAllMuted(localStorage.getItem("glow-board:all-muted") === "1"); } catch { /* default: sound allowed */ } }, []);
  const toggleAllMuted = () => setAllMuted(value => { try { localStorage.setItem("glow-board:all-muted", value ? "0" : "1"); } catch { /* still applies for this visit */ } return !value; });
  const sound = useMemo(() => ({ allMuted }), [allMuted]);
  const parentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelParentHold = () => { if (parentTimer.current) clearTimeout(parentTimer.current); parentTimer.current = null; };
  useEffect(() => {
    if (!parentPrompt) return;
    const dismiss = (event: PointerEvent) => { if (event.target instanceof Element && event.target.closest("[data-parent-prompt]")) return; setParentPrompt(null); };
    const id = setTimeout(() => document.addEventListener("pointerdown", dismiss));
    return () => { clearTimeout(id); document.removeEventListener("pointerdown", dismiss); };
  }, [parentPrompt]);
  const titles = liveTabs(board.dashboards).map(dashboard => dashboard.title);
  // Derived views keep the same identity until their content really changes, so typing in one box doesn't
  // redraw Home (98 pictures) or every dashboard box on every tab.
  const domains = useStable(useMemo(() => domainProgress(board), [board])); // live, read-only overview for home
  const lines = useStable(useMemo(() => boardLines(board), [board])); // summary lines (A1) add up A1.x across the board
  // Scoreboard circles open the A1 … A6 subtabs; on those subtabs a back circle returns to the Scoreboard's tab.
  const places = useStable(useMemo(() => jumpPlaces(board, lines), [board, lines]), p => JSON.stringify([[...p.targets], [...p.homes]]));
  const openDomain = useCallback((index: number) => setBoard(previous => ({ ...previous, active: index, activeSubtab: null })), []);
  const openPlace = useCallback((place: TabPlace) => setBoard(previous => ({ ...previous, active: place.parent, activeSubtab: place.child })), []);
  const jump = useMemo(() => ({ targets: places.targets, open: openPlace }), [places, openPlace]);
  const oldTab = active !== null && board.activeSubtab !== null && isArchive(board.dashboards[active] ?? {}) ? board.dashboards[active]?.subTabs[board.activeSubtab]?.id : undefined;
  const activeCode = oldTab ?? (active !== null && board.activeSubtab !== null ? board.dashboards[active]?.subTabs[board.activeSubtab]?.title.trim().toUpperCase() : undefined);
  const backTo = activeCode ? places.homes.get(activeCode) : undefined;
  return <><CanEditContext.Provider value={canEdit}><MediaHiddenContext.Provider value={hideMedia}><SoundContext.Provider value={sound}><BoardLinesContext.Provider value={lines}><JumpContext.Provider value={jump}><div className="board-shell flex flex-col overflow-hidden bg-background text-foreground"
    onClickCapture={event => {
      // Ask before the file picker opens, not after a picture was chosen.
      if (canEdit || !(event.target instanceof Element) || !event.target.closest(".pinned-inserts, .home-moon")) return;
      event.preventDefault(); event.stopPropagation(); presence.ask();
    }}>
    <BorderClock />
    <nav aria-label="Dashboard tabs" className="board-navigation">
      <Button variant="outline" size="icon" aria-label="Home" title="Home" aria-pressed={active === null}
        className="glow-button home-button h-6 w-7 p-[3px] bg-background text-foreground hover:bg-background hover:text-foreground" onClick={() => setActive(null)}><Moon strokeWidth={active === null ? 2 : 1.5} /></Button>
      <div role="tablist" aria-label="Dashboards" className="board-tabs">
        {titles.map((title, index) => <div key={index} data-parent-tab={index} className="board-tab-parent" onPointerEnter={event => revealSubtabs(index, event.currentTarget)} onPointerLeave={() => setHoveredParent(null)}
          onFocus={event => revealSubtabs(index, event.currentTarget)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHoveredParent(null); }}>
          <Button variant="outline" role="tab" id={`board-tab-${index}`} data-no-subtab-prompt data-drag-parent={index}
           data-drag-target={tabDrag.target?.child === null && tabDrag.target.target === index ? true : undefined}
           data-lifted={tabDrag.lifted === index ? true : undefined}
           onPointerDown={event => { tabDrag.start(event, index); cancelParentHold(); parentTimer.current = setTimeout(() => { setParentPrompt({ index, stage: 1 }); setHoveredParent(null); }, 3000); }}
           onPointerUp={cancelParentHold} onPointerLeave={cancelParentHold} onPointerCancel={cancelParentHold}
          aria-label={`Dashboard ${index + 1}: ${title || "Title"}`} aria-selected={active === index}
           aria-controls={`board-panel-${index}`} className="glow-button board-tab h-auto min-h-6 w-auto px-1.5 py-0.5 text-[10px] whitespace-normal bg-background text-foreground hover:bg-background hover:text-foreground font-normal aria-selected:font-semibold" title={title || `Title ${index + 1}`}
          onClick={event => { setActive(index); setPinnedParent(index); if (event.currentTarget.parentElement) revealSubtabs(index, event.currentTarget.parentElement); }} onKeyDown={event => {
            const next = event.key === "ArrowRight" ? (index + 1) % titles.length : event.key === "ArrowLeft" ? (index + titles.length - 1) % titles.length : event.key === "Home" ? 0 : event.key === "End" ? titles.length - 1 : null;
            if (next === null) return;
            event.preventDefault(); setActive(next);
            document.getElementById(`board-tab-${next}`)?.focus();
           }}> <span>{title || "Title"}</span></Button>
          {menuParent === index && ((board.dashboards[index]?.subTabs.length ?? 0) > 0 || (pinnedParent === index && active === index)) && <div data-no-subtab-prompt className="board-subtabs" role="group" aria-label={`${title || "Title"} subtabs`}
            style={{ maxWidth: parentSize.width, left: parentSize.left, top: parentSize.top, "--parent-tab-height": `${parentSize.height}px` } as CSSProperties}>
            {board.dashboards[index]?.subTabs.map((subtab, child) => <Button key={child} variant="outline" role="tab" id={`board-subtab-${index}-${child}`}
              aria-label={`Subtab ${child + 1}: ${title || "Title"} - ${subtab.title || "Title"}`} aria-selected={active === index && board.activeSubtab === child}
              aria-controls={`board-subpanel-${index}-${child}`} className="glow-button board-tab h-auto min-h-6 px-1.5 py-0.5 text-[10px] bg-background text-foreground hover:bg-background hover:text-foreground font-normal aria-selected:font-semibold"
              data-drag-child={child} data-drag-owner={index}
              data-drag-target={tabDrag.target?.child !== null && tabDrag.target?.parent === index && tabDrag.target.target === child ? true : undefined}
              title={subtab.title || "Title"} onPointerDown={event => { tabDrag.start(event, index, child); setPinnedParent(index); cancelDeleteHold(); deleteTimer.current = setTimeout(() => { setDeletePrompt({ parent: index, child, stage: 1 }); setHoveredParent(null); }, 3000); }}
              onPointerUp={cancelDeleteHold} onPointerLeave={cancelDeleteHold} onPointerCancel={cancelDeleteHold}
              onClick={() => { setActive(index, child); setHoveredParent(null); }}><span className="min-w-0 truncate">{subtab.title || "Title"}</span></Button>)}
            {active === index && (board.dashboards[index]?.subTabs.length ?? MAX_SUBTABS) < MAX_SUBTABS && <Button variant="outline" aria-label="Add sub tab" title={`Add sub tab (up to ${MAX_SUBTABS})`}
              className="glow-button board-tab board-add h-auto min-h-6 px-1.5 py-0.5 text-[10px] font-normal" onClick={() => edit(addSubtab)}><Plus strokeWidth={1.5} /> sub tab</Button>}
          </div>}
        </div>)}
        {titles.length < MAX_PARENTS && <Button variant="outline" aria-label="Add tab" title="Add tab" data-no-subtab-prompt
          className="glow-button board-tab board-add h-6 w-6 p-[3px] bg-background text-foreground" onClick={() => edit(addParent)}><Plus strokeWidth={1.5} /></Button>}
      </div>
      <Button variant="outline" aria-label="Up next" title="Up next: the open tasks of every tab" aria-expanded={nextOpen} data-up-next data-no-subtab-prompt
        className="glow-button ml-auto h-6 w-7 shrink-0 p-[3px] bg-background text-foreground hover:bg-background hover:text-foreground" onClick={() => { setHelpOpen(false); setNextOpen(v => !v); }}><ListChecks strokeWidth={1.5} /></Button>
      <Button variant="outline" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo}
        className="glow-button h-6 w-7 shrink-0 p-[3px] bg-background text-foreground hover:bg-background hover:text-foreground" onClick={undo}><Undo2 strokeWidth={1.5} /></Button>
      <Button variant="outline" aria-label={hideMedia ? "Show pictures and videos" : "Hide pictures and videos"} aria-pressed={hideMedia} title={hideMedia ? "Show media" : "Hide media"}
        className="glow-button -mr-1 h-6 w-8 shrink-0 p-0.5 [&_svg]:size-auto bg-background text-foreground hover:bg-background hover:text-foreground" onClick={() => setHideMedia(v => !v)}>
        <HorusEye closed={hideMedia} /></Button>
      <Button variant="outline" aria-label={allMuted ? "Allow video sound" : "Turn off all video sound"} aria-pressed={allMuted} title={allMuted ? "All sound is off: click to allow sound" : "Sound allowed: click to silence videos and the timer"}
        className="glow-button h-6 w-7 shrink-0 p-[3px] bg-background text-foreground hover:bg-background hover:text-foreground" onClick={toggleAllMuted}>
        {allMuted ? <VolumeX strokeWidth={1.5} /> : <Volume2 strokeWidth={1.5} />}</Button>
      <HereNow presence={presence} onFollow={mirror.follow} />
      <BoardSaveMenu presence={presence} snapshot={board} onRestore={restoreBoard} onMerge={mergeBoard} />
      <Button variant="outline" aria-label="How to use" title="How to use" aria-expanded={helpOpen} data-no-subtab-prompt
        className="glow-button h-8 w-8 shrink-0 p-0 [&_svg]:size-8 bg-background text-foreground hover:bg-background hover:text-foreground" onClick={() => { setNextOpen(false); setHelpOpen(v => !v); }}><CircleHelp strokeWidth={1.25} /></Button>
    </nav>
    <TakeoverPrompt presence={presence} />
    {nextOpen && <UpNext board={board} edit={edit} onClose={closeNext} onOpen={(parent, child) => { setActive(parent, child); setNextOpen(false); }} />}
    {helpOpen && <HelpPanel onClose={() => setHelpOpen(false)} />}
    {subtabPrompt.open && <div ref={subtabPrompt.prompt} role="dialog" aria-modal="false" aria-labelledby="add-subtab-title" className="subtab-prompt glow-box">
      <p id="add-subtab-title">add sub tab?</p>
      <div className="flex justify-center gap-3">
        <Button variant="outline" className="glow-button h-7 px-3 text-xs" disabled={(active === null ? MAX_SUBTABS : board.dashboards[active]?.subTabs.length ?? MAX_SUBTABS) >= MAX_SUBTABS}
          onClick={() => { edit(addSubtab); subtabPrompt.close(); }}>Yes</Button>
        <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={subtabPrompt.close}>No</Button>
      </div>
      {(active === null ? 0 : board.dashboards[active]?.subTabs.length ?? 0) >= MAX_SUBTABS && <p className="text-[10px]">{MAX_SUBTABS} / {MAX_SUBTABS} subtabs</p>}
    </div>}
    {parentPrompt && <div data-no-subtab-prompt data-parent-prompt role="dialog" aria-modal="false" aria-labelledby="parent-prompt-title" className="subtab-prompt glow-box">
      <p id="parent-prompt-title">{parentPrompt.stage === 1 ? `delete ${titles[parentPrompt.index] || "Title"} tab?` : "are you sure?"}</p>
      {parentPrompt.stage === 2 && (board.dashboards[parentPrompt.index]?.subTabs.length ?? 0) > 0 && <p className="text-[10px]">its sub tabs go too</p>}
      <div className="flex justify-center gap-3">
        <Button variant="outline" className="glow-button h-7 px-3 text-xs" disabled={titles.length <= 1} onClick={() => {
          if (parentPrompt.stage === 1) return setParentPrompt({ ...parentPrompt, stage: 2 });
          edit(previous => removeParent(previous, parentPrompt.index)); setPinnedParent(null); setParentPrompt(null);
        }}>Yes</Button>
        <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={() => setParentPrompt(null)}>No</Button>
      </div>
      {titles.length <= 1 && <p className="text-[10px]">the last tab stays</p>}
      {parentPrompt.stage === 1 && parentPrompt.index === titles.length - 1 && titles.length < MAX_PARENTS &&
        <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={() => { edit(addParent); setParentPrompt(null); }}>add a tab instead</Button>}
    </div>}
    {renditionPrompt && (() => {
      const { parent, child, at } = renditionPrompt, tab = board.dashboards[parent], page = child === null ? tab : tab?.subTabs[child];
      return page && <div data-no-subtab-prompt role="dialog" aria-modal="false" aria-labelledby="rendition-title" className="subtab-prompt glow-box">
        <p id="rendition-title">save as completed rendition {nextNumber(page)}?</p>
        <p className="text-[10px]">everything here is kept and opens from its box; this tab starts over blank, with only its name{child === null && (tab?.subTabs.length ?? 0) > 0 ? ". Its sub tabs stay as they are" : ""}</p>
        <div className="flex justify-center gap-3">
          <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={() => { edit(previous => completeRendition(previous, parent, child, at)); setRenditionPrompt(null); }}>Yes</Button>
          <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={() => setRenditionPrompt(null)}>No</Button>
        </div>
      </div>;
    })()}
    {deletePrompt && <div data-no-subtab-prompt role="dialog" aria-modal="false" aria-labelledby="delete-subtab-title" className="subtab-prompt glow-box">
      <p id="delete-subtab-title">{deletePrompt.stage === 1 ? "delete sub tab?" : "are you sure?"}</p>
      <div className="flex justify-center gap-3">
        <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={() => {
          if (deletePrompt.stage === 1) return setDeletePrompt({ ...deletePrompt, stage: 2 });
          edit(previous => removeSubtab(previous, deletePrompt.parent, deletePrompt.child)); setDeletePrompt(null);
        }}>Yes</Button>
        <Button variant="outline" className="glow-button h-7 px-3 text-xs" onClick={() => setDeletePrompt(null)}>No</Button>
      </div>
    </div>}
    <main aria-label="Home" hidden={active !== null} className={active === null ? "relative isolate flex flex-1 items-center justify-center overflow-hidden p-6" : "hidden"}>
      {showPage("home", active === null) && <HomeSection photos={board.homePhotos} view={board.homeView} domains={domains} edit={edit} onOpen={openDomain} />}
    </main>
    {board.dashboards.map((parent, index) => <div key={index} className={active === index ? "flex min-h-0 flex-1 flex-col" : "hidden"} hidden={active !== index}>
      <div role="tabpanel" id={`board-panel-${index}`} aria-labelledby={`board-tab-${index}`} hidden={board.activeSubtab !== null}
        className={board.activeSubtab === null ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        {showPage(pageKey(index, null), active === index && board.activeSubtab === null) && <Dashboard state={parent} index={index} child={null} onUpdate={updateDashboard} onRendition={askRendition} />}
      </div>
      {parent.subTabs.map((subtab, child) => <div key={child} role="tabpanel" id={`board-subpanel-${index}-${child}`} aria-label={`${parent.title || "Title"} - ${subtab.title || "Title"}`}
        hidden={board.activeSubtab !== child} className={board.activeSubtab === child ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        {showPage(pageKey(index, child), active === index && board.activeSubtab === child) && <Dashboard state={subtab} parentTitle={isArchive(parent) ? `Rendition ${renditionNumber(subtab.id)}` : parent.title || "Title"} index={index} child={child} onUpdate={updateDashboard} {...(isArchive(parent) ? {} : { onRendition: askRendition })} />}
      </div>)}
    </div>)}
    {backTo && <button type="button" className="jump-back" aria-label={`Back to ${board.dashboards[backTo.parent]?.title || "the summary"}`} title={oldTab ? "Back to the current version" : "Back to the scoreboard"} onClick={() => openPlace(backTo)}>
      <svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor"><circle cx="20" cy="20" r="17" strokeWidth="1.5" /><path d="M23 13l-7 7 7 7" strokeWidth="2" /></svg>
    </button>}
    <BoardTimer />
    <HudRings />
    <GlitchMark />
  </div></JumpContext.Provider></BoardLinesContext.Provider></SoundContext.Provider></MediaHiddenContext.Provider></CanEditContext.Provider>
  <MirrorView mirror={mirror} presence={presence} board={board} /></>;
}

/** Returns the previous value while `key(value)` is unchanged, so memoized children and context readers can skip work. */
function useStable<T>(value: T, key: (value: T) => string = v => JSON.stringify(v)): T {
  const kept = useRef<{ key: string; value: T } | null>(null);
  const k = key(value);
  if (!kept.current || kept.current.key !== k) kept.current = { key: k, value };
  return kept.current.value;
}

type BoardEdit = (update: (state: BoardState) => BoardState) => boolean;
/** Home's pictures and domain rings: redrawn only when Home's own data changes, not on every edit elsewhere. */
const HomeSection = memo(function HomeSection({ photos, view, domains, edit, onOpen }: {
  photos: ReturnType<typeof initialBoard>["homePhotos"]; view: ReturnType<typeof initialBoard>["homeView"];
  domains: ReturnType<typeof domainProgress>; edit: BoardEdit; onOpen: (index: number) => void;
}) {
  const homePhotos = useBackgroundPhotos({ photos, onChange: homePhotos => edit(previous => ({ ...previous, homePhotos })), centered: true });
  // In a view-only tab, looking around Home stays on this screen.
  const canEdit = useContext(CanEditContext);
  const [looking, setLooking] = useState<typeof view | null>(null);
  return <>
    <HomePhotoScene editor={homePhotos} view={looking ?? view} onViewChange={homeView => { if (!canEdit) return setLooking(homeView); setLooking(null); edit(previous => ({ ...previous, homeView })); }} />
    {!homePhotos.selected && <DomainRings domains={domains} onOpen={onOpen} />}
  </>;
});

type Item = MetricState & { text: string };

/** Parent tabs whose ring pictures turn on their own, ring by ring. */
const SPINNING_TABS = new Set(["rig", "money"]);

type DashboardProps = { state: DashboardState | undefined; index: number; child: number | null; onUpdate: (index: number, child: number | null, update: (state: DashboardState) => DashboardState) => boolean; parentTitle?: string; onRendition?: (index: number, child: number | null, at: { x: number; y: number }) => void };
const Dashboard = memo(function Dashboard({ state, index, child, onUpdate, parentTitle, onRendition }: DashboardProps) {
  const onChange = useCallback((update: (state: DashboardState) => DashboardState) => onUpdate(index, child, update), [onUpdate, index, child]);
  const current = state ?? EMPTY_DASHBOARD;
  const zoom = current?.view?.zoom ?? 1;
  const view = current?.view ?? { zoom: 1, x: 0, y: 0 };
  const shown = useRef(view); // what is on screen: a tab with a spinning circle opens centred on it, unsaved
  // Board position at roughly the middle of what's on screen, so inserted things appear in view.
  const inView = () => typeof window === "undefined" ? { x: 300, y: 260 } : { x: (window.innerWidth * 0.45 - shown.current.x) / shown.current.zoom, y: (window.innerHeight * 0.3 - shown.current.y) / shown.current.zoom };
  const photos = useBackgroundPhotos({ photos: current?.photos ?? [], onChange: photos => onChange(previous => ({ ...previous, photos })), place: inView });
  const biggest = useBiggestCircle(photos.photos, child === null && SPINNING_TABS.has(current.title.trim().toLowerCase()));
  const anchorPhoto = biggest && photos.photos.find(photo => photo.id === biggest.id);
  const anchor = biggest && anchorPhoto ? circleCenter(anchorPhoto, biggest.circle) : null;
  const { title, items } = current;
  const onTitleChange = (title: string) => onChange(previous => ({ ...previous, title }));
  const setItems = (update: (items: Item[]) => Item[]) => onChange(previous => ({ ...previous, items: update(previous.items) }));
  const update = (i: number, p: Partial<Item>) =>
    setItems((s) => s.map((it, j) => (j === i ? { ...it, ...p } : it)));

  return (
    <DashboardView view={view} anchor={anchor} onShow={view => { shown.current = view; }} onChange={view => onChange(previous => ({ ...previous, view }))} overlay={<>
      <section className="pinned-progress glow-box space-y-1.5 p-2" aria-label="Main progress">
        {items.map((it, i) => (
          <MetricEditor key={i} metric={it} label={`Progress ${i + 1}`} onChange={change => update(i, change)} />
        ))}
      </section>
      <div className="pinned-inserts" aria-label="Insert">
        <PhotoOptions editor={photos} />
        <InsertVideo editor={photos} />
        <InsertGraph onInsert={() => onChange(previous => ({ ...previous, graphs: [...previous.graphs, newBarGraph(inView())] }))} />
        <InsertProgress onInsert={() => onChange(previous => ({ ...previous, bars: [...(previous.bars ?? []), newProgressBox(inView())] }))} />
        <InsertNote onInsert={() => onChange(previous => ({ ...previous, notes: [...(previous.notes ?? []), newNoteBox(inView())] }))} />
        <InsertLedger onInsert={() => onChange(previous => ({ ...previous, ledgers: [...(previous.ledgers ?? []), newLedgerBox(inView(), undefined, undefined, typeof window === "undefined" ? Infinity : (window.innerWidth - 32) / view.zoom)] }))} />
        <InsertCalendar days={4} onInsert={() => onChange(previous => ({ ...previous, ledgers: [...(previous.ledgers ?? []), newCalendarBox(inView(), typeof window === "undefined" ? Infinity : (window.innerWidth - 32) / view.zoom)] }))} />
        <InsertCalendar days={8} onInsert={() => onChange(previous => ({ ...previous, ledgers: [...(previous.ledgers ?? []), newLongCalendarBox(previous.ledgers ?? [], inView(), typeof window === "undefined" ? Infinity : (window.innerWidth - 32) / view.zoom)] }))} />
        {onRendition && <Button variant="outline" aria-label="Complete rendition" title="Save this tab as a completed rendition and start over empty" data-no-subtab-prompt onClick={() => onRendition(index, child, inView())}
          className="glow-button graph-insert aspect-square h-auto w-[68.2667px] max-w-[10.1333vw] self-end p-1 [&_svg]:size-7"><Layers aria-hidden="true" strokeWidth={1.25} /></Button>}
      </div>
    </>}>
    <main className="board-fixed relative isolate flex min-h-[820px] w-[1100px] shrink-0 flex-col gap-6 bg-background p-6 text-foreground">
      <BackgroundPhotos editor={photos} scale={zoom} biggest={biggest} />
      <header className="pointer-events-none relative z-10 flex flex-nowrap items-start justify-between gap-2">
        <div className="pointer-events-auto flex min-w-0 flex-nowrap items-center gap-2">
          {parentTitle !== undefined && <>
            <span className="shrink-0 whitespace-nowrap text-sm font-semibold uppercase" title={parentTitle}>{parentTitle}</span>
            <span className="shrink-0 text-sm font-semibold">-</span>
          </>}
          <span className="inline-grid min-w-0 overflow-hidden">
            <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre border-b border-foreground/40 bg-transparent px-1 py-1 text-sm font-semibold uppercase tracking-widest">{title || "T"}</span>
            <input
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder="Title"
              size={1}
              className="col-start-1 row-start-1 w-0 min-w-full border-b border-foreground/40 bg-transparent px-1 py-1 text-sm font-semibold uppercase tracking-widest outline-none focus:border-foreground"
            />
          </span>
        </div>
      </header>

      <div className="pointer-events-none flex-1 min-h-12" />
      {current.graphs.length > 0 && <BarGraphs scale={zoom} graphs={current.graphs} onChange={graphs => onChange(previous => ({ ...previous, graphs }))} />}
      <FloatingBoxes bars={current.bars ?? []} notes={current.notes ?? []} ledgers={current.ledgers ?? []} scale={zoom}
        onBars={u => onChange(previous => ({ ...previous, bars: u(previous.bars ?? []) }))} onNotes={u => onChange(previous => ({ ...previous, notes: u(previous.notes ?? []) }))}
        onLedgers={u => onChange(previous => ({ ...previous, ledgers: u(previous.ledgers ?? []) }))} />
    </main>
    </DashboardView>
  );
});
const EMPTY_DASHBOARD = newDashboard();


/** Eye of Horus icon traced from the user's reference; drawn in the current text color, with a slash when hidden. */
function HorusEye({ closed }: { closed: boolean }) {
  const mask = `url(${horusEye}) center / contain no-repeat`;
  return <span aria-hidden="true" className="relative block h-[15px] w-5">
    <span className="absolute inset-0 bg-current" style={{ mask, WebkitMask: mask }} />
    {closed && <svg viewBox="0 0 20 15" className="absolute inset-0 h-full w-full" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round"><path d="M1 14L19 1" /></svg>}
  </span>;
}

const EDITABLE = "input, textarea, [contenteditable='true']";
/**
 * Keeps the app sized and placed to the part of the screen you can actually see. When a phone keyboard
 * opens, iPhones shrink and shift the visible area instead of the page; following it keeps the top bar
 * and zoom buttons on screen while typing.
 */
function useVisibleScreen() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // While someone pinch-zooms, leave the layout alone.
        if (view.scale > 1.01) return;
        root.style.setProperty("--vv-height", `${view.height}px`);
        root.style.setProperty("--vv-top", `${view.offsetTop}px`);
        // iOS may still scroll the page behind the fixed app; put it back.
        if (window.scrollY !== 0 && view.scale === 1) window.scrollTo(0, 0);
      });
    };
    sync();
    view.addEventListener("resize", sync);
    view.addEventListener("scroll", sync);
    return () => { cancelAnimationFrame(frame); view.removeEventListener("resize", sync); view.removeEventListener("scroll", sync); };
  }, []);
}
/** While a press-and-drag that started outside a text field is in progress, nothing on the page can get text-selected. */
function useNoAccidentalSelection() {
  useEffect(() => {
    const root = document.documentElement;
    const down = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(EDITABLE)) return;
      root.classList.add("is-dragging");
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0 && !(document.activeElement?.matches(EDITABLE))) selection.removeAllRanges();
    };
    const up = () => root.classList.remove("is-dragging");
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("blur", up);
    return () => { document.removeEventListener("pointerdown", down, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true); window.removeEventListener("blur", up); };
  }, []);
}

const HELP: [string, string][] = [
  ["Tabs", "Click a tab to open it, then type its name at the top. Drag tabs sideways to reorder them (on a phone: press and hold a tab until it lifts, then drag; swipe the row to see more tabs). + adds a tab. Hold a tab for 3 seconds to delete it (it asks twice; its sub tabs go too)."],
  ["Sub tabs", "Click an open tab to see its sub tabs and + sub tab. Drag them up or down to reorder; hold one for 3 seconds to delete it."],
  ["Add things", "The square buttons on the right of a dashboard add pictures, videos, a bar graph, a progress bar or a note."],
  ["Move & resize", "Drag boxes (by their edge or title) and pictures to move them. Drag a box corner to resize the box. Hover the inner area and drag its small corner tick to make the title and text inside bigger or smaller (double-click the tick to reset). Click a title to edit it. Drag the empty background to pan and scroll to zoom (home has + and − buttons). Zooming in on a section, such as the calendars or one column of boxes, dims the others."],
  ["Pictures", "Click a picture for rotate, flip and cut options. On the Rig and Money tabs, the rings in every picture turn on their own, each ring at its own speed and direction. Those tabs open with their biggest circle in the center, and the zoom buttons zoom around it. ◫ splits a picture into one small picture per circle (the picture stays behind). Tap it 3 times quickly to delete it. Hold a video to fold it into a title."],
  ["Links", "Type a web address (https://… or www.…) in a note or its title and a small link button appears under the note. Tap it to open the page in a new tab."],
  ["Dashboard boxes", "The last insert button adds a dashboard box: a title plus lines with their own code (A1.1) and amount ($150/m) fields. Tap the dot on a line to highlight it, + line adds one, × removes one; amounts are totalled at the bottom."],
  ["Titles", "Hover a note or dashboard box and press the small lines button on its top-left corner to center its title (press again to align left)."],
  ["Checklists", "In a note or a calendar day, tap a line 3 times to turn it into a checkbox. Enter adds the next one; Enter twice stops."],
  ["Up next", "The checklist button in the top bar lists today's plans and the next open tasks of every tab. Tick one there and it is ticked in its note too; → goes to it."],
  ["On a phone", "Tap a note or a calendar day to write in it full size; Done closes it. Tapping a checkbox still just ticks it."],
  ["Updates", "When a newer version of the site is ready, an Update button appears in the top bar. Pages left in the background update on their own."],
  ["Progress", "Hold a progress bar for 4 seconds to switch between a bar and checkboxes."],
  ["Auto-uncheck", "Hover or tap a note or checkbox box and press the round ↻ on its top-right corner. Choose every day, every 7 days (pick the weekday) or every 30 days (pick the start date), and a time. A filled ↻ means a schedule is on."],
  ["Graphs", "Double tap the bottom axis to add a bar, triple tap to remove one. Double tap the side axis for fractions."],
  ["Saving", "Everything saves automatically. The save button shows the slot in use; click it to keep copies in other slots."],
  ["One tab edits", "Only one open tab can edit at a time; its browser tab says ● EDITING and has a white icon. Other tabs are view only and follow along. Try to change something in one and it asks to take over: the old tab saves its last edits first. The count in the top bar lists every open tab."],
  ["Clock", "The time on the top border is your local time, set by the US Navy's master clock."],
  ["Timer", "The ring in the bottom left corner is a timer. Pick minutes or type a time (25, or 1:30), then Start. When it is up it chimes and flashes until you click it; the speaker in the top bar silences the chime. It keeps counting if you switch tabs or reload."],
  ["Videos", "Video upload is not available right now. Videos start silent and only play while on screen and big enough. The speaker in the top bar silences every video on this device."],
  ["Renditions", "The stacked-sheets button saves the open tab as a completed rendition and starts it over blank: only its name stays. Click a rendition's box to open the old tab, still editable; the round arrow goes back."],
  ["Undo", "The arrow button or Ctrl+Z undoes your last 3 changes. The eye hides pictures and videos."],
];

function HelpPanel({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return <div data-no-subtab-prompt role="dialog" aria-labelledby="help-title" className="help-panel glow-box">
    <div className="flex items-center justify-between gap-2">
      <h2 id="help-title" className="text-sm font-semibold uppercase tracking-widest">How to use</h2>
      <Button variant="outline" className="glow-button h-6 px-2 text-[11px]" onClick={onClose}>Close</Button>
    </div>
    <dl>{HELP.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>
  </div>;
}
