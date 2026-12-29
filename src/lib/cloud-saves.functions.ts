import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { GONE_MS, LIVE_LIMIT, checkInTab, emptyPresence, type CheckIn, type PresenceState } from "@/lib/presence-rules";
import { BOARD_FORMAT, boardSchema, slotSchema } from "@/lib/board-state";

/**
 * Cloud save slots shared by every device. Boards are stored without their pictures;
 * each picture is stored once under the SHA-256 of its data URL ("cloud-photo:<hash>").
 *
 * Keys: glow:slot:N (board JSON), glow:slotv:N (version), glow:slott:N (saved_at), glow:photo:<hash>.
 */
const PHOTO_PREFIX = "glow:photo:";
const hashSchema = z.string().regex(/^[0-9a-f]{64}$/);

async function server() {
  const mod = await import("./redis.server");
  if (!mod.cloudConfigured()) throw new Error("Cloud saving is not set up.");
  // On the public site, cloud saves are only reachable behind the site password.
  if (process.env["VERCEL"] && !process.env["SITE_PASSWORD"]) throw new Error("Set SITE_PASSWORD in Vercel to turn on cloud saving.");
  return mod;
}

export const cloudStatus = createServerFn({ method: "GET" }).handler(async () => {
  try { await server(); return { enabled: true, reason: "" }; }
  catch (error) { return { enabled: false, reason: error instanceof Error ? error.message : "" }; }
});

export const cloudList = createServerFn({ method: "GET" }).handler(async () => {
  const { pipeline } = await server();
  const slots = Array.from({ length: 10 }, (_, i) => i + 1);
  const rows = await pipeline<string | null>(slots.flatMap(n => [["GET", `glow:slotv:${n}`], ["GET", `glow:slott:${n}`]]));
  return slots.map((slot, i) => ({ slot, version: Number(rows[i * 2] ?? 0), saved_at: rows[i * 2 + 1] ?? "" })).filter(row => row.version > 0);
});

export const cloudVersion = createServerFn({ method: "GET" }).inputValidator(slotSchema).handler(async ({ data: slot }) => {
  const { redis } = await server();
  return Number((await redis<string | null>(["GET", `glow:slotv:${slot}`])) ?? 0);
});

export const cloudRead = createServerFn({ method: "GET" }).inputValidator(slotSchema).handler(async ({ data: slot }) => {
  const { pipeline } = await server();
  const [json, version] = await pipeline<string | null>([["GET", `glow:slot:${slot}`], ["GET", `glow:slotv:${slot}`]]);
  if (!json) return null;
  // Sent as text; the browser parses it (keeps the server response a plain string).
  return { json, version: Number(version ?? 0) };
});

// Atomic compare-and-set: refuses to overwrite a newer version written by another device.
const WRITE_SCRIPT = `
local cur = tonumber(redis.call('GET', KEYS[2]) or '0')
if ARGV[3] == '0' and cur > 0 then return -2 end
if ARGV[4] ~= '' and tonumber(ARGV[4]) ~= cur then return -1 end
redis.call('SET', KEYS[1], ARGV[1])
redis.call('SET', KEYS[3], ARGV[2])
redis.call('SET', KEYS[2], cur + 1)
return cur + 1`;

export const cloudWrite = createServerFn({ method: "POST" })
  .inputValidator(z.object({ slot: slotSchema, snapshot: boardSchema, overwrite: z.boolean(), baseVersion: z.number().int().min(0).nullable(), format: z.number().int() }))
  .handler(async ({ data }) => {
    // Pages built for an older board shape would drop newer data: refuse and ask them to reload.
    if (data.format < BOARD_FORMAT) return { ok: false as const, reason: "outdated" as const };
    const { redis } = await server();
    const saved_at = new Date().toISOString();
    const result = await redis<number>(["EVAL", WRITE_SCRIPT, 3, `glow:slot:${data.slot}`, `glow:slotv:${data.slot}`, `glow:slott:${data.slot}`,
      JSON.stringify(data.snapshot), saved_at, data.overwrite ? "1" : "0", data.baseVersion === null ? "" : String(data.baseVersion)]);
    if (result === -2) return { ok: false as const, reason: "taken" as const };
    if (result === -1) return { ok: false as const, reason: "conflict" as const };
    return { ok: true as const, slot: data.slot, saved_at, version: result };
  });

export const cloudMissingPhotos = createServerFn({ method: "POST" }).inputValidator(z.array(hashSchema).max(500)).handler(async ({ data }) => {
  const { pipeline } = await server();
  const exists = await pipeline<number>(data.map(hash => ["EXISTS", PHOTO_PREFIX + hash]));
  return data.filter((_, i) => !exists[i]);
});

export const cloudPutPhoto = createServerFn({ method: "POST" })
  .inputValidator(z.object({ hash: hashSchema, data: z.string().startsWith("data:image/").max(9_500_000) }))
  .handler(async ({ data }) => {
    const { redis } = await server();
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data.data))), b => b.toString(16).padStart(2, "0")).join("");
    if (digest !== data.hash) throw new Error("Picture upload was damaged; please try again.");
    await redis(["SET", PHOTO_PREFIX + data.hash, data.data, "NX"]);
    return { ok: true };
  });

