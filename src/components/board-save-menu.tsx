import { useEffect, useRef, useState } from "react";
import { useHydrated } from "@tanstack/react-router";
import { Save, Check, LoaderCircle, TriangleAlert, Cloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listSaves, readSave, saveLocation, SlotTakenError, uploadFolderToCloud, type SaveLocation } from "@/lib/local-saves";
import { useBoardPersistence } from "@/hooks/use-board-persistence";
import type { PresenceStore } from "@/lib/presence";
import { useSiteUpdate } from "@/lib/site-update";
import { openOnStart, type BoardState, type SaveSlot } from "@/lib/board-state";

const SLOTS = Array.from({ length: 10 }, (_, i) => i + 1);

export function BoardSaveMenu({ snapshot, onRestore, onMerge, presence }: { snapshot: BoardState; presence?: PresenceStore; onRestore: (state: BoardState) => void; onMerge?: (update: (state: BoardState) => BoardState) => void }) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState<SaveSlot[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [where, setWhere] = useState<SaveLocation | null>(null);
  const [confirm, setConfirm] = useState<{ slot: number; action: "overwrite" | "load" } | null>(null);
  const persistence = useBoardPersistence(snapshot, onRestore, onMerge, { viewing: () => presence?.canEdit() === false, onLive: message => presence?.publish(message) });
  // Handing editing to another tab saves here first; taking it loads that save first.
  const link = useRef(persistence);
  link.current = persistence;
  const newer = useSiteUpdate(() => link.current.clean());
  useEffect(() => presence?.attach({ clean: () => link.current.clean(), saveNow: () => link.current.saveNow(), pullLatest: () => link.current.pullLatest(),
    follow: message => link.current.follow(message), adopt: () => link.current.adopt(), letGo: () => link.current.letGo() }), [presence]);
  /** Copying over a slot changes shared saves: only the editing tab does that. */
  const mayEdit = () => { if (presence?.canEdit() !== false) return true; close(); presence.ask(); return false; };
  useEffect(() => { void saveLocation().then(setWhere, () => {}); }, []);
  // Board content stays hidden until the saved board (or this device's copy of it) is on screen,
  // so the blank starting board never flashes up first (styles.css: html:not([data-board-ready])).
  useEffect(() => { document.documentElement.toggleAttribute("data-board-ready", persistence.ready); }, [persistence.ready]);
  const root = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const close = () => { setOpen(false); setConfirm(null); setMessage(""); };
  useEffect(() => {
    const dismiss = (event: PointerEvent) => { if (root.current && !root.current.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("pointerdown", dismiss); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, []);
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage("");
    try { await action(); } catch (error) { setOpen(true); setMessage(error instanceof Error ? error.message : "Could not access saves."); }
    finally { lock.current = false; setBusy(false); }
  };
  const toggle = () => {
    if (open) return close();
    setOpen(true);
    void run(async () => { const [list, kind] = await Promise.all([listSaves(), saveLocation()]); setSlots(list); setWhere(kind); });
  };
  const update = () => void run(async () => { if (!persistence.clean()) await persistence.saveNow(); window.location.reload(); });
  const save = (slot: number, overwrite: boolean) => mayEdit() && void run(async () => {
    await persistence.flush();
    try {
      const saved = await persistence.write({ slot, snapshot, overwrite });
      setSlots(previous => [...previous.filter(item => item.slot !== slot), saved].sort((a, b) => a.slot - b.slot));
      persistence.selectSlot(slot, snapshot, saved.version, saved.saved_at); setConfirm(null); setMessage(`Saved to slot ${slot}. Changes now autosave there.`);
    } catch (error) {
      if (error instanceof SlotTakenError) setConfirm({ slot, action: "overwrite" });
      else throw error;
    }
  });
  const load = (slot: number) => void run(async () => {
    // Store what's on screen first, so switching slots never loses the latest edits.
    await persistence.saveNow();
    await persistence.flush();
    const restored = await readSave(slot);
    if (!restored) throw new Error(`Slot ${slot} is empty.`);
    const board = openOnStart(restored.board);
    persistence.selectSlot(slot, board, restored.version, restored.saved_at); onRestore(board); close();
  });
  // First-time cloud setup on this computer: copy the saves folder into the empty cloud, then open the slot in use.
  const upload = () => mayEdit() && void run(async () => {
    const count = await uploadFolderToCloud();
    setSlots(await listSaves());
    const target = persistence.slot ?? 1;
    const restored = await readSave(target);
    if (restored) { persistence.selectSlot(target, restored.board, restored.version, restored.saved_at); onRestore(restored.board); }
    setMessage(`Uploaded ${count} save${count === 1 ? "" : "s"} to the cloud.`);
  });
  const { status, slot: activeSlot } = persistence;
  const label = status === "loading" ? "Opening…" : status === "saving" ? "Saving…" : status === "error" ? "Not saved" : status === "conflict" ? "Changed elsewhere" : activeSlot ? `Saved · slot ${activeSlot}` : "Saved";

  return <div ref={root} className="board-save flex gap-2" data-ready={hydrated}>
    {newer && <Button variant="outline" className="glow-button h-6 px-1.5 text-[11px] font-semibold" disabled={busy} title="A newer version of the site is ready. Your edits are saved first." onClick={update}>Update</Button>}
    <Button variant="outline" className="glow-button save-button h-6 gap-1 px-1.5 text-[11px] font-normal" aria-label={`Save slots (${label})`} aria-expanded={open} aria-controls="save-slots"
      title="Your board saves automatically. Click to see save slots." onClick={toggle} data-status={status}>
      {busy || status === "saving" || status === "loading" ? <LoaderCircle className="animate-spin" /> : status === "error" || status === "conflict" ? <TriangleAlert /> : where === "cloud" ? <Cloud /> : <Save />}
      <span className="save-label">{label}</span>
    </Button>
    {!open && status === "conflict" && <div role="alertdialog" aria-label="Changed on another device" className="save-status glow-box flex max-w-[260px] flex-col gap-1.5">
      <span>This board was changed on another device. Which version do you want?</span>
      <div className="flex gap-1.5">
        <Button variant="outline" className="glow-button h-6 px-1.5 text-[10px]" disabled={busy} onClick={() => void run(() => persistence.resolveConflict("theirs"))}>Load the latest</Button>
        <Button variant="outline" className="glow-button h-6 px-1.5 text-[10px]" disabled={busy} onClick={() => void run(() => persistence.resolveConflict("mine"))}>Keep mine</Button>
      </div>
    </div>}
    {!open && status !== "conflict" && persistence.error && <div role="status" className="save-status glow-box flex max-w-[260px] flex-col gap-1.5">
      <span>{persistence.error}</span>
      {/Reload this page/.test(persistence.error) && <Button variant="outline" className="glow-button h-7 px-2 text-[11px]" onClick={() => window.location.reload()}>Reload now</Button>}
    </div>}
    {open && <section id="save-slots" aria-label="Save slots" className="save-menu glow-box">
      <p className="save-help">
        Every change autosaves to {activeSlot ? <b>slot {activeSlot}</b> : "the slot you pick"}.
        {where === "cloud" ? " Saves are in the cloud, shared by all your devices." : where === "folder" ? " Saves are files in the project's saves folder on this computer." : where === "browser" ? " Saves are kept in this browser on this device." : ""}
      </p>
      {where === "cloud" && !busy && slots.length === 0 && <div className="save-confirm">
        <span>The cloud is empty. Copy the saves from this computer's saves folder into it?</span>
        <Button variant="outline" className="glow-button h-6 px-1.5 text-[10px]" onClick={upload}>Upload saves</Button>
      </div>}
      {SLOTS.map(slot => {
        const saved = slots.find(item => item.slot === slot);
        const current = slot === activeSlot;
        return <div key={slot} className="save-slot" data-current={current || undefined}>
          <div className="min-w-0"><span>Slot {slot}{current ? " · in use" : ""}</span><span className="save-time">{saved ? `Saved ${new Date(saved.saved_at).toLocaleString()}` : "Empty"}</span></div>
          {saved && !current && <Button variant="outline" className="glow-button h-6 px-1.5 text-[10px]" disabled={busy} aria-label={`Open slot ${slot}`} onClick={() => setConfirm({ slot, action: "load" })}>Open</Button>}
          {!current && <Button variant="outline" className="glow-button h-6 px-1.5 text-[10px]" disabled={busy} aria-label={`Save to slot ${slot}`} onClick={() => saved ? setConfirm({ slot, action: "overwrite" }) : save(slot, false)}>Save here</Button>}
        </div>;
      })}
      {confirm && <div className="save-confirm" role="alertdialog" aria-label="Confirm">
        <span>{confirm.action === "load" ? `Open slot ${confirm.slot}? What's on screen stays saved in slot ${activeSlot ?? "-"}.` : `Replace what's saved in slot ${confirm.slot}?`}</span>
        <Button variant="outline" className="glow-button h-6 gap-1 px-1.5 text-[10px]" disabled={busy} onClick={() => confirm.action === "overwrite" ? save(confirm.slot, true) : load(confirm.slot)}><Check />Yes</Button>
        <Button variant="outline" className="glow-button h-6 px-1.5 text-[10px]" onClick={() => setConfirm(null)}>Cancel</Button>
      </div>}
      {message && <p role="status" className="save-message">{message}</p>}
    </section>}
  </div>;
}
