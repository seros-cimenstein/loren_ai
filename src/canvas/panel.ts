// Space: a Loren Space diagram (../spacedoc) on an endless canvas — the DevDeck+ phone canvas and Loren's own
// browser canvas are this same code. The panel parses and prints the text itself, keeps its unsaved edits and
// replays them over newer text (pending.ts), and talks to the outside only through SpaceHost/ChatHost (host.ts):
// reading and writing the space, its layout, assets, the chat and small preferences. A node's `space` field opens
// another `.space` file inside the canvas; breadcrumbs (trail.ts) bring you back out.
import {
  applyOp,
  autoPlace,
  edgeKey,
  emptyLayout,
  frameNodes,
  makeId,
  parse,
  print,
  resolve,
  ROUTES,
  sym,
  tidyLayout,
  type Diag,
  type Doc,
  type Layout,
  type Model,
  type NodeBox,
  type NodeStmt,
  type Op,
  type Pos,
  type Stroke,
} from "../spacedoc";
import { isDeskKind, isFinished, parseStep, printStep, type Step } from "../desk";
import { SPACE_FIELD, defaultSubspaceRef, resolveSpaceRef, subspaceText } from "../subspace";
import type { PanelApi } from "./api";
import { ChatDrawer, type ChatSpace } from "./chat";
import { DeskMailbox, type DeskEvent, deskKindOf, nearestNode, parseSource } from "./desk";
import { debounce, h, icon } from "./dom";
import { HostError, type LayoutPatch, type SpaceGetReply, type SpaceHost } from "./host";
import { beside, tildify } from "./paths";
import { replayOps } from "./pending";
import { PREFS_KEY, type Prefs } from "./prefs";
import { checksSheet, edgeSheet, frameSheet, kindsSheet, linkSheet, nodeSheet, routingSheet, sourceSheet, titleSheet } from "./sheets";
import { type CardPart, type Hit, SpaceView, type Tool } from "./spaceview";
import { isStudy as isStudyModel, StudyMode } from "./study";
import { crumbTitle, dropCrumb, openCrumb, parentsOf, pushCrumb, retitleCrumb, type Crumb } from "./trail";
import { confirmSheet, errorEl, openMenu, Panel, spinnerEl, toast } from "./ui";
import { fieldText, optionNames, valueText } from "./values";

const POLL_MS = 4000;
const FALLBACK_TICKS = 3; // a full check every 3 ticks, in case a changed push was missed
const PICTURE_PX = 1600; // a picked picture is scaled down to this on its longer side before it goes to the PC
const INK_COLORS = ["fg", "accent", "error", "warning", "success", "c5"];
const INK_WIDTHS = [2, 4, 9];

/** What the canvas keeps per space (`sp:<path>` in the host's cache): the PC's text and rev, the layout, the edits not saved yet. */
interface Saved {
  rev: string;
  lrev: string;
  text: string;
  layout: Layout;
  pending: Op[];
}

const cloneDoc = (d: Doc): Doc => JSON.parse(JSON.stringify(d));

