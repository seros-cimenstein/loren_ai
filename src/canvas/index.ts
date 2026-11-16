// The shared canvas package (docs/PROJECT.md "Yapı": `src/canvas/`). A host mounts a space with `mountSpace`
// and implements `SpaceHost`/`ChatHost` (host.ts) with its own transport; DevDeck+ uses its daemon messages, the
// browser app `loren serve`'s WebSocket. `canvas.css` ships the styles (colours come from the host page).
import type { SpaceHost } from "./host";
import { SpacePanel } from "./panel";

export * from "./host";
export * from "./dom";
export * from "./ui";
export type { CardPart, Hit } from "./spaceview";

/** What a mounted canvas exposes to the app that mounted it. */
export interface SpaceHandle {
  /** The open space file. */
  readonly path: string;
  /**
   * Opens another `.space` file (or this one with another agent). A file from the host starts a new trail, unless it
   * is one of the trail's files: then the trail goes back to that level (the node press inside the canvas drills in
   * through the breadcrumb, PROJECT.md Akışlar 7).
   */
  open(path: string, agent?: string): void;
  /** The PC wrote `path` (a pushed change): look at it now when it is the open space. */
  remoteChanged(path: string): void;
  /** Works with this omp terminal from now on. */
  useAgent(target: string): void;
  /** Writes the phone's copy of the space to the host's cache now. */
  persistNow(): void;
  close(): void;
}

/**
 * Puts the canvas on `element` (a full-height box: the space panel slides into it) and opens `path`.
 * `agent` is the omp terminal the space should work with; `onClose` runs when the user closes the canvas.
 */
export function mountSpace(element: HTMLElement, host: SpaceHost, path: string, agent?: string, onClose?: () => void): SpaceHandle {
  const panel = new SpacePanel(element, host, onClose);
  panel.start(path, agent);
  return panel;
}
