// The browser chat view and the ChatHost the canvas's drawer talks to (src/canvas/host.ts `ChatHost`): markdown
// messages (markdown-it + DOMPurify + highlight.js), streamed deltas, tool rows, approval cards for omp's
// `extension_ui_request`s, and a composer (Enter sends, Shift+Enter breaks the line). The view is the host's own;
// the canvas only lends it the drawer's body, "About" strip and message decoration.
import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/common";
import MarkdownIt from "markdown-it";
import type { AgentStatus, ChatHost, ChatMenuItem } from "../src/canvas/host";
import { HostError } from "../src/canvas/host";
import { h, esc } from "../src/canvas/dom";
import type { AgentInfo, ChatEvent, ServerMessage, UiAnswer, UiRequest } from "../src/protocol";

/** What the chat host needs from the page's WebSocket client. */
export interface ChatTransport {
  request(message: Record<string, unknown>, timeoutMs?: number): Promise<ServerMessage>;
  errorText(e: unknown): string;
  toast(text: string, kind?: "" | "err" | "ok"): void;
  openUrl(url: string): void;
}

// ---------------------------------------------------------------- markdown

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx];
  const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const code = token.content.replace(/\n$/, "");
  let body: string;
  try {
    body = lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : esc(code);
  } catch {
    body = esc(code);
  }
  return `<pre class="ch-code"><code class="hljs${lang ? ` language-${esc(lang)}` : ""}">${body}</code></pre>`;
};
md.renderer.rules.code_block = (tokens, idx) => `<pre class="ch-code"><code class="hljs">${esc(tokens[idx].content.replace(/\n$/, ""))}</code></pre>`;

function renderMarkdown(text: string): string {
  try {
    return DOMPurify.sanitize(md.render(text), { ADD_ATTR: ["target", "rel"] });
  } catch {
    return `<p>${esc(text)}</p>`;
  }
}

// ---------------------------------------------------------------- view

interface ViewDeps {
  onSend(text: string): void;
  onAnswer(answer: UiAnswer): void;
  openUrl(url: string): void;
}

/** One conversation view: log, status line and composer. `el` goes before the drawer's strip, `composer` after it. */
export class ChatView {
  readonly el: HTMLElement;
  readonly composer: HTMLElement;
  private readonly log: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly dot: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly stateEl: HTMLElement;
  private readonly input: HTMLTextAreaElement;
  private readonly deltas = new Map<string, string>();
  private readonly blocks = new Map<string, HTMLElement>();
  private info: AgentStatus = { title: "omp", ready: false, state: "" };

