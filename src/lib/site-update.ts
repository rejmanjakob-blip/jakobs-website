import { useEffect, useRef, useState } from "react";

/** Set by the build (vite.config.ts), which also writes it to /version.json. Empty while developing. */
declare const __BUILD_ID__: string | undefined;
const BUILD = typeof __BUILD_ID__ === "undefined" ? "" : __BUILD_ID__;
const CHECK_MS = 5 * 60_000;
const AWAY_MS = 10 * 60_000;

/**
 * Notices when a newer version of the site is live. A page in use only offers it (reloading asks for the
 * password again); one left in the background for 10 minutes reloads by itself, if everything is saved.
 */
export function useSiteUpdate(clean: () => boolean, { build = BUILD, reload = () => window.location.reload() }: { build?: string; reload?: () => void } = {}): boolean {
  const [newer, setNewer] = useState(false);
  const latest = useRef({ clean, reload });
  latest.current = { clean, reload };
  useEffect(() => {
    if (!build) return;
    let found = false, stopped = false, away = document.visibilityState === "hidden" ? Date.now() : 0;
    const check = async () => {
      if (!found) {
        try {
          const answer = await fetch("/version.json", { cache: "no-store" });
          const live = answer.ok ? (await answer.json() as { build?: unknown }).build : null;
          found = typeof live === "string" && live !== "" && live !== build;
        } catch { /* Offline: look again later. */ }
        if (stopped) return;
        if (found) setNewer(true);
      }
      if (found && away && Date.now() - away >= AWAY_MS && latest.current.clean()) latest.current.reload();
    };
    const turned = () => { away = document.visibilityState === "hidden" ? Date.now() : 0; if (!away) void check(); };
    const timer = window.setInterval(() => void check(), CHECK_MS);
    document.addEventListener("visibilitychange", turned);
    void check();
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", turned); };
  }, [build]);
  return newer;
}
