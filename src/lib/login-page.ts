/**
 * The page in front of the site: the password form, or, while the login is locked, a pair of eyes that watch the
 * visitor. Holding the locked page's button for HOLD_MS closes the eyes and asks the owner's question; the right
 * answer lights one mark per new try and brings the form back. Until then everything glitches like an old security camera.
 * Lightning splits the login page in two to reveal the locked screen, and strikes again as the halves slam shut:
 * drawn like an anime hit, with one inverted freeze-frame, speed lines and hard jolts, all in under a second. Plain HTML so none of the board's code is needed.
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
${locked ? `<script>try { new BroadcastChannel("glow-presence").postMessage("logout"); } catch {}</script>
<script>(${watch.toString()})(${Math.ceil(lockedMs)}, ${HOLD_MS}, ${MAX_TRIES});</script>` : ""}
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
    animation: rise .5s .6s ease-out both; }
  #static, #lines { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2; }
  #static { opacity: .08; image-rendering: pixelated; mix-blend-mode: screen; }
  #lines { background: repeating-linear-gradient(rgba(0,0,0,.38) 0 1px, transparent 1px 3px); }
  #lines::after { content: ""; position: absolute; inset: 0 0 auto; height: 22vh; background: linear-gradient(transparent, rgba(255,255,255,.07), transparent); animation: roll 6.5s linear infinite; }
  #caption, #hold b, #time, #question, #mercy strong, #mercy p, #reply { text-shadow: 0 0 14px rgba(255,255,255,.4); }
  #reply { color: #fff; }
  #door { width: 100%; max-width: 340px; display: flex; flex-direction: column; gap: 12px; animation: rise .4s .9s ease-out both; }
  #hold { position: relative; width: 100%; overflow: hidden; color: #fff; background: #000; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; }
  #hold span { position: absolute; inset: 0; background: #fff; transform: scaleX(0); transform-origin: left; }
  #hold b { position: relative; font-weight: inherit; color: #fff; mix-blend-mode: difference; }
  #question { font: 17px/1.45 Georgia, "Times New Roman", serif; opacity: 1; text-align: center; }
  #mercy { text-align: center; }
  #mercy strong { display: block; margin-bottom: 18px; font: 400 84px/1 Georgia, "Times New Roman", serif; font-variant-numeric: lining-nums tabular-nums; }
  #mercy .marks { gap: 14px; }
  #mercy p { margin: 18px 0 0; letter-spacing: .18em; text-transform: uppercase; font-size: 12px; }
  .rip { position: fixed; inset: 0; z-index: 5; overflow: hidden; }
  .half { position: absolute; inset: 0; filter: drop-shadow(0 0 1px #fff) drop-shadow(0 0 12px rgba(255,255,255,.8)); will-change: transform; }
  .piece { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; background: #000; }
  /* Difference: white on the canvas inverts the page under it. */
  .ink { position: absolute; inset: 0; width: 100%; height: 100%; mix-blend-mode: difference; }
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
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const started = performance.now() - (calm ? 0 : 3500), until = Date.now() + lockedMs;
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
  const words = caption.textContent ?? "";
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

  // The hit: two copies of the login page, cut along a bolt, blown apart or slammed together. One clock drives it all.
  type Point = [number, number];
  /** A jagged path between two points: the middle of every stretch is pushed aside, less for each smaller stretch. */
  function jag(from: Point, to: Point, push: number, steps: number): Point[] {
    if (!steps) return [from, to];
    const at = 0.35 + Math.random() * 0.3, side = Math.random() < 0.5 ? -1 : 1;
    const middle: Point = [from[0] + (to[0] - from[0]) * at + side * push * (0.5 + Math.random() * 0.5), from[1] + (to[1] - from[1]) * at];
    return [...jag(from, middle, push * 0.6, steps - 1), ...jag(middle, to, push * 0.6, steps - 1).slice(1)];
  }
  function hit(opening: boolean, reveal: () => void) {
    const edge = jag([56 + Math.random() * 8, 0], [36 + Math.random() * 8, 100], 13, 4);
    const forks = [2, 5, 7, 10, 12].map((at, i) => {
      const from = edge[at]!, side = i % 2 ? 1 : -1;
      return jag(from, [from[0] + side * (16 + Math.random() * 26), from[1] + 14 + Math.random() * 22], 5, 3);
    });
    const shards = Array.from({ length: 46 }, () => ({ from: edge[Math.random() * edge.length | 0]!, angle: Math.random() * 6.3, speed: 0.35 + Math.random() * 1.3, size: 5 + Math.random() ** 3 * 70, spin: (Math.random() - 0.5) * 50, thin: 0.2 + Math.random() * 0.5 }));

    const rip = document.createElement("div");
    rip.className = "rip";
    rip.inert = true;
    const sides = [0, 100].map(side => {
      const half = document.createElement("div"), piece = document.createElement("div"), page = get("login").cloneNode(true) as HTMLElement;
      half.className = "half"; piece.className = "piece";
      piece.style.clipPath = `polygon(${[[side, 0], ...edge, [side, 100]].map(([x, y]) => `${x}% ${y}%`).join(",")})`;
      page.hidden = false;
      page.querySelectorAll("i").forEach(mark => mark.classList.toggle("lit", !opening));
      page.querySelector(".small")!.textContent = `${opening ? 0 : tries} attempts left`;
      for (const part of [page, ...page.querySelectorAll("[id]")]) part.removeAttribute("id");
      piece.append(page); half.append(piece); rip.append(half);
      return half;
    });
    const canvas = document.createElement("canvas"), ink = canvas.getContext("2d")!;
    canvas.className = "ink";
    const w = canvas.width = innerWidth, h = canvas.height = innerHeight, far = Math.hypot(w, h), unit = Math.min(1, w / 900) * 0.5 + 0.5;
    rip.append(canvas);
    document.body.append(rip);

    /** A tapered, hard-edged bolt, inked like a drawing. */
    const stroke = (points: Point[], thick: number, taper: boolean) => {
      const width = points.map((_, i) => thick * (taper ? 1 - i / (points.length - 1) : 1) * (0.45 + Math.random() * 0.75));
      ink.beginPath();
      points.forEach(([x, y], i) => ink.lineTo(x / 100 * w - width[i]!, y / 100 * h));
      for (let i = points.length - 1; i >= 0; i--) ink.lineTo(points[i]![0] / 100 * w + width[i]!, points[i]![1] / 100 * h);
      ink.fill();
    };
    const bolt = (thick: number) => { stroke(edge, thick * unit, false); forks.forEach(fork => stroke(fork, thick * unit * 0.6, true)); };
    /** Speed lines rushing out of the middle. */
    const lines = (count: number, inner: number, fat: number) => {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * 6.284, spread = (0.003 + Math.random() ** 2 * 0.035) * fat, near = far * inner * (0.7 + Math.random() * 0.7);
        ink.beginPath();
        ink.moveTo(w / 2 + Math.cos(angle) * near, h / 2 + Math.sin(angle) * near);
        for (const a of [angle - spread, angle + spread]) ink.lineTo(w / 2 + Math.cos(a) * far, h / 2 + Math.sin(a) * far);
        ink.fill();
      }
    };
    const debris = (ms: number) => {
      const reach = far * 0.75 * (1 - Math.exp(-ms / 130)), shrink = Math.max(0, 1 - ms / 420);
      for (const { from, angle, speed, size, spin, thin } of shards) {
        ink.save();
        ink.translate(from[0] / 100 * w + Math.cos(angle) * reach * speed, from[1] / 100 * h + Math.sin(angle) * reach * speed);
        ink.rotate(angle + spin * ms / 1000);
        ink.beginPath(); ink.moveTo(size * shrink * 1.6, 0); ink.lineTo(-size * shrink, size * shrink * thin); ink.lineTo(-size * shrink * 0.5, -size * shrink * thin); ink.fill();
        ink.restore();
      }
    };
    const ring = (ms: number) => {
      const grown = 1 - Math.exp(-ms / 110), line = 46 * unit * (1 - ms / 260);
      if (line <= 0) return;
      ink.lineWidth = line; ink.beginPath(); ink.arc(w / 2, h / 2, far * 0.62 * grown, 0, 6.284); ink.stroke();
    };
    /** Hard jolts: a new place every other frame with nothing in between, dying away over `length`. */
    const jolt = (ms: number, length: number, zoom: number) => {
      const force = Math.max(0, 1 - ms / length) ** 1.4, throwBy = Math.max(44, Math.min(120, w * 0.085)) * force, way = () => (Math.random() < 0.5 ? -1 : 1) * (0.55 + Math.random() * 0.45);
      return force ? `translate(${way() * throwBy}px, ${way() * throwBy * 0.8}px) rotate(${way() * 5 * force}deg) scale(${1 + zoom * force})` : "";
    };
    const place = (apart: number) => sides.forEach((half, i) => {
      const side = i ? 1 : -1;
      half.style.transform = apart ? `translate(${side * 120 * apart}%, ${side * 14 * apart}%) rotate(${side * 32 * apart}deg) scale(${1 + apart * 0.5})` : "";
    });

    // Milliseconds: the bolt lands, the picture freezes inverted, then in white on black, then everything lets go.
    const land = opening ? 120 : 75, freeze = opening ? land + 35 : land, black = freeze + 70, go = black + 50, end = go + (opening ? 520 : 400);
    return new Promise<void>(resolve => {
      const start = performance.now();
      let drawn = -1, shown = false;
      const frame = (now: number) => {
        const t = Math.max(0, now - start), free = t - go;
        if (t >= end) { screen.style.transform = ""; rip.remove(); get("login").style.visibility = ""; return resolve(); }
        if (!opening && t < land) place(1 - (t / land) ** 2);
        if (!opening && t >= land) place(free > 0 && free < 110 ? 0.05 * Math.sin(free / 110 * Math.PI) : 0);
        if (opening && free > 0) place(1 - Math.max(0, 1 - free / 150) ** 3);
        if (!shown && t >= (opening ? go : freeze)) {
          shown = true;
          reveal();
          if (!opening) get("login").style.visibility = "hidden"; // not seen through the gap while the halves bounce
        }
        const step = t / 33 | 0;
        if (step !== drawn) {
          drawn = step;
          ink.clearRect(0, 0, w, h);
          ink.fillStyle = ink.strokeStyle = "#fff";
          rip.style.transform = "";
          sides.forEach(half => { half.style.filter = free <= 0 && t >= land || t < land && opening || (!opening && free > 110) ? "none" : ""; });
          if (t < land) { if (!opening) lines(60, 0.3, 0.7); }
          else if (t < freeze) bolt(5);
          else if (t < black) { // the one white frame
            ink.fillRect(0, 0, w, h);
            ink.fillStyle = "#000";
            lines(120, 0.24, 1.5); bolt(30);
            rip.style.transform = "scale(1.12) rotate(-2deg)";
          } else if (free <= 0) {
            lines(110, 0.2, 1.1); bolt(52);
            rip.style.transform = "scale(1.25) rotate(3deg)";
          } else {
            if (free < 230) lines(90 - free / 4 | 0, 0.22 + free / 420, 1 - free / 330);
            if (free < 130) bolt(44 * (1 - free / 130));
            ring(free); debris(free);
            if (opening) screen.style.transform = jolt(free, 480, 0.55);
            else rip.style.transform = jolt(free, 360, 0.3);
          }
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }
  if (!calm) void hit(true, () => { wide = 1; burstEnd = performance.now() + 350; });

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
    await wait(200);
    const marks = mercy.querySelectorAll("i");
    for (let i = 0; i < tries; i++) {
      marks[i]?.classList.add("lit");
      count.textContent = String(i + 1);
      await wait(Math.max(90, 480 / tries));
    }
    await wait(300);
    const reveal = () => { screen.hidden = snow.hidden = get("lines").hidden = true; get("login").hidden = false; };
    if (calm) reveal();
    else await hit(false, reveal);
    get<HTMLInputElement>("password").focus();
  }
}
