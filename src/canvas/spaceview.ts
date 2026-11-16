// Space canvas: draws a Loren Space model (spacedoc.ts) on a 2D canvas: kinds' shapes and colours, cards with
// their material (notes, code, pictures, links), typed links with their arrowheads and dash styles, frames around
// their members, and the sketch layer (freehand ink). One finger pans (or drags the node / frame title it starts on,
// or resizes the selected node by its corner), two pinch; a tap reports what it hit, a long press too. With the
// pen or the eraser one finger draws or erases. Positions live in the Layout object the owner passes in; drags write to it.
import { isFinished, parseStep, type Step } from "../desk";
import { CARD_SIZE, type EdgeStmt, edgeKey, frameNodes, isSym, type Layout, type Model, type NodeStmt, type Pos, type Stroke } from "../spacedoc";
import { deskKindOf, parseSource } from "./desk";
import {
  easedProgress,
  growthGeometry,
  GROW_MS,
  layoutAttentionMarkers,
  MOVE_MS,
  partialPath,
  planMoves,
  planStudyGrowth,
  reducedMotionNow,
  type AttentionMarker,
  type AttentionTarget,
} from "./study-motion";

export type Hit = { t: "node"; id: string } | { t: "edge"; edge: EdgeStmt } | { t: "frame"; id: string } | null;
/** An answerable part of a card: a check's or ask card's options and answer box, a todo's steps, a finding's source. */
export type CardPart = { t: "option"; text: string } | { t: "reply" } | { t: "send" } | { t: "step"; index: number } | { t: "source"; text: string };

/** A rectangle in page (CSS pixel) coordinates: what the test interface answers with. */
export interface PageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The camera: a world point `p` is drawn at page point `p * k + (x, y)` inside the canvas. */
export interface Camera {
  x: number;
  y: number;
  k: number;
}

declare global {
  interface Window {
    /**
     * Test-only queries (docs/PROJECT.md "Test ve doğrulama"), installed when the page has
     * `<meta name="loren-test">` (`startServer({test: true})`); undefined in a normal page.
     */
    __lorenTest?: {
      nodeRect(id: string): PageRect | null;
      cardPartRect(id: string, part: string): PageRect | null;
      linkMid(from: string, to: string, kind?: string): { x: number; y: number } | null;
      view(): Camera | null;
      /** The page rect of the edge arrow standing for waiting card `id`, or null when the card has no arrow. */
      attentionMarkerRect(id: string): PageRect | null;
    };
  }
}

interface Box {
  x: number; // centre
  y: number;
  w: number;
  h: number;
  shape: string;
  /** How it shows its material (spacedoc CARDS); a plain labelled shape when absent. */
  card?: string;
}
interface FrameBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  depth: number;
}
interface Gesture {
  type: "pan" | "node" | "frame" | "pinch" | "resize" | "pen" | "erase";
  pointer: number;
  hit: Hit;
  x0: number;
  y0: number;
  t0: { x: number; y: number; k: number };
  moved: boolean;
  /** Node positions at the start of a node or frame drag. */
  start?: Map<string, Pos>;
  d0?: number;
  mx0?: number;
  my0?: number;
  /** The resized node, its centre and size when the resize started (the top-left corner stays put). */
  resize?: { id: string; x: number; y: number; w: number; h: number };
  /** The stroke being drawn, in space coordinates. */
  pts?: number[];
}
/** A card growing in at its placed position, or an existing card gliding to a newly placed one. */
interface Motion {
  kind: "spawn" | "move";
  from: Pos;
  t0: number;
  dur: number;
}
/** A link being drawn out of one of its ends. */
interface GrowLink {
  t0: number;
  dur: number;
  origin: string;
}

const MIN_K = 0.12;
const MAX_K = 3;
const TAP_MOVE = 8;
const LONG_PRESS_MS = 700;
const FLASH_MS = 1800;
const FRAME_PAD = 18;
const FRAME_HEAD = 24;
const PROGRESS: Record<string, string> = { unseen: "--muted", learning: "--warning", known: "--success" };
const HANDLE_PX = 28; // the resize corner of the selected node, on screen
const MIN_W = 80,
  MIN_H = 44;
export type Tool = "none" | "pen" | "erase";

export class SpaceView {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ro: ResizeObserver;
  private m: Model | null = null;
  private layout: Layout = { v: 1, nodes: {} };
  private boxes = new Map<string, Box>();
  private frames = new Map<string, FrameBox>();
  private measured = new Map<string, { lines: string[]; w: number }>();
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture | null = null;
  private longTimer = 0;
  private frameReq = 0;
  /** A fit asked for before the canvas had a size; done on the first resize. */
  private fitLater: string[] | undefined | null = null;
  private width = 0;
  private height = 0;
  private readonly colors = new Map<string, string>();
  private readonly font: string;
  private readonly mono: string;
  t = { x: 0, y: 0, k: 1 };
  /** Selected nodes, links and frames (several with long presses). */
  selected: Hit[] = [];
  /** Node id -> when it started glowing (just added by the PC, so you see the space grow). */
  private readonly flashes = new Map<string, number>();
  /** Growth and move animations, by node; the layout itself always keeps the final positions. */
  private readonly motion = new Map<string, Motion>();
  /** Links growing out of an end, by edge key. */
  private readonly growing = new Map<string, GrowLink>();
  /** Node centres after the previous model: where a move animation starts. */
  private seen = new Map<string, Pos>();
  /** Boxes as last drawn (animated), so nodeRect and the test interface see the moving card. */
  private visual: Map<string, Box> | null = null;
  /** The model before the current one; null until the first setModel (which never animates). */
  private modelBefore: Model | null = null;
  /** Cards waiting for an answer: pulsed when on screen, arrow markers when off screen. */
  private attention = new Set<string>();
  private markers: AttentionMarker[] = [];
  private readonly markerRects = new Map<string, PageRect>();
  private markerPress: { ids: string[]; pointer: number; x: number; y: number } | null = null;
  /** Node a new link starts from (link mode): drawn highlighted. */
  linkFrom: string | null = null;
  /** Ids with warnings; drawn with a marker. */
  warned = new Set<string>();
  /** Nodes carrying a `space` field: drawn with a small "open inside" badge, broken when the file is missing. */
  spaces = new Set<string>();
  brokenSpaces = new Set<string>();
  /** Study mode: known concepts in the order they were lit, drawn as a trail of footprints. */
  trail: string[] = [];
  /** Study mode: frames (regions) whose concepts are all known. */
  doneFrames = new Set<string>();
  /** Options ticked on "pick all that fit" cards and not sent yet, by card. */
  readonly picks = new Map<string, Set<string>>();
  /** Finished desk cards the user tapped open: drawn at full size again (the layout itself is untouched). */
  readonly expanded = new Set<string>();
  /** Pixels at the bottom covered by the card, left out when fitting. */
  bottomInset = 0;
  onTap?: (hit: Hit, at: Pos) => void;
  /** A long press: on empty space (hit null) or on a node, link or frame. */
  onLongPress?: (hit: Hit, at: Pos) => void;
  /** A tap on an answerable part of a card: an option of a check, or its answer box. */
  onCardPart?: (id: string, part: CardPart) => void;
  /** The answerable parts drawn this frame, in space coordinates; `key` is what the test interface names them by. */
  private parts: { id: string; key: string; part: CardPart; x0: number; y0: number; x1: number; y1: number }[] = [];
  /** Nodes whose positions a drag changed. */
  onMoved?: (ids: string[]) => void;
  /** Content-driven card growth; persisted without reporting a user drag to omp. */
  onCardSized?: (ids: string[]) => void;
  /** The camera changed (pan, pinch, fit). */
  onView?: () => void;
  /** The sketch tool: one finger draws (pen) or erases instead of panning; two fingers still pan and pinch. */
  tool: Tool = "none";
  penColor = "fg";
  penWidth = 3;
  /** A finished stroke (pen). */
  onInk?: (s: Stroke) => void;
  /** Strokes the eraser touched. */
  onErase?: (ids: string[]) => void;
  /** A loaded picture for an image card, or null while it loads or when it cannot be shown (the owner redraws when it arrives). */
  getImage?: (src: string) => HTMLImageElement | null;
  /** The text a code card shows (its body, or lines of its file once fetched). */
  getCode?: (n: NodeStmt) => string;
  /** Wrapped text of cards by node, width and text; cleared with the model. */
  private readonly wrapped = new Map<string, string[]>();

