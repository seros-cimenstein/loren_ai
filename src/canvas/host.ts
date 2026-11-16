// SpaceHost: everything the shared canvas (src/canvas) needs from the app it runs in (docs/PROJECT.md "Yapı").
// DevDeck+ implements it with its daemon messages (`space_get/put/layout/watch/agent/asset`, `read`) and its own
// chat window; the browser app (web/) implements it over the `loren serve` WebSocket (src/protocol.ts).
// Storage semantics are the DevDeck+ daemon's (devdeck.py `do_space_*`): revs are sha1(content)[:12].
import type { Layout, NodeBox, Pos, Stroke } from "../spacedoc";

/** A failed host request; `code` is "stale" (rev moved on), "gone" (file missing), "exists", "busy" (lock) or "". */
export class HostError extends Error {
  constructor(
    message: string,
    readonly code = "",
  ) {
    super(message);
  }
}

/** A space's text and layout with their revs; just `unchanged` when the caller held both. */
export interface SpaceGetReply {
  path: string;
  rev: string;
  lrev: string;
  unchanged?: boolean;
  text?: string;
  layout?: Partial<Layout> | null;
}

/** A merge into `.space.layout`: null values drop an entry; `routing` present (null: default) sets the line style. */
export interface LayoutPatch {
  nodes: Record<string, NodeBox | null>;
  edges: Record<string, Pos[] | null>;
  ink: Record<string, Stroke | null>;
  routing?: Layout["routing"] | null;
}

/** A file read for a card: text (code cards) or base64 picture data (image cards). */
export interface ReadReply {
  path: string;
  size: number;
  mime?: string;
  kind: "text" | "image" | "binary";
  text?: string;
  data?: string;
  truncated?: boolean;
}

/** The omp working on a space: running (already there), started (omp started again), created (new). */
export interface AgentReply {
  target: string;
  state: "running" | "started" | "created";
  cwd: string;
}

/** What the drawer shows about the space's agent. */
export interface AgentStatus {
  /** Header title, e.g. "omp · loren_ai". */
  title: string;
  /** omp runs and takes messages. */
  ready: boolean;
  /** "working", "asking" (waits for an answer, e.g. an approval card) or "" (idle). */
  state: "" | "working" | "asking";
}

export interface ChatMenuItem {
  label: string;
  icon?: string;
  disabled?: boolean;
  act: () => void;
}

/** The chat drawer's conversation: the host draws it; the canvas owns the drawer, its strip and the wrapping. */
export interface ChatHost {
  /** Finds or starts the omp for `path` (one per space file, sub-spaces included); `target` picks one, `fresh` starts a new conversation. */
  ensureAgent(path: string, opts: { target?: string; fresh?: boolean }): Promise<AgentReply>;
  /**
   * Shows `agent`'s conversation in the drawer: the host puts its view before `strip` (the canvas's "About" chips and
   * one-tap requests) and its composer after it, both inside `body`. Messages typed in the composer go through
   * `decorate` (the canvas adds the space, its breadcrumb and the selection) before they are sent.
   */
  attach(body: HTMLElement, strip: HTMLElement, agent: string, decorate: (text: string) => string): void;
  /** Takes the view back out of the drawer. */
  detach(): void;
  status(agent: string): AgentStatus;
  /** Sends a whole message (already decorated) to the agent; a host queues it while the agent is starting. */
  send(agent: string, text: string): void;
  /** Puts `text` into the composer for the user to finish. */
  setDraft(agent: string, text: string): void;
  /** Extra rows for the drawer's menu (other agents, new conversation, ...). */
  menu(agent: string, path: string): ChatMenuItem[];
}

export interface SpaceHost {
  get(path: string, have?: { rev: string; lrev: string }): Promise<SpaceGetReply>;
  /** Replaces the text when the file still has rev `base`; `base: null` creates a new space (HostError "exists"). */
  put(path: string, base: string | null, text: string): Promise<{ rev: string }>;
  layout(path: string, patch: LayoutPatch): Promise<{ lrev: string }>;
  /** Stores a picture in `<stem>.assets/`; `src` is relative to the space file. */
  asset(path: string, name: string, data: string): Promise<{ src: string }>;
  /** Deletes a space and its layout when it still has rev `base`. */
  remove(path: string, base: string): Promise<void>;
  read(path: string): Promise<ReadReply>;
  /** Whether a file exists (a sub-space link's target). */
  exists(path: string): Promise<boolean>;
  /** Live changes of the open space: `onChange(path)` when the PC wrote it; null stops watching. */
  watch(path: string | null, onChange: (path: string) => void): void;
  /** Requests can go out now (the phone may be offline). */
  online(): boolean;
  /** Error text for a failed request. */
  errorText(e: unknown): string;
  /** The space's last copy kept on this device (null deletes it). */
  cacheGet<T>(key: string): Promise<T | undefined>;
  cachePut(key: string, value: unknown): Promise<void>;
  /** Small synchronous preferences (view per space, drawer state). */
  prefGet<T>(key: string, def: T): T;
  prefSet(key: string, value: unknown): void;
  /** The user's home folder, for `~` paths. */
  homeDir(): string;
  openUrl(url: string): void;
  /** Opens a file of a code card (a viewer); a `.space` file opens as a space. */
  openFile(path: string): void;
  copyText(text: string): void;
  /** Called when the page is hidden (save now); the reply takes the hook out again (the panel does it when it closes). */
  onHide(fn: () => void): () => void;
  chat: ChatHost;
}
