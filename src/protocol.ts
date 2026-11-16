// The `loren serve` WebSocket protocol (docs/PROJECT.md "Akışlar", "Kurulum"). One JSON object per message.
// Endpoint: ws://127.0.0.1:<port>/ws?t=<token> (the browser may instead carry the `loren_t` cookie the page load set).
// Requests carry `req`; the reply echoes it with the same `t`, or is `{t: "error", req, error, code}`.
// Storage requests mirror the DevDeck+ daemon's (`devdeck.py do_space_*`) so the canvas behaves the same on both.
import type { AgentReply, LayoutPatch, ReadReply, SpaceGetReply } from "./canvas/host";

export const DEFAULT_PORT = 7357;

// ---------------------------------------------------------------- browser → server

export type ClientRequest =
  | { t: "space_get"; req: string; path: string; have?: string; lhave?: string }
  | { t: "space_put"; req: string; path: string; base: string | null; text: string }
  | ({ t: "space_layout"; req: string; path: string } & LayoutPatch)
  | { t: "space_asset"; req: string; path: string; name: string; data: string }
  | { t: "space_delete"; req: string; path: string; base: string }
  | { t: "read"; req: string; path: string }
  | { t: "space_exists"; req: string; path: string }
  /** Subscribes this connection to `space_changed` for one path (null: none). No reply. */
  | { t: "space_watch"; path: string | null }
  /** The omp of a space: a bound `/space` session, else the server's own `omp --mode rpc-ui` (started on first chat). */
  | { t: "space_agent"; req: string; path: string; target?: string; fresh?: boolean }
  /** A chat message for the space's agent (already decorated by the canvas). */
  | { t: "chat_send"; req: string; path: string; text: string }
  /** The chat so far (also subscribes this connection to `chat_event` for the path). */
  | { t: "chat_history"; req: string; path: string }
  /** An answer to an approval/question card (`ui_request`). */
  | { t: "chat_ui_answer"; req: string; path: string; answer: UiAnswer };

export type UiAnswer =
  | { id: string; value: string }
  | { id: string; confirmed: boolean }
  | { id: string; cancelled: true }
  | { id: string; answers: { id: string; selectedOptions: string[]; customInput?: string }[] };

// ---------------------------------------------------------------- server → browser

export type ServerMessage =
  | ({ t: "space_get"; req: string } & SpaceGetReply)
  | { t: "space_put"; req: string; path: string; rev: string }
  | { t: "space_layout"; req: string; path: string; lrev: string }
  | { t: "space_asset"; req: string; path: string; src: string }
  | { t: "space_delete"; req: string; path: string }
  | ({ t: "read"; req: string } & ReadReply)
  | { t: "space_exists"; req: string; path: string; exists: boolean }
  | ({ t: "space_agent"; req: string; path: string } & AgentReply)
  | { t: "chat_send"; req: string; path: string }
  | { t: "chat_history"; req: string; path: string; events: ChatEvent[]; agent: AgentInfo | null }
  | { t: "chat_ui_answer"; req: string; path: string }
  | { t: "error"; req?: string; error: string; code: string }
  /** Push: the space or its layout changed on disk. */
  | { t: "space_changed"; path: string }
  /** Push: something happened in the space's conversation. */
  | { t: "chat_event"; path: string; ev: ChatEvent }
  /** Push: the agent of a space changed state (bound, started, working, idle, gone). */
  | { t: "agent_state"; path: string; agent: AgentInfo | null };

/** The agent of a space as the browser shows it. `target`: "ext:<sessionId>" (a bound `/space` session) or "rpc:<path>". */
export interface AgentInfo {
  target: string;
  title: string;
  ready: boolean;
  state: "" | "working" | "asking";
}

/** One step of a conversation, the same shape from an rpc-ui process and from a bound `/space` session. */
export type ChatEvent =
  | { kind: "user"; text: string }
  /** Streamed assistant text; `id` groups the deltas of one message. */
  | { kind: "delta"; id: string; text: string }
  /** The whole assistant message once it ended (replaces the deltas of `id`). */
  | { kind: "message"; id: string; text: string }
  | { kind: "tool"; id: string; name: string; status: "start" | "end" | "error"; summary?: string }
  | { kind: "state"; state: "" | "working" }
  /** omp asks (an approval or a question): the browser shows an approval card and answers with `chat_ui_answer`. */
  | { kind: "ui_request"; request: UiRequest }
  /** The request was answered or withdrawn (omp's `cancel`); the card goes. */
  | { kind: "ui_done"; id: string }
  | { kind: "notice"; text: string; level: "info" | "warning" | "error" };

/** omp's `extension_ui_request` (omp://rpc.md "Extension UI Sub-Protocol"), dialog methods only. */
export interface UiRequest {
  id: string;
  method: "select" | "confirm" | "input" | "editor" | "ask";
  title?: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  questions?: { id: string; question: string; header?: string; options: { label: string; description?: string }[]; multi?: boolean; recommended?: number }[];
  /**
   * A card the browser shows but cannot answer: the question is waiting in the bound session's terminal, and its
   * `ui_done` takes the card away. No `chat_ui_answer` is accepted for it (omp's extension API cannot answer a tool
   * approval from outside).
   */
  readonly?: boolean;
}

// ---------------------------------------------------------------- omp extension (`/space`) ↔ server

/** The extension binds its session as the agent of `path` (the session's space), and re-binds after a reconnect. */
export type ExtensionMessage =
  | { t: "agent_hello"; path: string; sessionId: string; cwd: string; title: string }
  /** The session's conversation, forwarded as it happens (including turns typed in the terminal). */
  | { t: "agent_event"; path: string; ev: ChatEvent }
  | { t: "agent_bye"; path: string };

/** The server asks the bound session to take a message from the browser. */
export type ServerToExtension = { t: "agent_prompt"; path: string; text: string } | { t: "error"; error: string; code: string };

/** `$XDG_STATE_HOME/loren/server.json`: how to reach the running `loren serve`. */
export interface ServerInfo {
  pid: number;
  port: number;
  token: string;
}
