// Small DOM helpers shared by the canvas and its hosts: h(), escaping, debouncing, the stroke icons.
// Browser APIs only; no framework, no dependency.
export type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;

/** Tiny DOM builder: h("div.cls#id", {attrs}, ...children). */
export function h<K extends keyof HTMLElementTagNameMap>(
  spec: K | string,
  attrs?: Attrs | null,
  ...kids: (Node | string | null | undefined | false)[]
): HTMLElement {
  const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(spec);
  const el = document.createElement((m && m[1]) || "div");
  if (m && m[2]) {
    for (const part of m[2].match(/[.#][\w-]+/g) || []) {
      if (part[0] === ".") el.classList.add(part.slice(1));
      else el.id = part.slice(1);
    }
  }
  if (attrs) {
    for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
      else if (k === "html") el.innerHTML = String(v);
      else if (k === "text") el.textContent = String(v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const k of kids) if (k != null && k !== false) el.append(k);
  return el;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]);
}
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t = 0;
  let args: A | null = null;
  const run = () => {
    clearTimeout(t);
    const a = args;
    args = null;
    if (a) fn(...a);
  };
  const d = (...a: A) => {
    clearTimeout(t);
    args = a;
    t = window.setTimeout(run, ms);
  };
  /** Runs the pending call (if any) now. */
  d.flush = run;
  return d;
}

/** Stroke icons (24x24 viewBox). */
const ICON_PATHS: Record<string, string> = {
  menu: "M4 6h16M4 12h16M4 18h16",
  more: "M12 5h.01M12 12h.01M12 19h.01",
  close: "M6 6l12 12M18 6L6 18",
  back: "M15 5l-7 7 7 7",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M5 12l7 7 7-7",
  chev: "M9 6l6 6-6 6",
  chevDown: "M6 9l6 6 6-6",
  send: "M4 12l16-8-6 16-3-7-7-1z",
  attach: "M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7",
  chat: "M4 5h16v11H9l-5 4z",
  term: "M4 4h16v16H4zM7 9l3 3-3 3M12 15h5",
  folder: "M3 6h6l2 2h10v11H3z",
  file: "M6 3h8l5 5v13H6zM14 3v5h5",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  link: "M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1",
  git: "M6 3v12M6 15a3 3 0 103 3M18 9a3 3 0 10-3-3M18 9c0 6-9 3-9 9",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  check: "M5 12l5 5 9-10",
  plus: "M12 5v14M5 12h14",
  refresh: "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  wrap: "M4 6h16M4 12h13a3 3 0 010 6h-4l2-2m-2 2l2 2M4 18h5",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  bolt: "M13 3L5 13h6l-1 8 8-10h-6z",
  bell: "M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4",
  sun: "M12 7a5 5 0 100 10 5 5 0 000-10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2",
  play: "M8 5l11 7-11 7z",
  history: "M3 12a9 9 0 103-6.7L3 8M3 3v5h5M12 7v5l3 3",
  info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5v.01",
  stop: "M7 7h10v10H7z",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M18 10h-.01M7 14h10",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  eraser: "M8 20h12M5 15l9-9 5 5-8 8H8z",
  compress: "M4 9h16M4 15h16M12 3v4M10 5l2 2 2-2M12 21v-4M10 19l2-2 2 2",
  plan: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  pin: "M9 4h6l-1 6 3 3H7l3-3zM12 13v8",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4",
  mic: "M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3M9 21h6",
  headset: "M4 15v-3a8 8 0 0116 0v3M4 14h3v6H5a1 1 0 01-1-1zM20 14h-3v6h2a1 1 0 001-1z",
  volume: "M4 9h4l5-4v14l-5-4H4zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11",
  sliders: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  micOff: "M9 9v3a3 3 0 005.1 2.1M15 9.3V6a3 3 0 00-5.9-.8M5 11a7 7 0 0011.7 5.2M19 11a7 7 0 01-.5 2.6M12 18v3M9 21h6M3 3l18 18",
  hangup: "M3 14.5c5-4.7 13-4.7 18 0l-2.6 2.6-3.4-1.6V13c-2-.8-4-.8-6 0v2.5l-3.4 1.6z",
  wave: "M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4",
  expand: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  rewind: "M11 6l-6 6 6 6M19 6l-6 6 6 6",
  btw: "M4 5h16v11H9l-5 4zM10 9a2 2 0 113 1.7c-.6.4-1 .8-1 1.3M12 14h.01",
  tree: "M6 3v18M6 7h7M6 15h7M15 7a2 2 0 104 0 2 2 0 00-4 0M15 15a2 2 0 104 0 2 2 0 00-4 0",
  gauge: "M3.5 17a8.5 8.5 0 1117 0M12 17l4-5.5M12 17h.01",
  graph: "M6 6a2 2 0 104 0 2 2 0 00-4 0M15 10a2 2 0 104 0 2 2 0 00-4 0M6 18a2 2 0 104 0 2 2 0 00-4 0M9.9 6.8l5.2 2.4M15.5 11.3l-5.9 5.4M8 8v8",
  space: "M12 12c-2-2.7-3.7-4-5.5-4a4 4 0 000 8c1.8 0 3.5-1.3 5.5-4zm0 0c2 2.7 3.7 4 5.5 4a4 4 0 000-8c-1.8 0-3.5 1.3-5.5 4z",
};
export function icon(name: string, cls = ""): string {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[name] || ""}"/></svg>`;
}
export function iconEl(name: string, cls = ""): HTMLElement {
  const s = document.createElement("span");
  s.className = "icw";
  s.innerHTML = icon(name, cls);
  return s;
}
