// The canvas-first controls for a space: a small floating Space-actions button in the corner and a compact row of
// contextual buttons that follows the current selection. The controls only draw over the stage; they never touch
// the camera. The parent owns the actions and supplies page-coordinate anchors.
import { h, icon } from "./dom";
import type { PageRect } from "./spaceview";
import { pushLayer, removeLayer, type Layer } from "./ui";

export interface SpaceAction {
  label: string;
  run: () => void;
  icon?: string;
  /** Stable name for the button (`data-act`), for hosts and browser proofs; the label is for people. */
  act?: string;
}

export interface CanvasOnlyOptions {
  globalActions: () => SpaceAction[];
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Point {
  x: number;
  y: number;
}

const MARGIN = 8;
const GAP = 8;
const PRIMARY = 3; // contextual buttons before the remaining actions go into the small overflow menu

function actionKey(actions: readonly SpaceAction[]): string {
  return actions.map((a) => `${a.act ?? ""}\u0000${a.icon ?? ""}\u0000${a.label}`).join("\u0001");
}

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Picks a spot for a floating row: beside the anchor when one side has room, otherwise above/below it, and never
 * past the stage edges. Candidates that cover the selected card or an existing overlay lose to clear ones.
 */
function placeBeside(anchor: Box | null, size: { w: number; h: number }, stageW: number, stageH: number, obstacles: readonly Box[]): Point {
  const maxX = Math.max(MARGIN, stageW - size.w - MARGIN);
  const maxY = Math.max(MARGIN, stageH - size.h - MARGIN);
  const clamp = (x: number, y: number): Point => ({
    x: Math.min(Math.max(x, MARGIN), maxX),
    y: Math.min(Math.max(y, MARGIN), maxY),
  });
  const raw: Point[] = anchor
    ? [
        { x: anchor.x + anchor.w + GAP, y: anchor.y + (anchor.h - size.h) / 2 }, // beside: right
        { x: anchor.x - size.w - GAP, y: anchor.y + (anchor.h - size.h) / 2 }, // beside: left
        { x: anchor.x + (anchor.w - size.w) / 2, y: anchor.y + anchor.h + GAP }, // below
        { x: anchor.x + (anchor.w - size.w) / 2, y: anchor.y - size.h - GAP }, // above
      ]
    : [
        { x: (stageW - size.w) / 2, y: MARGIN },
        { x: MARGIN, y: MARGIN },
        { x: maxX, y: MARGIN },
        { x: (stageW - size.w) / 2, y: maxY },
      ];
  let best = clamp(raw[0].x, raw[0].y);
  let bestScore = Infinity;
  for (const r of raw) {
    const p = clamp(r.x, r.y);
    const box = { x: p.x, y: p.y, ...size };
    let score = 0;
    if (anchor) score += overlap(box, anchor) * 4;
    for (const o of obstacles) score += overlap(box, o) * 1.5;
    score += Math.hypot(p.x - r.x, p.y - r.y) * 0.01;
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

export class CanvasOnlyControls {
  /** The tiny global button; also a stable anchor for a host's existing Add/Space menu while the header is hidden. */
  readonly menuButton: HTMLButtonElement;
  private readonly root: HTMLElement;
  private readonly globalsEl: HTMLElement;
  private readonly contextEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly moreButton: HTMLButtonElement;
  private active = false;
  private destroyed = false;
  private title = "";
  private actions: readonly SpaceAction[] = [];
  private actionsKey = "";
  private renderedKey = "";
  private anchor: PageRect | (() => PageRect | null) | null = null;
  private palette: HTMLElement | null = null;
  private paletteScrim: HTMLElement | null = null;
  private paletteLayer: Layer | null = null;
  private paletteSource: "global" | "context" | null = null;
  private paletteAnchor: HTMLElement | null = null;
  private placeFrame = 0;
  private readonly observer: ResizeObserver | null;

  constructor(
    private readonly stage: HTMLElement,
    private readonly options: CanvasOnlyOptions,
  ) {
    this.menuButton = this.roundButton("menu", "Space actions");
    this.menuButton.setAttribute("aria-haspopup", "menu");
    this.menuButton.setAttribute("aria-expanded", "false");
    this.menuButton.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.paletteSource === "global") this.closePalette();
      else this.openPalette(this.menuButton, this.options.globalActions(), "Space actions", "global");
    });
    this.globalsEl = h("div.co-globals", { role: "group", "aria-label": "Canvas controls" }, this.menuButton);

    this.titleEl = h("span.co-context-title", { hidden: true });
    this.moreButton = h("button.co-action.co-more", { type: "button", "aria-label": "More actions", "aria-haspopup": "menu", "aria-expanded": "false", title: "More actions", html: icon("more") }) as HTMLButtonElement;
    this.moreButton.hidden = true;
    this.moreButton.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.paletteSource === "context") this.closePalette();
      else {
        const rest = this.actions.slice(PRIMARY);
        if (rest.length) this.openPalette(this.moreButton, rest, this.title ? `${this.title} actions` : "More actions", "context");
      }
    });
    this.contextEl = h("div.co-context", { role: "group", "aria-label": "Selection actions", hidden: true }, this.titleEl, this.moreButton);
    this.root = h("div.co-root", { hidden: true }, this.globalsEl, this.contextEl);
    this.stage.append(this.root);

    window.addEventListener("resize", this.onResize);
    this.observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (!this.destroyed && this.active) this.queuePlace();
          });
    this.observer?.observe(this.stage);
    this.observer?.observe(this.contextEl);
  }

  /** Enters or leaves canvas-only mode; palettes close, the stored context comes back when re-entered. */
  setActive(active: boolean) {
    if (this.destroyed) return;
    this.active = active;
    this.root.hidden = !active;
    if (!active) {
      this.closePalette();
      this.contextEl.hidden = true;
      return;
    }
    this.contextEl.hidden = !this.actions.length;
    if (this.actions.length) this.queuePlace();
  }

  /**
   * Shows the compact row for a selection or card. `anchor` is in page CSS coordinates (renderer nodeRect/linkMid),
   * or a function read again whenever the row is placed, so it follows a pan or a resize.
   */
  setContext(title: string, actions: readonly SpaceAction[], anchor: PageRect | (() => PageRect | null) | null) {
    if (this.destroyed) return;
    const next = [...actions];
    const key = actionKey(next);
    const changed = key !== this.actionsKey || title !== this.title;
    this.title = title;
    this.actions = next;
    this.actionsKey = key;
    this.anchor = typeof anchor === "function" ? anchor : anchor ? { ...anchor } : null;
    if (changed && this.paletteSource === "context") this.closePalette();
    this.renderContext();
    if (this.active && this.actions.length) this.queuePlace();
  }

  /** Hides the row without touching the mode or the camera. */
  clearContext() {
    if (this.destroyed) return;
    this.title = "";
    this.actions = [];
    this.actionsKey = "";
    this.anchor = null;
    if (this.paletteSource === "context") this.closePalette();
    this.renderContext();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.active = false;
    this.closePalette();
    if (this.placeFrame) cancelAnimationFrame(this.placeFrame);
    this.placeFrame = 0;
    window.removeEventListener("resize", this.onResize);
    this.observer?.disconnect();
    this.root.remove();
  }

  private roundButton(iconName: string, label: string): HTMLButtonElement {
    return h("button.co-round", { type: "button", "aria-label": label, title: label, html: icon(iconName) }) as HTMLButtonElement;
  }

  private actionButton(action: SpaceAction, index: number, primary: boolean): HTMLButtonElement {
    const b = h(
      `button.co-action${primary ? ".co-primary" : ""}`,
      { type: "button", "aria-label": action.label, title: action.label, "data-act": action.act },
      action.icon ? h("span.co-ico", { html: icon(action.icon) }) : null,
      h("span.co-label", { text: action.label }),
    ) as HTMLButtonElement;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions[index]?.run();
    });
    return b;
  }

  private renderContext() {
    const label = this.title ? `${this.title} actions` : "Selection actions";
    this.contextEl.setAttribute("aria-label", label);
    this.titleEl.textContent = this.title;
    this.titleEl.title = this.title;
    this.titleEl.hidden = !this.title;
    const primary = this.actions.slice(0, PRIMARY);
    const key = actionKey(primary);
    if (key !== this.renderedKey) {
      this.contextEl.replaceChildren(this.titleEl, ...primary.map((a, i) => this.actionButton(a, i, i === 0)), this.moreButton);
      this.renderedKey = key;
    }
    const rest = this.actions.length - primary.length;
    this.moreButton.hidden = rest <= 0;
    this.moreButton.setAttribute("aria-label", "More actions");
    this.moreButton.title = this.title ? `More actions for ${this.title}` : "More actions";
    this.contextEl.hidden = !this.active || !this.actions.length;
  }

  private queuePlace() {
    if (this.destroyed || !this.active) return;
    this.place();
    if (this.placeFrame) cancelAnimationFrame(this.placeFrame);
    this.placeFrame = requestAnimationFrame(() => {
      this.placeFrame = 0;
      this.place();
    });
  }

  private place() {
    if (this.destroyed || !this.active || this.contextEl.hidden) return;
    const sr = this.stage.getBoundingClientRect();
    const w = this.contextEl.offsetWidth;
    const hgt = this.contextEl.offsetHeight;
    if (!sr.width || !sr.height || !w || !hgt) return;
    const raw = this.anchor;
    const a = typeof raw === "function" ? raw() : raw;
    const anchor = a ? { x: a.x - sr.left, y: a.y - sr.top, w: a.w, h: a.h } : null;
    const p = placeBeside(anchor, { w, h: hgt }, sr.width, sr.height, this.obstacles(sr));
    this.contextEl.style.left = `${Math.round(p.x)}px`;
    this.contextEl.style.top = `${Math.round(p.y)}px`;
  }

  /** Follows the camera or a resized card: one placement per frame, not per pointer event. */
  refresh() {
    if (this.destroyed || !this.actions.length || this.placeFrame) return;
    this.placeFrame = requestAnimationFrame(() => {
      this.placeFrame = 0;
      this.place();
    });
  }

  /** Visible overlays the row should not cover: safety/link banner, an inline answer, the ink strip and the corner buttons. */
  private obstacles(sr: DOMRect): Box[] {
    const boxes: Box[] = [];
    for (const el of this.stage.querySelectorAll<HTMLElement>(".sp-banner, .sp-edit, .sp-composer, .sp-reply, .sp-inkbar, .sp-note")) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) boxes.push({ x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height });
    }
    const g = this.globalsEl.getBoundingClientRect();
    if (g.width > 0 && g.height > 0) boxes.push({ x: g.left - sr.left, y: g.top - sr.top, w: g.width, h: g.height });
    return boxes;
  }

  private readonly onResize = () => {
    if (this.destroyed) return;
    this.closePalette();
    this.queuePlace();
  };

  private readonly onPaletteKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.palette) return;
    e.preventDefault();
    e.stopPropagation();
    this.closePalette(true);
  };

  /**
   * A compact floating action palette. It uses the shared `.menu` look, layer stack (hardware back) and scrim, but
   * closes on Escape too and keeps itself inside the viewport.
   */
  private openPalette(anchor: HTMLElement, actions: readonly SpaceAction[], title: string, source: "global" | "context") {
    if (this.destroyed || !this.active) return;
    this.closePalette();
    const menu = h("div.menu.co-palette", { role: "menu", "aria-label": title });
    if (!actions.length) menu.append(h("div.co-palette-empty", { text: "No actions available" }));
    for (const action of actions) {
      const item = h(
        "button.menu-item",
        { type: "button", role: "menuitem", "aria-label": action.label, title: action.label, "data-act": action.act },
        h("span.icw", action.icon ? { html: icon(action.icon) } : null),
        h("span.mi-label", { text: action.label }),
      ) as HTMLButtonElement;
      item.addEventListener("click", () => {
        this.closePalette();
        action.run();
      });
      menu.append(item);
    }
    const scrim = h("div.menu-scrim");
    scrim.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.closePalette();
    });
    document.body.append(scrim, menu);
    this.palette = menu;
    this.paletteScrim = scrim;
    this.paletteSource = source;
    this.paletteAnchor = anchor;
    const layer: Layer = { close: () => this.closePalette() };
    this.paletteLayer = layer;
    document.addEventListener("keydown", this.onPaletteKey, true);
    pushLayer(layer);
    if (source === "global") this.menuButton.setAttribute("aria-expanded", "true");
    else this.moreButton.setAttribute("aria-expanded", "true");
    this.positionPalette(anchor, menu);
    requestAnimationFrame(() => {
      if (this.palette !== menu) return;
      menu.classList.add("open");
      menu.querySelector<HTMLElement>(".menu-item")?.focus({ preventScroll: true });
    });
  }

  private positionPalette(anchor: HTMLElement, menu: HTMLElement) {
    menu.style.visibility = "hidden";
    const w = menu.offsetWidth;
    const hgt = menu.offsetHeight;
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.min(Math.max(MARGIN, r.right - w), Math.max(MARGIN, vw - w - MARGIN));
    const below = r.bottom + 6;
    const top = below + hgt <= vh - MARGIN ? below : Math.max(MARGIN, r.top - 6 - hgt);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.right = "auto";
    menu.style.visibility = "";
  }

  private closePalette(restoreFocus = false) {
    const menu = this.palette;
    const scrim = this.paletteScrim;
    const layer = this.paletteLayer;
    const source = this.paletteSource;
    const anchor = this.paletteAnchor;
    if (!menu || !layer) return;
    this.palette = null;
    this.paletteScrim = null;
    this.paletteLayer = null;
    this.paletteSource = null;
    this.paletteAnchor = null;
    document.removeEventListener("keydown", this.onPaletteKey, true);
    removeLayer(layer);
    if (source === "global") this.menuButton.setAttribute("aria-expanded", "false");
    else if (source === "context") this.moreButton.setAttribute("aria-expanded", "false");
    scrim?.remove();
    menu.classList.remove("open");
    menu.style.pointerEvents = "none";
    menu.remove();
    if (restoreFocus && anchor?.isConnected) anchor.focus({ preventScroll: true });
  }
}