export const cloudGetPhotos = createServerFn({ method: "POST" }).inputValidator(z.array(hashSchema).max(8)).handler(async ({ data }) => {
  const { pipeline } = await server();
  // Hosts cap one answer at 4.5 MB: pictures that do not fit come back as "" and are asked for again.
  const sizes = await pipeline<number>(data.map(hash => ["STRLEN", PHOTO_PREFIX + hash]));
  let total = 0;
  const fits = sizes.map((size, i) => { if (i > 0 && total + size > 4_000_000) return false; total += size; return true; });
  const found = await pipeline<string | null>(data.filter((_, i) => fits[i]).map(hash => ["GET", PHOTO_PREFIX + hash]));
  return fits.map(fit => fit ? found.shift() ?? null : "");
});

// Open tabs and the one that may edit (rules: presence-rules.ts), kept as one JSON value. Written only if nobody
// changed it in between, so two tabs can never both be handed the board.
const PRESENCE_KEY = "glow:presence";
const SWAP_SCRIPT = `
if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3])
return 1`;
const tabId = z.string().regex(/^[0-9a-f]{32}$/);

async function updatePresence(request: CheckIn) {
  const mod = await server().catch(() => null);
  if (!mod) return null;
  for (let attempt = 0; attempt < 10; attempt++) {
    const stored = (await mod.redis<string | null>(["GET", PRESENCE_KEY])) ?? "";
    const state = checkInTab(stored ? JSON.parse(stored) as PresenceState : emptyPresence(), request, Date.now());
    if (await mod.redis<number>(["EVAL", SWAP_SCRIPT, 1, PRESENCE_KEY, stored, JSON.stringify(state), GONE_MS])) return state;
    await new Promise(resolve => setTimeout(resolve, Math.random() * 40 * (attempt + 1)));
  }
  throw new Error("Too many tabs checked in at once.");
}

// The editing tab's unsaved changes, for screens on other devices (what is in a message: use-board-persistence.ts).
// Only a preview: the save slot stays the truth.
const LIVE_KEY = "glow:live";
const liveKey = z.string().max(60);
export const cloudLivePush = createServerFn({ method: "POST" }).inputValidator(z.object({ key: liveKey, message: z.string().max(LIVE_LIMIT) })).handler(async ({ data }) => {
  const { redis } = await server();
  await redis(["SET", LIVE_KEY, JSON.stringify(data), "PX", 60_000]);
});
/** The newest message, or null when it is the one already seen. */
export const cloudLivePull = createServerFn({ method: "POST" }).inputValidator(liveKey).handler(async ({ data: seen }) => {
  const { redis } = await server();
  const stored = await redis<string | null>(["GET", LIVE_KEY]);
  const live = stored ? JSON.parse(stored) as { key: string; message: string } : null;
  return live && live.key !== seen ? live : null;
});

// Small messages from one tab to another: how a mirroring screen finds the working one (mirror-link.ts), and the way
// the mirror itself travels when the two devices can't reach each other directly.
const mailKey = (id: string) => `glow:mail:${id}`;
export const cloudMail = createServerFn({ method: "POST" })
  .inputValidator(z.object({ to: tabId.optional(), messages: z.array(z.string().max(300_000)).max(40).optional(), take: tabId.optional() }))
  .handler(async ({ data }) => {
    const { pipeline, redis } = await server();
    if (data.to && data.messages?.length) await pipeline([["RPUSH", mailKey(data.to), ...data.messages], ["PEXPIRE", mailKey(data.to), 60_000]]);
    return data.take ? (await redis<string[] | null>(["LPOP", mailKey(data.take), 20])) ?? [] : [];
  });

/** A closing page takes itself out of the list, and gives up editing. */
export const cloudLeave = createServerFn({ method: "POST" }).inputValidator(tabId).handler(async ({ data: id }) => {
  await updatePresence({ id, label: "", hidden: true, opened: 0, busy: false, action: "leave" });
});

/** Checks a tab in (and asks for, hands over or gives up editing). Null when the cloud is not set up. */
export const cloudPresence = createServerFn({ method: "POST" })
  .inputValidator(z.object({ id: tabId, browser: z.string().max(40).optional(), label: z.string().max(60), hidden: z.boolean(), opened: z.number().int().min(0), busy: z.boolean(), action: z.enum(["", "take", "yield", "cancel"]) }))
  .handler(async ({ data }) => {
    const state = await updatePresence(data);
    if (!state) return null;
    // The working screen hears here that another one wants to mirror it.
    const mail = state.editor === data.id && state.tabs.length > 1 ? await (await server()).redis<string[] | null>(["LPOP", mailKey(data.id), 30]).catch(() => null) : null;
    return { editor: state.editor, want: state.want, tabs: state.tabs, mail };
  });
