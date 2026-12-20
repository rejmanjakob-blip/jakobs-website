import { useEffect, useState } from "react";
import { masterTime } from "@/lib/navy-time.functions";

const SYNC_MS = 10 * 60_000;

export function clockText(date: Date) {
  const day = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).replace(/,/g, "");
  return `${day} · ${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" })}`;
}

/** Date and time on the top border, in local time, set by the US Navy's master clock ("USNO" shows when it is). */
export function BorderClock() {
  const [shown, setShown] = useState<{ text: string; navy: boolean } | null>(null); // empty until in the browser: the server's time zone differs
  useEffect(() => {
    let offset = 0, navy = false, synced = 0, syncing = false, stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(timer);
      if (stopped) return;
      const now = Date.now() + offset;
      setShown({ text: clockText(new Date(now)), navy });
      timer = setTimeout(tick, 1005 - now % 1000); // just past the next full second
    };
    const sync = async () => {
      if (syncing || document.hidden || Date.now() - synced < SYNC_MS) return;
      syncing = true;
      let best = Infinity;
      try {
        // The first answer may wait for the Navy; the quickest of three is the most exact.
        for (let i = 0; i < 3 && !stopped; i++) {
          const sent = performance.now(), answer = await masterTime(), trip = performance.now() - sent;
          if (trip < best) { best = trip; offset = answer.at + trip / 2 - Date.now(); navy = answer.navy; }
        }
        synced = Date.now();
      } catch { /* Offline: this device's own clock until the next try. */ }
      syncing = false;
      tick();
    };
    tick(); void sync();
    const again = setInterval(() => void sync(), 60_000);
    const back = () => { tick(); void sync(); };
    document.addEventListener("visibilitychange", back);
    return () => { stopped = true; clearTimeout(timer); clearInterval(again); document.removeEventListener("visibilitychange", back); };
  }, []);
  return shown && <div className="border-clock">{shown.text}{shown.navy && " · USNO"}</div>;
}
