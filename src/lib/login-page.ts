/**
 * The page in front of the site: the password form, or, while the login is locked, a pair of eyes that watch the
 * visitor. Holding the locked page's button for HOLD_MS closes the eyes and asks the owner's question; the right
 * answer lights one mark per new try and brings the form back. Until then everything glitches like an old security camera. Plain HTML so none of the board's code is needed.
 */
import { MAX_TRIES } from "./login-lock";

const HOLD_MS = 13_000;

type Door = { next: string; left?: number; lockedMs?: number; error?: string };

export function loginPage(status: number, { next, left = MAX_TRIES, lockedMs = 0, error = "" }: Door) {
  const locked = lockedMs > 0;
  const marks = (lit: number) => Array.from({ length: MAX_TRIES }, (_, i) => `<i${i < lit ? ' class="lit"' : ""}></i>`).join("");
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Vas Hermeticum</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${STYLE}</style></head>
<body>
${locked ? LOCKED : ""}
<form id="login" class="card" method="post" action="/__login"${locked ? " hidden" : ""}>
  <h1>Vas Hermeticum</h1>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password"${locked ? "" : " autofocus"} required>
  <input type="hidden" name="next" value="${escapeHtml(next)}">
  ${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ""}
  ${locked || left < MAX_TRIES ? `<div class="marks" role="img" aria-label="Attempts left">${marks(locked ? MAX_TRIES : left)}</div>
  <p class="small">${locked ? MAX_TRIES : left} ${!locked && left === 1 ? "attempt" : "attempts"} left</p>` : ""}
  <button type="submit">Open board</button>
</form>
${locked ? `<script>(${watch.toString()})(${Math.ceil(lockedMs)}, ${HOLD_MS}, ${MAX_TRIES});</script>` : ""}
</body></html>`;
  const headers = new Headers({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-Frame-Options": "DENY" });
  if (locked) headers.set("Retry-After", String(Math.ceil(lockedMs / 1000)));
  return new Response(html, { status, headers });
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const eye = (id: string, place: string) => `<g transform="${place}">
  <clipPath id="${id}"><path class="lid"/></clipPath>
  <g clip-path="url(#${id})">
    <rect x="-100" y="-70" width="200" height="140" fill="url(#white)"/>
    <g class="iris">
      <circle r="33" fill="#000"/><circle r="32" fill="url(#glow)"/>
      <g class="turn"><circle r="22" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="15" stroke-dasharray=".7 2.4"/></g>
      <circle r="31.5" fill="none" stroke="#fff" stroke-width="1.4"/>
      <ellipse class="pupil" rx="6" ry="26" fill="#000"/>
      <circle cx="-9" cy="-12" r="2.6" fill="#fff"/>
    </g>
    <path class="lid shade" fill="none" stroke="#000" stroke-width="16" stroke-opacity=".55"/>
  </g>
  <path class="lid edge" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>
</g>`;

const LOCKED = `<canvas id="static" aria-hidden="true"></canvas><div id="lines" aria-hidden="true"></div>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="tear" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
  <feTurbulence id="bands" type="fractalNoise" baseFrequency="0.0008 0.045" numOctaves="2" result="noise"/>
  <feColorMatrix in="noise" values="2.4 0 0 0 -.7  0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 1" result="sideways"/>
  <feDisplacementMap id="shift" in="SourceGraphic" in2="sideways" scale="0" xChannelSelector="R" yChannelSelector="G"/>
</filter></svg>
<main id="locked">
  <svg id="eyes" viewBox="0 0 400 130" role="img" aria-label="A pair of eyes watching you">
    <defs>
      <radialGradient id="glow"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".6" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></radialGradient>
      <radialGradient id="white"><stop offset="0" stop-color="#4a4a4a"/><stop offset="1" stop-color="#0c0c0c"/></radialGradient>
    </defs>
    ${eye("left", "translate(100 65)")}
    ${eye("right", "translate(300 65) scale(-1 1)")}
  </svg>
  <p id="caption">There will be judgement for your actions</p>
  <div id="door">
    <button id="hold" type="button"><span></span><b>Im Sorry! Please have mercy i am but dust!!!!</b></button>
    <p id="time" class="small"></p>
  </div>
  <form id="ask" class="card" hidden>
    <label id="question" for="answer"></label>
    <input id="answer" name="answer" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="200" required>
    <p id="reply" class="error" role="alert" hidden></p>
    <button type="submit">Answer</button>
  </form>
  <div id="mercy" role="status" hidden><strong>0</strong><div class="marks">${"<i></i>".repeat(MAX_TRIES)}</div><p>more attempts</p></div>
</main>`;

const STYLE = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html { overflow-x: hidden; }
  [hidden] { display: none !important; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 16px; background: #000; color: #fff;
    font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
  .card { width: 100%; max-width: 300px; display: flex; flex-direction: column; gap: 12px; padding: 22px; border: 1px solid #fff;
    box-shadow: 0 0 10px rgba(255,255,255,.35); background: #000; }
  h1 { margin: 0; font-size: 13px; letter-spacing: .18em; text-transform: uppercase; font-weight: 600; }
  label { font-size: 12px; opacity: .8; }
  input { width: 100%; padding: 10px 12px; font: inherit; font-size: 16px; color: #fff; background: #000; border: 1px solid #fff; border-radius: 0; outline: none; }
  input:focus { box-shadow: 0 0 8px rgba(255,255,255,.5); }
  button { padding: 10px 12px; font: inherit; color: #000; background: #fff; border: 1px solid #fff; border-radius: 0; cursor: pointer; }
  button:hover, button:focus-visible { box-shadow: 0 0 10px rgba(255,255,255,.6); }
  button:disabled { opacity: .5; }
  .error { margin: 0; font-size: 12px; color: #ff9b9b; }
  .small { margin: 0; font-size: 12px; text-align: center; opacity: .65; font-variant-numeric: tabular-nums; }
  .marks { display: flex; justify-content: center; gap: 8px; }
  .marks i { width: 10px; height: 10px; border: 1px solid rgba(255,255,255,.4); transform: rotate(45deg); transition: background .3s, box-shadow .3s, border-color .3s; }
  .marks i.lit { background: #fff; border-color: #fff; box-shadow: 0 0 9px rgba(255,255,255,.8); }
  .rise { animation: rise .9s ease-out both; }
  #locked { width: 100%; max-width: 620px; display: flex; flex-direction: column; align-items: center; gap: 30px; }
  #eyes { width: 100%; overflow: visible; filter: drop-shadow(0 0 7px rgba(255,255,255,.55)) drop-shadow(0 0 30px rgba(255,255,255,.22)); transition: filter .5s; }
  #eyes.angry { filter: drop-shadow(0 0 9px rgba(255,255,255,.9)) drop-shadow(0 0 38px rgba(255,255,255,.45)); }
  .turn { animation: turn 40s linear infinite; }
  #caption { margin: 0; max-width: 100%; text-align: center; font: 500 clamp(15px, 4vw, 20px)/1.5 Georgia, "Times New Roman", serif; letter-spacing: .12em;
    animation: rise 2.4s 1.8s ease-out both; }
  #static, #lines { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2; }
  #static { opacity: .08; image-rendering: pixelated; mix-blend-mode: screen; }
  #lines { background: repeating-linear-gradient(rgba(0,0,0,.38) 0 1px, transparent 1px 3px); }
  #lines::after { content: ""; position: absolute; inset: 0 0 auto; height: 22vh; background: linear-gradient(transparent, rgba(255,255,255,.07), transparent); animation: roll 6.5s linear infinite; }
  #caption, #hold b, #time, #question, #mercy strong, #mercy p, #reply { text-shadow: 0 0 14px rgba(255,255,255,.4); }
  #reply { color: #fff; }
  #door { width: 100%; max-width: 340px; display: flex; flex-direction: column; gap: 12px; animation: rise 1.6s 3s ease-out both; }
  #hold { position: relative; width: 100%; overflow: hidden; color: #fff; background: #000; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; }
  #hold span { position: absolute; inset: 0; background: #fff; transform: scaleX(0); transform-origin: left; }
  #hold b { position: relative; font-weight: inherit; color: #fff; mix-blend-mode: difference; }
  #question { font: 17px/1.45 Georgia, "Times New Roman", serif; opacity: 1; text-align: center; }
  #mercy { text-align: center; }
  #mercy strong { display: block; margin-bottom: 18px; font: 400 84px/1 Georgia, "Times New Roman", serif; font-variant-numeric: lining-nums tabular-nums; }
  #mercy .marks { gap: 14px; }
  #mercy p { margin: 18px 0 0; letter-spacing: .18em; text-transform: uppercase; font-size: 12px; }
  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  @keyframes roll { from { transform: translateY(-22vh); } to { transform: translateY(100vh); } }
  @keyframes turn { to { transform: rotate(360deg); } }
`;

/** Runs in the visitor's browser, sent as text: it may only use its own arguments and the page. */
function watch(lockedMs: number, holdMs: number, tries: number) {
  const get = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
  const eyes = get<SVGSVGElement>("eyes"), hold = get<HTMLButtonElement>("hold"), fill = hold.querySelector("span")!;
  const askForm = get<HTMLFormElement>("ask"), answer = get<HTMLInputElement>("answer"), reply = get("reply");
  const lids = document.querySelectorAll(".lid"), irises = document.querySelectorAll(".iris"), pupils = document.querySelectorAll(".pupil");
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  // The eyes: they open slowly, follow the pointer, blink now and then, and close as the button is held.
  const started = performance.now(), until = Date.now() + lockedMs;
  let open = 0, wide = 0, x = 0, y = 0, aimX = 0, aimY = 0, lastMove = -9e9, nextBlink = started + 7000, nextGlance = 0;
  let held = 0, holding = false, last = started, stage: "locked" | "asking" | "asked" | "forgiven" = "locked";
  addEventListener("pointermove", event => {
    const box = eyes.getBoundingClientRect();
    aimX = Math.max(-1, Math.min(1, (event.clientX - box.left - box.width / 2) / (innerWidth / 2)));
    aimY = Math.max(-1, Math.min(1, (event.clientY - box.top - box.height / 2) / (innerHeight / 2)));
    lastMove = performance.now();
  });

  // The glitch: constant static, and now and then a short, small tear that also garbles a few
  // letters. A little stronger as the button is held and when the eyes are angry. Black and white only. The static never flashes the screen.
  const screen = get("locked"), snow = get<HTMLCanvasElement>("static"), pen = snow.getContext("2d"), caption = get("caption");
  const words = caption.textContent ?? "", calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let burstEnd = 0, nextBurst = started + 1500, nextFrame = 0, garbled = false;
  snow.width = 240; snow.height = 160;
  function glitch(now: number) {
    if (now < nextFrame || !pen) return;
    nextFrame = now + 55;
    const grain = pen.createImageData(snow.width, snow.height), pixels = new Uint32Array(grain.data.buffer);
    for (let i = 0; i < pixels.length; i++) { const v = Math.random() * 256 | 0; pixels[i] = 0xff000000 | v << 16 | v << 8 | v; }
    pen.putImageData(grain, 0, 0);
    if (calm) return;
    const size = Math.max(0.4, Math.min(1, innerWidth / 900)); // gentler on small screens
    const strain = stage === "locked" ? Math.min(1, held / holdMs) : 0;
    if (now > nextBurst) {
      burstEnd = now + 80 + Math.random() * 140;
      nextBurst = burstEnd + (2500 + Math.random() * 4500) * (1 - strain * 0.5);
    }
    const power = wide > 0.6 ? 0.35 : now < burstEnd ? 0.12 + Math.random() * 0.18 + strain * 0.1 : 0;
    snow.style.opacity = String(0.08 + strain * 0.03 + power * 0.06);
    screen.style.filter = power ? "url(#tear)" : "";
    if (power) {
      get("bands").setAttribute("seed", String(Math.random() * 999 | 0));
      get("shift").setAttribute("scale", String(power * size * 95));
    }
    if (power && !garbled) caption.style.height = `${caption.offsetHeight}px`; // garbled words may wrap: nothing below moves
    if (power || garbled) caption.textContent = power ? words.replace(/\S/g, c => Math.random() < power * 0.22 ? "#%&/\\|<>_=X01"[Math.random() * 13 | 0]! : c) : words;
    if (!power) caption.style.height = "";
    garbled = power > 0;
    eyes.style.transform = power ? `translateX(${(Math.random() - 0.5) * power * size * 22}px) scale(${1 + wide * size * 0.12}) skewX(${(Math.random() - 0.5) * power * 14}deg)` : "";
  }

  function draw(now: number) {
    if (screen.hidden) return;
    glitch(now);
    const passed = Math.min(100, now - last);
    last = now;
    if (stage === "locked") {
      held = holding ? held + passed : Math.max(0, held - passed * 6);
      fill.style.transform = `scaleX(${Math.min(1, held / holdMs)})`;
      if (held >= holdMs) void showQuestion();
    }
    let target = now - started < 700 ? 0 : 1;
    if (stage === "locked") target *= 1 - 0.94 * Math.min(1, held / holdMs);
    if (stage === "asking") target = 0.06;
    if (stage === "asked") target = 0.5;
    if (stage === "forgiven") target = 0;
    if (now > nextBlink) { target = 0; if (now > nextBlink + 130) nextBlink = now + 2500 + Math.random() * 6000; }
    const speed = now - started < 3500 ? 420 : 60;
    open += (Math.max(target, wide * 1.25) - open) * (1 - Math.exp(-passed / speed));
    wide = Math.max(0, wide - passed / 1100);
    eyes.classList.toggle("angry", wide > 0.3);
    if (now - lastMove > 3500 && now > nextGlance) { // nobody moves: stare straight ahead, with small glances
      const straight = Math.random() < 0.6;
      aimX = straight ? 0 : Math.random() - 0.5; aimY = straight ? 0.1 : (Math.random() - 0.5) * 0.6;
      nextGlance = now + 1200 + Math.random() * 2600;
    }
    const ease = 1 - Math.exp(-passed / 90);
    x += (aimX * 24 - x) * ease; y += (aimY * 11 - y) * ease;
    const between = (shut: number, wideOpen: number) => (shut + (wideOpen - shut) * open).toFixed(2);
    const path = `M-84 -20C-44 ${between(16, -58)} 24 ${between(30, -34)} 78 26C34 ${between(34, 44)} -48 ${between(22, 40)} -84 -20Z`;
    lids.forEach(lid => lid.setAttribute("d", path));
    irises.forEach((iris, i) => iris.setAttribute("transform", `translate(${(i ? -x : x).toFixed(2)} ${(y + 1).toFixed(2)})`));
    pupils.forEach(pupil => pupil.setAttribute("rx", (6 - wide * 3.5 + Math.sin(now / 1700)).toFixed(2)));
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);

  function tick() {
    const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    get("time").textContent = "Locked for " + [seconds / 3600, seconds / 60 % 60, seconds % 60].map(n => String(Math.floor(n)).padStart(2, "0")).join(":");
    if (!seconds && stage === "locked") location.replace(next());
  }
  const next = () => document.querySelector<HTMLInputElement>("input[name=next]")!.value;
  tick();
  setInterval(tick, 1000);

  // Holding the button.
  const press = () => { if (stage === "locked") holding = true; };
  const release = () => { if (holding && held < 600) wide = 1; holding = false; };
  hold.addEventListener("pointerdown", event => { if (event.button === 0) { hold.setPointerCapture(event.pointerId); press(); } });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) hold.addEventListener(name, release);
  hold.addEventListener("contextmenu", event => event.preventDefault());
  hold.addEventListener("keydown", event => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); press(); } });
  hold.addEventListener("keyup", release);
  document.addEventListener("visibilitychange", release);

  async function showQuestion() {
    stage = "asking"; holding = false;
    const got = await fetch("/__login/ask", { cache: "no-store" }).then(res => res.json()).catch(() => ({})) as { open?: boolean; question?: string };
    if (got.open) return location.replace(next());
    if (!got.question) { stage = "locked"; held = 0; wide = 1; return; }
    get("question").textContent = got.question;
    get("caption").hidden = get("door").hidden = true;
    askForm.hidden = false;
    askForm.classList.add("rise");
    stage = "asked";
    answer.focus();
  }

  askForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = askForm.querySelector("button")!;
    button.disabled = true;
    const got = await fetch("/__login/ask", { method: "POST", body: new FormData(askForm) }).then(res => res.json()).catch(() => ({ error: true })) as { open?: boolean; ok?: boolean; left?: number; error?: boolean };
    if (got.open) return location.replace(next());
    if (got.ok) return forgive();
    button.disabled = got.left === 0;
    if (!got.error) { wide = 1; answer.value = ""; }
    reply.hidden = false;
    reply.textContent = got.error ? "Could not check the answer. Try again."
      : got.left ? `That is not the answer. ${got.left} ${got.left === 1 ? "answer" : "answers"} left.` : "No answers left. The lock stays until its time is up.";
  });

  async function forgive() {
    stage = "forgiven";
    askForm.hidden = true;
    const mercy = get("mercy"), count = mercy.querySelector("strong")!;
    mercy.hidden = false;
    mercy.classList.add("rise");
    await wait(700);
    const marks = mercy.querySelectorAll("i");
    for (let i = 0; i < tries; i++) {
      marks[i]?.classList.add("lit");
      count.textContent = String(i + 1);
      await wait(Math.max(190, 1400 / tries));
    }
    await wait(1500);
    screen.hidden = snow.hidden = get("lines").hidden = true;
    const login = get("login");
    login.hidden = false;
    login.classList.add("rise");
    get<HTMLInputElement>("password").focus();
  }
}
