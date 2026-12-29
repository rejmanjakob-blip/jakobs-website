// The live site's login lock, from this computer (uses the cloud keys in .env.local).
//   node scripts/login-lock.mjs status
//   node scripts/login-lock.mjs lift
//   node scripts/login-lock.mjs question "The question?" "The answer"
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)
  .map(line => line.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map(m => [m[1], m[2].trim().replace(/^(["'])(.*)\1$/, "$2")]));
const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL, token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
if (!url || !token) throw new Error("No cloud keys in .env.local.");
async function redis(...command) {
  const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(command) });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error ?? `Cloud storage error (${res.status}).`);
  return data.result;
}

const [action = "status", question, answer] = process.argv.slice(2);
if (action === "lift") await redis("DEL", "glow:login:tries", "glow:login:answers");
else if (action === "question") {
  if (!question || !answer) throw new Error("Give the question and the answer.");
  await redis("SET", "glow:login:unlock", JSON.stringify({ question, answer }));
} else if (action !== "status") throw new Error(`Unknown action: ${action}`);
const tries = Number(await redis("GET", "glow:login:tries") ?? 0);
const hours = Math.max(0, await redis("PTTL", "glow:login:tries")) / 3_600_000;
console.log(`${tries} of 10 wrong tries${tries >= 10 ? `, locked for ${hours.toFixed(1)} more hours` : ", not locked"}. Question set: ${await redis("EXISTS", "glow:login:unlock") ? "yes" : "no"}.`);
