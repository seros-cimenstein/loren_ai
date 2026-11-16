// The chat drawer under the canvas: the space's own omp, reached through the host's ChatHost. The drawer owns its
// bar, its resize, its "About" strip and the wrapping of messages; the host lends its conversation view and
// composer. One agent per space file, so a sub-space has its own.
import type { Model } from "../spacedoc";
import { h, icon } from "./dom";
import type { SpaceHost } from "./host";
import { tildify } from "./paths";
import type { Prefs } from "./prefs";
import type { Hit } from "./spaceview";
import { openMenu, spinnerEl, toast } from "./ui";

const CHAT_H = 0.58; // the open drawer's default share of the page
const CHAT_FOLDED_PX = 56; // the drawer's head alone
const CHAT_FOLD_PX = 140; // a resize that ends lower than this folds the drawer
const CHAT_MIN_CANVAS_PX = 90; // the canvas keeps at least this much

/** What the drawer asks the canvas about the space it belongs to. */
export interface ChatSpace {
  readonly path: string;
  readonly model: Model;
  isStudy(): boolean;
  selection(): NonNullable<Hit>[];
  /** Leaves one thing out of the selection (the × on an About chip). */
  dropFromSelection(hit: NonNullable<Hit>): void;
  /** A short name for the About chip. */
  shortName(hit: NonNullable<Hit>): string;
  label(id: string): string;
  describe(hit: NonNullable<Hit>): string;
  /** The parent files of the current space (empty in the outermost one). */
  parents(): string[];
  wonder(): void;
  startStudy(): void;
  /** The canvas redraws its card (the drawer changes the canvas inset). */
  renderCard(): void;
}

export class ChatDrawer {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly titleEl = h("span.sp-chat-title", { text: "Ask omp" });
  private readonly stateEl = h("span.sp-chat-state");
  private readonly ctx = h("div.sp-chat-ctx");
  private readonly note = h("div.sp-chat-note", { hidden: true });
  private agent = "";
  private agentReq: Promise<string> | null = null;
  private borrowed = false;
  /** The agent the host's conversation view is lent for (it must follow `agent`). */
  private attached = "";
  private statusTimer = 0;
  /** A resize drag just ended: the click it produces on the bar is not a tap. */
  private dragged = false;