  constructor(private readonly stage: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "sp-canvas";
    stage.append(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
    const css = getComputedStyle(document.documentElement);
    for (const v of ["--fg", "--muted", "--accent", "--success", "--warning", "--error", "--c1", "--c2", "--c3", "--c4", "--c5", "--c6", "--bg", "--surface", "--surface2", "--border"])
      this.colors.set(v, css.getPropertyValue(v).trim() || "#888");
    this.font = css.getPropertyValue("--sans").trim() || "sans-serif";
    this.mono = css.getPropertyValue("--mono").trim() || "monospace";
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(stage);
    this.bind();
    this.resize();
  }

  destroy() {
    this.ro.disconnect();
    cancelAnimationFrame(this.frameReq);
    clearTimeout(this.longTimer);
    this.canvas.remove();
  }

  setModel(m: Model, layout: Layout) {
    const before = this.modelBefore;
    this.m = m;
    this.layout = layout;
    this.measured.clear();
    this.wrapped.clear();
    this.layoutBoxes();
    this.animateChange(before, m);
    this.modelBefore = m;
    this.redraw();
  }

  /** Centre of the visible part of the canvas, in space coordinates. */
  center(): Pos {
    return this.toWorld(this.width / 2, (this.height - this.bottomInset) / 2);
  }

  /**
   * Plans the growth of newly added study cards and the glide of cards whose placed centre changed. This is only
   * visual: `layout` and `boxes` keep the final positions, so a saved layout and hit testing are never affected.
   * Nothing animates on the first load, when another space replaced the whole model, or with reduced motion.
   */
  private animateChange(prev: Model | null, m: Model) {
    const now = performance.now();
    const switched = !!prev && prev.nodes.size > 0 && m.nodes.size > 0 && ![...prev.nodes.keys()].some((id) => m.nodes.has(id));
    if (!prev || switched || reducedMotionNow()) {
      this.motion.clear();
      this.growing.clear();
      this.seen = this.centres();
      return;
    }
    const growth = planStudyGrowth(prev, m);
    const drag = this.dragIds();
    for (const id of [...this.motion.keys()]) if (!m.nodes.has(id)) this.motion.delete(id);
    const keys = new Set(m.edges.map(edgeKey));
    for (const key of [...this.growing.keys()]) if (!keys.has(key)) this.growing.delete(key);
    const byKey = new Map(m.edges.map((e) => [edgeKey(e), e]));
    const spawned = new Set(growth.spawns.map((s) => s.id));
    growth.spawns.forEach((s, i) => {
      if (this.motion.has(s.id)) return;
      const b = this.boxes.get(s.id);
      if (!b) return;
      const ob = s.origin ? this.boxes.get(s.origin) : undefined;
      this.motion.set(s.id, { kind: "spawn", from: ob ? { x: ob.x, y: ob.y } : { x: b.x, y: b.y }, t0: now + Math.min(240, i * 55), dur: GROW_MS });
    });
    for (const key of growth.edgeKeys) {
      if (this.growing.has(key)) continue;
      const e = byKey.get(key);
      if (!e) continue;
      const spawn = growth.spawns.find((s) => s.id === e.from || s.id === e.to);
      const mo = spawn ? this.motion.get(spawn.id) : undefined;
      const other = spawn && e.from === spawn.id ? e.to : e.from;
      const atOrigin = spawn && (spawn.origin === e.from || spawn.origin === e.to) ? spawn.origin : null;
      this.growing.set(key, { t0: mo?.t0 ?? now, dur: GROW_MS, origin: atOrigin ?? other });
    }
    const skip = new Set([...spawned, ...drag]);
    for (const mv of planMoves(this.seen, this.centres(), skip)) {
      if (!this.motion.has(mv.id)) this.motion.set(mv.id, { kind: "move", from: mv.from, t0: now, dur: MOVE_MS });
    }
    this.seen = this.centres();
  }

  private centres(): Map<string, Pos> {
    return new Map([...this.boxes].map(([id, b]) => [id, { x: b.x, y: b.y }]));
  }

  /** The user placed this node: that position is the baseline, not a reason to glide it later. */
  private rememberPosition(id: string) {
    const b = this.boxes.get(id);
    if (b) this.seen.set(id, { x: b.x, y: b.y });
  }

  /** Nodes a live pointer drag/resize owns: their positions are the user's, so never animate them. */
  private dragIds(): Set<string> {
    const out = new Set<string>();
    const g = this.gesture;
    if (g?.start) for (const id of g.start.keys()) out.add(id);
    if (g?.resize) out.add(g.resize.id);
    return out;
  }

  /** Boxes at this instant, with in-flight spawn/move animations applied; null when everything is at rest. */
  private visualBoxes(now: number): Map<string, Box> | null {
    if (!this.motion.size || reducedMotionNow()) return null;
    const out = new Map(this.boxes);
    let active = false;
    for (const [id, mo] of this.motion) {
      const b = this.boxes.get(id);
      if (!b) {
        this.motion.delete(id);
        continue;
      }
      const p = easedProgress(now, mo.t0, mo.dur);
      if (p >= 1) {
        this.motion.delete(id);
        continue;
      }
      active = true;
      if (mo.kind === "spawn") {
        const g = growthGeometry(mo.from, b, p);
        out.set(id, { ...b, x: g.x, y: g.y, w: b.w * g.scale, h: b.h * g.scale });
      } else out.set(id, { ...b, x: mo.from.x + (b.x - mo.from.x) * p, y: mo.from.y + (b.y - mo.from.y) * p });
    }
    return active ? out : null;
  }

  private nodeAlpha(id: string, now: number): number {
    const mo = this.motion.get(id);
    if (!mo || mo.kind !== "spawn") return 1;
    const b = this.boxes.get(id);
    return b ? growthGeometry(mo.from, b, easedProgress(now, mo.t0, mo.dur)).alpha : 1;
  }

  /**
   * Cards waiting for the learner (`[]` when none). On-screen ones pulse; off-screen ones get a clickable arrow at
   * the viewport edge. An empty list removes the markers at once (answered, passed, deleted, or not a study card).
   */
  setAttention(ids: readonly string[]) {
    const next = new Set(ids);
    if (next.size === this.attention.size && [...next].every((id) => this.attention.has(id))) return;
    this.attention = next;
    if (!next.size) {
      this.markers = [];
      this.markerRects.clear();
      this.markerPress = null;
    }
    this.redraw();
  }

  /** The page rect of the marker standing for waiting card `id`, or null when it is visible or not waiting. */
  attentionMarkerRect(id: string): PageRect | null {
    const r = this.markerRects.get(id);
    return r ? { ...r } : null;
  }

  private attentionMarkerAt(x: number, y: number): AttentionMarker | null {
    let best: AttentionMarker | null = null;
    let bestD = Infinity;
    for (const m of this.markers) {
      const d = Math.hypot(x - m.x, y - m.y);
      if (d <= 19 && d < bestD) {
        best = m;
        bestD = d;
      }
    }
    return best;
  }

  /** Frames everything (or the given nodes) on screen. */
  fit(ids?: string[]) {
    if (!this.width || !this.height) {
      this.fitLater = ids;
      return;
    }
    const bs = ids ? ids.map((id) => this.boxes.get(id)).filter((b): b is Box => !!b) : [...this.boxes.values()];
    if (!bs.length) {
      this.t = { x: this.width / 2, y: (this.height - this.bottomInset) / 2, k: 1 };
    } else {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const b of bs) {
        x0 = Math.min(x0, b.x - b.w / 2);
        x1 = Math.max(x1, b.x + b.w / 2);
        y0 = Math.min(y0, b.y - b.h / 2);
        y1 = Math.max(y1, b.y + b.h / 2);
      }
      if (!ids)
        for (const f of this.frames.values()) {
          x0 = Math.min(x0, f.x0);
          y0 = Math.min(y0, f.y0);
          x1 = Math.max(x1, f.x1);
          y1 = Math.max(y1, f.y1);
        }
      const vh = Math.max(80, this.height - this.bottomInset);
      const k = Math.min(1.4, Math.max(MIN_K, Math.min((this.width - 40) / (x1 - x0 || 1), (vh - 40) / (y1 - y0 || 1))));
      this.t = { k, x: this.width / 2 - ((x0 + x1) / 2) * k, y: vh / 2 - ((y0 + y1) / 2) * k };
    }
    this.onView?.();
    this.redraw();
  }

  /** Zooms and pans so the node fills most of the visible width (a card you can read and tap into). */
  focusNode(id: string) {
    const b = this.boxes.get(id);
    if (!b || !this.width) return;
    const vh = Math.max(80, this.height - this.bottomInset);
    const k = Math.min(2, Math.max(MIN_K, Math.min((this.width - 32) / b.w, (vh - 32) / b.h)));
    this.t = { k, x: this.width / 2 - b.x * k, y: vh / 2 - b.y * k };
    this.onView?.();
    this.redraw();
  }

  /** Whether the node is too small on screen to tap its parts (options, answer box). */
  tooSmall(id: string): boolean {
    const b = this.boxes.get(id);
    return !!b && b.w * this.t.k < Math.min(260, this.width * 0.7);
  }

  /** Pans so the node is in view, without changing the zoom unless it is tiny. */
  reveal(id: string) {
    const b = this.boxes.get(id);
    if (!b) return;
    const k = Math.max(this.t.k, 0.6);
    const vh = this.height - this.bottomInset;
    this.t = { k, x: this.width / 2 - b.x * k, y: vh / 2 - b.y * k };
    this.onView?.();
    this.redraw();
  }

  /**
   * Opens a finished (faint, small) desk card at its normal size, in place; the layout keeps its own size.
   * docs/PROJECT.md "Akışlar" 9 "Biten kartlar".
   */
  expand(id: string) {
    if (this.expanded.has(id)) return;
    this.expanded.add(id);
    this.layoutBoxes();
    this.redraw();
  }

  /**
   * Records an answerable part of a card drawn this frame (space coordinates): taps find it by geometry and the
   * test interface finds it by `key`. Existing cards use `option:<i>`, `reply` and `send`; a new card kind registers
   * its own keys (`step:<i>` for todo steps) and its part rect then works without touching the test interface.
   */
  registerPart(id: string, key: string, part: CardPart, x0: number, y0: number, x1: number, y1: number) {
    this.parts.push({ id, key, part, x0, y0, x1, y1 });
  }

  /** A world-space rectangle as page (CSS pixel) coordinates. */
  private pageRect(x0: number, y0: number, x1: number, y1: number): PageRect {
    const r = this.canvas.getBoundingClientRect();
    const k = this.t.k;
    return { x: r.left + x0 * k + this.t.x, y: r.top + y0 * k + this.t.y, w: (x1 - x0) * k, h: (y1 - y0) * k };
  }

  /** The drawn box of node `id` in page coordinates (the test interface's `nodeRect`), animated position included. */
  nodeRect(id: string): PageRect | null {
    const b = this.visual?.get(id) ?? this.boxes.get(id);
    if (!b) return null;
    return this.pageRect(b.x - b.w / 2, b.y - b.h / 2, b.x + b.w / 2, b.y + b.h / 2);
  }

  /** The part `part` of card `id` in page coordinates (the test interface's `cardPartRect`); null when this frame did not draw it. */
  cardPartRect(id: string, part: string): PageRect | null {
    const p = this.parts.find((q) => q.id === id && q.key === part);
    return p ? this.pageRect(p.x0, p.y0, p.x1, p.y1) : null;
  }

