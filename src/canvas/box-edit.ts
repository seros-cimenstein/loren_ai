// A box's inline editor: the title and body are typed straight over the canvas, where the box is, and Save writes
// only those two things. It never changes the box's kind or its other fields, and it never calls the agent: the
// explicit Ask button (and the contextual Ask) is the only path to a request. The editor follows its box while the
// canvas pans or the box resizes, and stays inside the stage and the visual viewport (the on-screen keyboard).
import { h } from "./dom";
import type { PageRect } from "./spaceview";
import { pushLayer, removeLayer, type Layer } from "./ui";

export interface BoxEditorAction {
  /** Stable name of the action (picture, sketch, link, ask, open, delete). */
  act: string;
  label: string;
}

export interface BoxEditorOptions {
  /** The node this editor edits (`.sp-edit[data-node-id]`). */
  id: string;
  kind: string;
  label: string;
  /** The text of the one body-like field this kind has, or "" when it has none. */
  body: string;
  /** The field the body writes (body, prompt, ask, caption, why, ...); null when the kind has no body text. */
  bodyField: string | null;
  /** Page coordinates of the box, or a function resolving them now (the canvas may pan while the editor is open). */
  anchor: PageRect | (() => PageRect | null) | null;
  actions?: readonly BoxEditorAction[];
  /** Writes the title and body; throwing keeps the editor open and shows the message. */
  onSave: (patch: { label: string; body: string }) => Promise<void> | void;
  onAction?: (act: string) => void;
  /** Runs once after the editor has closed by Cancel, Escape, Save or an action. */
  closed?: () => void;
}

const MARGIN = 8;
const GAP = 10;
const MAX_W = 340;

function message(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  const text = String(e ?? "").trim();
  return text || "Could not save";
}

function canFocus(el: HTMLElement | null): el is HTMLElement {
  return !!el && el.isConnected && el !== document.body && !el.closest("[hidden]");
}

/** One title field and one body field over the canvas, saved on their own. */
export class BoxEditor implements Layer {
  private el: HTMLFormElement | null = null;
  private titleIn: HTMLInputElement | null = null;
  private bodyTa: HTMLTextAreaElement | null = null;
  private statusEl: HTMLElement | null = null;
  private saveBtn: HTMLButtonElement | null = null;
  private opts: BoxEditorOptions | null = null;
  private saving = false;
  /** The user typed something: a remote rebuild must not overwrite it. */
  private dirty = false;
  private token = 0;
  private restoreFocus: HTMLElement | null = null;
  private readonly onViewport = () => this.reposition();

  constructor(private readonly stage: HTMLElement) {}

  get isOpen(): boolean {
    return this.el !== null;
  }

  get nodeId(): string {
    return this.opts?.id ?? "";
  }

