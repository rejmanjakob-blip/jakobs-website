import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clearTries, MAX_TRIES } from "@/lib/login-lock";
import { LOGGED_OUT, SESSION_PATH } from "@/lib/presence-rules";
import { GRACE_MS, withPassword } from "@/lib/site-password";

const SITE = "https://board.test";
const open = vi.fn(async () => new Response("board", { headers: { "content-type": "text/html" } }));
// A stand-in request: jsdom setups may refuse to set the cookie header on a real one.
const visit = (path: string, cookie = "") => withPassword(
  { url: SITE + path, method: "GET", headers: { get: (name: string) => (name === "cookie" ? cookie : null) } } as unknown as Request, open);
const signIn = (password: string, next = "/") => withPassword(
  { url: `${SITE}/__login`, method: "POST", headers: { get: () => null }, formData: async () => new Map([["password", password], ["next", next]]) } as unknown as Request, open);
const cookies = (response: Response) => response.headers.getSetCookie();
const sent = (response: Response) => cookies(response).map(c => c.split(";")[0]).join("; ");

const ask = async (answer?: string) => (await withPassword(
  { url: `${SITE}/__login/ask`, method: answer === undefined ? "GET" : "POST", headers: { get: () => null }, formData: async () => new Map([["answer", answer]]) } as unknown as Request, open)).json();
const failAll = () => Promise.all(Array.from({ length: MAX_TRIES }, () => signIn("nope")));

beforeEach(async () => {
  for (const key of ["KV_REST_API_URL", "UPSTASH_REDIS_REST_URL"]) vi.stubEnv(key, "");
  vi.stubEnv("SITE_PASSWORD", "test-only");
  vi.stubEnv("LOGIN_UNLOCK", JSON.stringify({ question: "Which colour?", answer: "The Blue" }));
  await clearTries();
  open.mockClear();
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

test("the password opens the page once, then is asked for again", async () => {
  expect((await visit("/")).status).toBe(401);
  const login = await signIn("test-only", "/?a=1");
  expect(login.status).toBe(303);
  expect(login.headers.get("location")).toBe("/?a=1");
  const page = await visit("/", sent(login));
  expect(await page.text()).toBe("board");
  expect(page.headers.get("cache-control")).toBe("no-store");
  expect(cookies(page)[0]).toMatch(/^glow_pass=; Max-Age=0/);
  // The browser now only has the session left.
  const session = sent(login).split("; ").find(c => c.startsWith("glow_session="))!;
  open.mockClear();
  expect((await visit("/", session)).status).toBe(401);
  expect((await visit("/anything", session)).status).toBe(401);
  expect(open).not.toHaveBeenCalled();
  // ...which keeps the open board saving.
  expect((await visit("/_serverFn/x", session)).status).toBe(200);
});

test("nothing is remembered: the session has no lifetime and the pass runs out", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const login = await signIn("test-only");
  expect(cookies(login).find(c => c.startsWith("glow_session="))).not.toMatch(/Max-Age|Expires/i);
  vi.setSystemTime(Date.now() + 61_000);
  expect((await visit("/", sent(login))).status).toBe(401);
});

test("wrong passwords, made-up cookies and a changed password are refused", async () => {
  const wrong = await signIn("nope");
  expect(wrong.status).toBe(401);
  expect(cookies(wrong)).toEqual([]);
  expect((await visit("/", `glow_pass=${Date.now() + 9e9}.abc; glow_auth=abc`)).status).toBe(401);
  expect((await visit("/_serverFn/x")).status).toBe(401);
  const old = sent(await signIn("test-only"));
  vi.stubEnv("SITE_PASSWORD", "changed");
  expect((await visit("/", old)).status).toBe(401);
  expect((await visit("/_serverFn/x", old)).status).toBe(401);
  expect(open).not.toHaveBeenCalled();
});

test("without a password set the site is open", async () => {
  vi.stubEnv("SITE_PASSWORD", "");
  expect((await visit("/")).status).toBe(200);
  expect((await visit(SESSION_PATH)).status).toBe(404);
});

test("three wrong passwords lock everyone out for a day, even with the right one", async () => {
  // Sent at once, no more than three are ever checked.
  const answers = await Promise.all([...Array.from({ length: 14 }, () => signIn("nope")), signIn("test-only")]);
  expect(MAX_TRIES).toBe(3);
  expect(answers.every(a => a.status === 401 || a.status === 429)).toBe(true);
  const locked = await signIn("test-only");
  expect(locked.status).toBe(429);
  expect(cookies(locked)).toEqual([]);
  expect(await (await visit("/")).text()).toContain("There will be judgement for your actions");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 23 * 3_600_000);
  expect((await signIn("test-only")).status).toBe(429);
  vi.setSystemTime(Date.now() + 1.1 * 3_600_000);
  expect((await signIn("test-only")).status).toBe(303);
});

test("a right password starts the count over", async () => {
  await Promise.all(Array.from({ length: MAX_TRIES - 1 }, () => signIn("nope")));
  expect(await (await visit("/")).text()).toContain("1 attempt left");
  expect((await signIn("test-only")).status).toBe(303);
  expect((await signIn("nope")).status).toBe(401);
});

test("the third wrong password logs out every open board, after a moment to save", async () => {
  const session = sent(await signIn("test-only")).split("; ").find(c => c.startsWith("glow_session="))!;
  await signIn("nope"); await signIn("nope");
  expect((await visit(SESSION_PATH, session)).status).toBe(204);
  expect((await visit("/_serverFn/x", session)).headers.has(LOGGED_OUT)).toBe(false);
  await signIn("nope");
  expect((await visit(SESSION_PATH, session)).status).toBe(401);
  const last = await visit("/_serverFn/x", session);
  expect([last.status, last.headers.get(LOGGED_OUT)]).toEqual([200, "1"]);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + GRACE_MS + 1000);
  expect((await visit("/_serverFn/x", session)).status).toBe(401);
  // Pages too old to know about logging out get a list of tabs they can't draw.
  const id = "a".repeat(32);
  const old = await withPassword({ url: `${SITE}/_serverFn/x`, method: "POST", headers: { get: () => session }, text: async () => `{"id":"${id}","busy":1,"opened":2}` } as unknown as Request, open);
  expect([old.status, (await old.json()).result]).toEqual([401, { editor: id, want: "", tabs: { length: { closed: true } } }]);
  // Lifting the lock doesn't bring the old session back; signing in again does.
  await clearTries();
  expect((await visit("/_serverFn/x", session)).status).toBe(401);
  const again = await visit("/_serverFn/x", sent(await signIn("test-only")));
  expect([again.status, again.headers.has(LOGGED_OUT)]).toEqual([200, false]);
});

test("the question is only there while locked, and its answer gives the tries back", async () => {
  expect(await ask()).toEqual({ open: true });
  await failAll();
  expect(await ask()).toEqual({ question: "Which colour?" });
  expect(await ask("red")).toEqual({ ok: false, left: 4 });
  expect(await ask("  the BLUE. ")).toEqual({ ok: true, left: MAX_TRIES });
  expect((await signIn("test-only")).status).toBe(303);
});

test("five wrong answers close the question until the lock ends", async () => {
  await failAll();
  await Promise.all(Array.from({ length: 5 }, () => ask("red")));
  expect(await ask("the blue")).toEqual({ ok: false, left: 0 });
  expect((await signIn("test-only")).status).toBe(429);
});

test("signing in never leads to another site", async () => {
  for (const next of ["//evil.test", "/\\evil.test", "https://evil.test"]) expect((await signIn("test-only", next)).headers.get("location")).toBe("/");
});
