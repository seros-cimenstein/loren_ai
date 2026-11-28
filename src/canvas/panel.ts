// Space: a Loren Space diagram (../spacedoc) on an endless canvas — the DevDeck+ phone canvas and Loren's own
// browser canvas are this same code. The canvas is the whole surface: a space's cards, their inline editors and
// the agent's requests and replies all live on it, below the card they concern. The panel parses and prints the
// text itself, keeps its unsaved edits and replays them over newer text (pending.ts), and talks to the outside only
// through SpaceHost/ChatHost (host.ts): reading and writing the space, its layout, assets, the agent and small
// preferences. A node's `space` field opens another `.space` file inside the canvas; breadcrumbs (trail.ts) bring
// you back out. Agent requests go through CanvasRequests (canvas-requests.ts), which writes the request and reply
// cards below their source; this panel only hosts it, draws its boxes and supplies the space context.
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
import { resolveSpaceRef, subspaceText } from "../subspace";
import type { PanelApi } from "./api";
import { BoxEditor, type BoxEditorAction } from "./box-edit";
import { CanvasRequests, CANVAS_REPLY_KIND } from "./canvas-requests";
import { CanvasOnlyControls, type SpaceAction } from "./canvas-only";
import { CanvasComposer } from "./canvas-composer";
import { DeskMailbox, type DeskEvent, deskKindOf, nearestNode, parseSource } from "./desk";
import { debounce, h, icon } from "./dom";
import { HostError, type LayoutPatch, type SpaceGetReply, type SpaceHost } from "./host";
import { beside, tildify } from "./paths";
import { replayOps } from "./pending";
import { PREFS_KEY, type Prefs } from "./prefs";
import { checksSheet, edgeSheet, frameSheet, linkSheet, routingSheet, sourceSheet, titleSheet } from "./sheets";
import { type CardPart, type Hit, type PageRect, SpaceView, type Tool } from "./spaceview";
import { isStudy as isStudyModel, StudyMode } from "./study";
import { crumbTitle, dropCrumb, openCrumb, parentsOf, pushCrumb, retitleCrumb, type Crumb } from "./trail";
import { confirmSheet, errorEl, openMenu, Panel, spinnerEl, toast } from "./ui";
import { fieldText, optionNames } from "./values";

const POLL_MS = 4000;
const FALLBACK_TICKS = 3; // a full check every 3 ticks, in case a changed push was missed
const PICTURE_PX = 1600; // a picked picture is scaled down to this on its longer side before it goes to the PC
const INK_COLORS = ["fg", "accent", "error", "warning", "success", "c5"];
const INK_WIDTHS = [2, 4, 9];
const REPLY_KIND = CANVAS_REPLY_KIND;
const BLANK_LABEL = "agent picked";
/** Fields an inline body may write, in order; the first the kind declares is the box's text. */
const BODY_FIELDS = ["body", "about", "prompt", "ask", "caption", "why", "teaser", "url"];

/** What the agent is told about this canvas: there is no chat transcript to read, so material must land here. */
const CANVAS_INSTRUCTION =
  "(canvas-first view: there is no chat window. Put explanations and results on this space as concise cards, " +
  "linked to the source box, and update the CanvasReply card named in the request. A chat-only answer will not be " +
  "seen. Keep the camera where it is: do not move or fit the diagram.)";

/** Study rooms keep the same rules as before, now that every answer is read on the canvas. */
const STUDY_INSTRUCTION =
  "(study mode: follow the skill's Study mode loop; `loren study status` first. Read actual replies before choosing a challenge; use my stated goal/interest without inventing one. If unknown, offer a small inviting activity rather than a setup questionnaire. " +
  "For next steps offer 2-3 ready curiosity doors, not a syllabus. For teaching, get my guess on a card first, then build on it with hints, not finished answers. " +
  "Adapt from evidence: misconceptions need a smaller contrast; repeated easy success needs less scaffolding and a meaningful application. Check counts alone are not mastery. " +
  "For growth, compare real earlier/later answers without overstating what they prove; far neighbours should widen the idea, not add compulsory work. " +
  "Use mostly single-choice questions or pick z true statements from n plausible choices; say how many to pick and use --many. " +
  "Reserve open writing for genuinely interesting personal constructions, not routine recall: occasionally at the start, at closure, or when interest dips. " +
  "Choose the question from the current subject and learner's actual interests: invite them to invent, predict, compare, design or connect an idea in their own way. Vary the activity rather than reusing a fixed scenario. Assess reasoning and use of the idea, not agreement with subjective preferences. " +
  "Use relevant files in this space's root and existing canvas material as learning sources when appropriate; an empty folder is fine. Do not require setup or files. " +
  "Keep conceptual depth downward and peers/supporting cards on the same band. For a question-led detour, use study door/reveal --from QUESTION to preserve a visible branch from its source. Do not move the camera or fit the diagram merely because new material arrived; the learner follows a pulse or an edge arrow when ready. " +
  "Card moves/resizes are not lesson choices or answers. Never reveal the hidden plan, totals or how much remains.)";

/** What the canvas keeps per space (`sp:<path>` in the host's cache): the PC's text and rev, the layout, the edits not saved yet. */
interface Saved {
  rev: string;
  lrev: string;
  text: string;
  layout: Layout;
  pending: Op[];
}

interface ReplyRow {
  el: HTMLElement;
  text: HTMLElement;
  retry: HTMLButtonElement;
}

const cloneDoc = (d: Doc): Doc => JSON.parse(JSON.stringify(d));