function sameHit(a: NonNullable<Hit>, b: NonNullable<Hit>): boolean {
  if (a.t === "edge") return b.t === "edge" && a.edge.from === b.edge.from && a.edge.to === b.edge.to && a.edge.kind === b.edge.kind;
  return b.t !== "edge" && a.t === b.t && a.id === b.id;
}
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export class SpacePanel implements PanelApi, ChatSpace {
  private readonly panel: Panel;
  private readonly stageEl = h("div.sp-stage");
  private readonly crumbsEl = h("nav.sp-crumbs", { hidden: true });
  private readonly card = h("div.ws-card.sp-card", { hidden: true });
  private readonly banner = h("div.sp-banner", { hidden: true });
  private readonly chat: ChatDrawer;
  private readonly study: StudyMode;
  private prefs: Prefs;
  private crumbs: Crumb[] = [];
  private readonly btnPen: HTMLButtonElement;
  private readonly inkBar = h("div.sp-inkbar", { hidden: true });
  private readonly btnRefresh: HTMLButtonElement;
  private readonly btnMore: HTMLButtonElement;
  private readonly changedSoon = debounce(() => void this.fetch(), 120);
  private readonly persistSoonFn = debounce(() => this.persistNow(), 600);
  private readonly layoutSoonFn = debounce(() => void this.saveLayout(), 700);
  private readonly viewSoon = debounce(() => this.saveView(), 800);
  private readonly onWatch = (p: string) => this.remoteChanged(p);
  /** Pictures of image cards (by resolved path) and the files of code cards (by path and lines) as they load. */
  private readonly images = new Map<string, HTMLImageElement | "loading" | "failed">();
  private readonly codes = new Map<string, string>();
  private readonly dirtyInk = new Set<string>();
  /** A check answered by sketching: strokes drawn after `sketchFor` was set go to omp as a picture. */
  private sketchFor: string | null = null;
  private sketchStart = new Set<string>();
  private saving = false;
  private fetching = false;
  private staleRuns = 0;
  private loaded = false;
  private ticks = 0;
  private poll = 0;
  private linking: string | null = null;
  private inline: HTMLElement | null = null;
  private spaceCheck = 0;
  private spaceRefs = "";
  /** Takes the panel's save-on-hide hook out of the host again when it closes. */
  private offHide: () => void = () => {};
  /** Desk changes grouped into one `Desk:` message per two seconds (docs/PROJECT.md "Akışlar" 9). */
  private readonly deskMail = new DeskMailbox((text) => void this.sendDeskMessage(text));

  // the open space (read by the sheets through PanelApi)
  path = "";
  rev = "";
  private lrev = "";
  serverText = "";
  doc: Doc = { stmts: [], tail: [] };
  model: Model = resolve(this.doc);
  layout: Layout = emptyLayout();
  errors: Diag[] = [];
  pending: Op[] = [];
  readonly dirtyPos = new Set<string>();
  readonly dirtyEdges = new Set<string>();
  routingDirty = false;
  lastKind = "";
  view: SpaceView | null = null;

  constructor(
    root: HTMLElement,
    private readonly host: SpaceHost,
    private readonly onClosed?: () => void,
  ) {
    this.prefs = host.prefGet<Prefs>(PREFS_KEY, {});
    this.panel = new Panel("Space", "sp", true, root);
    this.btnRefresh = this.panel.action("refresh", "Reload", () => void this.fetch(true));
    this.panel.action("plus", "Add", () => this.addMenu());
    this.btnMore = this.panel.action("more", "More", () => this.moreMenu());
    this.panel.body.append(this.stageEl);
    this.study = new StudyMode(this);
    this.chat = new ChatDrawer(host, this.panel.body, this, this.prefs, () => this.savePrefs());
    this.btnPen = h("button.ib.ws-stage-b.sp-pen", { "aria-label": "Sketch", title: "Sketch", html: icon("edit"), onclick: () => this.setTool(this.view?.tool === "none" ? "pen" : "none") }) as HTMLButtonElement;
    this.stageEl.append(
      this.banner,
      this.crumbsEl,
      h("button.ib.ws-stage-b.ws-fit", { "aria-label": "Fit", title: "Fit", html: icon("expand"), onclick: () => this.view?.fit() }),
      this.btnPen,
      this.inkBar,
      this.card,
    );
    this.panel.onBack = () => {
      if (this.inline) this.closeInline();
      else if (this.linking) this.setLinking(null);
      else if (this.view && this.view.tool !== "none") this.setTool("none");
      else if (this.chat.isOpen()) this.chat.toggle(false);
      else if (this.selection().length) this.setSel([]);
      else if (this.crumbs.length > 1) this.goTo(this.crumbs[this.crumbs.length - 2].path);
      else return false;
      return true;
    };
    this.panel.onClose = () => {
      this.persistNow();
      this.saveView();
      this.deskMail.flush();
      clearInterval(this.poll);
      this.host.watch(null, this.onWatch);
      this.offHide();
      this.offHide = () => {};
      this.chat.destroy();
      this.view?.destroy();
      this.view = null;
      if (window.__lorenTest) delete window.__lorenTest;
      this.onClosed?.();
    };
    this.offHide = host.onHide(() => this.persistNow());
    this.installTestHooks();
  }

  // ---------------------------------------------------------------- lifecycle

  /**
   * The canvas's test-only query interface (docs/PROJECT.md "Test ve doğrulama"): installed only when the served page
   * carries `<meta name="loren-test">` (`startServer({test: true})`), absent in a normal page. It answers in page
   * (CSS pixel) coordinates so a scenario never computes card sizes or the camera itself.
   */
  private installTestHooks() {
    if (!document.querySelector('meta[name="loren-test"]')) return;
    window.__lorenTest = {
      nodeRect: (id) => this.view?.nodeRect(id) ?? null,
      cardPartRect: (id, part) => this.view?.cardPartRect(id, part) ?? null,
      linkMid: (from, to, kind) => this.view?.linkMid(from, to, kind) ?? null,
      attentionMarkerRect: (id) => this.view?.attentionMarkerRect(id) ?? null,
      view: () => (this.view ? { ...this.view.t } : null),
    };
  }

  /**
   * The file of `path` was deleted while it is open (Akışlar 7): go back to the level above it and say so; the
   * deleted level drops out of the trail. The outermost space still closes the canvas as before.
   */
  private spaceDeleted(path: string) {
    if (path !== this.path) return;
    const up = dropCrumb(this.crumbs, path);
    toast("This space was deleted");
    // do not cache a deleted file again (the panel's persistNow runs as the level goes away)
    this.loaded = false;
    void this.host.cachePut(`sp:${path}`, null);
    if (!up) {
      this.close();
      return;
    }
    this.crumbs = up;
    void this.activate(up[up.length - 1].path);
  }

  /** Opens `path` as the space of this canvas (the trail starts over). */
  start(path: string, agent?: string) {
    this.crumbs = [{ path, title: crumbTitle(path) }];
    void this.activate(path, agent);
  }

  /** `openSpace(path, agent)` from the host app: another space (a new trail, or back to its level when it is one of the trail's files), or this one with another agent. */
  open(path: string, agent?: string) {
    if (path === this.path) {
      if (agent) this.chat.useAgent(agent);
      return;
    }
    this.crumbs = openCrumb(this.crumbs, path);
    void this.activate(path, agent);
  }

  /** Into a sub-space (or back out through the breadcrumbs). */
  private goTo(path: string) {
    if (path === this.path) return;
    this.crumbs = pushCrumb(this.crumbs, path);
    void this.activate(path);
  }

  useAgent(target: string) {
    this.chat.useAgent(target);
  }

  /** The PC wrote this space (pushed while it is open): look at once. */
  remoteChanged(path: string) {
    if (path === this.path) this.changedSoon();
  }

  close() {
    this.panel.close();
  }

  /** Drops the open space's state before another file takes its place (the panel itself stays). */
  private resetFor(path: string) {
    // the space being left keeps its cached copy (view, layout and any unsaved edits) for the next visit
    this.deskMail.flush();
    this.persistNow();
    this.saveView();
    clearInterval(this.poll);
    this.view?.destroy();
    this.view = null;
    this.path = path;
    this.rev = "";
    this.lrev = "";
    this.serverText = "";
    this.doc = { stmts: [], tail: [] };
    this.model = resolve(this.doc);
    this.layout = emptyLayout();
    this.errors = [];
    this.pending = [];
    this.saving = false;
    this.fetching = false;
    this.staleRuns = 0;
    this.loaded = false;
    this.ticks = 0;
    this.spaceRefs = "";
    this.spaceCheck++; // a badge pass still awaiting the old file's exists round-trips must not paint the new view
    this.linking = null;
    this.sketchFor = null;
    this.dirtyPos.clear();
    this.dirtyEdges.clear();
    this.dirtyInk.clear();
    this.routingDirty = false;
    this.images.clear();
    this.codes.clear();
    this.closeInline();
    this.card.hidden = true;
    this.banner.hidden = true;
    this.inkBar.hidden = true;
    for (const n of this.stageEl.querySelectorAll(".sp-note")) n.remove();
    for (const n of this.stageEl.querySelectorAll(".sp-canvas")) n.remove();
    this.chat.reset();
    this.study.reset();
  }

  private async activate(path: string, agent?: string) {
    this.resetFor(path);
    this.renderCrumbs();
    if (agent) this.chat.useAgent(agent);
    else this.chat.toggle(this.prefs.chatOpen === true, false);
    this.renderCtx();
    this.panel.setTitle(short(crumbTitle(path), 40), "Loading...");
    const v = new SpaceView(this.stageEl);
    this.view = v;
    this.stageEl.prepend(v.canvas);
    v.onCardSized = (ids) => {
      for (const id of ids) this.dirtyPos.add(id);
      this.layoutSoon();
    };
    v.onTap = (hit) => this.tap(hit);
    v.onLongPress = (hit, at) => (hit ? this.toggleSel(hit) : this.addMenu(at));
    v.onMoved = (ids) => {
      for (const id of ids) this.dirtyPos.add(id);
      // a moved box takes its links off their tidy bend points
      const moved = new Set(ids);
      for (const e of this.model.edges) {
        const k = edgeKey(e);
        if ((moved.has(e.from) || moved.has(e.to)) && this.layout.edges?.[k]) {
          delete this.layout.edges[k];
          this.dirtyEdges.add(k);
        }
      }
      // a moved desk card: omp hears where it went (the nearest ordinary node, when there is one nearby)
      const where = { path: this.path, root: this.model.root, home: this.host.homeDir() };
      for (const id of ids) {
        const kind = deskKindOf(this.model, id);
        if (kind) this.deskMail.add({ t: "move", kind, id, next: nearestNode(this.model, this.layout, id) }, where);
      }
      this.view?.redraw();
      this.layoutSoon();
      this.persistSoon();
    };
    v.onView = () => {
      this.closeInline();
      this.viewSoon();
    };
    v.onInk = (s) => {
      const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      (this.layout.ink ??= {})[id] = s;
      this.inkChanged(id);
    };
    v.onErase = (ids) => {
      for (const id of ids) {
        delete this.layout.ink?.[id];
        this.inkChanged(id);
      }
    };
    v.getImage = (src) => this.image(src);
    v.getCode = (n) => this.code(n);
    v.onCardPart = (id, part) => this.cardPart(id, part);
    const saved = await this.host.cacheGet<Saved>(`sp:${path}`);
    if (this.path !== path) return;
    if (saved && typeof saved.text === "string") {
      this.rev = saved.rev;
      this.lrev = saved.lrev;
      this.serverText = saved.text;
      this.layout = saved.layout?.nodes ? saved.layout : emptyLayout();
      this.pending = saved.pending ?? [];
      this.adoptText(saved.text, true);
      this.loaded = true;
      this.restoreView();
    } else this.stageEl.append(h("div.sp-note", null, spinnerEl("Loading space...")));
    this.host.watch(path, this.onWatch);
    await this.fetch(!saved);
    if (this.path !== path) return;
    clearInterval(this.poll);
    this.poll = window.setInterval(() => this.tick(), POLL_MS);
  }

  private tick() {
    if (!this.path || document.hidden || !this.host.online() || this.saving) return;
    this.host.watch(this.path, this.onWatch); // again: a reconnect starts a fresh subscription
    if (this.pending.length) void this.flush();
    else if (++this.ticks % FALLBACK_TICKS === 0) void this.fetch();
    if (this.dirtyPos.size || this.dirtyEdges.size || this.dirtyInk.size || this.routingDirty) void this.saveLayout();
  }

  private async fetch(full = false) {
    const path = this.path;
    if (!path || this.fetching) return;
    this.fetching = true;
    this.btnRefresh.classList.add("busy");
    try {
      const m = await this.host.get(path, full ? undefined : { rev: this.rev, lrev: this.lrev });
      if (path === this.path) this.applyRemote(m);
    } catch (e) {
      if (path !== this.path) return;
      if (e instanceof HostError && e.code === "gone") {
        this.spaceDeleted(path);
      } else if (!this.loaded) {
        this.stageEl.querySelector(".sp-note")?.remove();
        this.stageEl.append(h("div.sp-note", null, errorEl(this.host.errorText(e), () => void this.fetch(true))));
      }
    } finally {
      this.fetching = false;
      this.btnRefresh.classList.remove("busy");
      this.setStatus();
    }
  }

  /** Takes the PC's copy: its layout (except boxes moved here and not saved yet) and its text, with the unsaved edits replayed on top. */
  private applyRemote(m: SpaceGetReply) {
    if (m.unchanged) return;
    for (const [id, p] of Object.entries(m.layout?.nodes ?? {}))
      if (!this.dirtyPos.has(id) && Number.isFinite(p?.x) && Number.isFinite(p?.y))
        this.layout.nodes[id] = { x: p!.x, y: p!.y, ...(p!.w ? { w: p!.w } : {}), ...(p!.h ? { h: p!.h } : {}) };
    if (m.layout) {
      const edges = { ...(m.layout.edges ?? {}) };
      for (const k of this.dirtyEdges) {
        if (this.layout.edges?.[k]) edges[k] = this.layout.edges[k];
        else delete edges[k];
      }
      this.layout.edges = Object.keys(edges).length ? edges : undefined;
      const ink = { ...(m.layout.ink ?? {}) };
      for (const k of this.dirtyInk) {
        if (this.layout.ink?.[k]) ink[k] = this.layout.ink[k];
        else delete ink[k];
      }
      this.layout.ink = Object.keys(ink).length ? ink : undefined;
      if (!this.routingDirty) this.layout.routing = (ROUTES as readonly string[]).includes(m.layout.routing ?? "") ? (m.layout.routing as Layout["routing"]) : undefined;
    }
    this.lrev = m.lrev;
    const first = !this.loaded;
    const before = new Set(this.model.nodes.keys());
    if (m.text !== undefined && (m.rev !== this.rev || !this.loaded)) {
      this.rev = m.rev;
      this.serverText = m.text;
      this.adoptText(m.text, false);
    } else this.rebuild();
    if (!first) {
      const added = [...this.model.nodes.keys()].filter((id) => !before.has(id));
      this.view?.flash(added);
    }
    this.loaded = true;
    this.stageEl.querySelector(".sp-note")?.remove();
    if (first) this.restoreView();
    void this.checkSpaces(true);
    this.persistSoon();
    if (this.pending.length) void this.flush();
  }

  /** Parses the PC's text and replays the unsaved edits; an edit that no longer fits is dropped (and said). */
  private adoptText(text: string, quiet: boolean) {
    const p = parse(text);
    this.errors = p.errors;
    const doc = p.doc;
    if (p.errors.length) {
      if (this.pending.length && !quiet) toast(`The file has errors now; ${this.pending.length} unsaved edit(s) dropped`, "err");
      if (this.pending.length) this.pending = [];
    } else {
      const { kept, dropped } = replayOps(doc, this.pending);
      if (dropped && !quiet) toast(`The space changed on the PC; ${dropped} edit(s) no longer fit and were dropped`, "err");
      this.pending = kept;
    }
    this.doc = doc;
    this.rebuild();
  }

  /** Model, placement of new nodes, drawing, title and the card after any change. */
  private rebuild() {
    this.model = resolve(this.doc);
    if (!this.errors.length) {
      for (const id of Object.keys(this.layout.nodes))
        if (!this.model.nodes.has(id)) {
          delete this.layout.nodes[id];
          this.dirtyPos.add(id);
        }
      const keys = new Set(this.model.edges.map(edgeKey));
      for (const k of Object.keys(this.layout.edges ?? {}))
        if (!keys.has(k)) {
          delete this.layout.edges![k];
          this.dirtyEdges.add(k);
        }
      const placed = autoPlace(this.model, this.layout);
      for (const id of placed) this.dirtyPos.add(id);
      // a space laid out for the first time also got bend points for its long links
      if (placed.length && placed.length === this.model.nodes.size) for (const k of Object.keys(this.layout.edges ?? {})) this.dirtyEdges.add(k);
      if (this.dirtyPos.size || this.dirtyEdges.size) this.layoutSoon();
    }
    const v = this.view;
    if (!v) return;
    v.warned = new Set(this.model.diags.filter((d) => d.ref).map((d) => d.ref!));
    v.selected = v.selected.map((x) => this.liveHit(x)).filter((x): x is NonNullable<Hit> => x !== null);
    this.study.update(v, this.loaded);
    v.setModel(this.model, this.layout);
    this.renderCard();
    this.setStatus();
    this.renderCtx();
    void this.checkSpaces(false);
  }

  /** The same thing in the new model (an edge is a new object after every parse), or null when it is gone. */
  private liveHit(hit: Hit): Hit {
    if (!hit) return null;
    if (hit.t === "node") return this.model.nodes.has(hit.id) ? hit : null;
    if (hit.t === "frame") return this.model.frames.has(hit.id) ? hit : null;
    const e = this.model.edges.find((x) => x.from === hit.edge.from && x.to === hit.edge.to && x.kind === hit.edge.kind);
    return e ? { t: "edge", edge: e } : null;
  }

  private setStatus() {
    if (!this.path) return;
    const m = this.model;
    const bits = [`${m.nodes.size} node${m.nodes.size === 1 ? "" : "s"}`];
    if (this.isStudy()) {
      // what you lit, never how much is left
      const lit = [...m.nodes.values()].filter((n) => n.kind === "Concept" && fieldText(n, "progress") === "known").length;
      const done = this.view?.doneFrames.size ?? 0;
      bits[0] = `${lit} lit${done ? ` · ${done} region${done === 1 ? "" : "s"} done` : ""}`;
    }
    if (this.errors.length) bits.push(`read-only: ${this.errors.length} error${this.errors.length === 1 ? "" : "s"}`);
    else {
      const errs = m.diags.filter((d) => d.severity === "error").length;
      const warns = m.diags.length - errs;
      if (errs) bits.push(`${errs} error${errs === 1 ? "" : "s"}`);
      if (warns) bits.push(`${warns} warning${warns === 1 ? "" : "s"}`);
    }
    if (this.saving) bits.push("saving...");
    else if (this.pending.length) bits.push(`${this.pending.length} unsaved`);
    this.panel.setTitle(short(crumbTitle(this.path, m.title), 40), bits.join(" · "));
    this.renderCrumbs();
  }

  /** Applies edits here at once and saves them; false (with a toast) when they do not fit. */
  edit(ops: Op[], select?: Hit): boolean {
    if (this.errors.length) {
      toast("The file has syntax errors; fix them first (More → Source shows where)", "err");
      return false;
    }
    const before = this.doc;
    const prepared = this.prepareDeskOps(ops);
    const trial = cloneDoc(before);
    try {
      for (const op of prepared) applyOp(trial, op);
    } catch (e) {
      toast((e as Error).message, "err");
      return false;
    }
    const events = this.deskEvents(before, trial, prepared);
    this.doc = trial;
    this.pending.push(...prepared);
    if (select !== undefined && this.view) this.view.selected = select ? [select] : [];
    this.rebuild();
    if (events.length) {
      const where = { path: this.path, root: this.model.root, home: this.host.homeDir() };
      for (const ev of events) this.deskMail.add(ev, where);
    }
    this.persistSoon();
    void this.flush();
    return true;
  }

  /**
   * Every user change to a desk card marks it unseen for omp, and a card the user puts on the table is theirs
   * (`by: user`). docs/PROJECT.md "v6: masa kartları" common fields.
   */
  private prepareDeskOps(ops: Op[]): Op[] {
    return ops.flatMap((op): Op[] => {
      if (op.op === "addNode") {
        const card = this.model.kinds.get(op.kind)?.card;
        if (card !== undefined && isDeskKind(card)) return [{ ...op, fields: { by: sym("user"), ...(op.fields ?? {}), seen: false } }];
      }
      if (op.op === "setNode" && deskKindOf(this.model, op.id)) {
        const changed = Object.keys(op.fields ?? {}).some((k) => k !== "seen") || op.label !== undefined || op.kind !== undefined;
        if (changed) return [{ ...op, fields: { ...(op.fields ?? {}), seen: false } }];
      }
      // tying a card to a node (or taking the tie away) is a change to the card too
      if ((op.op === "addLink" || op.op === "deleteLink") && op.kind === "about") {
        const id = [op.from, op.to].find((x) => deskKindOf(this.model, x));
        if (id) return [op, { op: "setNode", id, fields: { seen: false } }];
      }
      return [op];
    });
  }

  /** What changed in the desk cards, as the lines omp reads (docs/PROJECT.md "Akışlar" 9). */
  private deskEvents(before: Doc, after: Doc, ops: Op[]): DeskEvent[] {
    const bm = resolve(before);
    const am = resolve(after);
    const out: DeskEvent[] = [];
    const field = (m: Model, id: string, name: string) => m.nodes.get(id)?.fields.find(([k]) => k === name)?.[1];
    for (const op of ops) {
      if (op.op === "addNode") {
        const id = op.id;
        const kind = id ? deskKindOf(am, id) : null;
        const node = id ? am.nodes.get(id) : undefined;
        // Locally generated omp cards (such as study startup) wait for the learner's action.
        if (id && kind && node && fieldText(node, "by") !== "omp") out.push({ t: "add", kind, id, label: node.label, by: "user" });
      } else if (op.op === "deleteNode") {
        const kind = deskKindOf(bm, op.id);
        if (kind) out.push({ t: "delete", kind, id: op.id });
      } else if (op.op === "setNode") {
        const kind = deskKindOf(am, op.id);
        const nb = bm.nodes.get(op.id);
        const na = am.nodes.get(op.id);
        if (!kind || !nb || !na) continue;
        const wasStruck = field(bm, op.id, "struck") === true;
        const isStruck = field(am, op.id, "struck") === true;
        if (wasStruck !== isStruck) out.push({ t: "strike", kind, id: op.id, struck: isStruck });
        const stepsBefore = this.stepListOf(nb);
        const stepsAfter = this.stepListOf(na);
        const flipped = stepsAfter.findIndex((s, i) => i < stepsBefore.length && s.done !== stepsBefore[i].done);
        if (flipped >= 0) out.push({ t: "step", kind: "todo", id: op.id, index: flipped + 1, done: stepsAfter[flipped].done });
        const answered = field(am, op.id, "answered") === true && field(bm, op.id, "answered") !== true;
        if (kind === "ask" && answered) out.push({ t: "answer", kind: "ask", id: op.id, reply: fieldText(na, "reply") });
        // anything else the user changed on the card: its title, body, owner, date or chosen thing
        const kept = (n: NodeStmt) => JSON.stringify(n.fields.filter(([k]) => !["seen", "struck", "reply", "answered", "steps"].includes(k)));
        const openSteps = (ss: Step[]) => ss.map((s) => printStep({ ...s, done: false })).join("\n");
        if (nb.label !== na.label || kept(nb) !== kept(na) || openSteps(stepsBefore) !== openSteps(stepsAfter))
          out.push({ t: "edit", kind, id: op.id });
      } else if (op.op === "addLink") {
        if (op.kind !== "about") continue;
        const card = deskKindOf(am, op.from) ?? deskKindOf(am, op.to);
        if (!card) continue;
        const id = deskKindOf(am, op.from) ? op.from : op.to;
        const node = id === op.from ? op.to : op.from;
        out.push({ t: "link", kind: card, id, node });
      } else if (op.op === "deleteLink") {
        if (op.kind !== "about") continue;
        const kind = deskKindOf(bm, op.from) ?? deskKindOf(bm, op.to);
        if (!kind) continue;
        const id = deskKindOf(bm, op.from) ? op.from : op.to;
        out.push({ t: "link", kind, id, node: id === op.from ? op.to : op.from, unlink: true });
      }
    }
    return out;
  }

  private stepListOf(n: NodeStmt) {
    const v = n.fields.find(([k]) => k === "steps")?.[1];
    const raw = Array.isArray(v) ? v : [];
    return raw.flatMap((x) => (typeof x === "string" ? [parseStep(x)] : []));
  }

  /**
   * A desk message reaches the space's agent as a normal user message (docs/PROJECT.md "Akışlar" 9); a space whose
   * agent has not started yet starts one, like the drawer's own first message does. The host queues it until the
   * agent is ready.
   */
  private async sendDeskMessage(text: string) {
    const path = this.path;
    if (!path) return;
    const message = text + this.study.startupReplyContext(text);
    try {
      const r = await this.host.chat.ensureAgent(path, {});
      if (path === this.path && r.target) this.host.chat.send(r.target, message);
    } catch (e) {
      toast(`Desk: ${this.host.errorText(e)}`, "err");
    }
  }

  private async flush() {
    const path = this.path;
    if (this.saving || !this.pending.length || !path) return;
    if (!this.host.online()) return this.setStatus();
    this.saving = true;
    this.setStatus();
    const n = this.pending.length;
    const text = print(this.doc);
    let again = false;
    let rebase = false;
    let gone = false;
    try {
      const r = await this.host.put(path, this.rev, text);
      if (path !== this.path) return;
      this.rev = r.rev;
      this.serverText = text;
      this.pending.splice(0, n);
      this.staleRuns = 0;
      again = this.pending.length > 0;
    } catch (e) {
      if (path !== this.path) return;
      const code = e instanceof HostError ? e.code : "";
      if (code === "stale" && this.staleRuns++ < 4) rebase = true;
      else if (code === "gone") {
        gone = true;
        this.pending = [];
      } else toast(`Not saved: ${this.host.errorText(e)}`, "err");
    } finally {
      if (path === this.path) {
        this.saving = false;
        this.persistSoon();
        this.setStatus();
      }
    }
    if (gone) return this.spaceDeleted(path);
    if (rebase) {
      // the PC's copy moved on: take it and replay the edits (applyRemote saves again)
      try {
        const m = await this.host.get(path);
        if (path === this.path) this.applyRemote(m);
      } catch {
        /* the next tick tries again */
      }
    } else if (again) void this.flush();
  }

  private async saveLayout() {
    const path = this.path;
    if (!path || !(this.dirtyPos.size || this.dirtyEdges.size || this.dirtyInk.size || this.routingDirty) || !this.host.online() || this.errors.length) return;
    const nodes: Record<string, NodeBox | null> = {};
    for (const id of this.dirtyPos) nodes[id] = this.layout.nodes[id] ? { ...this.layout.nodes[id] } : null;
    const edges: Record<string, Pos[] | null> = {};
    for (const k of this.dirtyEdges) edges[k] = this.layout.edges?.[k] ?? null;
    const ink: Record<string, Stroke | null> = {};
    for (const k of this.dirtyInk) ink[k] = this.layout.ink?.[k] ?? null;
    const routing = this.layout.routing ?? null;
    const withRouting = this.routingDirty;
    const patch: LayoutPatch = { nodes, edges, ink, ...(withRouting ? { routing } : {}) };
    try {
      const r = await this.host.layout(path, patch);
      if (path !== this.path) return;
      this.lrev = r.lrev;
      for (const [id, p] of Object.entries(nodes)) if (JSON.stringify(this.layout.nodes[id] ?? null) === JSON.stringify(p)) this.dirtyPos.delete(id);
      for (const [k, pts] of Object.entries(edges)) if ((this.layout.edges?.[k] ?? null) === pts) this.dirtyEdges.delete(k);
      for (const [k, s] of Object.entries(ink)) if ((this.layout.ink?.[k] ?? null) === s) this.dirtyInk.delete(k);
      if (withRouting && (this.layout.routing ?? null) === routing) this.routingDirty = false;
      this.persistSoon();
    } catch {
      /* kept dirty; the next tick tries again */
    }
  }

  private inkChanged(id: string) {
    this.dirtyInk.add(id);
    this.view?.redraw();
    this.layoutSoon();
    this.persistSoon();
  }

  // ---------------------------------------------------------------- sub-spaces

  /** The trail of parent files, outermost first (a message inside a sub-space names them). */
  parents(): string[] {
    return parentsOf(this.crumbs);
  }

  /**
   * "Open inside": enters the node's sub-space. A node with a `space` field opens that file (offering to create it
   * again when missing); one without gets the default file at `auth/api.space`, the field that points at it, and
   * then the file itself.
   */
  private async openInside(id: string) {
    const path = this.path;
    const parent = this.model;
    const n = parent.nodes.get(id);
    if (!n || !path) return;
    const home = this.host.homeDir();
    const ref = fieldText(n, "space");
    const rel = ref || defaultSubspaceRef(path, id);
    const target = resolveSpaceRef(path, rel, home);
    if (ref) {
      const there = await this.exists(target);
      if (path !== this.path) return; // another space opened meanwhile: the press belongs to the old file
      if (there) return this.goTo(target);
      const ok = await confirmSheet({
        title: "Create it again?",
        text: `${tildify(target, home)} is missing. Create it for "${short(n.label, 60)}" with this space's root and packs?`,
        ok: "Create",
      });
      if (path !== this.path) return;
      if (!ok) return;
    }
    try {
      await this.host.put(target, null, subspaceText(n.label, parent));
    } catch (e) {
      // a file already there (the CLI made it, or an earlier press): link the node to it and open it
      if (!(e instanceof HostError && e.code === "exists")) {
        if (path === this.path) toast(`Could not create ${tildify(target, home)}: ${this.host.errorText(e)}`, "err");
        return;
      }
    }
    if (path !== this.path) return;
    if (!ref) this.edit([{ op: "setNode", id, fields: { [SPACE_FIELD]: rel } }]);
    void this.checkSpaces(true);
    this.goTo(target);
  }

  private async exists(path: string): Promise<boolean> {
    try {
      return await this.host.exists(path);
    } catch {
      return false;
    }
  }

  /** Marks nodes with a sub-space for the badge; a missing target draws it broken. */
  private async checkSpaces(force: boolean) {
    const nodes = [...this.model.nodes.values()].filter((n) => fieldText(n, "space"));
    const sig = nodes.map((n) => `${n.id}=${fieldText(n, "space")}`).join("|");
    const v0 = this.view;
    if (!v0) return;
    if (!force && sig === this.spaceRefs) return;
    this.spaceRefs = sig;
    const gen = ++this.spaceCheck;
    const home = this.host.homeDir();
    const missing = new Set<string>();
    await Promise.all(
      nodes.map(async (n) => {
        if (!(await this.exists(resolveSpaceRef(this.path, fieldText(n, "space"), home)))) missing.add(n.id);
      }),
    );
    if (gen !== this.spaceCheck) return;
    const v = this.view;
    if (!v) return;
    v.spaces = new Set(nodes.map((n) => n.id));
    v.brokenSpaces = missing;
    v.redraw();
  }

  private renderCrumbs() {
    if (this.crumbs.length) this.crumbs = retitleCrumb(this.crumbs, this.path, this.model.title);
    this.crumbsEl.hidden = this.crumbs.length < 2;
    if (this.crumbsEl.hidden) return;
    const kids: HTMLElement[] = [];
    this.crumbs.forEach((c, i) => {
      if (i) kids.push(h("span.sp-crumb-sep", { html: icon("chev") }));
      kids.push(h("button.sp-crumb", { text: c.title, title: c.path, onclick: () => this.goTo(c.path) }));
    });
    this.crumbsEl.replaceChildren(...kids);
    this.crumbsEl.scrollLeft = this.crumbsEl.scrollWidth;
  }

  // ---------------------------------------------------------------- sketch layer

  /** Pen, eraser or neither; the bar of pen colours and widths shows while sketching. */
  setTool(tool: Tool) {
    const v = this.view;
    if (!v) return;
    v.tool = tool;
    if (tool !== "none") this.setSel([]);
    else this.sketchFor = null;
    this.btnPen.classList.toggle("on", tool !== "none");
    this.inkBar.hidden = tool === "none";
    const b = (label: string, ic: string, on: boolean, fn: () => void) => h(`button.ib.sp-ink-b${on ? ".on" : ""}`, { "aria-label": label, title: label, html: icon(ic), onclick: fn });
    this.inkBar.replaceChildren(
      b("Pen", "edit", tool === "pen", () => this.setTool("pen")),
      b("Eraser", "eraser", tool === "erase", () => this.setTool("erase")),
      ...INK_COLORS.map((c) =>
        h(`button.sp-ink-dot${tool === "pen" && v.penColor === c ? ".on" : ""}`, {
          "aria-label": c,
          style: `--dot: var(--${c})`,
          onclick: () => ((v.penColor = c), this.setTool("pen")),
        }),
      ),
      ...INK_WIDTHS.map((w) =>
        h(`button.sp-ink-w${tool === "pen" && v.penWidth === w ? ".on" : ""}`, {
          "aria-label": `Width ${w}`,
          style: `--w: ${w + 1}px`,
          onclick: () => ((v.penWidth = w), this.setTool("pen")),
        }),
      ),
      ...(this.sketchFor
        ? [
            h("button.btn.sm.primary.sp-ink-send", { text: "Send sketch", onclick: () => void this.sendSketch() }),
            h("button.btn.sm", { text: "Cancel", onclick: () => this.setTool("none") }),
          ]
        : []),
    );
    v.redraw();
  }

  /** Starts a sketch answer for check `id`: the strokes so far are not part of it. */
  beginSketch(id: string) {
    this.sketchFor = id;
    this.sketchStart = new Set(Object.keys(this.layout.ink ?? {}));
    this.chat.toggle(false);
    this.setTool("pen");
  }

  private async sendSketch() {
    const check = this.sketchFor;
    if (!check || !this.path) return;
    const ids = Object.keys(this.layout.ink ?? {}).filter((id) => !this.sketchStart.has(id));
    this.sketchFor = null;
    await this.study.sendSketch(check, ids);
  }

  // ---------------------------------------------------------------- card material

  /** A path in a card (picture src, code path): relative ones are next to the space file. */
  resolvePath(p: string): string {
    return beside(this.path, p);
  }

  private image(src: string): HTMLImageElement | null {
    if (!src || /^[a-z]+:/i.test(src)) return null; // the canvas shows no remote content
    const path = this.resolvePath(src);
    const have = this.images.get(path);
    if (have instanceof HTMLImageElement) return have;
    if (!have) {
      this.images.set(path, "loading");
      void this.host
        .read(path)
        .then((r) => {
          if (r.kind !== "image" || !r.data) throw new Error("not a picture");
          const img = new Image();
          img.onload = () => {
            this.images.set(path, img);
            this.view?.redraw();
          };
          img.onerror = () => this.images.set(path, "failed");
          img.src = `data:${r.mime ?? "image/png"};base64,${r.data}`;
        })
        .catch(() => this.images.set(path, "failed"));
    }
    return null;
  }

  /** What a code card shows: the lines of its `path` file (once fetched) or its `body`. */
  private code(n: NodeStmt): string {
    const get = (k: string) => fieldText(n, k);
    const body = get("body");
    const file = get("path");
    if (!file) return body;
    const lines = get("lines");
    const key = `${file}#${lines}`;
    const have = this.codes.get(key);
    if (have !== undefined) return have;
    this.codes.set(key, body || `loading ${file}...`);
    void this.host
      .read(this.resolvePath(file))
      .then((r) => {
        let text = r.text ?? "";
        const m = /^(\d+)(?:-(\d+))?$/.exec(lines.trim());
        if (m) text = text.split("\n").slice(Number(m[1]) - 1, Number(m[2] ?? m[1])).join("\n");
        this.codes.set(key, text);
        this.view?.redraw();
      })
      .catch((e) => {
        this.codes.set(key, body || `${file}: ${this.host.errorText(e)}`);
        this.view?.redraw();
      });
    return this.codes.get(key)!;
  }

  /** The "+" menu (and a long press on empty space): what to put on the desk. */
  private addMenu(at?: Pos) {
    const anchor = this.panel.el.querySelector<HTMLElement>('[aria-label="Add"]') ?? this.btnMore;
    openMenu(anchor, [
      { label: "Note", icon: "edit", act: () => nodeSheet(this, undefined, at, "note") },
      { label: "Picture", icon: "image", act: () => this.pickPicture(at) },
      { label: "Code", icon: "code", act: () => nodeSheet(this, undefined, at, "code") },
      { label: "Link", icon: "link", act: () => nodeSheet(this, undefined, at, "weblink") },
      // the desk cards (docs/PROJECT.md "v6: masa kartları"), put by the user
      { label: "Todo card", icon: "check", act: () => nodeSheet(this, undefined, at, "todo") },
      { label: "Ask card", icon: "btw", act: () => nodeSheet(this, undefined, at, "ask") },
      { label: "Finding card", icon: "search", act: () => nodeSheet(this, undefined, at, "finding") },
      { label: "Decision card", icon: "bolt", act: () => nodeSheet(this, undefined, at, "decision") },
      { label: "Risk card", icon: "info", act: () => nodeSheet(this, undefined, at, "risk") },
      { label: "Box (any kind)", icon: "plus", act: () => nodeSheet(this, undefined, at) },
      ...(this.isStudy() ? [{ label: "I wonder...", icon: "info", act: () => this.study.wonderSheet(at) }] : []),
    ]);
  }

  /** Picks a picture on the device, sends it (scaled down) next to the space and adds an image card, or puts it in card `id`. */
  pickPicture(at?: Pos, id?: string) {
    const input = h("input", { type: "file", accept: "image/*" }) as HTMLInputElement;
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file || !this.path) return;
      const path = this.path;
      try {
        const bmp = await createImageBitmap(file);
        const s = Math.min(1, PICTURE_PX / Math.max(bmp.width, bmp.height));
        const cv = document.createElement("canvas");
        cv.width = Math.round(bmp.width * s);
        cv.height = Math.round(bmp.height * s);
        cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
        bmp.close();
        const data = cv.toDataURL("image/jpeg", 0.85).split(",")[1];
        const stem = file.name.replace(/\.[^.]*$/, "") || "picture";
        toast("Sending picture...");
        const r = await this.host.asset(path, `${stem}.jpg`, data);
        if (path !== this.path) return;
        if (id) {
          this.edit([{ op: "setNode", id, fields: { src: r.src } }], { t: "node", id });
          return;
        }
        const nid = makeId(this.doc, stem);
        const pos = at ?? this.view!.center();
        const big = s < 1 || cv.width > 240;
        // a card the shape of the picture, about 260 wide
        this.layout.nodes[nid] = { x: pos.x, y: pos.y, ...(big ? { w: 260, h: Math.round(Math.min(420, 30 + (230 * cv.height) / cv.width) + 20) } : {}) };
        this.dirtyPos.add(nid);
        if (!this.edit([{ op: "addNode", id: nid, kind: "image", label: stem.replace(/[-_]+/g, " "), fields: { src: r.src } }], { t: "node", id: nid })) delete this.layout.nodes[nid];
      } catch (e) {
        toast(`Picture: ${this.host.errorText(e)}`, "err");
      }
    });
    input.click();
  }

  persistNow() {
    if (!this.path || !this.loaded) return;
    const s: Saved = { rev: this.rev, lrev: this.lrev, text: this.serverText, layout: this.layout, pending: this.pending };
    void this.host.cachePut(`sp:${this.path}`, s);
  }

  private savePrefs() {
    this.host.prefSet(PREFS_KEY, this.prefs);
  }

  private saveView() {
    const v = this.view;
    if (!v || !this.path) return;
    this.prefs.views = { ...this.prefs.views, [this.path]: { ...v.t } };
    this.savePrefs();
  }

  private restoreView() {
    const t = this.prefs.views?.[this.path];
    if (t && this.view) {
      this.view.t = { ...t };
      this.view.redraw();
    } else this.view?.fit();
  }

  // ---------------------------------------------------------------- selection and card

  selection(): NonNullable<Hit>[] {
    return (this.view?.selected ?? []).filter((x): x is NonNullable<Hit> => x !== null);
  }

  setSel(hits: Hit[]) {
    if (!this.view) return;
    this.view.selected = hits;
    this.renderCard();
    this.renderCtx();
    this.view.redraw();
  }

  /** A chip's × in the drawer: leaves this thing out of the selection. */
  dropFromSelection(hit: NonNullable<Hit>) {
    this.setSel(this.selection().filter((y) => !sameHit(hit, y)));
  }

  label(id: string): string {
    return this.model.nodes.get(id)?.label ?? this.model.frames.get(id)?.label ?? id;
  }

  shortName(x: NonNullable<Hit>): string {
    if (x.t === "edge") return `${short(this.label(x.edge.from), 14)} → ${short(this.label(x.edge.to), 14)}`;
    return short(this.label(x.id), 24);
  }

  describe(x: NonNullable<Hit>): string {
    if (x.t === "node") {
      const n = this.model.nodes.get(x.id);
      return `node ${x.id} "${n?.label ?? x.id}" [${n?.kind ?? "?"}]`;
    }
    if (x.t === "frame") return `frame ${x.id} "${this.label(x.id)}"`;
    const e = x.edge;
    return `link ${e.from} ${e.kind ? `-${e.kind}->` : "-->"} ${e.to}${e.label ? ` "${e.label}"` : ""}`;
  }

  private tap(hit: Hit) {
    if (this.linking) {
      if (hit?.t === "node" && hit.id !== this.linking) linkSheet(this, this.linking, hit.id);
      else if (!hit) this.setLinking(null);
      return;
    }
    // question cards answer themselves: no panel. Too small: zoom in; open: the answer editor; done: nothing
    // (a long press still selects one, for Edit and Delete)
    const q = hit?.t === "node" ? this.model.nodes.get(hit.id) : undefined;
    // a finished desk card (answered ask, all steps ticked, struck) is drawn faint and small: a tap opens it
    if (hit?.t === "node" && q && deskKindOf(this.model, hit.id) && isFinished(this.model, hit.id) && !this.view?.expanded.has(hit.id)) {
      this.view?.expand(hit.id);
      return;
    }
    if (hit?.t === "node" && q?.kind === "Check") {
      if (this.view?.tooSmall(hit.id)) this.view.focusNode(hit.id);
      else if (fieldText(q, "status") !== "passed") this.inlineAnswer(hit.id);
      else this.setSel([]);
      return;
    }
    const sel = this.selection();
    if (hit && sel.length === 1 && sameHit(hit, sel[0]) && hit.t !== "edge") {
      if (hit.t === "node") nodeSheet(this, hit.id);
      else frameSheet(this, hit.id);
      return;
    }
    this.setSel(hit ? [hit] : []);
  }

  /** Long press: adds the node, link or frame to the selection, or takes it out. */
  private toggleSel(hit: NonNullable<Hit>) {
    const sel = this.selection();
    const i = sel.findIndex((x) => sameHit(x, hit));
    if (i >= 0) sel.splice(i, 1);
    else sel.push(hit);
    this.setSel(sel);
  }

  setLinking(from: string | null) {
    this.linking = from;
    if (this.view) this.view.linkFrom = from;
    this.banner.hidden = !from;
    if (from)
      this.banner.replaceChildren(
        h("span", { text: `Tap the node to link "${short(this.model.nodes.get(from)?.label ?? from, 28)}" to` }),
        h("button.btn.sm", { text: "Cancel", onclick: () => this.setLinking(null) }),
      );
    this.renderCard();
    this.view?.redraw();
  }

  renderCard() {
    // the open chat drawer shows the selection itself
    const sel = this.linking || this.chat.isOpen() ? [] : this.selection();
    const hit = sel.length === 1 ? sel[0] : null;
    const card = this.card;
    if (!sel.length) {
      card.hidden = true;
      if (this.view) this.view.bottomInset = this.chat.height();
      return;
    }
    const btn = (text: string, fn: () => void, cls = "") => h(`button.btn.sm${cls}`, { text, onclick: fn });
    const head = (title: string, sub: string) =>
      h(
        "div.ws-card-head",
        null,
        h("div.ws-card-titles", null, h("div.ws-card-title", { text: title }), h("div.ws-card-sub", { text: sub })),
        h("button.ib.ws-card-x", { "aria-label": "Close", html: icon("close"), onclick: () => this.setSel([]) }),
      );
    const kids: HTMLElement[] = [];
    if (!hit) {
      const nodes = sel.flatMap((x) => (x.t === "node" ? [x.id] : []));
      const links = sel.filter((x) => x.t === "edge").length;
      const frames = sel.filter((x) => x.t === "frame").length;
      const counts = [nodes.length && `${nodes.length} node${nodes.length === 1 ? "" : "s"}`, links && `${links} link${links === 1 ? "" : "s"}`, frames && `${frames} frame${frames === 1 ? "" : "s"}`];
      kids.push(head(`${sel.length} selected`, counts.filter(Boolean).join(" · ") + " · long-press to add or remove"));
      kids.push(h("div.sp-chips.sp-selchips", null, ...sel.map((x) => h("span.ws-chip", { text: this.shortName(x) }))));
      kids.push(
        h(
          "div.ws-card-acts",
          null,
          btn("Ask omp", () => this.chat.toggle(true, true), ".primary"),
          nodes.length ? btn("Frame them", () => frameSheet(this, undefined, nodes)) : null,
          btn("Delete", () => void this.deleteSel()),
        ),
      );
      card.replaceChildren(...kids);
      card.hidden = false;
      requestAnimationFrame(() => {
        if (this.view) this.view.bottomInset = this.chat.height() + (card.hidden ? 0 : card.offsetHeight + 16);
      });
      return;
    }
    if (hit.t === "node") {
      const n = this.model.nodes.get(hit.id)!;
      const kind = this.model.kinds.get(n.kind);
      kids.push(head(n.label, `${n.kind} · ${n.id}`));
      const facts = n.fields.filter(([k]) => k !== "progress").slice(0, 3);
      for (const [k, v] of facts) kids.push(h("div.ws-card-fact", { text: `${k}: ${short(valueText(v).replace(/\s+/g, " "), 90)}` }));
      for (const d of this.model.diags.filter((x) => x.ref === n.id).slice(0, 2)) kids.push(h("div.ws-card-fact.sp-warn", { text: d.msg }));
      // in a study space only omp's gate (loren study pass) marks a concept known, so no switch there
      const prog = this.isStudy() && n.kind === "Concept" ? undefined : kind?.fields.find((f) => f.name === "progress" && f.type === "enum");
      if (prog?.options) {
        const curV = n.fields.find(([k]) => k === "progress")?.[1];
        const cur = curV === undefined ? "" : valueText(curV);
        kids.push(
          h(
            "div.seg.sp-seg",
            null,
            ...prog.options.map((o) =>
              h(`button.seg-b${o === cur ? ".on" : ""}`, { text: o, onclick: () => this.edit([{ op: "setNode", id: n.id, fields: { progress: o === cur ? null : sym(o) } }]) }),
            ),
          ),
        );
      }
      const url = kind?.card === "link" ? n.fields.find(([k]) => k === "url")?.[1] : undefined;
      const file = kind?.card === "code" ? n.fields.find(([k]) => k === "path")?.[1] : undefined;
      const desk = deskKindOf(this.model, n.id);
      const struck = fieldText(n, "struck") === "true";
      const source = desk === "finding" ? parseSource(fieldText(n, "source")) : null;
      const study = this.study.actions(n);
      kids.push(
        h(
          "div.ws-card-acts",
          null,
          ...study.map(([t, fn], i) => btn(t, fn, i === 0 ? ".primary" : "")),
          btn("Edit", () => nodeSheet(this, n.id), study.length ? "" : ".primary"),
          btn("Open inside", () => void this.openInside(n.id)),
          url !== undefined ? btn("Open", () => this.host.openUrl(valueText(url))) : null,
          file !== undefined ? btn("Open file", () => this.host.openFile(this.resolvePath(valueText(file)))) : null,
          source?.url ? btn("Open", () => this.host.openUrl(source.url!)) : source?.path ? btn("Open file", () => this.host.openFile(this.resolvePath(source.path!))) : null,
          desk ? btn(struck ? "Unstrike" : "Strike through", () => this.edit([{ op: "setNode", id: n.id, fields: { struck: !struck } }])) : null,
          kind?.card === "image" ? btn("Picture", () => this.pickPicture(undefined, n.id)) : null,
          study.length ? null : btn("Link", () => this.setLinking(n.id)),
          study.length ? null : btn("Ask omp", () => this.chat.toggle(true, true)),
          btn("Delete", () => void this.deleteNode(n.id)),
        ),
      );
    } else if (hit.t === "edge") {
      const e = hit.edge;
      kids.push(head(`${this.label(e.from)} → ${this.label(e.to)}`, e.kind ? e.kind.replace(/_/g, " ") : "plain link"));
      if (e.label) kids.push(h("div.ws-card-fact", { text: e.label }));
      kids.push(
        h(
          "div.ws-card-acts",
          null,
          btn("Edit", () => edgeSheet(this, e), ".primary"),
          btn("Reverse", () => this.edit([{ op: "setLink", from: e.from, to: e.to, kind: e.kind, reverse: true }], { t: "edge", edge: { ...e, from: e.to, to: e.from } })),
          btn("Delete", () => this.edit([{ op: "deleteLink", from: e.from, to: e.to, kind: e.kind }], null)),
        ),
      );
    } else {
      const f = this.model.frames.get(hit.id)!;
      kids.push(head(f.label, `frame · ${f.members.length} member${f.members.length === 1 ? "" : "s"}`));
      kids.push(
        h(
          "div.ws-card-acts",
          null,
          btn("Edit", () => frameSheet(this, f.id), ".primary"),
          btn("Zoom to", () => this.view?.fit(frameNodes(this.model, f.id))),
          btn("Ask omp", () => this.chat.toggle(true, true)),
          btn("Remove frame", () => this.edit([{ op: "deleteFrame", id: f.id }], null)),
        ),
      );
    }
    card.replaceChildren(...kids);
    card.hidden = false;
    requestAnimationFrame(() => {
      if (this.view) this.view.bottomInset = this.chat.height() + (card.hidden ? 0 : card.offsetHeight + 16);
    });
  }

  private async deleteNode(id: string) {
    const n = this.model.nodes.get(id);
    if (!n) return;
    const links = this.model.edges.filter((e) => e.from === id || e.to === id).length;
    if (links && !(await confirmSheet({ title: `Delete "${short(n.label, 40)}"?`, text: `Its ${links} link${links === 1 ? "" : "s"} go too.`, ok: "Delete", danger: true }))) return;
    this.edit([{ op: "deleteNode", id }], null);
  }

  private async deleteSel() {
    const sel = this.selection();
    if (!(await confirmSheet({ title: `Delete ${sel.length} selected?`, text: "Nodes take their links with them; frames go but their nodes stay.", ok: "Delete", danger: true }))) return;
    const ops: Op[] = [];
    const nodes = new Set(sel.flatMap((x) => (x.t === "node" ? [x.id] : [])));
    for (const x of sel) if (x.t === "edge" && !nodes.has(x.edge.from) && !nodes.has(x.edge.to)) ops.push({ op: "deleteLink", from: x.edge.from, to: x.edge.to, kind: x.edge.kind });
    for (const x of sel) if (x.t === "frame") ops.push({ op: "deleteFrame", id: x.id });
    for (const id of nodes) ops.push({ op: "deleteNode", id });
    this.edit(ops, null);
  }

  // ---------------------------------------------------------------- chat, about, study

  isStudy(): boolean {
    return isStudyModel(this.model);
  }

  subject(): NodeStmt | undefined {
    return this.study.subject();
  }

  wonder() {
    this.study.wonderSheet();
  }

  startStudy() {
    this.study.start();
  }

  ask(text: string) {
    void this.chat.ask(text);
  }

  draft(text: string) {
    void this.chat.draft(text);
  }

  toggleChat(open: boolean, focus = false) {
    this.chat.toggle(open, focus);
  }

  renderCtx() {
    this.chat.renderCtx();
  }

  // ---------------------------------------------------------------- answers on cards

  private cardPart(id: string, part: CardPart) {
    const n = this.model.nodes.get(id);
    const card = deskKindOf(this.model, id);
    if (part.t === "step") return this.toggleStep(id, part.index);
    if (part.t === "source") return this.openSource(part.text);
    const many = !!n && fieldText(n, "select") === "many";
    const answer = (text: string) => (card === "ask" ? this.answerAsk(id, text) : this.study.replyCheck(id, text));
    if (part.t === "reply") return this.inlineAnswer(id);
    if (part.t === "send") {
      const picks = [...(this.view?.picks.get(id) ?? [])];
      this.view?.picks.delete(id);
      // in the card's own order
      if (n && picks.length) answer(optionNames(n).filter((o) => picks.includes(o)).join(" | "));
      return;
    }
    if (!many) return answer(part.text);
    // pick all that fit: ticking toggles, starting from what the card shows (your last picks on a "not yet" card);
    // the card's send button sends them together
    const v = this.view;
    if (!v) return;
    const shown = n ? fieldText(n, "reply").split(" | ").filter((r) => optionNames(n).includes(r)) : [];
    const set = v.picks.get(id) ?? new Set<string>(shown);
    if (set.has(part.text)) set.delete(part.text);
    else set.add(part.text);
    if (set.size) v.picks.set(id, set);
    else v.picks.delete(id);
    v.redraw();
  }

  /** Ticks or unticks one todo step written on the card (`step:0` is the first). */
  private toggleStep(id: string, index: number) {
    const n = this.model.nodes.get(id);
    if (!n) return;
    const v = n.fields.find(([k]) => k === "steps")?.[1];
    const raw = Array.isArray(v) ? v.flatMap((x) => (typeof x === "string" ? [x] : [])) : [];
    const steps = raw.map(parseStep);
    if (!steps[index]) return;
    steps[index] = { ...steps[index], done: !steps[index].done };
    this.edit([{ op: "setNode", id, fields: { steps: steps.map(printStep) } }]);
  }

  /** Writes the answer onto an ask card and marks it answered (a finished card stays, faint, in place). */
  private answerAsk(id: string, text: string) {
    const reply = text.trim();
    if (!reply) return;
    this.closeInline();
    this.view?.picks.delete(id);
    if (this.edit([{ op: "setNode", id, fields: { reply, answered: true } }])) toast("Answer sent", "ok");
  }

  /** The finding's `source`: a web address opens in the browser, a file (with its lines) in the viewer. */
  private openSource(source: string) {
    const ref = parseSource(source);
    if (ref?.url) this.host.openUrl(ref.url);
    else if (ref?.path) this.host.openFile(this.resolvePath(ref.path));
  }

  closeInline() {
    this.inline?.remove();
    this.inline = null;
  }

  /** An answer editor pinned to the top of the canvas (the keyboard never covers it), with the card's question. */
  private inlineAnswer(id: string) {
    const v = this.view;
    const n = this.model.nodes.get(id);
    if (!v || !n) return;
    this.closeInline();
    this.setSel([]);
    const ask = deskKindOf(this.model, id) === "ask";
    const question = ask ? fieldText(n, "prompt") : fieldText(n, "ask");
    const ta = h("textarea.field.sp-inline-ta", {
      rows: 3,
      placeholder: fieldText(n, "type") === "guess" ? "Your guess, half-sure is fine..." : ask ? "Your answer..." : "In your own words...",
      value: optionNames(n).includes(fieldText(n, "reply")) ? "" : fieldText(n, "reply"),
    }) as HTMLTextAreaElement;
    const send = () => {
      const text = ta.value.trim();
      if (!text) return;
      if (ask) this.answerAsk(id, text);
      else this.study.replyCheck(id, text);
    };
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.closeInline();
    });
    const box = h(
      "div.sp-inline",
      null,
      h("div.sp-inline-q", { text: question || n.label }),
      ta,
      h(
        "div.sp-inline-acts",
        null,
        ask
          ? null
          : h("button.btn.sm", {
              text: "Sketch",
              onclick: () => {
                this.closeInline();
                this.beginSketch(id);
                toast("Draw your answer, then tap Send sketch");
              },
            }),
        ask ? null : h("button.btn.sm", { text: "Say it", onclick: () => (this.closeInline(), void this.draft(`My answer on card ${id} (${short(fieldText(n, "ask"), 120)}): `)) }),
        h("button.btn.sm", { text: "Cancel", onclick: () => this.closeInline() }),
        h("button.btn.sm.primary", { text: "Send", onclick: send }),
      ),
    );
    this.stageEl.append(box);
    this.inline = box;
    setTimeout(() => ta.focus(), 50);
  }

  // ---------------------------------------------------------------- menus

  private moreMenu() {
    const diags = this.model.diags.length + this.errors.length;
    openMenu(this.btnMore, [
      { label: "Fit all", icon: "expand", act: () => this.view?.fit() },
      ...(this.isStudy()
        ? [
            { label: "My trail", icon: "history", act: () => this.study.trailSheet() },
            { label: "Study settings", icon: "sliders", act: () => this.study.settingsSheet() },
          ]
        : [{ label: "Study a subject here...", icon: "plan", act: () => this.study.start() }]),
      { label: "Tidy layout", icon: "graph", act: () => void this.tidy() },
      { label: "Line style...", icon: "wave", act: () => routingSheet(this) },
      { label: "Kinds & links", icon: "sliders", act: () => kindsSheet(this) },
      { label: "New frame", icon: "plus", act: () => frameSheet(this) },
      { label: diags ? `Checks (${diags})` : "Checks", icon: "info", act: () => checksSheet(this) },
      { label: "Ask omp", icon: "chat", act: () => this.chat.toggle(true, true) },
      { label: "Source", icon: "code", act: () => sourceSheet(this) },
      { label: "Rename", icon: "edit", act: () => titleSheet(this) },
      { label: "Delete space", icon: "trash", act: () => void this.deleteSpace() },
    ]);
  }

  // ---------------------------------------------------------------- producing (PanelApi)

  homeDir(): string {
    return this.host.homeDir();
  }

  displayPath(): string {
    return tildify(this.path, this.host.homeDir());
  }

  errorText(e: unknown): string {
    return this.host.errorText(e);
  }

  saveAsset(name: string, data: string) {
    return this.host.asset(this.path, name, data);
  }

  copyText(text: string) {
    this.host.copyText(text);
  }

  layoutSoon() {
    this.layoutSoonFn();
  }

  persistSoon() {
    this.persistSoonFn();
  }

  reload(full = false) {
    void this.fetch(full);
  }

  /** Lays every box out again (fewest crossing links) and saves all positions and bend points. */
  async tidy() {
    if (this.errors.length) return toast("Fix the file's errors first", "err");
    if (!(await confirmSheet({ title: "Tidy the layout?", text: "Every box moves to a layered layout with as few crossing links as possible. Your own placement is replaced.", ok: "Tidy" })))
      return;
    const before = new Set(Object.keys(this.layout.edges ?? {}));
    tidyLayout(this.model, this.layout);
    for (const id of this.model.nodes.keys()) this.dirtyPos.add(id);
    for (const k of [...before, ...Object.keys(this.layout.edges ?? {})]) this.dirtyEdges.add(k);
    this.view?.setModel(this.model, this.layout);
    this.view?.fit();
    this.layoutSoon();
    this.persistSoon();
  }

  async deleteSpace() {
    if (this.pending.length) return toast("Wait until the edits are saved", "err");
    const name = this.path.slice(this.path.lastIndexOf("/") + 1);
    if (!(await confirmSheet({ title: `Delete ${name}?`, text: "The .space file and its layout are removed from the PC.", ok: "Delete", danger: true }))) return;
    try {
      await this.host.remove(this.path, this.rev);
      void this.host.cachePut(`sp:${this.path}`, null);
      toast(`Deleted ${name}`, "ok");
      this.close();
    } catch (e) {
      toast(e instanceof HostError && e.code === "stale" ? "It changed on the PC; look again first" : this.host.errorText(e), "err");
    }
  }
}
