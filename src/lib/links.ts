/** Web addresses written in a note: "https://…", "http://…" or "www.…". */
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"']+[^\s<>"'.,;:!?)\]}]/gi;

export type FoundLink = { href: string; label: string };

export function findLinks(text: string, max = 6): FoundLink[] {
  const seen = new Set<string>();
  const links: FoundLink[] = [];
  for (const match of text.matchAll(LINK)) {
    const raw = match[0];
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let url: URL;
    try { url = new URL(href); } catch { continue; }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    const path = url.pathname === "/" ? "" : url.pathname;
    const label = (url.hostname.replace(/^www\./, "") + path).slice(0, 32) + ((url.hostname + path).length > 32 ? "…" : "");
    links.push({ href: url.href, label });
    if (links.length >= max) break;
  }
  return links;
}

/** Opens a link in a new tab without giving that page any access back to the board. */
export function openLink(href: string) {
  window.open(href, "_blank", "noopener,noreferrer");
}
