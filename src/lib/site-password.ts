/**
 * Optional password gate for the deployed site, to keep bots and strangers out.
 * Set SITE_PASSWORD in the host's environment variables (e.g. Vercel → Settings → Environment Variables).
 *
 * The password is asked for on every page load, reloads included. The right password sets two HttpOnly cookies:
 * - a pass that opens the page once: it expires after a minute and is cleared as the page is served;
 * - a session that only lets the board already on screen reach its server functions (saving, loading).
 *   It never opens a page, and is gone when the browser closes.
 * Both hold an HMAC made with the password, never the password itself, so changing SITE_PASSWORD voids them.
 * When SITE_PASSWORD is not set (like on this computer), the site is open.
 * Three wrong passwords lock the login for everyone for a day (login-lock.ts) and end every session: open boards are
 * told so with their next answer (LOGGED_OUT), get GRACE_MS to save their last edits, and are refused after that.
 */
import { answerQuestion, clearTries, lockState, sessionsEndedAt, startLock, takeTry, unlockQuestion } from "./login-lock";
import { loginPage } from "./login-page";
import { LOGGED_OUT, SESSION_PATH } from "./presence-rules";

const PASS = "glow_pass";
const SESSION = "glow_session";
const LOGIN_PATH = "/__login";
const ASK_PATH = "/__login/ask";
const SERVER_FN_PATH = "/_serverFn/";
const PASS_SECONDS = 60;
export const GRACE_MS = 2 * 60_000; // background tabs only check in about once a minute

export async function withPassword(request: Request, open: () => Promise<Response>): Promise<Response> {
  const password = process.env["SITE_PASSWORD"];
  const url = new URL(request.url);
  if (!password) return url.pathname === SESSION_PATH ? new Response(null, { status: 404 }) : open();
  const flags = `; Path=/; HttpOnly; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`;

  if (url.pathname === ASK_PATH) return ask(request).catch(() => json({ error: true }, 503));

  if (url.pathname === LOGIN_PATH && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const next = safeNext(String(form?.get("next") ?? "/"));
    const attempt = await takeTry().catch(() => null);
    if (!attempt) return unavailable(next);
    if (!attempt.allowed) return closedDoor(next);
    if (sameText(String(form?.get("password") ?? ""), password)) {
      await clearTries().catch(() => {});
      const issued = Date.now(), expires = String(issued + PASS_SECONDS * 1000);
      const headers = new Headers({ Location: next, "cache-control": "no-store" });
      headers.append("Set-Cookie", `${PASS}=${expires}.${await sign(password, `pass ${expires}`)}; Max-Age=${PASS_SECONDS}${flags}`);
      headers.append("Set-Cookie", `${SESSION}=${issued}.${await sign(password, `session ${issued}`)}${flags}`);
      return new Response(null, { status: 303, headers });
    }
    if (attempt.left === 0) await startLock().catch(() => startLock()).catch(() => {});
    // Slow down guessing.
    await new Promise(resolve => setTimeout(resolve, 800));
    return attempt.left === 0 ? closedDoor(next) : loginPage(401, { next, left: attempt.left, error: "That password is not right. Try again." });
  }

  if (url.pathname.startsWith(SERVER_FN_PATH) || url.pathname === SESSION_PATH) {
    const issued = await sessionStart(readCookie(request, SESSION), password);
    // If the store can't be asked, the board can't reach its saves either.
    const ended = await sessionsEndedAt().catch(() => 0);
    const over = ended > 0 && issued !== null && issued <= ended;
    if (over && Date.now() - ended > GRACE_MS) {
      const answer = await closeOldPage(request);
      if (answer) return answer;
    }
    if (issued === null || (over && Date.now() - ended > GRACE_MS)) return new Response("Sign in again.", { status: 401, headers: { "cache-control": "no-store" } });
    if (url.pathname === SESSION_PATH) return new Response(null, { status: over ? 401 : 204, headers: { "cache-control": "no-store" } });
    const answer = await open();
    if (!over) return answer;
    const headers = new Headers(answer.headers);
    headers.set(LOGGED_OUT, "1");
    return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers });
  }

  const [expires = "", signature = ""] = readCookie(request, PASS).split(".");
  if (!(Number(expires) > Date.now()) || !sameText(signature, await sign(password, `pass ${expires}`))) {
    return closedDoor(safeNext(url.pathname + url.search));
  }
  const page = await open();
  const headers = new Headers(page.headers);
  headers.append("Set-Cookie", `${PASS}=; Max-Age=0${flags}`);
  headers.set("cache-control", "no-store"); // a kept copy would open without the password
  return new Response(page.body, { status: page.status, statusText: page.statusText, headers });
}

/**
 * Pages opened before 2026-12-29 don't know they can be logged out and would keep the board on screen. They do draw the
 * list of open tabs from their check-in, so a list that can't be drawn makes them drop the board for their error page,
 * whose "Go home" leads here. Newer pages only look at the 401. Unsaved edits are already in the device's drafts.
 */
async function closeOldPage(request: Request): Promise<Response | null> {
  if (request.method !== "POST") return null;
  const body = await request.text().catch(() => "");
  const id = /"([0-9a-f]{32})"/.exec(body)?.[1];
  if (!id || body.length > 2000 || !body.includes('"busy"') || !body.includes('"opened"')) return null;
  return json({ result: { editor: id, want: "", tabs: { length: { closed: true } } } }, 401);
}

/** When a session was made; null when it is not a real one. Sessions from before they carried a time count as oldest. */
async function sessionStart(cookie: string, password: string): Promise<number | null> {
  if (sameText(cookie, await sign(password, "session"))) return 0;
  const [issued = "", signature = ""] = cookie.split(".");
  return sameText(signature, await sign(password, `session ${issued}`)) ? Number(issued) : null;
}

/** The login page, or the locked one while the lock lasts. */
async function closedDoor(next: string) {
  const state = await lockState().catch(() => null);
  if (!state) return unavailable(next);
  return loginPage(state.lockedMs ? 429 : 401, { next, ...state });
}

const unavailable = (next: string) => loginPage(503, { next, error: "The login can't be checked right now. Try again in a moment." });

/** The locked page's question: GET reads it, POST answers it. Only while locked. */
async function ask(request: Request) {
  if (!(await lockState()).lockedMs) return json({ open: true });
  if (request.method !== "POST") return json({ question: await unlockQuestion() });
  const form = await request.formData().catch(() => null);
  const result = await answerQuestion(String(form?.get("answer") ?? "").slice(0, 200));
  if (!result.ok) await new Promise(resolve => setTimeout(resolve, 800));
  return json(result);
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function sign(password: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(request: Request, name: string) {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

/** Only same-site paths are allowed as the page to return to after signing in. */
function safeNext(next: string) {
  return next.startsWith("/") && !/^\/[/\\]/.test(next) && !next.startsWith(LOGIN_PATH) ? next : "/";
}

/** Compares without stopping at the first different character, so timing reveals nothing. */
function sameText(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