  constructor(private readonly deps: ViewDeps) {
    this.log = h("div.ch-log", { role: "log", "aria-live": "polite" });
    this.hint = h("div.ch-empty", { text: "Ask omp about this space or the selection." });
    this.log.append(this.hint);
    this.dot = h("span.ch-dot");
    this.titleEl = h("span.ch-title", { text: "omp" });
    this.stateEl = h("span.ch-state", { text: "starting…" });
    this.el = h("div.ch-view", null, this.log, h("div.ch-status", null, this.dot, this.titleEl, this.stateEl));
    this.input = h("textarea", { rows: "2", placeholder: "Ask omp…" }) as HTMLTextAreaElement;
    const send = h("button.ch-send", { text: "Send", type: "button" });
    this.composer = h("div.ch-composer", null, this.input, send);
    send.addEventListener("click", () => this.commit());
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.commit();
      }
    });
    this.log.addEventListener("click", (e) => {
      if (!(e.target instanceof Element)) return;
      const link = e.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      e.preventDefault();
      this.deps.openUrl(link.href);
    });
    this.renderStatus();
  }

  dispose(): void {
    this.el.remove();
    this.composer.remove();
    this.blocks.clear();
    this.deltas.clear();
  }

  setStatus(info: AgentStatus): void {
    this.info = info;
    this.renderStatus();
  }

  setDraft(text: string): void {
    this.input.value = text;
    this.input.focus();
  }

  focus(): void {
    this.input.focus();
  }

  notice(text: string, level: "info" | "warning" | "error" = "info"): void {
    this.append(h(`div.ch-notice${level === "info" ? "" : `.${level}`}`, { text }));
  }

  clear(): void {
    this.log.replaceChildren(this.hint);
    this.hint.hidden = false;
    this.deltas.clear();
    this.blocks.clear();
  }

  /** Replaces the log with a whole conversation (reopening the drawer replays it, pending asks included). */
  history(events: ChatEvent[]): void {
    this.clear();
    for (const ev of events) this.apply(ev);
  }

  apply(ev: ChatEvent): void {
    switch (ev.kind) {
      case "user": {
        this.append(h("div.ch-msg.ch-user", { text: ev.text }));
        break;
      }
      case "delta": {
        const text = (this.deltas.get(ev.id) ?? "") + ev.text;
        this.deltas.set(ev.id, text);
        const block = this.blocks.get(ev.id) ?? this.assistantBlock(ev.id);
        block.innerHTML = renderMarkdown(text);
        this.scroll();
        break;
      }
      case "message": {
        this.deltas.set(ev.id, ev.text);
        const block = this.blocks.get(ev.id) ?? this.assistantBlock(ev.id);
        block.innerHTML = renderMarkdown(ev.text);
        this.scroll();
        break;
      }
      case "tool": {
        const block = this.blocks.get(ev.id) ?? h("div.ch-tool");
        if (!this.blocks.has(ev.id)) {
          block.append(h("b", { text: ev.name }));
          this.append(block);
        }
        block.classList.toggle("end", ev.status === "end");
        block.classList.toggle("error", ev.status === "error");
        let summary = block.querySelector(".ch-tool-sum");
        if (!(summary instanceof HTMLElement)) {
          summary = h("span.ch-tool-sum");
          block.append(summary);
        }
        summary.textContent = ev.summary ? ` · ${ev.summary}` : "";
        this.blocks.set(ev.id, block);
        break;
      }
      case "state": {
        this.info = { ...this.info, state: ev.state };
        this.renderStatus();
        break;
      }
      case "ui_request": {
        this.append(this.askCard(ev.request));
        break;
      }
      case "ui_done": {
        for (const card of this.log.querySelectorAll(".ch-ask")) {
          if (card instanceof HTMLElement && card.dataset.id === ev.id) card.remove();
        }
        this.blocks.delete(`ask:${ev.id}`);
        break;
      }
      case "notice": {
        this.notice(ev.text, ev.level);
        break;
      }
    }
  }

  // ---------------------------------------------------------------- pieces

  private append(el: HTMLElement): void {
    const stick = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 90;
    this.hint.hidden = true;
    this.log.append(el);
    if (stick) this.scroll();
  }

  private scroll(): void {
    this.log.scrollTop = this.log.scrollHeight;
  }

  private assistantBlock(id: string): HTMLElement {
    const block = h("div.ch-msg.ch-assistant");
    this.blocks.set(id, block);
    this.append(block);
    return block;
  }

  private renderStatus(): void {
    const { title, ready, state } = this.info;
    this.titleEl.textContent = title || "omp";
    this.dot.className = `ch-dot${ready ? (state === "working" ? " work" : state === "asking" ? " ask" : " on") : ""}`;
    this.stateEl.textContent = !ready ? "starting…" : state === "working" ? "working…" : state === "asking" ? "needs your answer" : "ready";
  }

  private commit(): void {
    const text = this.input.value.trim();
    if (!text) return;
    this.input.value = "";
    this.deps.onSend(text);
  }

  private lock(card: HTMLElement): void {
    card.classList.add("done");
    for (const control of card.querySelectorAll("button, input, textarea")) {
      if (control instanceof HTMLButtonElement || control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
        control.disabled = true;
      }
    }
    card.append(h("div.ch-said", { text: "Answered." }));
  }

  private askCard(req: UiRequest): HTMLElement {
    const card = h("div.ch-ask");
    card.dataset.id = req.id;
    this.blocks.set(`ask:${req.id}`, card);
    // A bound session's approval is answered in its terminal: the card only says so, and `ui_done` takes it away.
    if (req.readonly) {
      card.classList.add("news");
      card.append(h("div.ch-ask-title", { text: req.title || "Approval needed" }));
      if (req.message) card.append(h("div.ch-ask-text", { text: req.message }));
      return card;
    }
    const answer = (a: UiAnswer): void => {
      this.lock(card);
      this.deps.onAnswer(a);
    };
    const title =
      req.title || (req.method === "confirm" ? "Approve?" : req.method === "ask" ? "omp asks" : "omp needs an answer");
    card.append(h("div.ch-ask-title", { text: title }));
    if (req.message) card.append(h("div.ch-ask-text", { text: req.message }));

    if (req.method === "confirm") {
      card.append(
        h(
          "div.ch-ask-row",
          null,
          h("button.ch-ask-go", { text: "Yes", type: "button", onclick: () => answer({ id: req.id, confirmed: true }) }),
          h("button.ch-ask-cancel", { text: "No", type: "button", onclick: () => answer({ id: req.id, confirmed: false }) }),
        ),
      );
    } else if (req.method === "select") {
      const row = h("div.ch-ask-row");
      for (const option of req.options ?? []) {
        row.append(h("button.ch-opt", { text: option, type: "button", onclick: () => answer({ id: req.id, value: option }) }));
      }
      card.append(row);
    } else if (req.method === "input" || req.method === "editor") {
      let field: HTMLInputElement | HTMLTextAreaElement;
      if (req.method === "editor") {
        const area = h("textarea", { rows: "4" }) as HTMLTextAreaElement;
        area.value = req.prefill ?? "";
        field = area;
      } else {
        field = h("input", { type: "text", placeholder: req.placeholder ?? "" }) as HTMLInputElement;
      }
      card.append(
        field,
        h(
          "div.ch-ask-row",
          null,
          h("button.ch-ask-go", { text: "Send", type: "button", onclick: () => answer({ id: req.id, value: field.value }) }),
        ),
      );
    } else {
      this.askQuestions(card, req, answer);
    }
    card.append(h("div.ch-ask-row", null, h("button.ch-ask-cancel", { text: "Cancel", type: "button", onclick: () => answer({ id: req.id, cancelled: true }) })));
    return card;
  }

  /** `ask`: one block per question, options (multi) and free text, one Send for all answers. */
  private askQuestions(card: HTMLElement, req: UiRequest, answer: (a: UiAnswer) => void): void {
    const questions = req.questions ?? [];
    const picks = new Map<string, Set<string>>();
    const inputs = new Map<string, HTMLInputElement>();
    for (const q of questions) {
      picks.set(q.id, new Set());
      const box = h("div.ch-q");
      if (q.header) box.append(h("div.ch-q-head", { text: q.header }));
      box.append(h("div.ch-q-text", { text: q.question }));
      const row = h("div.ch-ask-row");
      const own: HTMLButtonElement[] = [];
      for (const option of q.options) {
        const btn = h("button.ch-opt", { text: option.label, type: "button" }) as HTMLButtonElement;
        if (option.description) btn.title = option.description;
        btn.addEventListener("click", () => {
          const set = picks.get(q.id)!;
          if (q.multi) {
            if (set.has(option.label)) set.delete(option.label);
            else set.add(option.label);
          } else {
            set.clear();
            set.add(option.label);
            const field = inputs.get(q.id);
            if (field) field.value = "";
          }
          for (const b of own) b.classList.toggle("on", set.has(b.textContent ?? ""));
        });
        own.push(btn);
        row.append(btn);
      }
      box.append(row);
      const field = h("input", { type: "text", placeholder: "Or type an answer" }) as HTMLInputElement;
      field.addEventListener("input", () => {
        if (q.multi) return;
        const set = picks.get(q.id)!;
        if (!field.value) return;
        set.clear();
        for (const b of own) b.classList.remove("on");
      });
      inputs.set(q.id, field);
      box.append(field);
      card.append(box);
    }
    card.append(
      h(
        "div.ch-ask-row",
        null,
        h("button.ch-ask-go", {
          text: "Send",
          type: "button",
          onclick: () =>
            answer({
              id: req.id,
              answers: questions.map((q) => {
                const custom = (inputs.get(q.id)?.value ?? "").trim();
                const selected = [...(picks.get(q.id) ?? [])];
                return { id: q.id, selectedOptions: custom ? [] : selected, customInput: custom || undefined };
              }),
            }),
        }),
      ),
    );
  }
}