  constructor(
    private readonly host: SpaceHost,
    parent: HTMLElement,
    private readonly space: ChatSpace,
    private readonly prefs: Prefs,
    private readonly savePrefs: () => void,
  ) {
    const bar = h(
      "button.sp-chat-bar",
      {
        onclick: () => {
          if (this.dragged) return; // the end of a resize drag, not a tap
          this.toggle(!this.isOpen());
        },
      },
      h("span.sp-chat-ic", { html: icon("chat") }),
      h("span.sp-chat-titles", null, this.titleEl, this.stateEl),
      h("span.sp-chat-chev", { html: icon("chevDown") }),
    );
    const more = h("button.ib.sp-chat-more", { "aria-label": "Chat options", html: icon("more") });
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      this.menu(more);
    });
    // the conversation, the control strip and the compose bar come from the host; the strip of "About" chips and
    // one-tap requests sits above the compose bar
    this.body = h("div.sp-chat-body", { hidden: true }, this.note, this.ctx);
    const head = h("div.sp-chat-head", null, h("div.sp-chat-grab", null, h("div.grab")), bar, more);
    this.bindResize(head);
    this.el = h("div.sp-chat", null, head, this.body);
    parent.append(this.el);
    this.statusTimer = window.setInterval(() => this.chatStatus(), 1000);
  }

  isOpen(): boolean {
    return this.el.classList.contains("open");
  }

  /** The drawer's height in pixels (the canvas keeps the card above it). */
  height(): number {
    return this.el.offsetHeight;
  }

  /** A new space file: the old conversation is given back and a new agent is found on demand. */
  reset() {
    this.detach();
    this.agent = "";
    this.agentReq = null;
    this.note.hidden = true;
    this.note.replaceChildren();
    this.titleEl.textContent = "Ask omp";
    this.stateEl.textContent = "";
    this.el.dataset.state = "";
    this.body.classList.remove("sp-starting");
  }

  destroy() {
    clearInterval(this.statusTimer);
    this.detach();
  }

  /** Opens or folds the drawer; opening starts (or finds) the space's omp. */
  toggle(open: boolean, focus = false) {
    this.el.classList.toggle("open", open);
    this.el.style.height = open ? this.chatHeight() : "";
    this.body.hidden = !open;
    if (this.prefs.chatOpen !== open) {
      this.prefs.chatOpen = open;
      this.savePrefs();
    }
    if (open) void this.ensureAgent();
    if (open && focus) setTimeout(() => this.focusCompose(), 250);
    this.chatStatus();
    this.space.renderCard();
  }

  focusCompose() {
    // the host's own composer first (DevDeck's chat window has `.compose`); a bare textarea is the generic fallback
    const box = this.body.querySelector<HTMLTextAreaElement>(".compose textarea") ?? this.body.querySelector<HTMLTextAreaElement>("textarea");
    box?.focus();
  }

  /** Works with this omp terminal from now on (the map's "Space of this session"). */
  useAgent(target: string) {
    void this.ensureAgent({ target });
    this.toggle(true);
  }

  /** A one-tap request (or the request a study card makes) to the space's omp. */
  async ask(text: string): Promise<void> {
    if (!text || !this.space.path) return;
    const target = await this.ensureAgent();
    if (!target) return;
    this.host.chat.send(target, this.wrap(text));
  }

  /** Opens the chat with `text` in the compose bar, for the learner to finish (typing or voice). */
  async draft(text: string): Promise<void> {
    const target = await this.ensureAgent();
    if (!target) return;
    this.toggle(true);
    this.host.chat.setDraft(target, text);
    setTimeout(() => this.focusCompose(), 250);
  }

  /** A message written elsewhere (the compose bar) gets the space, its parents and the selection in front. */
  decorate(text: string): string {
    return text.trimStart().startsWith("/") ? text : this.wrap(text);
  }

  /** What a message will be about (the selection, or the whole space) and one-tap requests for it. */
  renderCtx() {
    const sel = this.space.selection();
    const about = sel.length
      ? [
          h("span.sp-ctx-l", { text: "About:" }),
          ...sel.map((x) =>
            h(
              "button.ws-chip.sp-ctx-chip",
              { title: "Leave out", onclick: () => this.space.dropFromSelection(x) },
              h("span", { text: this.space.shortName(x) }),
              h("span.sp-ctx-x", { html: icon("close") }),
            ),
          ),
        ]
      : [h("span.sp-ctx-l", { text: "About: the whole space (tap a node, long-press for more)" })];
    const study = this.space.isStudy();
    const it = sel.length === 1 ? "this" : "these";
    const ideas: [string, () => void][] = (
      sel.length
        ? study
          ? [`Explain ${it}`, `Quiz me on ${it}`, `Go deeper into ${it}`, `Something far away from ${it}`]
          : [`Explain ${it}`, `Expand ${it} with what is missing`, `Work on ${it} in the code`, `Check ${it} against the code`]
        : study
          ? ["What's next?", "Quiz me", "Something far away", "Show me how far I came"]
          : [this.space.model.root ? "Map the project into this space" : "What is missing here?", "Explain this space", "Suggest next steps", "Tidy up kinds and links"]
    ).map((t): [string, () => void] => [t, () => void this.ask(t)]);
    if (!sel.length && study) ideas.push(["I wonder...", () => this.space.wonder()]);
    if (!sel.length && !study) ideas.unshift(["Study a subject here...", () => this.space.startStudy()]);
    this.ctx.replaceChildren(
      h("div.sp-ctx-about", null, ...about),
      h("div.sp-ctx-ideas", null, ...ideas.map(([t, fn]) => h("button.ws-chip.sp-idea", { text: t, onclick: fn }))),
    );
  }

  /** A request with the space, its parents and the selection in front, for the space's omp. */
  wrap(text: string): string {
    const sel = this.space.selection();
    const home = this.host.homeDir();
    const model = this.space.model;
    const parents = this.space.parents();
    return [
      `[Space ${tildify(this.space.path, home)}${model.root ? ` · root ${model.root}` : ""}]`,
      parents.length ? `Parents: ${parents.map((p) => tildify(p, home)).join(" › ")}` : "",
      sel.length ? `About: ${sel.map((x) => this.space.describe(x)).join("; ")}` : "",
      "(loren-space skill: `loren show` / `loren apply` in small steps; the canvas shows changes live)",
      this.space.isStudy()
        ? "(study mode: follow the skill's Study mode loop; `loren study status` first. Read actual replies before choosing a challenge; use my stated goal/interest without inventing one. If unknown, offer a small inviting activity rather than a setup questionnaire. " +
          "For next steps offer 2-3 ready curiosity doors, not a syllabus. For teaching, get my guess on a card first, then build on it with hints, not finished answers. " +
          "Adapt from evidence: misconceptions need a smaller contrast; repeated easy success needs less scaffolding and a meaningful application. Check counts alone are not mastery. " +
          "For growth, compare real earlier/later answers without overstating what they prove; far neighbours should widen the idea, not add compulsory work. " +
          "Use mostly single-choice questions or pick z true statements from n plausible choices; say how many to pick and use --many. " +
          "Reserve open writing for genuinely interesting personal constructions, not routine recall: occasionally at the start, at closure, or when interest dips. " +
          "Choose the question from the current subject and learner's actual interests: invite them to invent, predict, compare, design or connect an idea in their own way. Vary the activity rather than reusing a fixed scenario. Assess reasoning and use of the idea, not agreement with subjective preferences. " +
          "Use relevant files in this space's root and existing canvas material as learning sources when appropriate; an empty folder is fine. Do not require setup or files. " +
          "Keep conceptual depth downward and peers/supporting cards on the same band. For a question-led detour, use study door/reveal --from QUESTION to preserve a visible branch from its source. Do not move the camera or fit the diagram merely because new material arrived; the learner follows a pulse or an edge arrow when ready. " +
          "Card moves/resizes are not lesson choices or answers. Never reveal the hidden plan, totals or how much remains.)"
        : "",
      text,
    ]
      .filter(Boolean)
      .join("\n");
  }

  // ---------------------------------------------------------------- agent

  private ensureAgent(opts: { target?: string; fresh?: boolean } = {}): Promise<string> {
    if (this.agent && !opts.target && !opts.fresh) {
      this.attach();
      return Promise.resolve(this.agent);
    }
    // opening the drawer and sending right away must not start two agents
    if (this.agentReq && !opts.target && !opts.fresh) return this.agentReq;
    const path = this.space.path;
    const req = this.findAgent(path, opts).finally(() => {
      if (this.agentReq === req) this.agentReq = null;
    });
    this.agentReq = req;
    return req;
  }

  private async findAgent(path: string, opts: { target?: string; fresh?: boolean }): Promise<string> {
    this.stateEl.textContent = "starting omp...";
    try {
      const r = await this.host.chat.ensureAgent(path, opts);
      if (path !== this.space.path) return "";
      this.agent = r.target;
      if (r.state === "created") toast(`omp started for this space in ${tildify(r.cwd, this.host.homeDir())}`, "ok");
      else if (r.state === "started") toast("omp started again in this space's terminal", "ok");
      this.attach();
      return r.target;
    } catch (e) {
      toast(this.host.errorText(e), "err");
      this.chatStatus();
      return "";
    }
  }

  /** The host's conversation view and composer in the drawer, pointed at the agent. */
  private attach() {
    if (!this.agent) return;
    // the host binds its composer to one agent: a switch ("Use <pane>", a new conversation) gives it back and re-borrows
    if (this.borrowed && this.attached !== this.agent) this.detach();
    if (!this.borrowed) {
      this.host.chat.attach(this.body, this.ctx, this.agent, (text) => this.decorate(text));
      this.borrowed = true;
      this.attached = this.agent;
    }
    this.chatStatus();
  }

  private detach() {
    if (this.borrowed) {
      this.host.chat.detach();
      this.borrowed = false;
    }
    this.attached = "";
  }

  /** The status line, from the host's view of the agent (called every second while the space is open). */
  private chatStatus() {
    if (!this.space.path) return;
    const st = this.agent ? this.host.chat.status(this.agent) : null;
    const ready = !!st?.ready;
    this.titleEl.textContent = st?.title ?? "Ask omp";
    const text = !this.agent
      ? "about the space or the selection"
      : !ready
        ? "starting omp..."
        : st!.state === "working"
          ? "working..."
          : st!.state === "asking"
            ? "needs your answer"
            : "ready";
    if (this.stateEl.textContent !== text) this.stateEl.textContent = text;
    this.el.dataset.state = ready ? st!.state : "";
    if (this.borrowed) {
      this.body.classList.toggle("sp-starting", !ready);
      this.note.hidden = ready;
      if (!ready && !this.note.childElementCount) this.note.append(spinnerEl("Starting omp for this space..."));
    }
  }

  private menu(anchor: HTMLElement) {
    openMenu(anchor, this.host.chat.menu(this.agent, this.space.path));
  }

  // ---------------------------------------------------------------- resize

  /** The drawer's height when open, from the saved fraction of the page body. */
  private chatHeight(): string {
    return `${Math.round((this.prefs.chatH ?? CHAT_H) * 1000) / 10}%`;
  }

  /**
   * Dragging the drawer's head sets its height. The drawer lies over the canvas, so the canvas never resizes. While
   * the finger moves, the drawer is laid out once at its tallest and only slid (a transform: no layout, no canvas
   * redraw, one update per frame); its real height is set once, when the finger lifts. A drag that ends low folds
   * it, dragging a folded drawer up opens it. Touch events with preventDefault, because the WebView cancels a touch
   * pointer stream once it decides the finger is panning; pointer events for the mouse.
   */
  private bindResize(head: HTMLElement) {
    let y0 = 0;
    let h0 = 0;
    let maxH = 0;
    let hgt = 0;
    let frame = 0;
    let active = false;
    let moved = false;
    const total = () => this.el.parentElement?.clientHeight ?? 0;
    const paint = () => {
      frame = 0;
      this.el.style.transform = `translateY(${maxH - hgt}px)`;
    };
    const start = (y: number) => {
      active = true;
      moved = false;
      this.dragged = false;
      y0 = y;
      h0 = this.el.offsetHeight;
    };
    const move = (y: number): boolean => {
      if (!active) return false;
      if (!moved) {
        if (Math.abs(y - y0) < 8) return false;
        moved = true;
        maxH = Math.max(CHAT_FOLDED_PX, total() - CHAT_MIN_CANVAS_PX);
        this.el.classList.add("open", "sizing");
        this.body.hidden = false;
        this.el.style.height = `${maxH}px`; // the one layout of the drag
      }
      hgt = Math.max(CHAT_FOLDED_PX, Math.min(maxH, h0 + (y0 - y)));
      frame ||= requestAnimationFrame(paint);
      return true;
    };
    const end = () => {
      if (!active) return;
      active = false;
      if (!moved) return;
      cancelAnimationFrame(frame);
      frame = 0;
      this.el.classList.remove("sizing");
      this.el.style.transform = "";
      this.dragged = true; // swallow the click that follows on the bar
      setTimeout(() => (this.dragged = false), 350);
      if (hgt < CHAT_FOLD_PX) {
        this.toggle(false);
        return;
      }
      this.prefs.chatH = Math.min(0.9, hgt / Math.max(1, total()));
      this.savePrefs();
      this.toggle(true);
    };
    head.addEventListener("touchstart", (e) => start(e.touches[0].clientY), { passive: true });
    head.addEventListener("touchmove", (e) => move(e.touches[0].clientY) && e.preventDefault(), { passive: false });
    head.addEventListener("touchend", end);
    head.addEventListener("touchcancel", end);
    // mouse: follow the pointer on the window, so a fast drag that leaves the head keeps going and a plain click
    // still lands on the bar's button
    head.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse") return;
      start(e.clientY);
      const mv = (ev: PointerEvent) => void move(ev.clientY);
      const up = () => {
        window.removeEventListener("pointermove", mv);
        window.removeEventListener("pointerup", up);
        end();
      };
      window.addEventListener("pointermove", mv);
      window.addEventListener("pointerup", up);
    });
  }
}