  /** The page point half way along a link from → to (optionally of one kind): where its label sits. */
  linkMid(from: string, to: string, kind?: string): { x: number; y: number } | null {
    const p = this.paths().find((q) => q.e.from === from && q.e.to === to && (kind === undefined || q.e.kind === kind));
    if (!p) return null;
    const mid = halfway(p.pts);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + mid.x * this.t.k + this.t.x, y: r.top + mid.y * this.t.k + this.t.y };
  }

  redraw() {
    if (this.frameReq) return;
    this.frameReq = requestAnimationFrame(() => {
      this.frameReq = 0;
      this.draw();
    });
  }

  /** Makes these nodes glow for a moment (a card that is still growing in grows instead). */
  flash(ids: string[]) {
    const now = performance.now();
    for (const id of ids) if (this.motion.get(id)?.kind !== "spawn") this.flashes.set(id, now);
    if (ids.length) this.redraw();
  }

  // ---------------------------------------------------------------- geometry

  private resize() {
    const r = this.stage.getBoundingClientRect();
    const first = !this.width;
    const dpr = devicePixelRatio || 1;
    this.width = r.width;
    this.height = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    if (first && this.width) {
      this.t = { x: this.width / 2, y: this.height / 2, k: 1 };
      if (this.fitLater !== null) {
        const ids = this.fitLater;
        this.fitLater = null;
        this.fit(ids);
      }
    }
    this.redraw();
  }

  private toWorld(sx: number, sy: number): Pos {
    return { x: (sx - this.t.x) / this.t.k, y: (sy - this.t.y) / this.t.k };
  }

  private measure(label: string): { lines: string[]; w: number } {
    let r = this.measured.get(label);
    if (r) return r;
    const c = this.ctx;
    c.font = `600 14px ${this.font}`;
    const max = 196;
    const words = label.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width <= max || !cur) cur = next;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    if (lines.length > 2) {
      let last = lines.slice(1).join(" ");
      while (last.length > 1 && c.measureText(last + "…").width > max) last = last.slice(0, -1);
      lines.splice(1, lines.length - 1, last + "…");
    }
    for (let i = 0; i < lines.length; i++) {
      while (lines[i].length > 1 && c.measureText(lines[i]).width > max) lines[i] = lines[i].slice(0, -2) + "…";
    }
    if (!lines.length) lines.push(" ");
    r = { lines, w: Math.max(...lines.map((l) => c.measureText(l).width)) };
    this.measured.set(label, r);
    return r;
  }

  /** Node boxes from the layout, then frame boxes around them (inner frames first). */
  private layoutBoxes() {
    this.boxes.clear();
    this.frames.clear();
    const m = this.m;
    if (!m) return;
    const sized: string[] = [];
    for (const n of m.nodes.values()) {
      const p = this.layout.nodes[n.id];
      if (!p) continue;
      const kind = m.kinds.get(n.kind);
      const shape = kind?.shape ?? "box";
      if (kind?.card && CARD_SIZE[kind.card]) {
        const d = CARD_SIZE[kind.card];
        const scale = deskKindOf(m, n.id) && isFinished(m, n.id) && !this.expanded.has(n.id) ? 0.78 : 1;
        const w = p.w ?? d.w;
        const needed = kind.card === "check" || kind.card === "ask"
          ? Math.ceil(this.questionHeight(n, w * scale, kind.card) / scale) : 0;
        const height = Math.max(p.h ?? d.h, needed);
        if (needed && height > (p.h ?? 0)) {
          p.h = height;
          sized.push(n.id);
        }
        const b: Box = { x: p.x, y: p.y, w: w * scale, h: height * scale, shape, card: kind.card };
        this.boxes.set(n.id, b);
        continue;
      }
      const { lines, w } = this.measure(n.label);
      let bw = Math.min(232, Math.max(96, w + 28));
      let bh = lines.length > 1 ? 66 : 50;
      if (shape === "diamond") {
        bw *= 1.4;
        bh *= 1.5;
      } else if (shape === "circle") {
        bw = Math.max(bw * 1.12, bh * 1.6);
        bh *= 1.3;
      } else if (shape === "hex") bw += 26;
      else if (shape === "store") bh += 10;
      this.boxes.set(n.id, { x: p.x, y: p.y, w: p.w ?? bw, h: p.h ?? bh, shape });
    }
    if (sized.length) this.onCardSized?.(sized);
    const depth = (id: string, seen: Set<string>): number => {
      const f = m.frames.get(id);
      if (!f || seen.has(id)) return 0;
      seen.add(id);
      return 1 + Math.max(0, ...f.members.filter((x) => m.frames.has(x)).map((x) => depth(x, seen)));
    };
    const order = [...m.frames.keys()].map((id) => ({ id, d: depth(id, new Set()) })).sort((a, b) => a.d - b.d);
    for (const { id, d } of order) {
      const f = m.frames.get(id)!;
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const mid of f.members) {
        const b = this.boxes.get(mid);
        const fb = this.frames.get(mid);
        if (b) {
          x0 = Math.min(x0, b.x - b.w / 2);
          x1 = Math.max(x1, b.x + b.w / 2);
          y0 = Math.min(y0, b.y - b.h / 2);
          y1 = Math.max(y1, b.y + b.h / 2);
        } else if (fb) {
          x0 = Math.min(x0, fb.x0);
          x1 = Math.max(x1, fb.x1);
          y0 = Math.min(y0, fb.y0);
          y1 = Math.max(y1, fb.y1);
        }
      }
      if (x0 === Infinity) continue;
      this.frames.set(id, { x0: x0 - FRAME_PAD, y0: y0 - FRAME_PAD - FRAME_HEAD, x1: x1 + FRAME_PAD, y1: y1 + FRAME_PAD, depth: d });
    }
  }

  /** Where the ray from a box's centre towards (dx, dy) leaves its outline. */
  private boundary(b: Box, dx: number, dy: number): Pos {
    const hw = b.w / 2,
      hh = b.h / 2;
    if (!dx && !dy) return { x: b.x, y: b.y };
    let s: number;
    if (b.shape === "circle") s = 1 / Math.hypot(dx / hw, dy / hh);
    else if (b.shape === "diamond") s = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    else s = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
    return { x: b.x + dx * s, y: b.y + dy * s };
  }

  private endBox(id: string): Box | undefined {
    const b = this.visual?.get(id) ?? this.boxes.get(id);
    if (b) return b;
    const f = this.frames.get(id);
    return f && { x: (f.x0 + f.x1) / 2, y: (f.y0 + f.y1) / 2, w: f.x1 - f.x0, h: f.y1 - f.y0, shape: "box" };
  }

  /**
   * Each link as a polyline from outline to outline (curves are flattened), drawn the way its kind's `route` or
   * the layout's `routing` says: curved, straight or orthogonal (elbows; `ortho` rounds the corners). Bend points
   * from a tidy layout are followed; parallel links are pulled apart.
   */
  private paths(): { e: EdgeStmt; pts: Pos[]; ortho: boolean }[] {
    const m = this.m;
    if (!m) return [];
    const groups = new Map<string, EdgeStmt[]>();
    for (const e of m.edges) {
      const key = e.from < e.to ? `${e.from}\n${e.to}` : `${e.to}\n${e.from}`;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    const out: { e: EdgeStmt; pts: Pos[]; ortho: boolean }[] = [];
    for (const list of groups.values()) {
      list.forEach((e, i) => {
        const A = this.endBox(e.from),
          B = this.endBox(e.to);
        if (!A || !B) return;
        if (e.from === e.to) {
          const a = { x: A.x + A.w / 2, y: A.y - A.h / 4 },
            b = { x: A.x + A.w / 4, y: A.y - A.h / 2 };
          const c = { x: A.x + A.w / 2 + 40 + i * 14, y: A.y - A.h / 2 - 40 - i * 14 };
          out.push({ e, pts: cubic(a, { x: c.x, y: a.y }, { x: b.x, y: c.y }, b), ortho: false });
          return;
        }
        const route = (e.kind ? m.linkKinds.get(e.kind)?.route : undefined) ?? this.layout.routing ?? "curved";
        const bends = this.layout.edges?.[edgeKey(e)] ?? [];
        const spread = (i - (list.length - 1) / 2) * (e.from < e.to ? 1 : -1);
        if (route === "orthogonal") {
          out.push({ e, pts: this.elbows(A, B, bends, spread * 12), ortho: true });
          return;
        }
        if (route === "curved" && !bends.length) {
          out.push({ e, pts: this.flow(A, B, spread * 14), ortho: false });
          return;
        }
        let via = bends;
        if (!via.length && spread) {
          // parallel straight links bend apart around the middle
          const dx = B.x - A.x,
            dy = B.y - A.y;
          const len = Math.hypot(dx, dy) || 1;
          via = [{ x: (A.x + B.x) / 2 - (dy / len) * spread * 34, y: (A.y + B.y) / 2 + (dx / len) * spread * 34 }];
        }
        const first = via[0] ?? B,
          last = via[via.length - 1] ?? A;
        const a = this.boundary(A, first.x - A.x, first.y - A.y);
        const b = this.boundary(B, last.x - B.x, last.y - B.y);
        const pts = [a, ...via, b];
        out.push({ e, pts: route === "straight" ? pts : smooth(pts), ortho: false });
      });
    }
    return out;
  }

  /**
   * A flowing S-curve between two boxes (curved links without bend points): out of the bottom/top of boxes on
   * different rows, out of the sides of boxes side by side, with control points along that direction so the
   * link leaves and enters its boxes straight. `off` pulls parallel links apart.
   */
  private flow(A: Box, B: Box, off: number): Pos[] {
    if (Math.abs(B.y - A.y) >= (A.h + B.h) / 2 + 8) {
      const s = B.y >= A.y ? 1 : -1;
      const a = { x: A.x + off, y: A.y + (s * A.h) / 2 },
        b = { x: B.x + off, y: B.y - (s * B.h) / 2 };
      const k = Math.max(30, Math.abs(b.y - a.y) * 0.5);
      return cubic(a, { x: a.x, y: a.y + s * k }, { x: b.x, y: b.y - s * k }, b);
    }
    const s = B.x >= A.x ? 1 : -1;
    const a = { x: A.x + (s * A.w) / 2, y: A.y + off },
      b = { x: B.x - (s * B.w) / 2, y: B.y + off };
    const k = Math.max(30, Math.abs(b.x - a.x) * 0.5);
    return cubic(a, { x: a.x + s * k, y: a.y }, { x: b.x - s * k, y: b.y }, b);
  }

  /**
   * Right-angled path between two boxes through the bend points. Boxes on different rows run vertically and turn
   * half way between rows, so the horizontal pieces stay in the gaps instead of crossing the boxes of a row; only
   * boxes side by side (overlapping in height) are joined horizontally.
   */
  private elbows(A: Box, B: Box, bends: Pos[], off: number): Pos[] {
    const vertical = bends.length > 0 || Math.abs(B.y - A.y) >= (A.h + B.h) / 2 + 8;
    const pts: Pos[] = [];
    if (vertical) {
      const down = B.y >= A.y ? 1 : -1;
      const s = { x: A.x + off, y: A.y + (down * A.h) / 2 },
        t = { x: B.x + off, y: B.y - (down * B.h) / 2 };
      const seq = [s, ...bends, t];
      pts.push(s);
      for (let i = 1; i < seq.length; i++) {
        const u = pts[pts.length - 1],
          v = seq[i];
        if (Math.abs(u.x - v.x) > 0.5) {
          const mid = (u.y + v.y) / 2;
          pts.push({ x: u.x, y: mid }, { x: v.x, y: mid });
        }
        pts.push(v);
      }
    } else {
      const right = B.x >= A.x ? 1 : -1;
      const s = { x: A.x + (right * A.w) / 2, y: A.y + off },
        t = { x: B.x - (right * B.w) / 2, y: B.y + off };
      const mid = (s.x + t.x) / 2;
      pts.push(s, { x: mid, y: s.y }, { x: mid, y: t.y }, t);
    }
    return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.5);
  }

  // ---------------------------------------------------------------- drawing

  private col(name: string | undefined, fallback = "--muted"): string {
    const v = name && /^(c[1-6]|muted|accent|success|warning|error|fg)$/.test(name) ? `--${name}` : fallback;
    return this.colors.get(v) ?? "#888";
  }

  private draw() {
    const c = this.ctx;
    const dpr = devicePixelRatio || 1;
    const now = performance.now();
    if (reducedMotionNow()) {
      this.motion.clear();
      this.growing.clear();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.parts = [];
    const m = this.m;
    if (!m) return;
    // render-only positions: the layout and hit boxes keep the committed ones
    this.visual = this.visualBoxes(now);
    const boxes = this.visual ?? this.boxes;
    c.setTransform(dpr * this.t.k, 0, 0, dpr * this.t.k, dpr * this.t.x, dpr * this.t.y);
    const k = this.t.k;
    const sel = this.selected;
    const selNodes = new Set(sel.flatMap((s) => (s?.t === "node" ? [s.id] : [])));
    if (this.linkFrom) selNodes.add(this.linkFrom);

    // frames, outermost first
    for (const [id, f] of [...this.frames].sort((a, b) => b[1].depth - a[1].depth)) {
      const on = sel.some((s) => s?.t === "frame" && s.id === id);
      const done = this.doneFrames.has(id);
      const tone = done ? this.col("success") : this.col("accent");
      c.beginPath();
      c.roundRect(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0, 14);
      c.fillStyle = withAlpha(tone, on ? 0.1 : done ? 0.07 : 0.045);
      c.fill();
      c.setLineDash(on || done ? [] : [6, 5]);
      c.lineWidth = (on || done ? 2 : 1.2) / Math.max(k, 0.5);
      c.strokeStyle = on ? this.col("accent") : done ? withAlpha(tone, 0.8) : withAlpha(this.col("fg"), 0.35);
      c.stroke();
      c.setLineDash([]);
      c.font = `700 12.5px ${this.font}`;
      c.fillStyle = on ? this.col("accent") : done ? tone : withAlpha(this.col("fg"), 0.75);
      c.textBaseline = "middle";
      c.textAlign = "left";
      c.fillText(m.frames.get(id)!.label + (done ? "  ✓ done" : ""), f.x0 + 12, f.y0 + FRAME_HEAD / 2 + 3, f.x1 - f.x0 - 24);
    }

    // edges
    const drawnGrow = this.growing.size ? new Set<string>() : null;
    for (const { e, pts, ortho } of this.paths()) {
      const key = this.growing.size ? edgeKey(e) : "";
      const grow = key ? this.growing.get(key) : undefined;
      if (grow) drawnGrow!.add(key);
      let draw = pts;
      let fade = 1;
      let done = true;
      if (grow) {
        const p = easedProgress(now, grow.t0, grow.dur);
        if (p >= 1) this.growing.delete(key);
        else {
          done = false;
          draw = partialPath(grow.origin === e.to ? [...pts].reverse() : pts, p);
          fade = Math.min(1, 0.1 + 0.9 * p);
        }
      }
      if (draw.length < 2) continue;
      const lk = e.kind ? m.linkKinds.get(e.kind) : undefined;
      const on = sel.some((s) => s?.t === "edge" && s.edge === e) || selNodes.has(e.from) || selNodes.has(e.to);
      const color = on ? this.col("accent") : withAlpha(this.col(lk?.color, "--fg"), lk?.color ? 0.9 : 0.55);
      c.save();
      c.globalAlpha = fade;
      c.strokeStyle = color;
      c.fillStyle = color;
      c.lineWidth = (on ? 2.4 : 1.5) / Math.max(k, 0.6);
      c.setLineDash(lk?.style === "dashed" ? [7, 5] : lk?.style === "dotted" ? [2, 4] : []);
      c.beginPath();
      c.moveTo(draw[0].x, draw[0].y);
      for (let i = 1; i < draw.length; i++) {
        if (ortho && i < draw.length - 1) c.arcTo(draw[i].x, draw[i].y, draw[i + 1].x, draw[i + 1].y, 10);
        else c.lineTo(draw[i].x, draw[i].y);
      }
      c.stroke();
      c.setLineDash([]);
      const arrow = lk?.arrow ?? "filled";
      const n = draw.length;
      const end = draw[n - 1],
        before = draw[n - 2];
      if (arrow === "filled" || arrow === "open") head(c, end, Math.atan2(end.y - before.y, end.x - before.x), arrow === "filled", 10 / Math.max(k, 0.7));
      if (arrow === "diamond" && done) diamond(c, draw[0], Math.atan2(draw[1].y - draw[0].y, draw[1].x - draw[0].x), 12 / Math.max(k, 0.7));
      const text = [e.kind.replace(/_/g, " "), e.label].filter(Boolean).join(": ");
      if (text && done) {
        const mid = halfway(pts);
        c.font = `500 11px ${this.font}`;
        const tw = Math.min(160, c.measureText(text).width);
        c.fillStyle = this.colors.get("--bg")!;
        c.globalAlpha = 0.85;
        c.beginPath();
        c.roundRect(mid.x - tw / 2 - 5, mid.y - 9, tw + 10, 18, 9);
        c.fill();
        c.globalAlpha = 1;
        c.fillStyle = on ? this.col("accent") : withAlpha(this.col("fg"), 0.8);
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(text, mid.x, mid.y + 0.5, 160);
      }
      c.restore();
    }
    if (drawnGrow) for (const key of [...this.growing.keys()]) if (!drawnGrow.has(key)) this.growing.delete(key);

    // the study trail: footprints from each lit concept to the next
    if (this.trail.length > 1) {
      c.save();
      c.setLineDash([1, 11]);
      c.lineCap = "round";
      c.lineWidth = 5;
      c.strokeStyle = withAlpha(this.col("success"), 0.55);
      c.beginPath();
      let first = true;
      for (const id of this.trail) {
        const b = this.boxes.get(id);
        if (!b) continue;
        if (first) c.moveTo(b.x, b.y);
        else c.lineTo(b.x, b.y);
        first = false;
      }
      c.stroke();
      c.restore();
    }

    // nodes
    const surface = this.colors.get("--surface")!;
    for (const n of m.nodes.values()) {
      const b = boxes.get(n.id);
      if (!b) continue;
      const kind = m.kinds.get(n.kind);
      const color = this.col(kind?.color);
      const on = selNodes.has(n.id);
      const alpha = this.nodeAlpha(n.id, now);
      if (alpha < 1) {
        c.save();
        c.globalAlpha = alpha;
      }
      if (b.card) {
        this.drawCard(n, b, color, on);
        this.marks(n, b);
        this.spaceBadge(n, b);
        if (alpha < 1) c.restore();
        continue;
      }
      const progress = this.field(n, "progress");
      c.beginPath();
      shapePath(c, b);
      c.fillStyle = surface;
      c.fill();
      c.fillStyle = withAlpha(color, on ? 0.32 : 0.2);
      c.fill();
      c.lineWidth = (on ? 2.6 : 1.4) / Math.max(k, 0.6);
      c.strokeStyle = on ? this.col("accent") : color;
      if (progress === "known" && n.kind === "Concept") {
        // a lit concept glows
        c.save();
        c.shadowColor = this.col("success");
        c.shadowBlur = 22;
        c.strokeStyle = on ? this.col("accent") : this.col("success");
        c.lineWidth = 2.6 / Math.max(k, 0.6);
        c.stroke();
        c.restore();
      } else c.stroke();
      if (b.shape === "store") {
        c.beginPath();
        c.ellipse(b.x, b.y - b.h / 2 + 7, b.w / 2, 7, 0, 0, Math.PI);
        c.stroke();
      }
      if (b.shape === "note") {
        const x = b.x + b.w / 2,
          y = b.y - b.h / 2;
        c.beginPath();
        c.moveTo(x - 12, y);
        c.lineTo(x - 12, y + 12);
        c.lineTo(x, y + 12);
        c.stroke();
      }
      const { lines } = this.measure(n.label);
      const showKind = n.kind !== "note";
      const lh = 17;
      const total = lines.length * lh + (showKind ? 13 : 0);
      let y = b.y - total / 2 + lh / 2 + (b.shape === "store" ? 5 : 0);
      c.fillStyle = this.col("fg");
      c.font = `600 14px ${this.font}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      for (const l of lines) {
        c.fillText(l, b.x, y);
        y += lh;
      }
      if (showKind) {
        c.font = `500 10.5px ${this.font}`;
        c.fillStyle = withAlpha(this.col("fg"), 0.6);
        c.fillText(n.kind, b.x, y - 3);
      }
      const prog = n.fields.find(([f]) => f === "progress")?.[1];
      const pv = prog === undefined ? undefined : isSym(prog) ? prog.sym : String(prog);
      if (pv && PROGRESS[pv]) {
        c.beginPath();
        c.arc(b.x + b.w / 2 - (b.shape === "note" ? 20 : 9), b.y - b.h / 2 + 9, 5, 0, Math.PI * 2);
        c.fillStyle = this.colors.get(PROGRESS[pv])!;
        c.fill();
      }
      if (this.warned.has(n.id)) {
        c.beginPath();
        c.arc(b.x - b.w / 2 + 9, b.y - b.h / 2 + 9, 5.5, 0, Math.PI * 2);
        c.fillStyle = this.col("warning");
        c.fill();
        c.fillStyle = "#000";
        c.font = `800 9px ${this.font}`;
        c.fillText("!", b.x - b.w / 2 + 9, b.y - b.h / 2 + 9.5);
      }
      this.spaceBadge(n, b);
      if (alpha < 1) c.restore();
    }
    // waiting cards that are on screen breathe a ring; off screen ones get the edge arrows instead
    const pulsing = this.drawAttentionGlow(c, now, boxes, k);
    // just-added nodes: a ring that widens and fades
    for (const [id, t0] of this.flashes) {
      const b = boxes.get(id);
      const age = (now - t0) / FLASH_MS;
      if (!b || age >= 1) {
        this.flashes.delete(id);
        continue;
      }
      const grow = 6 + 14 * age;
      c.beginPath();
      c.roundRect(b.x - b.w / 2 - grow, b.y - b.h / 2 - grow, b.w + 2 * grow, b.h + 2 * grow, 16);
      c.lineWidth = 3 / Math.max(k, 0.6);
      c.strokeStyle = withAlpha(this.col("accent"), 1 - age);
      c.stroke();
    }
    if (this.flashes.size) this.redraw();
    this.drawInk();
    // the resize corner of the one selected node
    const one = this.selected.length === 1 && this.selected[0]?.t === "node" ? boxes.get(this.selected[0].id) : undefined;
    if (one && this.tool === "none") {
      const s = 14 / k;
      const x = one.x + one.w / 2,
        y = one.y + one.h / 2;
      c.beginPath();
      c.moveTo(x, y - s);
      c.lineTo(x, y);
      c.lineTo(x - s, y);
      c.closePath();
      c.fillStyle = this.col("accent");
      c.fill();
    }
    // edge arrows are screen furniture: drawn without the camera transform
    this.drawAttentionMarkers(c, dpr, boxes);
    if (this.motion.size || this.growing.size || pulsing) this.redraw();
  }

  /**
   * Pulse rings around the waiting cards that are on screen; returns whether anything is pulsing. Cards that are
   * off screen are not ringed (their edge arrows stand in for them).
   */
  private drawAttentionGlow(c: CanvasRenderingContext2D, now: number, boxes: ReadonlyMap<string, Box>, k: number): boolean {
    const reduced = reducedMotionNow();
    const wave = reduced ? 1 : 0.5 + 0.5 * Math.sin((now / 1000) * 2.2);
    let visible = false;
    for (const id of this.attention) {
      const b = boxes.get(id);
      if (!b) continue;
      const x = b.x * k + this.t.x;
      const y = b.y * k + this.t.y;
      const hw = (b.w * k) / 2;
      const hh = (b.h * k) / 2;
      if (x + hw < 0 || x - hw > this.width || y + hh < 0 || y - hh > this.height - this.bottomInset) continue;
      visible = true;
      const pad = (6 + 4 * wave) / k;
      c.beginPath();
      c.roundRect(b.x - b.w / 2 - pad, b.y - b.h / 2 - pad, b.w + 2 * pad, b.h + 2 * pad, 16);
      c.lineWidth = 2.4 / Math.max(k, 0.6);
      c.strokeStyle = withAlpha(this.col("accent"), reduced ? 0.5 : 0.22 + 0.28 * wave);
      c.stroke();
    }
    return visible && !reduced;
  }

  /** Arrow markers at the viewport edge for waiting cards that are off screen; keeps their click targets cached. */
  private drawAttentionMarkers(c: CanvasRenderingContext2D, dpr: number, boxes: ReadonlyMap<string, Box>) {
    const targets: AttentionTarget[] = [];
    for (const id of this.attention) {
      const b = boxes.get(id);
      if (!b) continue;
      const x = b.x * this.t.k + this.t.x;
      const y = b.y * this.t.k + this.t.y;
      const hw = (b.w * this.t.k) / 2;
      const hh = (b.h * this.t.k) / 2;
      const visible = x + hw >= 0 && x - hw <= this.width && y + hh >= 0 && y - hh <= this.height - this.bottomInset;
      if (!visible) targets.push({ id, x, y });
    }
    this.markers = layoutAttentionMarkers(targets, { w: this.width, h: this.height, bottomInset: this.bottomInset });
    this.markerRects.clear();
    if (!this.markers.length) return;
    const r = this.canvas.getBoundingClientRect();
    const radius = 15;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const mark of this.markers) {
      for (const id of mark.ids) this.markerRects.set(id, { x: r.left + mark.x - radius, y: r.top + mark.y - radius, w: radius * 2, h: radius * 2 });
      c.beginPath();
      c.arc(mark.x, mark.y, radius, 0, Math.PI * 2);
      c.fillStyle = this.col("accent");
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = withAlpha(this.colors.get("--bg")!, 0.75);
      c.stroke();
      // the arrow points at the card
      const a = mark.angle;
      c.beginPath();
      c.moveTo(mark.x + Math.cos(a) * 7.5, mark.y + Math.sin(a) * 7.5);
      c.lineTo(mark.x + Math.cos(a + 2.5) * 7.5, mark.y + Math.sin(a + 2.5) * 7.5);
      c.lineTo(mark.x + Math.cos(a - 2.5) * 7.5, mark.y + Math.sin(a - 2.5) * 7.5);
      c.closePath();
      c.fillStyle = "#04121f";
      c.fill();
      if (mark.ids.length > 1) {
        c.beginPath();
        c.arc(mark.x + 10, mark.y - 10, 8, 0, Math.PI * 2);
        c.fillStyle = this.colors.get("--bg")!;
        c.fill();
        c.font = `700 10px ${this.font}`;
        c.fillStyle = this.col("fg");
        c.fillText(String(mark.ids.length), mark.x + 10, mark.y - 9.5);
      }
    }
  }

  /** A small "open inside" badge at a node's bottom left (red when its file is missing). */
  private spaceBadge(n: NodeStmt, b: Box) {
    if (!this.spaces.has(n.id)) return;
    const c = this.ctx;
    const k = this.t.k;
    const broken = this.brokenSpaces.has(n.id);
    const tone = broken ? this.col("error") : this.col("accent");
    const w = 20;
    const hgt = 14;
    const x = b.x - b.w / 2 + 6;
    const y = b.y + b.h / 2 - hgt - 6;
    c.beginPath();
    c.roundRect(x, y, w, hgt, 4);
    c.fillStyle = withAlpha(tone, 0.18);
    c.fill();
    c.lineWidth = 1.1 / Math.max(k, 0.6);
    c.strokeStyle = withAlpha(tone, broken ? 0.95 : 0.8);
    c.stroke();
    // an arrow into a corner: the node has a space inside
    c.beginPath();
    c.moveTo(x + 5, y + hgt - 4);
    c.lineTo(x + w - 5, y + 4);
    c.moveTo(x + w - 9, y + 4);
    c.lineTo(x + w - 5, y + 4);
    c.lineTo(x + w - 5, y + 8);
    if (broken) {
      c.moveTo(x + 4, y + 3);
      c.lineTo(x + w - 4, y + hgt - 3);
    }
    c.strokeStyle = tone;
    c.stroke();
  }

  /** Progress dot and warning marker of a node (shapes draw them themselves). */
  private marks(n: NodeStmt, b: Box) {
    const c = this.ctx;
    const prog = n.fields.find(([f]) => f === "progress")?.[1];
    const pv = prog === undefined ? undefined : isSym(prog) ? prog.sym : String(prog);
    if (pv && PROGRESS[pv]) {
      c.beginPath();
      c.arc(b.x + b.w / 2 - 9, b.y - b.h / 2 + 9, 5, 0, Math.PI * 2);
      c.fillStyle = this.colors.get(PROGRESS[pv])!;
      c.fill();
    }
    if (this.warned.has(n.id)) {
      c.beginPath();
      c.arc(b.x - b.w / 2 + 9, b.y - b.h / 2 + 9, 5.5, 0, Math.PI * 2);
      c.fillStyle = this.col("warning");
      c.fill();
      c.fillStyle = "#000";
      c.font = `800 9px ${this.font}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("!", b.x - b.w / 2 + 9, b.y - b.h / 2 + 9.5);
    }
  }

  /** Measure the same wrapped content used by the painter, including every option and its tap padding. */
  private questionHeight(n: NodeStmt, width: number, card: "ask" | "check"): number {
    const inner = Math.max(1, width - 20);
    const check = card === "check";
    this.ctx.font = `${check ? "600 12.5" : "500 12"}px ${this.font}`;
    const prompt = this.field(n, check ? "ask" : "prompt") || n.label;
    let height = 10 + 15 + (check ? 0 : 18) + this.wrap(check ? n.id : `${n.id}#prompt`, plainText(prompt), inner).length * 16 + (check ? 6 : 5);
    const options = this.optionList(n);
    for (let i = 0; i < options.length; i++) height += this.optionHeight(n.id, i, options[i], inner) + 6;
    if (this.field(n, "select") === "many") height += 30;
    if (check && this.field(n, "status") !== "open" && this.field(n, "feedback")) {
      this.ctx.font = `italic 400 11.5px ${this.font}`;
      height += this.wrap(`${n.id}#fb`, plainText(this.field(n, "feedback")), inner).length * 15 + 4;
    }
    if (!check && this.field(n, "answered") === "true") {
      this.ctx.font = `500 11.5px ${this.font}`;
      height += this.wrap(`${n.id}#answer`, `You: ${this.field(n, "reply").trim()}`, inner).length * 15;
    } else height += 40;
    return height + 10;
  }

  private optionLines(id: string, index: number, text: string, width: number): string[] {
    this.ctx.font = `500 12px ${this.font}`;
    return this.wrap(`${id}#option:${index}`, text, Math.max(1, width - 34));
  }

  private optionHeight(id: string, index: number, text: string, width: number): number {
    return Math.max(30, this.optionLines(id, index, text, width).length * 16 + 12);
  }

  /** Full-width, multiline choice: never horizontally scale the label into one line. */
  private drawOption(n: NodeStmt, index: number, text: string, x: number, y: number, width: number, tone: string, fg: string, picked: boolean, many: boolean, enabled: boolean): number {
    const c = this.ctx;
    const lines = this.optionLines(n.id, index, text, width);
    const height = Math.max(30, lines.length * 16 + 12);
    c.beginPath();
    c.roundRect(x, y, width, height, 8);
    c.fillStyle = withAlpha(picked ? tone : fg, picked ? 0.24 : 0.06);
    c.fill();
    c.lineWidth = 1 / Math.max(this.t.k, 0.6);
    c.strokeStyle = withAlpha(picked ? tone : fg, picked ? 0.95 : 0.25);
    c.stroke();
    c.beginPath();
    if (many) c.roundRect(x + 7, y + height / 2 - 4.5, 9, 9, 2);
    else c.arc(x + 11.5, y + height / 2, 4.5, 0, Math.PI * 2);
    c.strokeStyle = withAlpha(fg, 0.7);
    c.stroke();
    if (picked) {
      c.fillStyle = tone;
      c.fill();
    }
    c.font = `500 12px ${this.font}`;
    c.fillStyle = withAlpha(fg, 0.92);
    c.textAlign = "left";
    c.textBaseline = "top";
    for (let i = 0; i < lines.length; i++) c.fillText(lines[i], x + 24, y + 6 + i * 16);
    if (enabled) this.registerPart(n.id, `option:${index}`, { t: "option", text }, x, y, x + width, y + height);
    return height;
  }

  private field(n: NodeStmt, name: string): string {
    const v = n.fields.find(([f]) => f === name)?.[1];
    return v === undefined ? "" : isSym(v) ? v.sym : Array.isArray(v) ? v.join(", ") : String(v);
  }

  /** Text broken into lines that fit `width` at the current font, cached per node. */
  private wrap(key: string, text: string, width: number): string[] {
    const id = `${key}|${this.ctx.font}|${width}|${text}`;
    const hit = this.wrapped.get(id);
    if (hit) return hit;
    const c = this.ctx;
    const out: string[] = [];
    for (const para of text.split("\n")) {
      let cur = "";
      for (const word of para.trim().split(/\s+/)) {
        const next = cur ? `${cur} ${word}` : word;
        if (c.measureText(next).width <= width) {
          cur = next;
          continue;
        }
        if (cur) out.push(cur);
        cur = "";
        if (c.measureText(word).width <= width) cur = word;
        else for (const char of word) {
          if (cur && c.measureText(cur + char).width > width) {
            out.push(cur);
            cur = "";
          }
          cur += char;
        }
      }
      out.push(cur.trimEnd());
    }
    this.wrapped.set(id, out);
    return out;
  }

  /** Wrapped text from `y` down, at most `maxH` high; returns the height used. */
  private para(key: string, text: string, x: number, y: number, w: number, maxH: number, font: string, color: string, lh: number): number {
    if (!text || maxH < lh) return 0;
    const c = this.ctx;
    c.font = font;
    c.fillStyle = color;
    c.textAlign = "left";
    c.textBaseline = "top";
    const lines = this.wrap(key, plainText(text), w).slice(0, Math.floor(maxH / lh));
    lines.forEach((l, i) => c.fillText(l, x, y + i * lh));
    return lines.length * lh;
  }

  /** Study cards: the subject, fogged doors, checks, wonders and far neighbours. */
  private drawStudyCard(n: NodeStmt, b: Box, color: string, on: boolean) {
    const c = this.ctx;
    const k = this.t.k;
    const x0 = b.x - b.w / 2,
      y0 = b.y - b.h / 2;
    const fg = this.col("fg");
    const pad = 10,
      inner = b.w - 2 * pad;
    const bottom = y0 + b.h - pad;
    const status = this.field(n, "status");
    const answered = this.field(n, "answered") === "true";
    const tone =
      b.card === "check"
        ? status === "passed"
          ? this.col("success")
          : status === "not_yet"
            ? this.col("warning")
            : this.col("accent")
        : b.card === "wonder" && answered
          ? this.col("success")
          : color;
    c.beginPath();
    c.roundRect(x0, y0, b.w, b.h, b.card === "door" ? 18 : 10);
    c.fillStyle = this.colors.get("--surface")!;
    c.fill();
    if (b.card === "door") {
      // fog: a haze that thins towards the bottom, a dashed edge, a big question mark
      const g = c.createLinearGradient(x0, y0, x0, y0 + b.h);
      g.addColorStop(0, withAlpha(fg, 0.16));
      g.addColorStop(1, withAlpha(fg, 0.03));
      c.fillStyle = g;
      c.fill();
      c.setLineDash([5, 5]);
      c.lineWidth = (on ? 2.6 : 1.4) / Math.max(k, 0.6);
      c.strokeStyle = on ? this.col("accent") : withAlpha(fg, 0.45);
      c.stroke();
      c.setLineDash([]);
      c.save();
      c.clip();
      c.font = `800 34px ${this.font}`;
      c.fillStyle = withAlpha(fg, 0.35);
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillText("?", x0 + 14, b.y);
      this.para(n.id, this.field(n, "teaser"), x0 + 44, y0 + pad + 2, b.w - 44 - pad, b.h - 2 * pad, `italic 500 12.5px ${this.font}`, withAlpha(fg, 0.9), 16);
      c.restore();
      return;
    }
    c.fillStyle = withAlpha(tone, b.card === "subject" ? 0.14 : 0.09);
    c.fill();
    c.lineWidth = (on ? 2.6 : b.card === "subject" ? 2 : 1.2) / Math.max(k, 0.6);
    c.strokeStyle = on ? this.col("accent") : withAlpha(tone, 0.9);
    c.stroke();
    c.save();
    c.clip();
    let y = y0 + pad;
    // a small header line: what the card is
    const badge =
      b.card === "check"
        ? `${(this.field(n, "type") || "check").toUpperCase()}${this.field(n, "select") === "many" ? " · pick all that fit" : ""} · ${status === "passed" ? "passed ✓" : status === "not_yet" ? "not yet" : "open"}`
        : b.card === "far"
          ? `FAR NEIGHBOUR${this.field(n, "from") ? ` · ${this.field(n, "from")}` : ""}`
          : b.card === "wonder"
            ? answered
              ? "I WONDERED · answered ✓"
              : "I WONDER"
            : `SUBJECT · ${this.field(n, "strictness") || "normal"} · ${this.field(n, "mode") || "plan"}`;
    c.font = `700 9.5px ${this.font}`;
    c.fillStyle = withAlpha(tone, 0.95);
    c.textAlign = "left";
    c.textBaseline = "top";
    c.fillText(badge, x0 + pad, y, inner);
    y += 15;
    c.font = `650 ${b.card === "subject" ? 15 : 13}px ${this.font}`;
    c.fillStyle = fg;
    if (b.card === "check") {
      y += this.para(n.id, this.field(n, "ask") || n.label, x0 + pad, y, inner, bottom - y, `600 12.5px ${this.font}`, fg, 16) + 6;
      const reply = this.field(n, "reply").trim();
      const open = status !== "passed";
      const opts = n.fields.find(([f]) => f === "options")?.[1];
      const names = Array.isArray(opts) ? opts.map((o) => (isSym(o) ? o.sym : String(o))) : [];
      const many = this.field(n, "select") === "many";
      // ticked here and not sent yet; else what was sent last time
      const ticked = this.picks.get(n.id);
      const chosen = ticked ?? new Set(many ? reply.split(" | ") : [reply]);
      for (let i = 0; i < names.length; i++) {
        const text = names[i];
        const height = this.optionHeight(n.id, i, text, inner);
        if (y + height > bottom) break;
        y += this.drawOption(n, i, text, x0 + pad, y, inner, tone, fg, chosen.has(text), many, open) + 6;
      }
      if (many && open && y + 26 <= bottom) {
        // several picks go together: a send button under the options
        const ready = !!ticked?.size;
        const bw = 130;
        c.beginPath();
        c.roundRect(x0 + pad + inner - bw, y, bw, 24, 12);
        c.fillStyle = ready ? this.col("accent") : withAlpha(fg, 0.08);
        c.fill();
        c.font = `700 12px ${this.font}`;
        c.fillStyle = ready ? "#04121f" : withAlpha(fg, 0.5);
        c.textAlign = "center";
        c.fillText(ready ? "Send my picks" : "Tick all that fit", x0 + pad + inner - bw / 2, y + 6, bw - 8);
        c.textAlign = "left";
        if (ready) this.registerPart(n.id, "send", { t: "send" }, x0 + pad + inner - bw, y, x0 + pad + inner, y + 24);
        y += 30;
      }
      const fb = this.field(n, "feedback");
      if (fb && status !== "open")
        y += this.para(`${n.id}#fb`, fb, x0 + pad, y, inner, bottom - y - 30, `italic 400 11.5px ${this.font}`, withAlpha(status === "passed" ? this.col("success") : this.col("warning"), 0.95), 15) + 4;
      // the answer box: written right on the card
      const boxH = Math.min(40, bottom - y);
      if (boxH >= 22) {
        const typed = !!reply && !reply.split(" | ").every((r) => names.includes(r));
        c.beginPath();
        c.roundRect(x0 + pad, y, inner, boxH, 8);
        c.fillStyle = withAlpha(fg, typed ? 0.08 : 0.03);
        c.fill();
        c.setLineDash(typed ? [] : [4, 4]);
        c.lineWidth = 1 / Math.max(k, 0.6);
        c.strokeStyle = withAlpha(typed ? tone : fg, typed ? 0.7 : 0.35);
        c.stroke();
        c.setLineDash([]);
        const hint = !open
          ? reply
            ? `You: ${reply}`
            : ""
          : typed
            ? `You: ${reply}${status === "open" ? "  · sent" : ""}`
            : status === "not_yet"
              ? "✎ Try again here"
              : this.field(n, "type") === "guess"
                ? "✎ Your guess here"
                : names.length
                  ? "✎ Or say it in your words"
                  : "✎ Answer here";
        this.para(`${n.id}#reply|${hint}`, hint, x0 + pad + 8, y + 5, inner - 16, boxH - 6, `${typed ? "500" : "italic 400"} 12px ${this.font}`, withAlpha(fg, typed ? 0.92 : 0.6), 15);
        if (open) this.registerPart(n.id, "reply", { t: "reply" }, x0 + pad, y, x0 + pad + inner, y + boxH);
      }
    } else {
      c.fillText(n.label, x0 + pad, y, inner);
      y += b.card === "subject" ? 22 : 19;
      const body = b.card === "subject" ? this.field(n, "about") : b.card === "wonder" ? (answered ? this.field(n, "answer") : "") : this.field(n, "body");
      this.para(n.id, body, x0 + pad, y, inner, bottom - y, `400 12.5px ${this.font}`, withAlpha(fg, 0.85), 16);
    }
    c.restore();
  }

  /** Desk cards: todo, ask, finding, decision and risk (docs/PROJECT.md "Akışlar" 9, "v6: masa kartları"). */
  private drawDeskCard(n: NodeStmt, b: Box, color: string, on: boolean) {
    const c = this.ctx;
    const k = this.t.k;
    const card = deskKindOf(this.m!, n.id)!;
    const m = this.m!;
    const x0 = b.x - b.w / 2,
      y0 = b.y - b.h / 2;
    const pad = 10,
      inner = b.w - 2 * pad,
      bottom = y0 + b.h - pad;
    const fg = this.col("fg");
    const level = this.field(n, "level");
    const tone = card === "risk" ? this.col(level === "high" ? "error" : level === "low" ? "muted" : "warning") : color;
    const finished = isFinished(m, n.id);
    const struck = this.field(n, "struck") === "true";
    c.save();
    // a finished card stays in place, drawn faint; a tap opens it at its normal size (expand)
    if (finished && !this.expanded.has(n.id)) c.globalAlpha = 0.55;
    c.beginPath();
    c.roundRect(x0, y0, b.w, b.h, 10);
    c.fillStyle = this.colors.get("--surface")!;
    c.fill();
    c.fillStyle = withAlpha(tone, 0.07);
    c.fill();
    c.lineWidth = (on ? 2.6 : 1.2) / Math.max(k, 0.6);
    c.strokeStyle = on ? this.col("accent") : withAlpha(tone, 0.9);
    c.stroke();
    c.save();
    c.clip();
    c.textAlign = "left";
    c.textBaseline = "top";
    let y = y0 + pad;
    const steps = card === "todo" ? this.stepList(n) : [];
    const done = steps.filter((s) => s.done).length;
    const badge =
      card === "todo"
        ? `TODO · ${done}/${steps.length}`
        : card === "ask"
          ? `ASK${this.field(n, "answered") === "true" ? " · answered" : this.field(n, "select") === "many" ? " · pick all that fit" : ""}`
          : card === "finding"
            ? "FINDING"
            : card === "decision"
              ? "DECISION"
              : `RISK${level ? ` · ${level}` : ""}`;
    c.font = `700 9.5px ${this.font}`;
    c.fillStyle = withAlpha(tone, 0.95);
    c.fillText(badge, x0 + pad, y, inner);
    y += 15;
    c.font = `650 13px ${this.font}`;
    c.fillStyle = fg;
    c.fillText(n.label, x0 + pad, y, inner);
    y += 18;
    if (card === "todo") {
      const today = new Date().toLocaleDateString("sv-SE");
      for (let i = 0; i < steps.length && y + 19 <= bottom; i++) {
        const s = steps[i];
        const overdue = !!s.due && !s.done && s.due < today;
        const ink = s.done ? withAlpha(fg, 0.45) : overdue ? this.col("error") : withAlpha(fg, 0.92);
        c.beginPath();
        c.roundRect(x0 + pad, y + 3, 11, 11, 3);
        c.lineWidth = 1.1 / Math.max(k, 0.6);
        c.strokeStyle = withAlpha(overdue ? this.col("error") : fg, s.done ? 0.45 : 0.7);
        c.stroke();
        if (s.done) {
          c.fillStyle = withAlpha(fg, 0.45);
          c.fill();
          c.font = `800 9px ${this.font}`;
          c.fillStyle = this.colors.get("--surface")!;
          c.fillText("✓", x0 + pad + 2, y + 4);
        }
        c.font = `400 11.5px ${this.font}`;
        c.fillStyle = ink;
        const meta = [s.owner && `@${s.owner}`, s.due && `~${s.due}`].filter(Boolean) as string[];
        let right = x0 + b.w - pad;
        c.font = `500 9.5px ${this.font}`;
        for (const part of [...meta].reverse()) {
          const w = c.measureText(part).width;
          c.fillStyle = part.startsWith("~") && overdue ? this.col("error") : withAlpha(fg, 0.45);
          c.textAlign = "right";
          c.fillText(part, right, y + 4, inner);
          right -= w + 6;
          c.textAlign = "left";
        }
        c.font = `400 11.5px ${this.font}`;
        c.fillStyle = ink;
        c.fillText(s.text, x0 + pad + 18, y + 3, Math.max(10, right - (x0 + pad + 18)));
        this.registerPart(n.id, `step:${i}`, { t: "step", index: i }, x0 + pad, y, x0 + b.w - pad, y + 19);
        y += 19;
      }
    } else if (card === "ask") {
      const answered = this.field(n, "answered") === "true";
      y += this.para(`${n.id}#prompt`, this.field(n, "prompt") || n.label, x0 + pad, y, inner, Math.max(0, bottom - y), `500 12px ${this.font}`, withAlpha(fg, 0.9), 16) + 5;
      const opts = this.optionList(n);
      const many = this.field(n, "select") === "many";
      const reply = this.field(n, "reply").trim();
      const ticked = this.picks.get(n.id);
      const chosen = ticked ?? new Set(many ? reply.split(" | ") : [reply]);
      for (let i = 0; i < opts.length; i++) {
        const text = opts[i];
        const height = this.optionHeight(n.id, i, text, inner);
        if (y + height > bottom) break;
        y += this.drawOption(n, i, text, x0 + pad, y, inner, tone, fg, chosen.has(text), many, !answered) + 6;
      }
      if (many && !answered && y + 25 <= bottom && ticked?.size) {
        const bw = 130;
        c.beginPath();
        c.roundRect(x0 + pad + inner - bw, y, bw, 23, 11.5);
        c.fillStyle = this.col("accent");
        c.fill();
        c.font = `700 12px ${this.font}`;
        c.fillStyle = "#04121f";
        c.textAlign = "center";
        c.fillText("Send my picks", x0 + pad + inner - bw / 2, y + 5, bw - 8);
        c.textAlign = "left";
        this.registerPart(n.id, "send", { t: "send" }, x0 + pad + inner - bw, y, x0 + pad + inner, y + 23);
        y += 28;
      }
      // the answer box: written right on the card, like a study check
      if (answered) {
        c.font = `500 11.5px ${this.font}`;
        c.fillStyle = this.col("success");
        const lines = this.wrap(`${n.id}#answer`, `You: ${reply}`, inner).slice(0, Math.max(0, Math.floor((bottom - y) / 15)));
        lines.forEach((l, i) => c.fillText(l, x0 + pad, y + i * 15));
      } else {
        const boxH = Math.min(38, bottom - y);
        if (boxH >= 22) {
          c.beginPath();
          c.roundRect(x0 + pad, y, inner, boxH, 8);
          c.fillStyle = withAlpha(fg, 0.03);
          c.fill();
          c.setLineDash([4, 4]);
          c.lineWidth = 1 / Math.max(k, 0.6);
          c.strokeStyle = withAlpha(fg, 0.35);
          c.stroke();
          c.setLineDash([]);
          const hint = opts.length ? "✎ Answer here, or pick above" : "✎ Answer here";
          this.para(`${n.id}#reply`, hint, x0 + pad + 8, y + 5, inner - 16, boxH - 6, `italic 400 12px ${this.font}`, withAlpha(fg, 0.6), 15);
          this.registerPart(n.id, "reply", { t: "reply" }, x0 + pad, y, x0 + b.w - pad, y + boxH);
        }
      }
    } else if (card === "decision") {
      y += this.para(`${n.id}#chosen`, this.field(n, "chosen"), x0 + pad, y, inner, Math.max(0, bottom - y), `600 12.5px ${this.font}`, fg, 16) + 4;
      const why = this.field(n, "why");
      if (why && y + 12 < bottom) {
        c.font = `600 10px ${this.font}`;
        c.fillStyle = withAlpha(tone, 0.95);
        c.fillText("Why:", x0 + pad, y);
        y += 13;
        this.para(`${n.id}#why`, why, x0 + pad, y, inner, Math.max(0, bottom - y), `400 11.5px ${this.font}`, withAlpha(fg, 0.8), 15);
      }
    } else if (card === "finding") {
      const source = parseSource(this.field(n, "source"));
      const room = bottom - y - (source ? 20 : 0);
      this.para(n.id, this.field(n, "body"), x0 + pad, y, inner, Math.max(0, room), `400 12px ${this.font}`, withAlpha(fg, 0.85), 16);
      if (source) {
        const sy = bottom - 18;
        c.font = `500 10.5px ${this.font}`;
        c.fillStyle = withAlpha(fg, 0.65);
        const label = source.url ? `↗ ${source.url}` : `${source.path}${source.lines ? `:${source.lines}` : ""}`;
        c.fillText(label, x0 + pad, sy, inner - 34);
        c.fillStyle = withAlpha(this.col("accent"), 0.95);
        c.textAlign = "right";
        c.fillText(source.url ? "Open" : "Open file", x0 + b.w - pad, sy);
        c.textAlign = "left";
        this.registerPart(n.id, "source", { t: "source", text: this.field(n, "source") }, x0 + pad, sy - 2, x0 + b.w - pad, sy + 14);
      }
    } else {
      // risk: what could break, in the level's colour
      this.para(n.id, this.field(n, "body"), x0 + pad, y, inner, Math.max(0, bottom - y), `400 12px ${this.font}`, withAlpha(fg, 0.85), 16);
    }
    c.restore();
    if (struck) {
      // a struck card wears the line: it stays on the table, finished
      c.beginPath();
      c.moveTo(x0 + 8, b.y);
      c.lineTo(x0 + b.w - 8, b.y);
      c.lineWidth = 1.8 / Math.max(k, 0.6);
      c.strokeStyle = withAlpha(this.col("error"), 0.85);
      c.stroke();
    }
    c.restore();
  }

  private stepList(n: NodeStmt): Step[] {
    const v = n.fields.find(([f]) => f === "steps")?.[1];
    const raw = Array.isArray(v) ? v : [];
    return raw.flatMap((x) => (isSym(x) || typeof x === "string" ? [parseStep(isSym(x) ? x.sym : x)] : []));
  }

  private optionList(n: NodeStmt): string[] {
    const v = n.fields.find(([f]) => f === "options")?.[1];
    return Array.isArray(v) ? v.flatMap((x) => (isSym(x) ? [x.sym] : typeof x === "string" ? [x] : [])) : [];
  }

  /** A card: its label as a title and its material (note text, code, picture, link, study cards) below, clipped to its size. */
  private drawCard(n: NodeStmt, b: Box, color: string, on: boolean) {
    if (deskKindOf(this.m!, n.id)) {
      this.drawDeskCard(n, b, color, on);
      return;
    }
    if (b.card === "subject" || b.card === "door" || b.card === "check" || b.card === "wonder" || b.card === "far") {
      this.drawStudyCard(n, b, color, on);
      return;
    }
    const c = this.ctx;
    const k = this.t.k;
    const x0 = b.x - b.w / 2,
      y0 = b.y - b.h / 2;
    c.beginPath();
    c.roundRect(x0, y0, b.w, b.h, 10);
    c.fillStyle = this.colors.get("--surface")!;
    c.fill();
    c.fillStyle = withAlpha(color, b.card === "note" ? 0.14 : 0.08);
    c.fill();
    c.lineWidth = (on ? 2.6 : 1.2) / Math.max(k, 0.6);
    c.strokeStyle = on ? this.col("accent") : withAlpha(color, 0.9);
    c.stroke();
    c.save();
    c.clip();
    const pad = 10;
    const fg = this.col("fg");
    c.textAlign = "left";
    c.textBaseline = "top";
    if (b.card === "link") {
      const url = this.field(n, "url");
      let host = url;
      try {
        host = new URL(url).host;
      } catch {
        /* not a full URL: shown as written */
      }
      c.font = `600 13px ${this.font}`;
      c.fillStyle = fg;
      c.fillText(`↗ ${this.field(n, "title") || n.label}`, x0 + pad, y0 + pad, b.w - 2 * pad);
      c.font = `500 11px ${this.font}`;
      c.fillStyle = withAlpha(fg, 0.6);
      c.fillText(host, x0 + pad, y0 + pad + 19, b.w - 2 * pad);
      c.restore();
      return;
    }
    c.font = `650 13px ${this.font}`;
    c.fillStyle = fg;
    c.fillText(n.label, x0 + pad, y0 + pad, b.w - 2 * pad);
    const top = y0 + pad + 20,
      inner = b.w - 2 * pad,
      room = b.y + b.h / 2 - pad - top;
    if (room < 10) {
      // a card resized too small for anything under its title
      c.restore();
      return;
    }
    if (b.card === "note") {
      c.font = `400 12.5px ${this.font}`;
      c.fillStyle = withAlpha(fg, 0.85);
      const lines = this.wrap(n.id, plainText(this.field(n, "body")), inner);
      lines.slice(0, Math.floor(room / 16)).forEach((l, i) => c.fillText(l, x0 + pad, top + i * 16));
    } else if (b.card === "code") {
      c.beginPath();
      c.roundRect(x0 + 6, top - 4, b.w - 12, room + 8, 6);
      c.fillStyle = withAlpha(this.colors.get("--bg")!, 0.9);
      c.fill();
      c.font = `400 11px ${this.mono}`;
      c.fillStyle = withAlpha(fg, 0.88);
      const lines = (this.getCode?.(n) ?? this.field(n, "body")).split("\n");
      lines.slice(0, Math.floor(room / 14)).forEach((l, i) => c.fillText(l.replace(/\t/g, "  "), x0 + pad, top + i * 14));
      const lang = this.field(n, "lang");
      if (lang) {
        c.font = `600 10px ${this.font}`;
        c.textAlign = "right";
        c.fillStyle = withAlpha(fg, 0.5);
        c.fillText(lang, x0 + b.w - pad, y0 + pad + 2);
      }
    } else if (b.card === "image") {
      const caption = this.field(n, "caption");
      const area = room - (caption ? 16 : 0);
      const img = this.getImage?.(this.field(n, "src"));
      if (img && img.naturalWidth) {
        const s = Math.min(inner / img.naturalWidth, area / img.naturalHeight);
        const w = img.naturalWidth * s,
          h = img.naturalHeight * s;
        c.drawImage(img, x0 + pad + (inner - w) / 2, top + (area - h) / 2, w, h);
      } else {
        c.font = `500 11.5px ${this.font}`;
        c.textAlign = "center";
        c.fillStyle = withAlpha(fg, 0.5);
        c.fillText(this.field(n, "src") ? "loading picture..." : "no picture yet", b.x, top + area / 2 - 6);
      }
      if (caption) {
        c.font = `400 11px ${this.font}`;
        c.textAlign = "left";
        c.fillStyle = withAlpha(fg, 0.7);
        c.fillText(caption, x0 + pad, top + area + 3, inner);
      }
    }
    c.restore();
  }

  /** The sketch layer, over everything: strokes as smooth curves through their points. */
  private drawInk() {
    const strokes = Object.values(this.layout.ink ?? {});
    const g = this.gesture;
    if (g?.type === "pen" && g.pts && g.pts.length >= 4) strokes.push({ pts: g.pts, color: this.penColor, w: this.penWidth });
    if (!strokes.length) return;
    this.strokes(this.ctx, strokes);
  }

  private strokes(c: CanvasRenderingContext2D, strokes: Stroke[]) {
    c.lineCap = "round";
    c.lineJoin = "round";
    for (const s of strokes) {
      const p = s.pts;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      for (let i = 2; i + 2 < p.length; i += 2) c.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
      c.lineTo(p[p.length - 2], p[p.length - 1]);
      c.strokeStyle = this.col(s.color, "--fg");
      c.lineWidth = s.w;
      c.stroke();
    }
  }

  /** The given sketch strokes alone as a PNG (base64, no data: prefix) on the page background, or null when there are none. */
  sketchPng(ids: string[]): string | null {
    const strokes = ids.flatMap((id) => (this.layout.ink?.[id] ? [this.layout.ink[id]] : []));
    if (!strokes.length) return null;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const s of strokes)
      for (let i = 0; i < s.pts.length; i += 2) {
        x0 = Math.min(x0, s.pts[i] - s.w);
        x1 = Math.max(x1, s.pts[i] + s.w);
        y0 = Math.min(y0, s.pts[i + 1] - s.w);
        y1 = Math.max(y1, s.pts[i + 1] + s.w);
      }
    const pad = 24;
    const w = x1 - x0 + 2 * pad,
      h = y1 - y0 + 2 * pad;
    const scale = Math.min(2, 1400 / Math.max(w, h));
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(w * scale));
    cv.height = Math.max(1, Math.round(h * scale));
    const c = cv.getContext("2d")!;
    c.fillStyle = this.colors.get("--bg")!;
    c.fillRect(0, 0, cv.width, cv.height);
    c.setTransform(scale, 0, 0, scale, (pad - x0) * scale, (pad - y0) * scale);
    this.strokes(c, strokes);
    return cv.toDataURL("image/png").split(",")[1];
  }

  /** Strokes passing within `slack` screen pixels of a screen point. */
  private inkAt(sx: number, sy: number, slack: number): string[] {
    const p = this.toWorld(sx, sy);
    const out: string[] = [];
    for (const [id, s] of Object.entries(this.layout.ink ?? {})) {
      const r = slack / this.t.k + s.w / 2;
      for (let i = 2; i < s.pts.length; i += 2)
        if (segDist(p, { x: s.pts[i - 2], y: s.pts[i - 1] }, { x: s.pts[i], y: s.pts[i + 1] }) <= r) {
          out.push(id);
          break;
        }
    }
    return out;
  }

  /** The one selected node when a screen point is on its resize corner. */
  private onHandle(sx: number, sy: number): string | null {
    const sel = this.selected.length === 1 ? this.selected[0] : null;
    if (sel?.t !== "node") return null;
    const b = this.boxes.get(sel.id);
    if (!b) return null;
    const cx = (b.x + b.w / 2) * this.t.k + this.t.x,
      cy = (b.y + b.h / 2) * this.t.k + this.t.y;
    return Math.hypot(sx - cx, sy - cy) <= HANDLE_PX ? sel.id : null;
  }

  // ---------------------------------------------------------------- hit testing

  private hit(sx: number, sy: number, slack: number): Hit {
    const m = this.m;
    if (!m) return null;
    return pickHit(this.toWorld(sx, sy), this.t.k, slack, [...m.nodes.keys()], this.visual ?? this.boxes, this.paths(), this.frames);
  }

  // ---------------------------------------------------------------- input

  private local(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private bind() {
    const cv = this.canvas;
    cv.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      cv.setPointerCapture(e.pointerId);
      const p = this.local(e);
      this.pointers.set(e.pointerId, p);
      clearTimeout(this.longTimer);
      const mark = this.attentionMarkerAt(p.x, p.y);
      if (mark) {
        // an edge arrow: a tap focuses the card, it never pans or answers
        this.markerPress = { ids: mark.ids, pointer: e.pointerId, x: p.x, y: p.y };
        return;
      }
      if (this.pointers.size === 1) {
        if (this.tool !== "none") {
          // the sketch tools: one finger draws or erases
          const w = this.toWorld(p.x, p.y);
          this.gesture = { type: this.tool, pointer: e.pointerId, hit: null, x0: p.x, y0: p.y, t0: { ...this.t }, moved: false, pts: [w.x, w.y] };
          if (this.tool === "erase") {
            const ids = this.inkAt(p.x, p.y, 14);
            if (ids.length) this.onErase?.(ids);
          }
          return;
        }
        const handle = this.onHandle(p.x, p.y);
        if (handle) {
          const b = this.boxes.get(handle)!;
          this.motion.delete(handle);
          this.gesture = { type: "resize", pointer: e.pointerId, hit: null, x0: p.x, y0: p.y, t0: { ...this.t }, moved: false, resize: { id: handle, x: b.x, y: b.y, w: b.w, h: b.h } };
          return;
        }
        const hit = this.hit(p.x, p.y, e.pointerType === "mouse" ? 2 : 10);
        const type = hit?.t === "node" ? "node" : hit?.t === "frame" ? "frame" : "pan";
        const g: Gesture = { type, pointer: e.pointerId, hit, x0: p.x, y0: p.y, t0: { ...this.t }, moved: false };
        if (type !== "pan") {
          const many = hit?.t === "node" && this.selected.some((s) => s?.t === "node" && s.id === hit.id);
          // a drag on a selected node moves the whole selection
          const ids =
            hit?.t === "node"
              ? many
                ? this.selected.flatMap((s) => (s?.t === "node" ? [s.id] : []))
                : [hit.id]
              : hit?.t === "frame" && this.m
                ? frameNodes(this.m, hit.id)
                : [];
          g.start = new Map(ids.filter((id) => this.layout.nodes[id]).map((id) => [id, { ...this.layout.nodes[id] }]));
          // the user now owns these positions; an in-flight glide must not fight the finger
          for (const id of g.start.keys()) this.motion.delete(id);
        }
        this.gesture = g;
        this.longTimer = window.setTimeout(() => {
          if (this.gesture === g && !g.moved) {
            this.gesture = null;
            navigator.vibrate?.(15);
            this.onLongPress?.(hit, this.toWorld(p.x, p.y));
          }
        }, LONG_PRESS_MS);
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        // a second finger: a stroke in progress is dropped, the gesture becomes a pinch
        this.markerPress = null;
        this.finishDrag();
        this.gesture = { type: "pinch", pointer: -1, hit: null, x0: 0, y0: 0, t0: { ...this.t }, moved: true, d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx0: (a.x + b.x) / 2, my0: (a.y + b.y) / 2 };
      }
    });
    cv.addEventListener("pointermove", (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      const p = this.local(e);
      this.pointers.set(e.pointerId, p);
      if (this.markerPress) {
        if (this.markerPress.pointer === e.pointerId && Math.hypot(p.x - this.markerPress.x, p.y - this.markerPress.y) > TAP_MOVE) this.markerPress = null;
        return;
      }
      const g = this.gesture;
      if (!g) return;
      if (g.type === "pinch") {
        if (this.pointers.size < 2) return;
        const [a, b] = [...this.pointers.values()];
        const k = Math.min(MAX_K, Math.max(MIN_K, (g.t0.k * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0!));
        const f = k / g.t0.k;
        this.t = { k, x: (a.x + b.x) / 2 - (g.mx0! - g.t0.x) * f, y: (a.y + b.y) / 2 - (g.my0! - g.t0.y) * f };
        this.onView?.();
        this.redraw();
        return;
      }
      if (g.pointer !== e.pointerId) return;
      if (g.type === "pen") {
        const w = this.toWorld(p.x, p.y);
        const n = g.pts!.length;
        if (Math.hypot(w.x - g.pts![n - 2], w.y - g.pts![n - 1]) * this.t.k >= 2) g.pts!.push(Math.round(w.x * 10) / 10, Math.round(w.y * 10) / 10);
        g.moved = true;
        this.redraw();
        return;
      }
      if (g.type === "erase") {
        const ids = this.inkAt(p.x, p.y, 14);
        if (ids.length) this.onErase?.(ids);
        return;
      }
      if (!g.moved && Math.hypot(p.x - g.x0, p.y - g.y0) < TAP_MOVE) return;
      g.moved = true;
      clearTimeout(this.longTimer);
      if (g.resize) {
        const r = g.resize;
        const box = this.layout.nodes[r.id];
        if (box) {
          box.w = Math.round(Math.max(MIN_W, r.w + (p.x - g.x0) / this.t.k));
          box.h = Math.round(Math.max(MIN_H, r.h + (p.y - g.y0) / this.t.k));
          box.x = Math.round((r.x + (box.w - r.w) / 2) * 10) / 10;
          box.y = Math.round((r.y + (box.h - r.h) / 2) * 10) / 10;
          this.wrapped.clear();
          this.layoutBoxes();
          this.rememberPosition(r.id);
        }
      } else if (g.start) {
        const dx = (p.x - g.x0) / this.t.k,
          dy = (p.y - g.y0) / this.t.k;
        for (const [id, s] of g.start) this.layout.nodes[id] = { ...s, x: s.x + dx, y: s.y + dy };
        this.layoutBoxes();
        for (const id of g.start.keys()) this.rememberPosition(id);
      } else {
        this.t = { ...g.t0, x: g.t0.x + p.x - g.x0, y: g.t0.y + p.y - g.y0 };
        this.onView?.();
      }
      this.redraw();
    });
    const end = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      clearTimeout(this.longTimer);
      const press = this.markerPress;
      if (press && press.pointer === e.pointerId) {
        this.markerPress = null;
        const p = this.local(e);
        if (e.type === "pointerup" && Math.hypot(p.x - press.x, p.y - press.y) <= TAP_MOVE && this.attentionMarkerAt(p.x, p.y)) {
          this.markers = [];
          this.markerRects.clear();
          this.focusNode(press.ids[0]);
        }
        this.redraw();
        return;
      }
      const g = this.gesture;
      if (!g) return;
      if (g.type === "pinch") {
        const rest = [...this.pointers.entries()][0];
        this.gesture = rest ? { type: "pan", pointer: rest[0], hit: null, x0: rest[1].x, y0: rest[1].y, t0: { ...this.t }, moved: true } : null;
        return;
      }
      if (g.pointer !== e.pointerId) return;
      this.gesture = null;
      if (g.type === "pen") {
        if (g.pts!.length >= 4) this.onInk?.({ pts: g.pts!, color: this.penColor, w: this.penWidth });
        this.redraw();
        return;
      }
      if (g.type === "erase") return;
      if (g.moved) {
        if (g.start) this.onMoved?.([...g.start.keys()]);
        if (g.resize) this.onMoved?.([g.resize.id]);
      } else if (e.type === "pointerup") {
        const at = this.toWorld(g.x0, g.y0);
        const hit = g.hit;
        const part = hit?.t === "node" ? this.parts.find((p) => p.id === hit.id && at.x >= p.x0 && at.x <= p.x1 && at.y >= p.y0 && at.y <= p.y1) : undefined;
        if (part && this.onCardPart) this.onCardPart(part.id, part.part);
        else this.onTap?.(g.hit, at);
      }
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const p = this.local(e);
        const k = Math.min(MAX_K, Math.max(MIN_K, this.t.k * Math.exp(-e.deltaY * 0.0015)));
        const f = k / this.t.k;
        this.t = { k, x: p.x - (p.x - this.t.x) * f, y: p.y - (p.y - this.t.y) * f };
        this.onView?.();
        this.redraw();
      },
      { passive: false },
    );
  }

  /** A second finger during a drag ends the drag where it is. */
  private finishDrag() {
    const g = this.gesture;
    if (g?.start && g.moved) this.onMoved?.([...g.start.keys()]);
    if (g?.resize && g.moved) this.onMoved?.([g.resize.id]);
  }
}