  open(options: BoxEditorOptions) {
    if (this.el) this.finish(false, false);
    const active = document.activeElement;
    this.restoreFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    this.opts = options;
    this.saving = false;
    this.dirty = false;
    this.token++;
    const kindEl = h("span.sp-edit-kind", { text: options.kind });
    const close = h("button.ib.sp-edit-x", { type: "button", "aria-label": "Close editor", html: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>', onclick: () => this.close() }) as HTMLButtonElement;
    const titleIn = h("input.field.sp-edit-title", {
      type: "text",
      "aria-label": "Title",
      placeholder: "Title",
      value: options.label,
      enterkeyhint: "done",
      autocapitalize: "sentences",
    }) as HTMLInputElement;
    const bodyTa = options.bodyField
      ? (h("textarea.field.sp-edit-body", {
          "aria-label": "Body",
          rows: 5,
          placeholder: "Write anything…",
        }) as HTMLTextAreaElement)
      : null;
    if (bodyTa) bodyTa.value = options.body;
    const status = h("div.sp-edit-status", { role: "status" });
    const acts = options.actions?.length
      ? h(
          "div.sp-edit-acts",
          null,
          ...options.actions.map((a) =>
            h("button.btn.sm.sp-edit-act", {
              type: "button",
              text: a.label,
              "data-act": a.act,
              onclick: () => {
                const run = this.opts?.onAction;
                this.finish(true, true);
                run?.(a.act);
              },
            }),
          ),
        )
      : null;
    const cancel = h("button.btn.sm.sp-edit-cancel", { type: "button", text: "Cancel", onclick: () => this.close() });
    const save = h("button.btn.sm.primary.sp-edit-save", { type: "submit", text: "Save" }) as HTMLButtonElement;
    const form = h(
      "form.sp-edit",
      { role: "dialog", "aria-modal": "false", "aria-label": "Edit box", "data-node-id": options.id },
      h("div.sp-edit-head", null, kindEl, close),
      titleIn,
      bodyTa,
      status,
      acts,
      h("div.sp-edit-foot", null, cancel, save),
    ) as HTMLFormElement;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.save();
    });
    form.addEventListener("keydown", (e) => {
      if (!this.el) return;
      if (e.key === "Escape" || e.key === "Esc") {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.save();
      }
    });
    const touched = () => (this.dirty = true);
    titleIn.addEventListener("input", touched);
    bodyTa?.addEventListener("input", touched);
    titleIn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void this.save();
      }
    });
    form.style.visibility = "hidden";
    this.el = form;
    this.titleIn = titleIn;
    this.bodyTa = bodyTa;
    this.statusEl = status;
    this.saveBtn = save;
    this.stage.append(form);
    pushLayer(this);
    this.listen(true);
    this.place();
    form.style.visibility = "";
    requestAnimationFrame(() => {
      if (!this.el || this.titleIn !== titleIn) return;
      titleIn.focus({ preventScroll: true });
      titleIn.setSelectionRange(titleIn.value.length, titleIn.value.length);
      this.place();
    });
  }

  /** The open box changed on the PC: follow it while the user has not typed anything. */
  sync(patch: { label: string; body: string }) {
    if (!this.el || this.dirty || this.saving) return;
    const opts = this.opts;
    if (!opts) return;
    opts.label = patch.label;
    opts.body = patch.body;
    if (this.titleIn && this.titleIn.value !== patch.label) this.titleIn.value = patch.label;
    if (this.bodyTa && this.bodyTa.value !== patch.body) this.bodyTa.value = patch.body;
  }

  close() {
    this.finish(true, true);
  }

  /** Tears the editor down for good (the panel is closing); no `closed` callback. */
  destroy() {
    this.finish(false, false);
  }

  /** Puts the editor back under its box after a pan, a resize or the keyboard opening. */
  reposition() {
    if (this.el) this.place();
  }

  private finish(notify: boolean, restore: boolean) {
    const el = this.el;
    if (!el) return;
    const opts = this.opts;
    const previous = this.restoreFocus;
    const hadFocus = el.contains(document.activeElement);
    this.el = null;
    this.opts = null;
    this.titleIn = null;
    this.bodyTa = null;
    this.statusEl = null;
    this.saveBtn = null;
    this.restoreFocus = null;
    this.saving = false;
    this.dirty = false;
    this.token++;
    removeLayer(this);
    this.listen(false);
    el.remove();
    try {
      if (notify) opts?.closed?.();
    } finally {
      if (restore && hadFocus && canFocus(previous)) previous.focus({ preventScroll: true });
    }
  }

  private async save() {
    const opts = this.opts;
    const titleIn = this.titleIn;
    const el = this.el;
    if (!opts || !titleIn || !el || this.saving) return;
    const label = titleIn.value.replace(/\s+/g, " ").trim();
    if (!label) {
      this.setStatus("A box needs a title", true);
      titleIn.focus({ preventScroll: true });
      return;
    }
    const body = this.bodyTa ? this.bodyTa.value : opts.body;
    const token = this.token;
    this.saving = true;
    el.setAttribute("aria-busy", "true");
    if (this.saveBtn) {
      this.saveBtn.disabled = true;
      this.saveBtn.textContent = "Saving…";
    }
    this.setStatus("Saving…", false);
    try {
      await opts.onSave({ label, body });
      if (token === this.token) this.finish(true, true);
    } catch (e) {
      if (token !== this.token) return;
      this.saving = false;
      el.removeAttribute("aria-busy");
      if (this.saveBtn) {
        this.saveBtn.disabled = false;
        this.saveBtn.textContent = "Save";
      }
      this.setStatus(message(e), true);
      this.titleIn?.focus({ preventScroll: true });
    }
  }

  private setStatus(text: string, bad: boolean) {
    const el = this.statusEl;
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("err", bad);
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

  /** Below the box when it fits, else above; always inside the stage and the visual viewport. */
  private place() {
    const el = this.el;
    if (!el) return;
    const srect = this.stage.getBoundingClientRect();
    const originX = srect.left + this.stage.clientLeft;
    const originY = srect.top + this.stage.clientTop;
    const stageW = this.stage.clientWidth || srect.width;
    const stageH = this.stage.clientHeight || srect.height;
    if (!stageW || !stageH) return;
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
