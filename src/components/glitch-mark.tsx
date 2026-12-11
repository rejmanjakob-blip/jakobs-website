import { useEffect, useState } from "react";

/**
 * Every 10–20 seconds a "?" glitches into view somewhere on the screen and glitches back out,
 * all within 0.45 s. It never blocks taps, skips while the page is hidden, and is left out for
 * people whose device asks for reduced motion.
 */
const SHOW_MS = 450;

export function GlitchMark() {
  const [mark, setMark] = useState<{ id: number; x: number; y: number; size: number; tilt: number } | null>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let next = 0, hide = 0;
    const schedule = () => { next = window.setTimeout(show, 10_000 + Math.random() * 10_000); };
    const show = () => {
      if (document.visibilityState === "visible") {
        setMark({ id: Date.now(), x: 8 + Math.random() * 84, y: 14 + Math.random() * 72, size: 48 + Math.random() * 96, tilt: Math.random() * 16 - 8 });
        hide = window.setTimeout(() => setMark(null), SHOW_MS);
      }
      schedule();
    };
    schedule();
    return () => { window.clearTimeout(next); window.clearTimeout(hide); };
  }, []);
  if (!mark) return null;
  return <div key={mark.id} className="glitch-mark" aria-hidden="true" data-text="?"
    style={{ left: `${mark.x}%`, top: `${mark.y}%`, fontSize: mark.size, "--tilt": `${mark.tilt}deg` } as React.CSSProperties}>?</div>;
}
