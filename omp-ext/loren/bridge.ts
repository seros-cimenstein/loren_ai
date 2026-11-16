/**
 * The WebSocket that binds this omp session as the agent of its space on `loren serve` (src/protocol.ts
 * "omp extension ↔ server"): `agent_hello` on every (re)connection, the session's conversation as `agent_event`,
 * the browser's chat messages back as user prompts, `agent_bye` when the session ends. The server may restart
 * under a long session, so the bridge reconnects with backoff for as long as the session lives.
 */
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import type { ChatEvent, ExtensionMessage, ServerInfo, ServerToExtension } from "../../src/protocol";
import { ensureServer } from "./server";

const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 10_000;

export class Bridge {
  #info: ServerInfo;
  readonly #path: string;
  readonly #hello: { sessionId: string; cwd: string; title: string };
  readonly #pi: ExtensionAPI;
  readonly #onError: (message: string) => void;
  #ws: WebSocket | undefined;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #attempt = 0;
  #closed = false;
  #errorShown = false;

  constructor(
    info: ServerInfo,
    path: string,
    hello: { sessionId: string; cwd: string; title: string },
    pi: ExtensionAPI,
    onError: (message: string) => void,
  ) {
    this.#info = info;
    this.#path = path;
    this.#hello = hello;
    this.#pi = pi;
    this.#onError = onError;
  }

  /** Starts connecting; the first `agent_hello` goes out as soon as the socket opens. */
  start(): void {
    this.#connect();
  }

  /** Forwards one step of the conversation; steps during a reconnect gap are dropped (the server has the rest). */
  event(ev: ChatEvent): void {
    this.#post({ t: "agent_event", path: this.#path, ev });
  }

  /** Unbinds (session shutdown or switch): the server may hand the space to an omp of its own. */
  bye(): void {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#retry !== undefined) {
      clearTimeout(this.#retry);
      this.#retry = undefined;
    }
    this.#post({ t: "agent_bye", path: this.#path });
    const ws = this.#ws;
    this.#ws = undefined;
    try {
      ws?.close(1000, "bye");
    } catch {
      /* already gone */
    }
  }

  #post(msg: ExtensionMessage): void {
    const ws = this.#ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* the close handler reconnects */
    }
  }

  #connect(): void {
    if (this.#closed) return;
    const url = `ws://127.0.0.1:${this.#info.port}/ws?t=${encodeURIComponent(this.#info.token)}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.#scheduleRetry();
      return;
    }
    this.#ws = ws;
    ws.addEventListener("open", () => {
      if (this.#closed) {
        try {
          ws.close();
        } catch {
          /* already gone */
        }
        return;
      }
      this.#attempt = 0;
      this.#post({ t: "agent_hello", path: this.#path, ...this.#hello });
    });
    ws.addEventListener("message", (event) => {
      try {
        this.#receive(event.data);
      } catch {
        /* a malformed frame must not hurt the session */
      }
    });
    const gone = () => {
      if (this.#ws !== ws) return;
      this.#ws = undefined;
      this.#scheduleRetry();
    };
    ws.addEventListener("close", gone);
    // An "error" event is always followed by "close"; reconnecting happens there.
    ws.addEventListener("error", () => {});
  }

  #receive(data: unknown): void {
    if (typeof data !== "string") return;
    const msg = JSON.parse(data) as ServerToExtension;
    if (msg.t === "agent_prompt") {
      this.#pi.sendUserMessage(msg.text);
    } else if (msg.t === "error" && !this.#errorShown) {
      this.#errorShown = true;
      this.#onError(msg.error);
    }
  }

  #scheduleRetry(): void {
    if (this.#closed || this.#retry !== undefined) return;
    const delay = Math.min(RETRY_MIN_MS * 2 ** this.#attempt, RETRY_MAX_MS);
    this.#attempt = Math.min(this.#attempt + 1, 5);
    const retry = setTimeout(() => {
      this.#retry = undefined;
      // A restarted server has a new port and token: look it up again (starting one if none answers).
      ensureServer().then(
        (info) => {
          this.#info = info;
          this.#connect();
        },
        () => this.#scheduleRetry(),
      );
    }, delay);
    retry.unref();
    this.#retry = retry;
  }
}