// ---------------------------------------------------------------- ChatHost

interface Attachment {
  view: ChatView;
  agent: string;
  path: string;
}

/** ChatHost over the `loren serve` WebSocket: one attached view, pushes from `chat_event` / `agent_state`. */
export class WsChatHost implements ChatHost {
  private readonly paths = new Map<string, string>();
  private readonly infos = new Map<string, AgentInfo | null>();
  private attached: Attachment | null = null;

  constructor(private readonly io: ChatTransport) {}

  async ensureAgent(path: string, opts: { target?: string; fresh?: boolean }): Promise<{ target: string; state: "running" | "started" | "created"; cwd: string }> {
    const reply = await this.io.request({ t: "space_agent", path, target: opts.target, fresh: opts.fresh }, 60_000);
    if (reply.t !== "space_agent") throw new HostError("unexpected reply from loren serve");
    this.paths.set(reply.target, path);
    return { target: reply.target, state: reply.state, cwd: reply.cwd };
  }

  attach(body: HTMLElement, strip: HTMLElement, agent: string, decorate: (text: string) => string): void {
    this.detach();
    const path = this.pathOf(agent);
    const view = new ChatView({
      onSend: (text) => this.send(agent, decorate(text)),
      onAnswer: (answer) => void this.answer(path, answer),
      openUrl: (url) => this.io.openUrl(url),
    });
    body.insertBefore(view.el, strip);
    strip.after(view.composer);
    this.attached = { view, agent, path };
    view.setStatus(this.status(agent));
    void this.reload();
  }

