import { useEffect, useState } from "react";
import { cloudHere } from "@/lib/cloud-saves.functions";

const CHECK_IN_MS = 30_000;

/** A random id this tab keeps across reloads, so a reload is not counted as a second board. */
function tabId() {
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  try {
    const saved = sessionStorage.getItem("glow-board:here-id");
    if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved;
    sessionStorage.setItem("glow-board:here-id", fresh);
  } catch { /* storage blocked: a new id each load still works */ }
  return fresh;
}

/** How many boards are on screen right now, this one included; null when unknown or the cloud is not set up. */
export function useHereNow() {
  const [here, setHere] = useState<number | null>(null);
  useEffect(() => {
    const id = tabId();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false, stopped = false;
    const checkIn = async () => {
      clearTimeout(timer);
      // A hidden tab stops checking in, so it drops out of the count and costs nothing.
      if (busy || stopped || document.hidden) return;
      busy = true;
      try {
        const count = await cloudHere({ data: id });
        if (count === null) stopped = true;
        if (!stopped) setHere(count);
      } catch { if (!stopped) setHere(null); }
      busy = false;
      if (!stopped) timer = setTimeout(checkIn, CHECK_IN_MS);
    };
    void checkIn();
    document.addEventListener("visibilitychange", checkIn);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", checkIn); };
  }, []);
  return here;
}