/** A cubic Bézier as 16 straight pieces. */
function cubic(a: Pos, c1: Pos, c2: Pos, b: Pos): Pos[] {
  const out: Pos[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16,
      u = 1 - t;
    out.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y });
  }
  return out;
}

/** A smooth curve through the points (Catmull-Rom as Bézier pieces), flattened. */
function smooth(pts: Pos[]): Pos[] {
  const out: Pos[] = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    out.push(...cubic(p1, c1, c2, p2).slice(1));
  }
  return out;
}

/** The point half way along a polyline (where a link's label goes). */
function halfway(pts: Pos[]): Pos {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
  let left = lens.reduce((s, l) => s + l, 0) / 2;
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i] && lens[i] > 0) {
      const t = left / lens[i];
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t };
    }
    left -= lens[i];
  }
  return pts[pts.length - 1];
}

/** Markdown as it reads on a card: no heading marks, emphasis, code ticks or link targets; list items get a bullet. */
function plainText(md: string): string {
  return md
    .replace(/^```.*$/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|`)(\S(?:.*?\S)?)\1/g, "$2");
}

/**
 * What a world point `p` hits, at zoom `k` with `slack` screen pixels of tolerance: the topmost node (the last drawn
 * wins), else the nearest link, else a frame's title strip (outer frames first).
 */
