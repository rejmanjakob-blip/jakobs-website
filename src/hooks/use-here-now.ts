import { useEffect, useState } from "react";
import { cloudHere, cloudLeave } from "@/lib/cloud-saves.functions";

const VISIBLE_MS = 30_000;
const HIDDEN_MS = 60_000; // browsers slow hidden tabs down to about one timer a minute anyway

/** How many boards are open right now, this one included; null when unknown or the cloud is not set up. */
export function useHereNow() {
  const [here, setHere] = useState<number | null>(null);
  useEffect(() => {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false, stopped = false;
    const checkIn = async () => {
      clearTimeout(timer);
      if (busy || stopped) return;
      busy = true;
      try {
        const count = await cloudHere({ data: id });
        if (count === null) stopped = true;
        if (!stopped) setHere(count);
      } catch { if (!stopped) setHere(null); }
      busy = false;
      if (!stopped) timer = setTimeout(checkIn, document.hidden ? HIDDEN_MS : VISIBLE_MS);
    };
    // Built ahead of time: a closing page only gets to send a request that is ready to go.
    let goodbye: (() => Promise<unknown>) | null = null;
    void cloudLeave({ data: id, fetch: async (url, init) => {
      goodbye = () => fetch(url, { ...init, keepalive: true });
      throw new Error("kept for later");
    } }).catch(() => {});
    const leave = () => {
      clearTimeout(timer);
      // If it is cut off anyway, the id expires by itself.
      if (!stopped) void goodbye?.().catch(() => {});
    };
    const back = (event: PageTransitionEvent) => { if (event.persisted) void checkIn(); };
    void checkIn();
    document.addEventListener("visibilitychange", checkIn);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    return () => {
      leave(); stopped = true;
      document.removeEventListener("visibilitychange", checkIn);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
    };
  }, []);
  return here;
}
