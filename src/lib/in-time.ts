/** A short question (is there news, who is editing) that got no answer by then never will. */
export const SHORT_MS = 10_000;
/** Whole boards and pictures, also on a slow phone connection. */
export const LONG_MS = 90_000;

/**
 * Gives up on a request that never gets an answer (the computer slept, the network changed), so whoever waits for it
 * can try again. Without this, one lost answer left a screen open for days waiting forever, showing an old board.
 */
export function inTime<T>(ms: number, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error("No answer in time.")); stop.abort(); }, ms);
    ask(stop.signal).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
