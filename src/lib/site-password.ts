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
 */
const PASS = "glow_pass";
const SESSION = "glow_session";
const LOGIN_PATH = "/__login";
const SERVER_FN_PATH = "/_serverFn/";
const PASS_SECONDS = 60;

export async function withPassword(request: Request, open: () => Promise<Response>): Promise<Response> {
  const password = process.env["SITE_PASSWORD"];
  if (!password) return open();
  const url = new URL(request.url);
  const flags = `; Path=/; HttpOnly; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`;

  if (url.pathname === LOGIN_PATH && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const next = safeNext(String(form?.get("next") ?? "/"));
    if (sameText(String(form?.get("password") ?? ""), password)) {
      const expires = String(Date.now() + PASS_SECONDS * 1000);
      const headers = new Headers({ Location: next, "cache-control": "no-store" });
      headers.append("Set-Cookie", `${PASS}=${expires}.${await sign(password, `pass ${expires}`)}; Max-Age=${PASS_SECONDS}${flags}`);
      headers.append("Set-Cookie", `${SESSION}=${await sign(password, "session")}${flags}`);
      return new Response(null, { status: 303, headers });
    }
    // Slow down guessing.
    await new Promise(resolve => setTimeout(resolve, 800));
    return loginPage(401, true, next);
  }

  if (url.pathname.startsWith(SERVER_FN_PATH)) {
    return sameText(readCookie(request, SESSION), await sign(password, "session")) ? open() : loginPage(401, false, "/");
  }

  const [expires = "", signature = ""] = readCookie(request, PASS).split(".");
  if (!(Number(expires) > Date.now()) || !sameText(signature, await sign(password, `pass ${expires}`))) {
    return loginPage(401, false, url.pathname + url.search);
  }
  const page = await open();
  const headers = new Headers(page.headers);
  headers.append("Set-Cookie", `${PASS}=; Max-Age=0${flags}`);
  headers.set("cache-control", "no-store"); // a kept copy would open without the password
  return new Response(page.body, { status: page.status, statusText: page.statusText, headers });
}

function loginPage(status: number, wrong: boolean, next: string) {
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Vas Hermeticum</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 16px; background: #000; color: #fff;
    font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
  form { width: 100%; max-width: 300px; display: flex; flex-direction: column; gap: 12px; padding: 22px; border: 1px solid #fff;
    box-shadow: 0 0 10px rgba(255,255,255,.35); background: #000; }
  h1 { margin: 0; font-size: 13px; letter-spacing: .18em; text-transform: uppercase; font-weight: 600; }
  label { font-size: 12px; opacity: .8; }
  input { width: 100%; padding: 10px 12px; font: inherit; font-size: 16px; color: #fff; background: #000; border: 1px solid #fff; border-radius: 0; outline: none; }
  input:focus { box-shadow: 0 0 8px rgba(255,255,255,.5); }
  button { padding: 10px 12px; font: inherit; color: #000; background: #fff; border: 1px solid #fff; cursor: pointer; }
  button:hover { box-shadow: 0 0 10px rgba(255,255,255,.6); }
  .error { margin: 0; font-size: 12px; color: #ff9b9b; }
</style></head>
<body>
<form method="post" action="${LOGIN_PATH}">
  <h1>Vas Hermeticum</h1>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" autofocus required>
  <input type="hidden" name="next" value="${escapeHtml(safeNext(next))}">
  ${wrong ? '<p class="error" role="alert">That password is not right. Try again.</p>' : ""}
  <button type="submit">Open board</button>
</form>
</body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
}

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
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith(LOGIN_PATH) ? next : "/";
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Compares without stopping at the first different character, so timing reveals nothing. */
function sameText(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
