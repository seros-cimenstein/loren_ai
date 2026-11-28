// A small text editor drawn over the canvas itself, anchored to a card or to the visible viewport. It is the
// canvas's only request and answer input: no chat drawer, no bottom task bar. The editor is a normal layer, so the
// phone's Back closes it before it reaches the mode.
import { h } from "./dom";
import type { PageRect } from "./spaceview";
import { pushLayer, removeLayer, toast, type Layer } from "./ui";

export interface CanvasComposerAction {
  readonly label: string;
  run: () => void;
}

export interface CanvasComposerOptions {
  /** The editor's heading, e.g. "Your answer". */
  title: string;
  /** The question or card text shown above the textarea. */
  prompt?: string;
  /** Text to start with (a draft the learner finishes). */
  value?: string;
  /** The textarea's placeholder; the request editor says what kind of answer is expected. */
  placeholder?: string;
  /** Sends the trimmed text. A rejection keeps the editor and its text open and shows a toast. */
  submit: (text: string) => void | Promise<void>;
  /**
   * Where to put the editor (a card's page rect); it stays clamped to the visible viewport. A function is read
   * again on every reposition, so the editor follows its card while the canvas pans or the card resizes.
   */
  anchor?: PageRect | (() => PageRect | null) | null;
  /** Compact secondary buttons (e.g. "Sketch"); the editor closes before one runs. */
  actions?: readonly CanvasComposerAction[];
  /** Runs once after the editor has closed by Cancel, Escape, a submit or an action. */
  closed?: () => void;
}

const MARGIN = 8;
const GAP = 10;
const MAX_W = 360;
let nextId = 0;


function errorText(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  const text = String(e ?? "").trim();
  return text || "Could not send";
}

function canFocus(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected || el === document.body) return false;
  if (el.closest("[hidden]")) return false;
  if (
    (el instanceof HTMLButtonElement || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) &&
    el.disabled
  )
    return false;
  return true;
}

/** The small canvas-only composer: one textarea, Send/Cancel and optional secondary actions. */
export class CanvasComposer implements Layer {
  private el: HTMLFormElement | null = null;
  private ta: HTMLTextAreaElement | null = null;
  private send: HTMLButtonElement | null = null;
  private opts: CanvasComposerOptions | null = null;
  private sending = false;
  /** Changes on every open/close, so a late submit result never closes a newer editor. */
  private token = 0;
  private restoreFocus: HTMLElement | null = null;
  private readonly onViewport = () => this.place();

  constructor(private readonly stage: HTMLElement) {}

  get isOpen(): boolean {
    return this.el !== null;
  }

