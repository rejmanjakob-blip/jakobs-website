/**
 * The picture side of mirroring (transport: mirror-link.ts). The recorder describes everything the working screen has
 * drawn and then only what changes; the player rebuilds it in a frame of the same size, so menus, typing, scrolling,
 * hovering and the page's position look the same there. Pictures travel as short keys: the other screen already has them.
 */
/** [id, text] or [id, tag, attributes, children, is svg] */
type Packed = [number, string] | [number, string, Record<string, string>, Packed[], 0 | 1];
type Value = { v?: string; c?: boolean };
/** kind: 0 no pointer, 1 mouse, 2 finger. */
export type Pointer = { x: number; y: number; down: boolean; kind: 0 | 1 | 2 };
export type Batch = {
  size?: { w: number; h: number; hover: boolean; coarse: boolean };
  html?: Record<string, string>;
  tree?: Packed;
  kids?: [number, (number | Packed)[]][];
  attrs?: [number, string, string | null][];
  text?: [number, string][];
  values?: [number, Value][];
  scroll?: [number, number, number][];
  animations?: [number, string, number][];
  pointer?: Pointer;
  hover?: number;
  focus?: [number, boolean] | null;
  picture?: [string, string];
};

const PICTURE = /data:[^"')\s]{2000,}/g;
/** Short stand-in for a picture; the same on every device. */
export function pictureKey(data: string): string {
  let a = 0x811c9dc5, b = 0x1000193;
  for (let i = 0; i < data.length; i++) { const c = data.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
  return `${data.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}
const drawn = (node: Node): node is Element | Text => node.nodeType === 3 || (node.nodeType === 1 && (node as Element).localName !== "script");
const carried = (name: string) => name !== "autofocus" && !name.startsWith("on");
const FIELDS = "input, textarea, select";

export function createRecorder(win: Window = window) {
  const doc = win.document;
  const ids = new WeakMap<Node, number>();
  let last = 0;
  const pictures = new Map<string, string>(), keys = new Map<string, string>();
  const values = new WeakMap<Element, string>();
  const sent = new WeakMap<Element, Map<string, string>>();
  const scrolled = new Set<Element>();
  const fresh = new Set<Node>(); // described since the last batch, contents and all
  let pointer: Pointer = { x: 0, y: 0, down: false, kind: 0 }, over: Element | null = null;
  let toldPointer = "", toldHover = 0, toldFocus = "", toldSize = "", toldHtml = "";

  const short = (value: string) => value.length < 2000 ? value : value.replace(PICTURE, data => {
    let key = keys.get(data);
    if (!key) { key = pictureKey(data); keys.set(data, key); pictures.set(key, data); }
    return `mirror:${key}`;
  });
  const attributes = (el: Element) => {
    const out: Record<string, string> = {};
    for (const { name, value } of el.attributes) if (carried(name)) out[name] = short(value);
    return out;
  };
  const pack = (node: Element | Text): Packed => {
    let id = ids.get(node);
    if (!id) ids.set(node, id = ++last);
    if (node.nodeType === 3) return [id, (node as Text).data];
    const el = node as Element, attrs = attributes(el);
    fresh.add(el);
    sent.set(el, new Map(Object.entries(attrs)));
    values.delete(el);
    if (el.scrollTop || el.scrollLeft) scrolled.add(el);
    return [id, el.localName, attrs, [...el.childNodes].filter(drawn).map(pack), el.namespaceURI === "http://www.w3.org/2000/svg" ? 1 : 0];
  };
  const forget = (node: Node) => { ids.delete(node); node.childNodes.forEach(forget); };

  const readValues = (): [number, Value][] => {
    const out: [number, Value][] = [];
    for (const field of doc.body.querySelectorAll<HTMLInputElement>(FIELDS)) {
      const id = ids.get(field);
      if (!id) continue;
      const value: Value = field.type === "checkbox" || field.type === "radio" ? { c: field.checked } : { v: field.type === "password" ? "" : field.value };
      const now = JSON.stringify(value);
      if (values.get(field) === now) continue;
      values.set(field, now);
      out.push([id, value]);
    }
    return out;
  };
  /** What is not in the page's markup: field contents, scroll positions, pointer, focus, window size, animation phase. */
  const rest = (batch: Batch, all: boolean) => {
    const add = <K extends keyof Batch>(key: K, list: NonNullable<Batch[K]>) => { if ((list as unknown[]).length) batch[key] = list; };
    const size = { w: win.innerWidth, h: win.innerHeight, hover: win.matchMedia("(hover: hover)").matches, coarse: win.matchMedia("(pointer: coarse)").matches };
    if (all || JSON.stringify(size) !== toldSize) { batch.size = size; toldSize = JSON.stringify(size); }
    const html = attributes(doc.documentElement);
    if (all || JSON.stringify(html) !== toldHtml) { batch.html = html; toldHtml = JSON.stringify(html); }
    add("values", readValues());
    add("scroll", [...scrolled].flatMap(el => { const id = ids.get(el); return id && el.isConnected ? [[id, el.scrollTop, el.scrollLeft] as [number, number, number]] : []; }));
    scrolled.clear();
    if (fresh.size && typeof doc.getAnimations === "function") {
      add("animations", doc.getAnimations().flatMap(animation => {
        const effect = animation.effect as KeyframeEffect | null, name = (animation as CSSAnimation).animationName;
        const id = effect?.target && !effect.pseudoElement && fresh.has(effect.target) ? ids.get(effect.target) : 0;
        return id && name && typeof animation.currentTime === "number" ? [[id, name, Math.round(animation.currentTime)] as [number, string, number]] : [];
      }));
    }
    fresh.clear();
    if (all || JSON.stringify(pointer) !== toldPointer) { batch.pointer = { ...pointer }; toldPointer = JSON.stringify(pointer); }
    let under = pointer.kind === 1 || pointer.down ? over : null;
    while (under && !ids.has(under)) under = under.parentElement;
    const hover = under ? ids.get(under)! : 0;
    if (all || hover !== toldHover) { batch.hover = hover; toldHover = hover; }
    const active = doc.activeElement, id = active && active !== doc.body ? ids.get(active) : 0;
    const focus: [number, boolean] | null = id ? [id, active!.matches(":focus-visible")] : null;
    if (all || JSON.stringify(focus) !== toldFocus) { batch.focus = focus; toldFocus = JSON.stringify(focus); }
  };

  let records: MutationRecord[] = [];
  const observer = new MutationObserver(list => { records.push(...list); });
  observer.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const move = (event: PointerEvent) => {
    pointer = { x: Math.round(event.clientX), y: Math.round(event.clientY), down: event.type !== "pointerup" && event.type !== "pointercancel" && event.buttons > 0, kind: event.pointerType === "mouse" ? 1 : 2 };
    over = event.target instanceof Element ? event.target : null;
  };
  const gone = (event: PointerEvent) => { if (!event.relatedTarget && event.pointerType === "mouse") pointer = { ...pointer, kind: 0 }; };
  const scroll = (event: Event) => { if (event.target instanceof Element) scrolled.add(event.target); };
  const moves = ["pointermove", "pointerdown", "pointerup", "pointercancel"] as const;
  moves.forEach(name => win.addEventListener(name, move, { capture: true, passive: true }));
  win.addEventListener("pointerout", gone, { capture: true, passive: true });
  doc.addEventListener("scroll", scroll, { capture: true, passive: true });

  /** Everything that changed since the last call, or null. */
  const changes = (): Batch | null => {
    const batch: Batch = {};
    const parents = new Set<Node>(), attrs = new Map<Element, Set<string>>(), texts = new Set<Text>(), removed: Node[] = [];
    records.push(...observer.takeRecords());
    const news = records;
    records = [];
    for (const record of news) {
      if (record.type === "childList") { parents.add(record.target); removed.push(...record.removedNodes); }
      else if (record.type === "characterData") texts.add(record.target as Text);
      else { const el = record.target as Element; if (!attrs.has(el)) attrs.set(el, new Set()); attrs.get(el)!.add(record.attributeName!); }
    }
    for (const node of removed) if (!node.isConnected) forget(node);
    const known = (node: Node) => node.isConnected && ids.has(node);
    const already = new Set([...parents].filter(known));
    const kids: Batch["kids"] = [];
    for (const parent of already) {
      if (fresh.has(parent)) continue; // packed whole with its own parent just now
      kids.push([ids.get(parent)!, [...parent.childNodes].filter(drawn).map(child => ids.get(child) ?? pack(child))]);
    }
    if (kids.length) batch.kids = kids;
    const changed: Batch["attrs"] = [];
    for (const [el, names] of attrs) {
      if (!known(el) || fresh.has(el)) continue;
      const before = sent.get(el)!;
      for (const name of names) {
        if (!carried(name)) continue;
        const raw = el.getAttribute(name), value = raw === null ? null : short(raw);
        if (value === (before.get(name) ?? null)) continue;
        if (value === null) before.delete(name); else before.set(name, value);
        changed.push([ids.get(el)!, name, value]);
      }
    }
    if (changed.length) batch.attrs = changed;
    const text = [...texts].filter(node => known(node) && !fresh.has(node.parentNode!)).map(node => [ids.get(node)!, node.data] as [number, string]);
    if (text.length) batch.text = text;
    rest(batch, false);
    return Object.keys(batch).length ? batch : null;
  };
  return {
    changes,
    /** The whole screen, for someone who just started watching. Call changes() first and give that to the others. */
    everything: (): Batch => { const batch: Batch = { tree: pack(doc.body) }; rest(batch, true); return batch; },
    picture: (key: string) => pictures.get(key),
    stop: () => {
      observer.disconnect();
      moves.forEach(name => win.removeEventListener(name, move, { capture: true }));
      win.removeEventListener("pointerout", gone, { capture: true });
      doc.removeEventListener("scroll", scroll, { capture: true });
    },
  };
}
export type Recorder = ReturnType<typeof createRecorder>;

/** Styles as they are on the working screen: its hover and touch abilities, and marks instead of the real pointer and focus. */
export function mirrorStyles(css: string, { hover, coarse }: { hover: boolean; coarse: boolean }): string {
  const when = (yes: boolean) => yes ? "(min-width:0px)" : "(max-width:0px)";
  return css
    .replace(/\(\s*(?:any-)?hover\s*:\s*(hover|none)\s*\)/g, (_, kind) => when((kind === "hover") === hover))
    .replace(/\(\s*(?:any-)?pointer\s*:\s*(coarse|fine)\s*\)/g, (_, kind) => when((kind === "coarse") === coarse))
    .replace(/(?<!\\):(hover|active|focus-visible|focus-within|focus)(?![\w-])/g, "[data-m-$1]");
}

/** Rebuilds the working screen in `doc`. `missing` is called for pictures this device doesn't have. */
export function createPlayer(doc: Document, pictures: (key: string) => string | undefined, missing: (key: string) => void) {
  const nodes = new Map<number, Node>(), numbers = new WeakMap<Node, number>();
  const waiting = new Map<string, [Element, string, string][]>();
  const received = new Map<string, string>();
  let hovered = 0, pressed = false;

  const setAttribute = (el: Element, name: string, value: string | null) => {
    if (value === null) return el.removeAttribute(name);
    const full = value.replace(/mirror:([\w-]+)/g, (whole, key: string) => {
      const data = received.get(key) ?? pictures(key);
      if (data) return data;
      if (!waiting.has(key)) { waiting.set(key, []); missing(key); }
      waiting.get(key)!.push([el, name, value]);
      return whole;
    });
    try { if (full.includes("mirror:")) el.removeAttribute(name); else el.setAttribute(name, full); } catch { /* A name only the parser accepts. */ }
  };
  const remember = (id: number, node: Node) => { nodes.set(id, node); numbers.set(node, id); return node; };
  const build = (packed: Packed): Node => {
    const [id, name, attrs, children, svg] = packed as [number, string, Record<string, string> | undefined, Packed[], 0 | 1];
    if (!attrs) return remember(id, doc.createTextNode(name));
    const el = svg ? doc.createElementNS("http://www.w3.org/2000/svg", name) : doc.createElement(name);
    for (const [key, value] of Object.entries(attrs)) setAttribute(el, key, value);
    children.forEach(child => el.append(build(child)));
    return remember(id, el);
  };
  const place = (parent: Node, wanted: Node[]) => {
    const keep = new Set(wanted), removed = [...parent.childNodes].filter(child => !keep.has(child));
    removed.forEach(child => parent.removeChild(child));
    // Moved only when out of place: putting a node back would restart its animations.
    let next = parent.firstChild;
    for (const node of wanted) { if (node === next) next = next.nextSibling; else parent.insertBefore(node, next); }
    return removed;
  };
  const drop = (node: Node) => { const id = numbers.get(node); if (id && nodes.get(id) === node) nodes.delete(id); node.childNodes.forEach(drop); };
  const mark = (name: string, from: Node | undefined, chain = true) => {
    const on = new Set<Element>();
    for (let el = from as Element | null | undefined; el && el.nodeType === 1; el = chain ? el.parentElement : null) on.add(el);
    doc.querySelectorAll(`[${name}]`).forEach(el => { if (!on.has(el)) el.removeAttribute(name); });
    on.forEach(el => el.setAttribute(name, ""));
  };

  return {
    /** Throws when a change doesn't fit what is on screen: ask for everything again. */
    apply(batch: Batch) {
      if (batch.picture) {
        const [key, data] = batch.picture;
        received.set(key, data);
        const again = waiting.get(key) ?? [];
        waiting.delete(key);
        for (const [el, name, value] of again) setAttribute(el, name, value);
      }
      if (batch.html) {
        const html = doc.documentElement;
        for (const { name } of [...html.attributes]) if (!(name in batch.html) && !name.startsWith("data-m-")) html.removeAttribute(name);
        for (const [name, value] of Object.entries(batch.html)) setAttribute(html, name, value);
      }
      if (batch.tree) {
        nodes.clear(); waiting.clear(); hovered = 0;
        const body = build(batch.tree) as HTMLElement;
        doc.body.replaceWith(body);
      }
      const removed: Node[] = [];
      for (const [id, list] of batch.kids ?? []) {
        const parent = nodes.get(id);
        if (!parent) throw new Error("lost track");
        removed.push(...place(parent, list.map(item => {
          const node = typeof item === "number" ? nodes.get(item) : build(item);
          if (!node) throw new Error("lost track");
          return node;
        })));
      }
      removed.forEach(node => { if (!node.isConnected) drop(node); });
      for (const [id, name, value] of batch.attrs ?? []) { const el = nodes.get(id); if (el) setAttribute(el as Element, name, value); }
      for (const [id, text] of batch.text ?? []) { const node = nodes.get(id); if (node) (node as Text).data = text; }
      for (const [id, { v, c }] of batch.values ?? []) {
        const field = nodes.get(id) as HTMLInputElement | undefined;
        if (!field) continue;
        if (v !== undefined && field.value !== v) field.value = v;
        if (c !== undefined) field.checked = c;
      }
      for (const [id, top, left] of batch.scroll ?? []) { const el = nodes.get(id) as Element | undefined; if (el) { el.scrollTop = top; el.scrollLeft = left; } }
      for (const [id, name, time] of batch.animations ?? []) {
        const running = (nodes.get(id) as Element | undefined)?.getAnimations?.().find(animation => (animation as CSSAnimation).animationName === name);
        if (running) running.currentTime = time;
      }
      if (batch.hover !== undefined) { hovered = batch.hover; mark("data-m-hover", nodes.get(hovered)); }
      if (batch.pointer) pressed = batch.pointer.down;
      if (batch.pointer || batch.hover !== undefined) mark("data-m-active", pressed ? nodes.get(hovered) : undefined);
      if (batch.focus !== undefined) {
        const el = batch.focus ? nodes.get(batch.focus[0]) : undefined;
        mark("data-m-focus", el, false); mark("data-m-focus-within", el); mark("data-m-focus-visible", batch.focus?.[1] ? el : undefined, false);
      }
    },
  };
}