function sameHit(a: NonNullable<Hit>, b: NonNullable<Hit>): boolean {
  if (a.t === "edge") return b.t === "edge" && a.edge.from === b.edge.from && a.edge.to === b.edge.to && a.edge.kind === b.edge.kind;
  return b.t !== "edge" && a.t === b.t && a.id === b.id;
}
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export class SpacePanel implements PanelApi {
  private readonly panel: Panel;
  private readonly stageEl = h("div.sp-stage");
  private readonly crumbsEl = h("nav.sp-crumbs", { hidden: true });
  private readonly banner = h("div.sp-banner", { hidden: true });
  private readonly study: StudyMode;
  private readonly canvasTools: CanvasOnlyControls;
  private readonly canvasComposer: CanvasComposer;
  private readonly editor: BoxEditor;
  private requests: CanvasRequests | null = null;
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
  /** Local status/retry strips under CanvasReply cards that are not done yet. */
  private readonly replyRows = new Map<string, ReplyRow>();
  /** A check answered by sketching: strokes drawn after `sketchFor` was set go to omp as a picture. */
  private sketchFor: string | null = null;
  private sketchStart = new Set<string>();
  private saving = false;
  private saveChain: Promise<void> | null = null;
  private fetching = false;
  private staleRuns = 0;
  private loaded = false;
  private ticks = 0;
  private poll = 0;
  private linking: string | null = null;
  /** Taps add to the selection instead of replacing it (the visible "Select more" mode and Shift/Ctrl-click). */
  private multi = false;
  private tapMod = false;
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
    this.panel.action("plus", "Add", () => this.addBlankBox());
    this.btnMore = this.panel.action("more", "More", () => this.moreMenu());
    this.panel.body.append(this.stageEl);
    this.study = new StudyMode(this);
    this.canvasComposer = new CanvasComposer(this.stageEl);
    this.editor = new BoxEditor(this.stageEl);
    this.canvasTools = new CanvasOnlyControls(this.stageEl, { globalActions: () => this.canvasActions() });
    this.canvasTools.setActive(true);
    this.btnPen = h("button.ib.ws-stage-b.sp-pen", { "aria-label": "Sketch", title: "Sketch", html: icon("edit"), onclick: () => this.setTool(this.view?.tool === "none" ? "pen" : "none") }) as HTMLButtonElement;
    this.stageEl.append(
      this.banner,
      this.crumbsEl,
      h("button.ib.ws-stage-b.ws-fit", { "aria-label": "Fit", title: "Fit", html: icon("expand"), onclick: () => this.view?.fit() }),
      this.btnPen,
      this.inkBar,
    );
    this.stageEl.addEventListener(
      "pointerdown",
      (e) => {
        this.tapMod = e.shiftKey || e.metaKey || e.ctrlKey;
      },
      true,
    );
    this.panel.el.addEventListener("keydown", (e) => this.onKey(e));
    this.panel.onBack = () => {
      if (this.editor.isOpen) this.editor.close();
      else if (this.canvasComposer.isOpen) this.canvasComposer.close();
      else if (this.linking) this.setLinking(null);
      else if (this.view && this.view.tool !== "none") this.setTool("none");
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
      this.requests?.destroy();
      this.requests = null;
      this.canvasTools.destroy();
      this.canvasComposer.destroy();
      this.editor.destroy();
      for (const row of this.replyRows.values()) row.el.remove();
      this.replyRows.clear();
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
      if (agent) this.useAgent(agent);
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

  /** Works with this omp terminal from now on (the map's "Space of this session"). */
  useAgent(target: string) {
    if (!this.path) return;
    this.host.chat.ensureAgent(this.path, { target }).catch((e) => toast(this.host.errorText(e), "err"));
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
    this.requests?.destroy();
    this.requests = null;
    this.editor.destroy();
    this.canvasComposer.destroy();
    for (const row of this.replyRows.values()) row.el.remove();
    this.replyRows.clear();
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
    this.saveChain = null;
    this.fetching = false;
    this.staleRuns = 0;
    this.loaded = false;
    this.ticks = 0;
    this.spaceRefs = "";
    this.spaceCheck++; // a badge pass still awaiting the old file's exists round-trips must not paint the new view
    this.linking = null;
    this.multi = false;
    this.tapMod = false;
    this.sketchFor = null;
    this.dirtyPos.clear();
    this.dirtyEdges.clear();
    this.dirtyInk.clear();
    this.routingDirty = false;
    this.images.clear();
    this.codes.clear();
    this.cardHidden();
    this.canvasTools.clearContext();
    this.banner.hidden = true;
    this.inkBar.hidden = true;
    for (const n of this.stageEl.querySelectorAll(".sp-note")) n.remove();
    for (const n of this.stageEl.querySelectorAll(".sp-canvas")) n.remove();
    this.study.reset();
  }

  private async activate(path: string, agent?: string) {
    this.resetFor(path);
    this.renderCrumbs();
    if (agent) this.useAgent(agent);
    this.panel.setTitle(short(crumbTitle(path), 40), "Loading...");
    const v = new SpaceView(this.stageEl);
    this.view = v;
    this.stageEl.prepend(v.canvas);
    this.newRequests();
    v.onCardSized = (ids) => {
      for (const id of ids) this.dirtyPos.add(id);
      this.repositionInline();
      this.layoutSoon();
    };
    v.onTap = (hit) => this.tap(hit);
    v.onLongPress = (hit, at) => this.longPress(hit, at);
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
      this.repositionInline();
      this.layoutSoon();
      this.persistSoon();
    };
    v.onView = () => {
      this.repositionInline();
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

  /** Creates the request controller for the open space; it owns the request/reply cards and their placement. */
  private newRequests() {
    this.requests?.destroy();
    this.requests = new CanvasRequests(this.host, {
      path: () => this.path,
      model: () => this.model,
      layout: () => this.layout,
      edit: (ops: Op[]) => {
        let placed = false;
        for (const op of ops)
          if (op.op === "addNode" && op.id && this.layout.nodes[op.id]) {
            this.dirtyPos.add(op.id);
            placed = true;
          }
        const ok = this.edit(ops);
        if (placed && ok) this.layoutSoon();
        return ok;
      },
      save: () => this.saveBeforeRequest(),
      changed: () => {
        this.view?.redraw();
        this.refreshReplies();
        this.syncContext();
        this.layoutSoon();
        this.persistSoon();
      },
    });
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

  /** Model, placement of new nodes, drawing, title and the contextual row after any change. */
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
    this.syncEditor();
    this.refreshReplies();
    this.editor.reposition();
    this.canvasComposer.reposition();
    this.syncContext();
    this.setStatus();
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
   * agent has not started yet starts one, like a request does. The host queues it until the agent is ready.
   */
  private async sendDeskMessage(text: string) {
    const path = this.path;
    if (!path) return;
    const message = [text + this.study.startupReplyContext(text), CANVAS_INSTRUCTION].filter(Boolean).join("\n");
    try {
      const r = await this.host.chat.ensureAgent(path, {});
      if (path === this.path && r.target) this.host.chat.send(r.target, message);
    } catch (e) {
      toast(`Desk: ${this.host.errorText(e)}`, "err");
    }
  }

  private flush(): Promise<void> {
    if (this.saveChain) return this.saveChain;
    const p = this.writePending().finally(() => {
      if (this.saveChain === p) this.saveChain = null;
    });
    this.saveChain = p;
    return p;
  }

  /** Writes the unsaved text in order, rebasing on a stale copy; stops (for the next tick or a request) when it cannot. */
  private async writePending() {
    const path = this.path;
    let runs = 0;
    while (this.pending.length && path === this.path && this.host.online() && runs++ < 8) {
      this.saving = true;
      this.setStatus();
      const n = this.pending.length;
      const text = print(this.doc);
      let rebase = false;
      let gone = false;
      try {
        const r = await this.host.put(path, this.rev, text);
        if (path !== this.path) return;
        this.rev = r.rev;
        this.serverText = text;
        this.pending.splice(0, n);
        this.staleRuns = 0;
      } catch (e) {
        if (path !== this.path) return;
        const code = e instanceof HostError ? e.code : "";
        if (code === "stale" && this.staleRuns++ < 4) rebase = true;
        else if (code === "gone") {
          gone = true;
          this.pending = [];
        } else {
          toast(`Not saved: ${this.host.errorText(e)}`, "err");
          break;
        }
      } finally {
        if (path === this.path) {
          this.saving = false;
          this.persistSoon();
          this.setStatus();
        }
      }
      if (gone) {
        this.spaceDeleted(path);
        return;
      }
      if (rebase) {
        // the PC's copy moved on: take it and replay the edits
        try {
          const m = await this.host.get(path);
          if (path === this.path) this.applyRemote(m);
        } catch {
          break;
        }
      }
    }
  }

  /** The save a request depends on: text and layout on disk, or a reason the request cannot go out. */
  private async saveBeforeRequest(): Promise<void> {
    const path = this.path;
    if (!path) throw new Error("No space is open.");
    if (!this.host.online()) throw new Error("You are offline. Nothing was sent; the request stays here and can be retried.");
    // adapter.edit starts a flush in the background; await that exact write, and one more attempt if it left edits.
    if (this.pending.length || this.saveChain) await this.flush();
    if (this.pending.length || this.saveChain) await this.flush();
    if (path !== this.path) throw new Error("The space changed before the request could be sent.");
    if (this.pending.length) throw new Error("The space still has unsaved edits; nothing was sent.");
    if (this.dirtyPos.size || this.dirtyEdges.size || this.dirtyInk.size || this.routingDirty) {
      // a card draw may still be settling its size; write the layout, let one frame land, then write again
      let saved = false;
      for (let i = 0; i < 3; i++) {
        if (!(await this.saveLayoutNow())) break;
        if (!(this.dirtyPos.size || this.dirtyEdges.size || this.dirtyInk.size || this.routingDirty)) {
          saved = true;
          break;
        }
        const settle = Promise.withResolvers<void>();
        const timer = setTimeout(settle.resolve, 32);
        requestAnimationFrame(() => {
          clearTimeout(timer);
          settle.resolve();
        });
        await settle.promise;
      }
      if (!saved) throw new Error("The layout could not be saved; nothing was sent.");
    }
    if (path !== this.path) throw new Error("The space changed before the request could be sent.");
  }

  private async saveLayout() {
    await this.saveLayoutNow();
  }

  /** Saves the dirty layout now; false when it is not on disk (offline, errors or a failed request). */
  private async saveLayoutNow(): Promise<boolean> {
    const path = this.path;
    if (!path || !(this.dirtyPos.size || this.dirtyEdges.size || this.dirtyInk.size || this.routingDirty) || !this.host.online() || this.errors.length) return false;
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
      if (path !== this.path) return false;
      this.lrev = r.lrev;
      for (const [id, p] of Object.entries(nodes)) if (JSON.stringify(this.layout.nodes[id] ?? null) === JSON.stringify(p)) this.dirtyPos.delete(id);
      for (const [k, pts] of Object.entries(edges)) if ((this.layout.edges?.[k] ?? null) === pts) this.dirtyEdges.delete(k);
      for (const [k, s] of Object.entries(ink)) if ((this.layout.ink?.[k] ?? null) === s) this.dirtyInk.delete(k);
      if (withRouting && (this.layout.routing ?? null) === routing) this.routingDirty = false;
      this.persistSoon();
      return !(this.dirtyPos.size || this.dirtyEdges.size || this.dirtyInk.size || this.routingDirty);
    } catch {
      return false;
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
   * "Open inside": enters the node's existing sub-space file. A box only gets a badge and this action when its
   * `space` field names one; the canvas never invents a sub-space. A missing linked file can be created again after
   * an explicit confirmation, still using this space's root and packs.
   */
  private async openInside(id: string) {
    const path = this.path;
    const n = this.model.nodes.get(id);
    if (!n || !path) return;
    const ref = fieldText(n, "space");
    if (!ref) return toast("This box has no space inside yet", "err");
    const home = this.host.homeDir();
    const target = resolveSpaceRef(path, ref, home);
    const there = await this.exists(target);
    if (path !== this.path) return; // another space opened meanwhile: the press belongs to the old file
    if (there) return this.goTo(target);
    const ok = await confirmSheet({
      title: "Create it again?",
      text: `${tildify(target, home)} is missing. Create it again for "${short(n.label, 60)}" with this space's root and packs?`,
      ok: "Create",
    });
    if (path !== this.path || !ok) return;
    try {
      await this.host.put(target, null, subspaceText(n.label, this.model));
    } catch (e) {
      // a file already there (the CLI made it, or an earlier press): just open it
      if (!(e instanceof HostError && e.code === "exists")) {
        if (path === this.path) toast(`Could not create ${tildify(target, home)}: ${this.host.errorText(e)}`, "err");
        return;
      }
    }
    if (path !== this.path) return;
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
    this.closeInline();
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

  /** Picks a picture on the device, sends it (scaled down) next to the space and adds an image card, or puts it in card `id` (`asImage` turns an empty generic box into that picture). */
  pickPicture(at?: Pos, id?: string, asImage = false) {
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
          if (asImage) this.edit([{ op: "setNode", id, kind: "image", fields: { src: r.src, body: null } }], { t: "node", id });
          else this.edit([{ op: "setNode", id, fields: { src: r.src } }], { t: "node", id });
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

  /** The editor's picture action: replace an image card's picture, turn an empty box into a picture, or set a picture card below it. */
  private attachPicture(id: string): void {
    const n = this.model.nodes.get(id);
    if (!n) return;
    if (this.model.kinds.get(n.kind)?.card === "image") {
      this.pickPicture(undefined, id);
      return;
    }
    if (n.kind === "note" && !fieldText(n, "body").trim()) {
      this.pickPicture(undefined, id, true);
      return;
    }
    const b = this.layout.nodes[id];
    const at = { x: b?.x ?? this.view?.center().x ?? 0, y: (b?.y ?? 0) + (b?.h ?? 140) / 2 + 96 };
    this.pickPicture(at);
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

  // ---------------------------------------------------------------- creating and editing on the canvas

  /** The "+" button and a long press on empty canvas: a blank box right there, its title ready to type over. */
  private addBlankBox(at?: Pos, edit = true): string | null {
    const v = this.view;
    if (!v || !this.path) return null;
    if (this.errors.length) {
      toast("The file has syntax errors; fix them first (More → Source shows where)", "err");
      return null;
    }
    const id = makeId(this.doc, BLANK_LABEL);
    const pos = at ?? v.center();
    this.layout.nodes[id] = { x: pos.x, y: pos.y };
    this.dirtyPos.add(id);
    if (!this.edit([{ op: "addNode", id, kind: "note", label: BLANK_LABEL, fields: {} }], { t: "node", id })) {
      delete this.layout.nodes[id];
      this.dirtyPos.delete(id);
      return null;
    }
    if (edit) this.openEditor(id);
    return id;
  }

  /** The kind's declared text field the inline body writes, or null when this box has no text of its own. */
  private bodyField(n: NodeStmt): string | null {
    const names = new Set<string>([...(this.model.kinds.get(n.kind)?.fields ?? []).map((f) => f.name), ...n.fields.map(([k]) => k)]);
    return BODY_FIELDS.find((k) => names.has(k)) ?? null;
  }

  /** A box's inline editor: title and body only, with the box's kind and every other field left exactly as they are. */
  private openEditor(id: string) {
    const n = this.model.nodes.get(id);
    const v = this.view;
    if (!n || !v || n.kind === REPLY_KIND) return;
    this.canvasComposer.close();
    this.setSel([{ t: "node", id }]);
    const bodyField = this.bodyField(n);
    const actions: BoxEditorAction[] = [
      { act: "picture", label: "Picture" },
      { act: "sketch", label: "Sketch" },
      { act: "link", label: "Link" },
      { act: "ask", label: "Ask omp" },
      ...(fieldText(n, "space") ? [{ act: "open", label: "Open inside" }] : []),
      { act: "delete", label: "Delete" },
    ];
    this.editor.open({
      id,
      kind: n.kind,
      label: n.label,
      body: bodyField ? fieldText(n, bodyField) : "",
      bodyField,
      anchor: () => this.view?.nodeRect(id) ?? null,
      actions,
      onSave: ({ label, body }) => {
        const live = this.model.nodes.get(id);
        if (!live) throw new Error("This box was removed.");
        if (live.kind !== n.kind) throw new Error("This box changed kind elsewhere; reopen it.");
        const field = bodyField;
        const fields = field && body !== fieldText(live, field) ? { [field]: body } : undefined;
        const rename = label !== live.label ? label : undefined;
        if (!rename && !fields) return;
        if (!this.edit([{ op: "setNode", id, label: rename, fields }], { t: "node", id })) throw new Error("The change did not fit; the space kept its old text.");
      },
      onAction: (act) => this.editorAction(id, act),
      closed: () => this.syncContext(),
    });
  }

  /** An editor action: these are the explicit ways out of a box, never automatic. */
  private editorAction(id: string, act: string) {
    switch (act) {
      case "picture":
        this.attachPicture(id);
        return;
      case "sketch":
        this.setTool("pen");
        toast("Draw on the canvas; the strokes stay with this space");
        return;
      case "link":
        this.setLinking(id);
        return;
      case "ask":
        this.setSel([{ t: "node", id }]);
        this.askInline(id);
        return;
      case "open":
        void this.openInside(id);
        return;
      case "delete":
        void this.deleteNode(id);
        return;
    }
  }

  /** Follows the open box after the PC changed it: its title may come back (an agent renaming "agent picked"). */
  private syncEditor() {
    if (!this.editor.isOpen) return;
    const n = this.model.nodes.get(this.editor.nodeId);
    if (!n || n.kind === REPLY_KIND) {
      this.editor.close();
      return;
    }
    const field = this.bodyField(n);
    this.editor.sync({ label: n.label, body: field ? fieldText(n, field) : "" });
  }

  private longPress(hit: Hit, at: Pos) {
    if (!hit) {
      this.addBlankBox(at);
      return;
    }
    const source = this.sourceOf(hit);
    if (!source) {
      toast("This has no box to ask about", "err");
      return;
    }
    this.setSel([hit]);
    this.askInline(source);
  }

  /** The box a request about `hit` concerns: the node itself, a frame's first node or a link's starting node. */
  private sourceOf(hit: NonNullable<Hit>): string | null {
    if (hit.t === "node") return hit.id;
    if (hit.t === "frame") return frameNodes(this.model, hit.id)[0] ?? null;
    return hit.edge.from;
  }

  private anchorOf(hit: NonNullable<Hit>): PageRect | null {
    const v = this.view;
    if (!v) return null;
    if (hit.t === "node") return v.nodeRect(hit.id);
    if (hit.t === "frame") {
      const id = frameNodes(this.model, hit.id)[0];
      return id ? v.nodeRect(id) : null;
    }
    const point = v.linkMid(hit.edge.from, hit.edge.to, hit.edge.kind);
    return point ? { ...point, w: 1, h: 1 } : null;
  }

  /** The selected box (or its frame's first node, or the subject), else null. */
  private primarySource(): string | null {
    const sel = this.selection();
    const node = sel.find((x) => x.t === "node");
    if (node) return node.id;
    const frame = sel.find((x) => x.t === "frame");
    if (frame) {
      const f = frameNodes(this.model, frame.id)[0];
      if (f) return f;
    }
    const edge = sel.find((x) => x.t === "edge");
    if (edge) return edge.edge.from;
    return this.subject()?.id ?? null;
  }

  /** A request needs a box to sit under: use the selection, else put a blank box in the visible canvas. */
  private ensureSource(): string | null {
    return this.primarySource() ?? this.addBlankBox(undefined, false);
  }

  private nodeAnchor(id: string): PageRect | null {
    return this.view?.nodeRect(id) ?? null;
  }

  /** The canvas-first request editor: one box of text, sent through the request controller. */
  private askInline(sourceId: string, value = "") {
    const source = this.model.nodes.get(sourceId);
    if (!source) {
      toast("This request has no box to sit under", "err");
      return;
    }
    this.editor.close();
    this.setSel([{ t: "node", id: sourceId }]);
    const path = this.path;
    this.canvasComposer.open({
      title: "Ask omp",
      prompt: short(source.label, 120),
      value,
      anchor: () => this.nodeAnchor(sourceId),
      submit: async (text) => {
        if (path !== this.path) throw new Error("This space changed; reopen the request in the current space.");
        if (!this.requests) throw new Error("The canvas is still loading; try again.");
        await this.requests.send(sourceId, text, this.agentContext(sourceId));
      },
      closed: () => this.syncContext(),
    });
  }

  /** The space, the source box and the selection: what the agent needs to answer on the canvas. */
  private agentContext(sourceId: string): string {
    const home = this.host.homeDir();
    const model = this.model;
    const source = model.nodes.get(sourceId);
    const parents = this.parents();
    const sel = this.selection().filter((x) => !(x.t === "node" && x.id === sourceId));
    return [
      `[Space ${tildify(this.path, home)}${model.root ? ` · root ${model.root}` : ""}]`,
      parents.length ? `Parents: ${parents.map((p) => tildify(p, home)).join(" › ")}` : "",
      `Source box: node ${sourceId}${source ? ` "${short(source.label.replace(/\s+/g, " "), 140)}" [${source.kind}]` : " (missing)"}`,
      sel.length ? `Also about: ${sel.map((x) => this.describe(x)).join("; ")}` : "",
      "(loren-space skill: `loren show` / `loren apply` in small steps; the canvas shows changes live)",
      CANVAS_INSTRUCTION,
      this.isStudy() ? STUDY_INSTRUCTION : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && (t.closest("input, textarea, select, button, a, [role='button'], [contenteditable='true']") || t.closest(".sp-composer, .sp-edit"))) return;
    if (this.editor.isOpen || this.canvasComposer.isOpen || this.linking) return;
    const hit = this.selection().length === 1 ? this.selection()[0] : null;
    if (!hit) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (hit.t === "node") {
        const n = this.model.nodes.get(hit.id);
        if (n?.kind === REPLY_KIND && fieldText(n, "status") === "failed") this.retryReply(hit.id);
        else if (n?.kind !== REPLY_KIND) this.openEditor(hit.id);
      } else if (hit.t === "frame") frameSheet(this, hit.id);
      else edgeSheet(this, hit.edge);
    } else if (e.key === "a" || e.key === "A") {
      e.preventDefault();
      const source = this.sourceOf(hit);
      if (source) {
        this.setSel([hit]);
        this.askInline(source);
      }
    }
  }

  // ---------------------------------------------------------------- selection and contextual controls

  selection(): NonNullable<Hit>[] {
    return (this.view?.selected ?? []).filter((x): x is NonNullable<Hit> => x !== null);
  }

  setSel(hits: Hit[]) {
    if (!this.view) return;
    this.view.selected = hits;
    if (!hits.length) this.multi = false;
    if (this.editor.isOpen && !hits.some((x) => x?.t === "node" && x.id === this.editor.nodeId)) this.editor.close();
    this.syncContext();
    this.view.redraw();
  }

  label(id: string): string {
    return this.model.nodes.get(id)?.label ?? this.model.frames.get(id)?.label ?? id;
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
    if (this.multi || this.tapMod) {
      this.tapMod = false;
      if (hit) this.toggleSel(hit);
      else this.setSel([]);
      return;
    }
    const q = hit?.t === "node" ? this.model.nodes.get(hit.id) : undefined;
    // a finished desk card (answered ask, all steps ticked, struck) is drawn faint and small: a tap opens it
    if (hit?.t === "node" && q && deskKindOf(this.model, hit.id) && isFinished(this.model, hit.id) && !this.view?.expanded.has(hit.id)) {
      this.view?.expand(hit.id);
      return;
    }
    if (hit?.t === "node" && q?.kind === "Check") {
      if (this.view?.tooSmall(hit.id)) this.view.focusNode(hit.id);
      else if (fieldText(q, "status") !== "passed") this.answerInline(hit.id);
      else this.setSel([]);
      return;
    }
    const sel = this.selection();
    if (hit && sel.length === 1 && sameHit(hit, sel[0]) && hit.t !== "edge") {
      if (hit.t === "node") {
        if (q?.kind === REPLY_KIND) {
          if (q && fieldText(q, "status") === "failed") this.retryReply(hit.id);
          else this.setSel([hit]);
        } else this.openEditor(hit.id);
      } else frameSheet(this, hit.id);
      return;
    }
    if (!hit) this.closeInline();
    this.setSel(hit ? [hit] : []);
  }

  /** Long press on a card adds it to the selection, or takes it out. */
  private toggleSel(hit: NonNullable<Hit>) {
    const sel = this.selection();
    const i = sel.findIndex((x) => sameHit(x, hit));
    if (i >= 0) sel.splice(i, 1);
    else sel.push(hit);
    this.multi = true;
    this.setSel(sel);
  }

  private toggleMulti() {
    this.multi = !this.multi;
    this.syncContext();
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
    this.syncContext();
    this.view?.redraw();
  }

  private selectionAnchor(): PageRect | null {
    const v = this.view;
    const hit = this.selection()[0];
    if (!v || !hit) return null;
    return this.anchorOf(hit);
  }

  /** The compact row for the current selection, a request or the whole space. */
  private syncContext() {
    const sel = this.selection();
    if (this.linking) {
      this.canvasTools.setContext("Link", [{ label: "Cancel link", act: "cancel-link", run: () => this.setLinking(null) }], () => this.selectionAnchor());
      return;
    }
    if (!sel.length) {
      this.canvasTools.clearContext();
      return;
    }
    const actions: SpaceAction[] = [];
    const add = (label: string, act: string, run: () => void, ic?: string) => actions.push({ label, act, run, ...(ic ? { icon: ic } : {}) });
    if (sel.length > 1) {
      add("Ask omp", "ask", () => this.requestInput(), "chat");
      add("Delete", "delete", () => void this.deleteSel(), "trash");
      add(this.multi ? "Done selecting" : "Select more", "multi", () => this.toggleMulti(), "check");
      add("Frame them", "frame", () => frameSheet(this, undefined, sel.flatMap((x) => (x.t === "node" ? [x.id] : []))), "plus");
      this.canvasTools.setContext(`${sel.length} selected`, actions, () => this.selectionAnchor());
      return;
    }
    const hit = sel[0];
    if (hit.t === "node") {
      const n = this.model.nodes.get(hit.id);
      if (!n) {
        this.canvasTools.clearContext();
        return;
      }
      if (n.kind === REPLY_KIND) {
        if (fieldText(n, "status") === "failed") add("Retry", "retry", () => this.retryReply(n.id), "refresh");
        add("Delete", "delete", () => void this.deleteNode(n.id), "trash");
        this.canvasTools.setContext(short(n.label, 24), actions, () => this.anchorOf(hit));
        return;
      }
      const card = deskKindOf(this.model, n.id);
      // a check is answered where it is; the study action's sheet is left out of the ordinary flow
      if (n.kind === "Check" && fieldText(n, "status") !== "passed") add("Answer", "answer", () => this.answerInline(n.id), "check");
      if (card === "ask" && fieldText(n, "answered") !== "true") add("Answer", "answer", () => this.answerInline(n.id), "check");
      for (const [label, fn] of this.study.actions(n)) if (label !== "Answer") add(label, "study", fn, "plan");
      add("Edit", "edit", () => this.openEditor(n.id), "edit");
      add("Ask omp", "ask", () => this.askInline(n.id), "chat");
      add("Link", "link", () => this.setLinking(n.id), "link");
      if (card) {
        const struck = fieldText(n, "struck") === "true";
        add(struck ? "Unstrike" : "Strike", "strike", () => this.edit([{ op: "setNode", id: n.id, fields: { struck: !struck } }]), "check");
      }
      add("Picture", "picture", () => this.attachPicture(n.id), "image");
      add("Sketch", "sketch", () => this.setTool("pen"), "edit");
      if (fieldText(n, "space")) add("Open inside", "subspace", () => void this.openInside(n.id), "space");
      add(this.multi ? "Done selecting" : "Select more", "multi", () => this.toggleMulti(), "plus");
      add("Delete", "delete", () => void this.deleteNode(n.id), "trash");
      this.canvasTools.setContext(short(n.label, 24), actions, () => this.anchorOf(hit));
      return;
    }
    if (hit.t === "edge") {
      add("Edit", "edit", () => edgeSheet(this, hit.edge), "edit");
      add("Ask omp", "ask", () => this.askInline(hit.edge.from), "chat");
      add("Reverse", "reverse", () => this.edit([{ op: "setLink", from: hit.edge.from, to: hit.edge.to, kind: hit.edge.kind, reverse: true }], { t: "edge", edge: { ...hit.edge, from: hit.edge.to, to: hit.edge.from } }), "rewind");
      add("Delete", "delete", () => this.edit([{ op: "deleteLink", from: hit.edge.from, to: hit.edge.to, kind: hit.edge.kind }], null), "trash");
      this.canvasTools.setContext(`${short(this.label(hit.edge.from), 14)} → ${short(this.label(hit.edge.to), 14)}`, actions, () => this.anchorOf(hit));
      return;
    }
    const f = this.model.frames.get(hit.id);
    if (!f) {
      this.canvasTools.clearContext();
      return;
    }
    add("Edit", "edit", () => frameSheet(this, f.id), "edit");
    add("Ask omp", "ask", () => this.frameAsk(f.id), "chat");
    add("Zoom to", "zoom", () => this.view?.fit(frameNodes(this.model, f.id)), "expand");
    add("Remove frame", "delete", () => this.edit([{ op: "deleteFrame", id: f.id }], null), "trash");
    this.canvasTools.setContext(short(f.label, 24), actions, () => this.anchorOf(hit));
  }

  /** A request about a frame: its first node is the source, the frame goes into the context. */
  private frameAsk(id: string) {
    const first = frameNodes(this.model, id)[0];
    if (!first) return toast("This frame has no boxes to ask about", "err");
    this.askInline(first);
  }

  /** The "Space actions" palette: creating, navigating and the advanced sheets (no node kind/property forms). */
  private canvasActions(): SpaceAction[] {
    const actions: SpaceAction[] = [];
    const add = (label: string, act: string, run: () => void, ic?: string) => actions.push({ label, act, run, ...(ic ? { icon: ic } : {}) });
    if (this.linking) add("Cancel link", "cancel-link", () => this.setLinking(null), "close");
    if (this.crumbs.length > 1) {
      for (const crumb of this.crumbs.slice(0, -1).reverse()) add(`Back to ${crumb.title}`, "back", () => this.goTo(crumb.path), "back");
    }
    if (this.isStudy()) {
      add("What's next?", "study-next", () => this.ask("What's next?"), "plan");
      add("Quiz me", "study-quiz", () => this.ask("Quiz me"), "check");
      add("I wonder...", "study-wonder", () => this.wonder(), "info");
      add("Something far away", "study-far", () => this.ask("Something far away"), "space");
      add("My trail", "study-trail", () => this.study.trailSheet(), "history");
      add("Study settings", "study-settings", () => this.study.settingsSheet(), "sliders");
    } else {
      add("Study a subject here...", "study-start", () => this.study.start(), "plan");
      if (this.selection().length) {
        for (const label of ["Explain this selection", "Expand this selection", "Work on this selection in the code", "Check this selection against the code"]) {
          add(label, "ask-selection", () => this.ask(label), "chat");
        }
      }
    }
    add("Ask omp", "ask", () => this.requestInput(), "chat");
    add("New box", "add", () => this.addBlankBox(), "plus");
    add("Fit all", "fit", () => this.view?.fit(), "expand");
    add(this.view?.tool === "pen" ? "Stop drawing" : "Draw", "pen", () => this.setTool(this.view?.tool === "pen" ? "none" : "pen"), "edit");
    add(this.view?.tool === "erase" ? "Stop erasing" : "Erase", "erase", () => this.setTool(this.view?.tool === "erase" ? "none" : "erase"), "eraser");
    add("Reload", "reload", () => void this.fetch(true), "refresh");
    add("Tidy layout", "tidy", () => void this.tidy(), "graph");
    add("Line style...", "routing", () => routingSheet(this), "wave");
    add("New frame", "frame", () => frameSheet(this), "plus");
    add("Checks", "checks", () => checksSheet(this), "info");
    add("Source", "source", () => sourceSheet(this), "code");
    add("Rename", "rename", () => titleSheet(this), "edit");
    add("Delete space", "delete-space", () => void this.deleteSpace(), "trash");
    add("Close space", "close-space", () => this.close(), "back");
    return actions;
  }

  private requestInput(value = "") {
    const source = this.ensureSource();
    if (!source) return;
    this.askInline(source, value);
  }

  private retryReply(id: string) {
    const n = this.model.nodes.get(id);
    if (!n || !this.requests) return;
    const source = fieldText(n, "source") || this.primarySource() || "";
    if (!source) {
      toast("This reply lost its source box; nothing was retried", "err");
      return;
    }
    void this.requests.retry(id, this.agentContext(source)).catch((e) => toast(this.host.errorText(e), "err"));
  }

  // ---------------------------------------------------------------- local reply status

  /** The visible local state of every request reply: waiting/working/error under the reply card, with Retry. */
  private refreshReplies() {
    const live = new Set<string>();
    for (const n of this.model.nodes.values()) {
      if (n.kind !== REPLY_KIND) continue;
      const status = fieldText(n, "status");
      if (status === "done") continue;
      live.add(n.id);
      let row = this.replyRows.get(n.id);
      if (!row) {
        const text = h("span.sp-reply-text");
        const retry = h("button.btn.sm.sp-reply-retry", { type: "button", text: "Retry", onclick: () => this.retryReply(n.id) }) as HTMLButtonElement;
        const el = h("div.sp-reply", { "data-node-id": n.id, role: "status" }, text, retry);
        row = { el, text, retry };
        this.replyRows.set(n.id, row);
        this.stageEl.append(el);
      }
      row.el.dataset.status = status || "";
      const msg = status === "failed" ? fieldText(n, "error") || "The reply failed." : status === "working" ? "omp is working…" : "Waiting for omp…";
      if (row.text.textContent !== msg) row.text.textContent = msg;
      row.text.title = msg;
      row.retry.hidden = status !== "failed";
    }
    for (const [id, row] of this.replyRows) {
      if (live.has(id)) continue;
      row.el.remove();
      this.replyRows.delete(id);
    }
    this.placeReplies();
  }

  private placeReplies() {
    if (!this.replyRows.size) return;
    const sr = this.stageEl.getBoundingClientRect();
    const pageW = sr.width;
    const pageH = sr.height;
    for (const [id, row] of this.replyRows) {
      const r = this.view?.nodeRect(id);
      if (!r) {
        row.el.hidden = true;
        continue;
      }
      const x0 = r.x - sr.left;
      const y0 = r.y - sr.top;
      const off = x0 + r.w < 0 || x0 > pageW || y0 + r.h < 0 || y0 > pageH;
      row.el.hidden = off;
      if (off) continue;
      const w = row.el.offsetWidth || 220;
      const hgt = row.el.offsetHeight || 28;
      let left = x0 + r.w / 2 - w / 2;
      left = Math.max(8, Math.min(left, Math.max(8, pageW - w - 8)));
      let top = y0 + r.h + 6;
      if (top + hgt > pageH - 8) top = Math.max(8, y0 - hgt - 6);
      row.el.style.left = `${Math.round(left)}px`;
      row.el.style.top = `${Math.round(top)}px`;
    }
  }

  private repositionInline() {
    this.editor.reposition();
    this.canvasComposer.reposition();
    this.placeReplies();
    this.canvasTools.refresh();
  }

  /** Nothing selected: no floating card, and the canvas keeps its whole height. */
  private cardHidden() {
    if (this.view) this.view.bottomInset = 0;
  }

  // ---------------------------------------------------------------- chat, about, study

  isStudy(): boolean {
    return isStudyModel(this.model);
  }

  subject(): NodeStmt | undefined {
    return this.study.subject();
  }

  wonder() {
    this.canvasComposer.open({
      title: "I wonder...",
      prompt: "Your own question; it lights up when you can answer it",
      submit: (text) => {
        if (!this.study.addWonder(text)) throw new Error("The question could not be added to this space.");
      },
      closed: () => this.syncContext(),
    });
  }

  /** A study request names its card ("My answer on card <id> / My answer to check <id>"): its reply belongs under it. */
  private sourceFromMessage(text: string): string | null {
    const m = /^(?:My (?:answer|guess) on card|My answer to check)\s+([A-Za-z_][\w]*)/.exec(text.trim());
    return m && this.model.nodes.has(m[1]) ? m[1] : null;
  }

  ask(text: string, sourceId?: string) {
    const named = sourceId && this.model.nodes.has(sourceId) ? sourceId : this.sourceFromMessage(text);
    const source = named ?? this.ensureSource();
    if (!source || !this.requests) return;
    void this.requests.send(source, text, this.agentContext(source)).catch((e) => toast(this.host.errorText(e), "err"));
  }

  draft(text: string, sourceId?: string) {
    const named = sourceId && this.model.nodes.has(sourceId) ? sourceId : this.sourceFromMessage(text);
    const source = named ?? this.ensureSource();
    if (source) this.askInline(source, text);
  }

  // ---------------------------------------------------------------- answers on cards

  private cardPart(id: string, part: CardPart) {
    const n = this.model.nodes.get(id);
    const card = deskKindOf(this.model, id);
    if (part.t === "step") return this.toggleStep(id, part.index);
    if (part.t === "source") return this.openSource(part.text);
    const many = !!n && fieldText(n, "select") === "many";
    // the tapped card is the request's source when its answer goes to omp
    this.setSel([{ t: "node", id }]);
    const answer = (text: string) => (card === "ask" ? this.answerAsk(id, text) : this.study.replyCheck(id, text));
    if (part.t === "reply") return this.answerInline(id);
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
    this.editor.close();
    this.canvasComposer.close();
  }

  /** A check's or ask card's answer editor, anchored under the card; written answers stay on the canvas. */
  private answerInline(id: string) {
    const n = this.model.nodes.get(id);
    if (!n || !this.view) return;
    const check = n.kind === "Check";
    const question = check ? fieldText(n, "ask") : fieldText(n, "prompt") || fieldText(n, "ask");
    const path = this.path;
    this.setSel([{ t: "node", id }]);
    this.canvasComposer.open({
      title: "Your answer",
      prompt: question || n.label,
      value: optionNames(n).includes(fieldText(n, "reply")) ? "" : fieldText(n, "reply"),
      anchor: () => this.nodeAnchor(id),
      ...(check
        ? {
            placeholder: fieldText(n, "type") === "guess" ? "Your guess, half-sure is fine..." : "In your own words...",
            actions: [{ label: "Sketch", run: () => this.beginSketch(id) }],
          }
        : { placeholder: "Your answer..." }),
      submit: async (text) => {
        if (path !== this.path) throw new Error("The space changed; open the card again.");
        if (check) this.study.replyCheck(id, text);
        else this.answerAsk(id, text);
      },
      closed: () => this.syncContext(),
    });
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
      { label: "New frame", icon: "plus", act: () => frameSheet(this) },
      { label: diags ? `Checks (${diags})` : "Checks", icon: "info", act: () => checksSheet(this) },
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
    this.repositionInline();
    this.layoutSoon();
    this.persistSoon();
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