export function pickHit(
  p: Pos,
  k: number,
  slack: number,
  nodeIds: string[],
  boxes: ReadonlyMap<string, { x: number; y: number; w: number; h: number }>,
  paths: { e: EdgeStmt; pts: Pos[] }[],
  frames: ReadonlyMap<string, { x0: number; x1: number; y0: number; depth: number }>,
): Hit {
  const s = slack / k;
  for (let i = nodeIds.length - 1; i >= 0; i--) {
    const b = boxes.get(nodeIds[i]);
    if (b && Math.abs(p.x - b.x) <= b.w / 2 + s && Math.abs(p.y - b.y) <= b.h / 2 + s) return { t: "node", id: nodeIds[i] };
  }
  let best: EdgeStmt | null = null;
  let bestD = (slack + 4) / k;
  for (const { e, pts } of paths) {
    for (let i = 1; i < pts.length; i++) {
      const d = segDist(p, pts[i - 1], pts[i]);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
  }
  if (best) return { t: "edge", edge: best };
  // a frame is grabbed by its title strip
  for (const [id, f] of [...frames].sort((a, b) => a[1].depth - b[1].depth)) {
    if (p.x >= f.x0 && p.x <= f.x1 && p.y >= f.y0 - s && p.y <= f.y0 + FRAME_HEAD + 4) return { t: "frame", id };
  }
  return null;
}

/** Distance from p to the segment a-b. */
function segDist(p: Pos, a: Pos, b: Pos): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function withAlpha(color: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function shapePath(c: CanvasRenderingContext2D, b: Box) {
  const { x, y, w, h } = b;
  const l = x - w / 2,
    t = y - h / 2;
  switch (b.shape) {
    case "round":
      c.roundRect(l, t, w, h, 16);
      break;
    case "pill":
      c.roundRect(l, t, w, h, h / 2);
      break;
    case "circle":
      c.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case "diamond":
      c.moveTo(x, t);
      c.lineTo(l + w, y);
      c.lineTo(x, t + h);
      c.lineTo(l, y);
      c.closePath();
      break;
    case "hex":
      c.moveTo(l + 14, t);
      c.lineTo(l + w - 14, t);
      c.lineTo(l + w, y);
      c.lineTo(l + w - 14, t + h);
      c.lineTo(l + 14, t + h);
      c.lineTo(l, y);
      c.closePath();
      break;
    case "note":
      c.moveTo(l, t);
      c.lineTo(l + w - 12, t);
      c.lineTo(l + w, t + 12);
      c.lineTo(l + w, t + h);
      c.lineTo(l, t + h);
      c.closePath();
      break;
    case "store":
      c.moveTo(l, t + 7);
      c.ellipse(x, t + 7, w / 2, 7, 0, Math.PI, 0);
      c.lineTo(l + w, t + h - 7);
      c.ellipse(x, t + h - 7, w / 2, 7, 0, 0, Math.PI);
      c.closePath();
      break;
    default:
      c.roundRect(l, t, w, h, 6);
  }
}

function head(c: CanvasRenderingContext2D, p: Pos, ang: number, filled: boolean, size: number) {
  const a1 = ang + Math.PI - 0.42,
    a2 = ang + Math.PI + 0.42;
  c.beginPath();
  c.moveTo(p.x + Math.cos(a1) * size, p.y + Math.sin(a1) * size);
  c.lineTo(p.x, p.y);
  c.lineTo(p.x + Math.cos(a2) * size, p.y + Math.sin(a2) * size);
  if (filled) {
    c.closePath();
    c.fill();
  } else c.stroke();
}

function diamond(c: CanvasRenderingContext2D, p: Pos, ang: number, size: number) {
  const ux = Math.cos(ang),
    uy = Math.sin(ang);
  const half = size / 2;
  c.beginPath();
  c.moveTo(p.x, p.y);
  c.lineTo(p.x + ux * half - uy * half * 0.6, p.y + uy * half + ux * half * 0.6);
  c.lineTo(p.x + ux * size, p.y + uy * size);
  c.lineTo(p.x + ux * half + uy * half * 0.6, p.y + uy * half - ux * half * 0.6);
  c.closePath();
  c.fill();
}
