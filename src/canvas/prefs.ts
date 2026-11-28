// Small preferences the canvas keeps on the device (through the host): the view of each space, whether the chat
// drawer was open and how tall it was. (The canvas itself is always canvas-first; no mode preference.)
export interface ViewT {
  x: number;
  y: number;
  k: number;
}

export interface Prefs {
  views?: Record<string, ViewT>;
  /** The chat drawer was open when a space was last shown. */
  chatOpen?: boolean;
  /** The open drawer's height as a share of the page body (set by dragging its head). */
  chatH?: number;
}

/** The key the canvas stores its preferences under (DevDeck+ kept them as `dd.sp`). */
export const PREFS_KEY = "space.prefs";