  open(options: CanvasComposerOptions) {
    // A new request replaces an open editor; the old one still reports its dismissal once.
    if (this.el) this.finish(true, false);
    const active = document.activeElement;
    this.restoreFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    this.opts = options;
    this.sending = false;
    this.token++;
    const id = `sp-composer-${++nextId}`;

    const title = h("div.sp-composer-title", { id: `${id}-title`, text: options.title });
    const prompt = options.prompt ? h("div.sp-composer-prompt", { id: `${id}-prompt`, text: options.prompt }) : null;
    const ta = h("textarea.field.sp-composer-ta", {
      id: `${id}-text`,
      rows: 3,
      "aria-label": "Message",
      "aria-describedby": prompt ? `${id}-prompt` : undefined,
      placeholder: options.placeholder ?? "Write a message…",
    }) as HTMLTextAreaElement;
    ta.value = options.value ?? "";
    const send = h("button.btn.sm.primary.sp-composer-send", { type: "submit", text: "Send" }) as HTMLButtonElement;
    const cancel = h("button.btn.sm.sp-composer-cancel", { type: "button", text: "Cancel", onclick: () => this.close() });
    const extra = options.actions?.length
      ? h(
          "div.sp-composer-extra",
          null,
          ...options.actions.map((a) =>
            h("button.btn.sm.sp-composer-act", {
              type: "button",
              text: a.label,
              onclick: () => {
                const run = a.run;
                this.finish(true, true);
                try {
                  run();
                } catch (e) {
                  toast(errorText(e), "err");
                }
              },
            }),
          ),
        )
      : null;
    const acts = h("div.sp-composer-acts", null, extra, cancel, send);
    const hint = h("div.sp-composer-hint", { text: "Ctrl/Cmd+Enter sends · Esc closes" });
    const form = h(
      "form.sp-composer",
      { role: "dialog", "aria-labelledby": `${id}-title`, "aria-modal": "false" },
      title,
      prompt,
      ta,
      hint,
      acts,
    ) as HTMLFormElement;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.submit();
    });
    form.addEventListener("keydown", (e) => {
      if (!this.el) return;
      if (e.key === "Escape" || e.key === "Esc") {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.submit();
      }
    });
    form.style.visibility = "hidden";
    this.el = form;
    this.ta = ta;
    this.send = send;
    this.stage.append(form);
    pushLayer(this);
    this.listen(true);
    this.place();
    form.style.visibility = "";
    requestAnimationFrame(() => {
      if (!this.el || this.ta !== ta) return;
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(ta.value.length, ta.value.length);
      this.place();
    });
  }

  close() {
    this.finish(true, true);
  }

  /** Puts the editor back under its card after a pan, a resize or the keyboard opening. */
  reposition() {
    if (this.el) this.place();
  }

  /** Tears the editor down for good (the panel is closing); no `closed` callback. */
  destroy() {
    this.finish(false, false);
  }

  private finish(notify: boolean, restore: boolean) {
    const el = this.el;
    if (!el) return;
    const opts = this.opts;
    const previous = this.restoreFocus;
    const hadFocus = el.contains(document.activeElement);
    this.el = null;
    this.ta = null;
    this.send = null;
    this.opts = null;
    this.restoreFocus = null;
    this.sending = false;
    this.token++;
    removeLayer(this);
    this.listen(false);
    el.remove();
    // Let the owner rebuild its HUD first; then focus is put back only if that element is still there.
    try {
      if (notify) opts?.closed?.();
    } finally {
      if (restore && hadFocus && canFocus(previous)) previous.focus({ preventScroll: true });
    }
  }

  private async submit() {
    const opts = this.opts;
    const ta = this.ta;
    const el = this.el;
    if (!opts || !ta || !el || this.sending) return;
    const text = ta.value.trim();
    if (!text) {
      toast("Write something first", "err");
      ta.focus({ preventScroll: true });
      return;
    }
    const token = this.token;
    this.sending = true;
    el.setAttribute("aria-busy", "true");
    if (this.send) {
      this.send.disabled = true;
      this.send.textContent = "Sending…";
    }
    try {
      await opts.submit(text);
      if (token === this.token) this.finish(true, true);
    } catch (e) {
      // A failure leaves the editor and everything typed in it alone.
      if (token !== this.token) return;
      this.sending = false;
      if (this.send) {
        this.send.disabled = false;
        this.send.textContent = "Send";
      }
      el.removeAttribute("aria-busy");
      toast(errorText(e), "err");
      this.ta?.focus({ preventScroll: true });
    }
  }

  private listen(on: boolean) {
    const vv = window.visualViewport;
    if (on) {
      window.addEventListener("resize", this.onViewport);
      window.addEventListener("orientationchange", this.onViewport);
      vv?.addEventListener("resize", this.onViewport);
      vv?.addEventListener("scroll", this.onViewport);
    } else {
      window.removeEventListener("resize", this.onViewport);
      window.removeEventListener("orientationchange", this.onViewport);
      vv?.removeEventListener("resize", this.onViewport);
      vv?.removeEventListener("scroll", this.onViewport);
    }
  }

  /** Places the editor below the anchor when it fits, else above; always inside the stage and the visual viewport. */
  private place() {
    const el = this.el;
    if (!el) return;
    const srect = this.stage.getBoundingClientRect();
    const originX = srect.left + this.stage.clientLeft;
    const originY = srect.top + this.stage.clientTop;
    const stageW = this.stage.clientWidth || srect.width;
    const stageH = this.stage.clientHeight || srect.height;
    if (!stageW || !stageH) return;

    // The visual viewport moves up when the on-screen keyboard opens; use it, not the layout viewport.
    const vv = window.visualViewport;
    const viewL = vv ? vv.offsetLeft : 0;
    const viewT = vv ? vv.offsetTop : 0;
    const viewR = vv ? vv.offsetLeft + vv.width : window.innerWidth;
    const viewB = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const safeL = Math.max(originX, viewL) + MARGIN;
    const safeR = Math.min(originX + stageW, viewR) - MARGIN;
    const safeT = Math.max(originY, viewT) + MARGIN;
    const safeB = Math.min(originY + stageH, viewB) - MARGIN;
    if (safeR <= safeL || safeB <= safeT) return;

    const width = Math.min(MAX_W, safeR - safeL);
    el.style.width = `${Math.round(width)}px`;
    el.style.maxHeight = `${Math.round(safeB - safeT)}px`;
    const height = Math.min(el.offsetHeight, safeB - safeT);

    const raw = this.opts?.anchor ?? null;
    const anchor = typeof raw === "function" ? raw() : raw;
    let x: number;
    let y: number;
    if (anchor) {
      x = anchor.x + anchor.w / 2 - width / 2;
      if (anchor.y + anchor.h + GAP + height <= safeB) y = anchor.y + anchor.h + GAP;
      else if (anchor.y - GAP - height >= safeT) y = anchor.y - GAP - height;
      else {
        const below = safeB - (anchor.y + anchor.h) - GAP;
        const above = anchor.y - safeT - GAP;
        y = below >= above ? safeB - height : safeT;
      }
    } else {
      x = safeL + (safeR - safeL - width) / 2;
      y = safeB - height;
    }
    x = Math.min(Math.max(x, safeL), Math.max(safeL, safeR - width));
    y = Math.min(Math.max(y, safeT), Math.max(safeT, safeB - height));
    el.style.left = `${Math.round(x - originX)}px`;
    el.style.top = `${Math.round(y - originY)}px`;
  }
}
