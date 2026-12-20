import { createServerFn } from "@tanstack/react-start";
import { offsetFrom, timeRequest } from "@/lib/navy-time";

// US Naval Observatory master clock servers. Browsers can't speak NTP, so the site's server asks for them.
const CLOCKS = ["tick.usno.navy.mil", "tock.usno.navy.mil", "ntp2.usno.navy.mil"];
const KEEP_MS = 10 * 60_000, RETRY_MS = 60_000;
let known: { offset: number; navy: boolean; until: number } | null = null;

async function ask(host: string): Promise<number> {
  const [{ createSocket }, { randomBytes }] = await Promise.all([import("node:dgram"), import("node:crypto")]);
  return new Promise((resolve, reject) => {
    const socket = createSocket("udp4"), nonce = randomBytes(8);
    const done = (finish: () => void) => { clearTimeout(timer); socket.removeAllListeners("message"); try { socket.close(); } catch { /* already closed */ } finish(); };
    const timer = setTimeout(() => done(() => reject(new Error(`${host} did not answer.`))), 1500);
    let sent = 0;
    socket.on("error", error => done(() => reject(error)));
    socket.on("message", answer => {
      const offset = offsetFrom(answer, nonce, sent, Date.now());
      if (offset !== null) done(() => resolve(offset));
    });
    // Connecting looks the name up first, so the lookup doesn't count as travel time.
    socket.connect(123, host, () => { sent = Date.now(); socket.send(timeRequest(nonce)); });
  });
}

/** The time now, from the Navy's master clock; `navy` is false when it can't be reached and the server's own clock is used. */
export const masterTime = createServerFn({ method: "POST" }).handler(async () => {
  if (!known || Date.now() > known.until) {
    known = await Promise.any(CLOCKS.map(ask)).then(
      offset => ({ offset, navy: true, until: Date.now() + KEEP_MS }),
      () => ({ offset: 0, navy: false, until: Date.now() + RETRY_MS }));
  }
  return { at: Date.now() + known.offset, navy: known.navy };
});