  detach(): void {
    this.attached?.view.dispose();
    this.attached = null;
  }

  status(agent: string): AgentStatus {
    const info = this.infos.get(this.pathOf(agent));
    return { title: info?.title ?? "omp", ready: info?.ready ?? false, state: info?.state ?? "" };
  }

  send(agent: string, text: string): void {
    const path = this.pathOf(agent);
    if (!path) {
      this.io.toast("this agent is not linked to a space", "err");
      return;
    }
    void this.io.request({ t: "chat_send", path, text }, 30_000).catch((e: unknown) => this.io.toast(this.io.errorText(e), "err"));
  }

  setDraft(agent: string, text: string): void {
    if (this.attached?.agent === agent) this.attached.view.setDraft(text);
  }

  menu(agent: string, path: string): ChatMenuItem[] {
    const target = this.pathOf(agent) || path;
    return [
      {
        label: "New conversation",
        icon: "plus",
        disabled: !target,
        act: () => {
          void this.ensureAgent(target, { fresh: true })
            .then(() => this.reload())
            .catch((e: unknown) => this.io.toast(this.io.errorText(e), "err"));
        },
      },
      {
        label: "Reload conversation",
        icon: "refresh",
        disabled: !target,
        act: () => void this.reload(),
      },
    ];
  }

  /** A `chat_event` / `agent_state` push from the server. */
  push(msg: Extract<ServerMessage, { t: "chat_event" | "agent_state" }>): void {
    if (msg.t === "agent_state") {
      this.infos.set(msg.path, msg.agent);
      if (this.attached?.path === msg.path) this.attached.view.setStatus(this.status(this.attached.agent));
      return;
    }
    const info = this.infos.get(msg.path);
    if (info && msg.ev.kind === "state") this.infos.set(msg.path, { ...info, state: msg.ev.state });
    if (this.attached?.path !== msg.path) return;
    this.attached.view.apply(msg.ev);
    if (msg.ev.kind === "ui_request" && msg.ev.request.readonly !== true && info) {
      this.infos.set(msg.path, { ...info, state: "asking" });
    }
  }

  /** The socket came back: fetch the conversation again (subscriptions and pending cards included). */
  reconnected(): void {
    void this.reload();
  }

  offline(): void {
    this.attached?.view.notice("connection to loren serve lost; reconnecting…", "warning");
  }

  private pathOf(agent: string): string {
    return this.paths.get(agent) ?? (agent.startsWith("rpc:") ? agent.slice(4) : "");
  }

  private async reload(): Promise<void> {
    const at = this.attached;
    if (!at || !at.path) return;
    try {
      const reply = await this.io.request({ t: "chat_history", path: at.path }, 30_000);
      if (reply.t !== "chat_history" || this.attached !== at) return;
      at.view.history(reply.events);
      this.infos.set(at.path, reply.agent);
      at.view.setStatus(this.status(at.agent));
    } catch (e) {
      this.io.toast(this.io.errorText(e), "err");
    }
  }

  private async answer(path: string, answer: UiAnswer): Promise<void> {
    if (!path) {
      this.io.toast("this agent is not linked to a space", "err");
      return;
    }
    try {
      await this.io.request({ t: "chat_ui_answer", path, answer }, 30_000);
    } catch (e) {
      this.io.toast(this.io.errorText(e), "err");
    }
  }
}
