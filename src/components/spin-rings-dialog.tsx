import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import type { SpinBand } from "@/lib/find-circle";

/** Speed choices for one ring, as seconds per turn (0 = still): Still, then levels 1 (slowest) to 6 (fastest). */
const SPEEDS: [number, string][] = [[0, "Still"], [120, "1 (slowest)"], [90, "2"], [60, "3"], [40, "4"], [20, "5"], [8, "6 (fastest)"]];
const nearest = (seconds: number) => SPEEDS.reduce((best, s) => Math.abs(s[0] - Math.abs(seconds)) < Math.abs(best[0] - Math.abs(seconds)) ? s : best)[0];

/**
 * Panel listing the rings found inside a picture's circle, inner to outer. Each ring can stay still or
 * spin at speed 1 (slowest) to 6 (fastest), either way round.
 */
export function SpinRingsDialog({ bands, onSave, onClose }: { bands: SpinBand[]; onSave: (bands: SpinBand[]) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(bands);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  const set = (i: number, seconds: number) => setDraft(list => list.map((b, j) => j === i ? { ...b, seconds } : b));
  return createPortal(<div className="reset-backdrop" data-no-subtab-prompt onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="rings-title" className="reset-dialog glow-box">
      <h2 id="rings-title">Spinning rings</h2>
      <p className="reset-sub">Ring 1 is the middle, the last ring is the outside.</p>
      <div className="rings-list">
        {draft.map((band, i) => {
          const speed = nearest(band.seconds);
          return <div key={i} className="rings-row">
            <span className="rings-name">Ring {i + 1}</span>
            <select aria-label={`Ring ${i + 1} speed`} value={speed} onChange={e => set(i, Number(e.target.value) * (band.seconds < 0 ? -1 : 1))}>
              {SPEEDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button type="button" className="rings-dir" aria-label={`Ring ${i + 1}: ${band.seconds < 0 ? "anticlockwise" : "clockwise"}`} aria-pressed={band.seconds < 0}
              disabled={speed === 0} title="Change direction" onClick={() => set(i, -band.seconds)}>{band.seconds < 0 ? "↺" : "↻"}</button>
          </div>;
        })}
      </div>
      <div className="reset-actions">
        <Button variant="outline" className="glow-button h-8 px-3 text-xs" onClick={onClose}>Cancel</Button>
        <Button variant="outline" className="glow-button h-8 px-3 text-xs" onClick={() => onSave(draft)}>Save</Button>
      </div>
    </div>
  </div>, document.body);
}
