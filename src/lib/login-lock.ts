/**
 * Locks the login for everyone after MAX_TRIES wrong passwords, for LOCK_MS. Counted in the cloud store, so every
 * server instance shares one count; without the cloud it is counted in memory. A lock also ends every session made
 * before it, so all open boards are logged out (site-password.ts); lifting the lock does not bring those back.
 *
 * A lock ends by itself, by answering the owner's question (reached by holding the button on the locked page), or with
 * `node scripts/login-lock.mjs lift`. The question and answer live only in the store (`glow:login:unlock`), never in
 * the code: the repository is public.
 */
import { cloudConfigured, redis } from "./redis.server";

export const MAX_TRIES = 3;
export const MAX_ANSWERS = 5;
export const LOCK_MS = 24 * 60 * 60_000;

const TRIES = "glow:login:tries";
const ANSWERS = "glow:login:answers";
const UNLOCK = "glow:login:unlock";
const ENDED = "glow:login:ended";
const ENDED_CACHE_MS = 2_000; // every save and check-in asks, so the store is not asked each time

// Counts a try before it is checked, so many guesses sent at once cannot slip past the limit.
// Refused tries are not counted, so they never make a lock longer.
const TAKE_SCRIPT = `
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n >= tonumber(ARGV[1]) then return {0, n} end
n = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return {1, n}`;

const memory = new Map<string, { n: number; until: number }>();
const remembered = (key: string) => {
  const entry = memory.get(key);
  return entry && entry.until > Date.now() ? entry : { n: 0, until: 0 };
};

async function take(key: string, max: number): Promise<{ allowed: boolean; left: number }> {
  let allowed: boolean, n: number;
  if (cloudConfigured()) {
    const [ok, count] = await redis<[number, number]>(["EVAL", TAKE_SCRIPT, 1, key, max, LOCK_MS]);
    allowed = ok === 1; n = count;
  } else {
    n = remembered(key).n;
    allowed = n < max;
    if (allowed) memory.set(key, { n: ++n, until: Date.now() + LOCK_MS });
  }
  return { allowed, left: Math.max(0, max - n) };
}

async function forget(...keys: string[]) {
  if (cloudConfigured()) await redis(["DEL", ...keys]);
  else keys.forEach(key => memory.delete(key));
}

/** Tries left, and how long the lock still lasts (0 when the login is open). */
export async function lockState(): Promise<{ left: number; lockedMs: number }> {
  let n: number, ms: number;
  if (cloudConfigured()) {
    n = Number((await redis<string | null>(["GET", TRIES])) ?? 0);
    ms = n >= MAX_TRIES ? await redis<number>(["PTTL", TRIES]) : 0;
  } else {
    const entry = remembered(TRIES);
    n = entry.n; ms = entry.until - Date.now();
  }
  return { left: Math.max(0, MAX_TRIES - n), lockedMs: n >= MAX_TRIES ? Math.max(0, ms) : 0 };
}

export const takeTry = () => take(TRIES, MAX_TRIES);
export const clearTries = () => forget(TRIES, ANSWERS);

let ended = { at: 0, read: -Infinity };
/** A new lock: it starts with all its answers, and every session made until now is over. */
export async function startLock() {
  const at = Date.now();
  ended = { at, read: at };
  await Promise.all([forget(ANSWERS), cloudConfigured() ? redis(["SET", ENDED, at]) : null]);
}
/** When sessions were last ended (0: never). */
export async function sessionsEndedAt(): Promise<number> {
  if (cloudConfigured() && Math.abs(Date.now() - ended.read) > ENDED_CACHE_MS) {
    ended = { at: Number((await redis<string | null>(["GET", ENDED])) ?? 0), read: Date.now() };
  }
  return ended.at;
}

async function unlock(): Promise<{ question: string; answer: string } | null> {
  const stored = cloudConfigured() ? await redis<string | null>(["GET", UNLOCK]) : process.env["LOGIN_UNLOCK"];
  return stored ? JSON.parse(stored) as { question: string; answer: string } : null;
}

export const unlockQuestion = async () => (await unlock())?.question ?? null;

/** The right answer gives all tries back. Capitals, punctuation and extra spaces don't matter. */
export async function answerQuestion(text: string): Promise<{ ok: boolean; left: number }> {
  const { allowed, left } = await take(ANSWERS, MAX_ANSWERS);
  if (!allowed) return { ok: false, left: 0 };
  const secret = await unlock();
  if (!secret || !plain(secret.answer) || plain(text) !== plain(secret.answer)) return { ok: false, left };
  await clearTries();
  return { ok: true, left: MAX_TRIES };
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
