import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { withPassword } from "@/lib/site-password";

const SITE = "https://board.test";
const open = vi.fn(async () => new Response("board", { headers: { "content-type": "text/html" } }));
// A stand-in request: jsdom setups may refuse to set the cookie header on a real one.
const visit = (path: string, cookie = "") => withPassword(
  { url: SITE + path, method: "GET", headers: { get: (name: string) => (name === "cookie" ? cookie : null) } } as unknown as Request, open);
const signIn = (password: string, next = "/") => withPassword(
  { url: `${SITE}/__login`, method: "POST", headers: { get: () => null }, formData: async () => new Map([["password", password], ["next", next]]) } as unknown as Request, open);
const cookies = (response: Response) => response.headers.getSetCookie();
const sent = (response: Response) => cookies(response).map(c => c.split(";")[0]).join("; ");

beforeEach(() => { vi.stubEnv("SITE_PASSWORD", "test-only"); open.mockClear(); });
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
});
