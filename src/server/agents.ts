// The omp behind a space (docs/PROJECT.md "Akışlar 5", "Akışlar 8", "Riskler"): a bound `/space` session is the
// agent of its space; otherwise `loren serve` runs `omp --mode rpc-ui` itself, one process per space file, lazily on
// the first chat. The conversation is kept per path (capped) for `chat_history`, mirrored to
// $XDG_STATE_HOME/loren/chats (src/server/chatlog.ts) so it survives a restart, approval cards are answered with
// `chat_ui_answer` → `extension_ui_response`, the omp session id is recorded in agents.json and an rpc process with
// no chat for 30 minutes is stopped and resumed with `--resume` next time. A bound `/space` session cannot answer
// its tool approvals from here: its card is a notice in the terminal ("Akışlar 5").
import { statSync, readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import type { AgentReply } from "../canvas/host";
import type { AgentInfo, ChatEvent, UiAnswer, UiRequest } from "../protocol";
import { parse, resolve } from "../spacedoc";
import { ChatLog } from "./chatlog";
import type { StateFiles } from "./state";
import { ServerError, assertSpacePath, resolveUnderHome } from "./paths";

/** How many chat events a path keeps in memory and in its chats file; pending approval cards are never trimmed. */
export const CHAT_LOG_CAP = 400;
/** A server-started omp with no chat for this long is stopped (its session resumes on the next message). */
export const IDLE_MS = 30 * 60 * 1000;
const UI_METHODS = ["select", "confirm", "input", "editor", "ask"] as const;

/** A connection the agent manager can push to; the app wraps a Bun WebSocket around this. */
export interface AgentPeer {
  send(message: unknown): void;
}

interface ExtBinding {
  peer: AgentPeer;
  sessionId: string;
  title: string;
  cwd: string;
}

interface Entry {
  path: string;
  log: ChatEvent[];
  /** Whether the saved conversation was read (the first `chat_history`); until then events wait in memory. */
  loaded: boolean;
  pending: Map<string, UiRequest>;
  /** Chat subscribers, with the path they asked with (echoed on pushes). */
  subs: Map<AgentPeer, string>;
  ext: ExtBinding | null;
  rpc: Rpc | null;
  ready: boolean;
  running: boolean;
  title: string;
  cwd: string;
  idle: Timer | null;
}

export interface AgentsOptions {
  home: string;
  state: StateFiles;
  /** The omp binary; default `$LOREN_OMP` then `omp`. */
  omp?: string;
  env?: NodeJS.ProcessEnv;
  idleMs?: number;
  logCap?: number;
}

export class SpaceAgents {
  private readonly paths = new Map<string, Entry>();
  private readonly records: Record<string, { sessionId: string; sessionFile: string }>;
  private readonly chats: ChatLog;
  private readonly omp: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly idleMs: number;
  private readonly logCap: number;

  constructor(private readonly opts: AgentsOptions) {
    this.records = opts.state.readAgents();
    this.omp = opts.omp ?? opts.env?.LOREN_OMP ?? process.env.LOREN_OMP ?? "omp";
    this.env = { ...process.env, ...(opts.env ?? {}) };
    this.idleMs = opts.idleMs ?? IDLE_MS;
    this.logCap = opts.logCap ?? CHAT_LOG_CAP;
    this.chats = new ChatLog(opts.state.dir, this.logCap);
  }

  /** The real path of a space file; refused when outside $HOME or the private plan. */
  resolvePath(raw: string): string {
    const p = resolveUnderHome(raw, this.opts.home);
    assertSpacePath(p);
    return p;
  }

  /** The agent of the space, started or found; `fresh` starts a new conversation (`/space` sessions keep theirs). */
  async ensure(raw: string, opts: { target?: string; fresh?: boolean } = {}): Promise<{ reply: AgentReply; resolved: string }> {
    const path = this.resolvePath(raw);
    const entry = this.entry(path);
    this.refreshMeta(entry);
    if (entry.ext) return { resolved: path, reply: { target: `ext:${entry.ext.sessionId}`, state: "running", cwd: entry.ext.cwd } };
    if (opts.fresh) {
      this.forget(path);
      for (const id of [...entry.pending.keys()]) this.done(entry, id);
      entry.log = []; // the drawer reloads the history: the new conversation starts empty
      entry.loaded = false;
      this.chats.write(path, []); // the old conversation must not come back after a restart
    }
    if (entry.rpc) {
      if (opts.fresh) {
        entry.rpc.write({ type: "new_session" });
        entry.rpc.write({ type: "get_state" }); // records the new session id in agents.json
      }
      return { resolved: path, reply: { target: this.target(entry), state: entry.ready ? "running" : "started", cwd: entry.cwd } };
    }
    const record = opts.fresh ? undefined : this.records[path];
    this.startRpc(entry, record);
    return { resolved: path, reply: { target: this.target(entry), state: record ? "started" : "created", cwd: entry.cwd } };
  }

  /** Sends a whole (already decorated) message to the space's agent, starting it when needed. */
  async chat(raw: string, text: string): Promise<{ resolved: string }> {
    if (typeof text !== "string" || !text.trim()) throw new ServerError("no message", "bad");
    const path = this.resolvePath(raw);
    const entry = this.entry(path);
    this.refreshMeta(entry);
    if (entry.ext) {
      try {
        entry.ext.peer.send({ t: "agent_prompt", path: raw, text });
        // The extension forwards the session's own user turn as `agent_event`, so no user event is added here.
        this.work(entry);
        return { resolved: path };
      } catch {
        this.extGone(entry);
      }
    }
    if (!entry.rpc) this.startRpc(entry, this.records[path]);
    if (!entry.rpc) throw new ServerError("omp did not start", "");
    this.appendUser(entry, text);
    this.work(entry);
    entry.rpc.prompt(text);
    return { resolved: path };
  }

  /** The conversation so far, and subscribes `peer` to its pushes. */
  history(raw: string, peer: AgentPeer): { resolved: string; events: ChatEvent[]; agent: AgentInfo | null } {
    const path = this.resolvePath(raw);
    const entry = this.entry(path);
    this.load(entry);
    entry.subs.set(peer, raw);
    return { resolved: path, events: [...entry.log], agent: this.info(entry) };
  }

  /** Answers an approval card of the server-started rpc; a bound `/space` session's cards are answered in its terminal. */
  answer(raw: string, answer: UiAnswer): { resolved: string } {
    const path = this.resolvePath(raw);
    const entry = this.entry(path);
    if (!entry.pending.has(answer.id)) throw new ServerError("that question is gone", "stale");
    const rpc = entry.rpc;
    if (!rpc) throw new ServerError("that question is gone", "stale");
    const frame: Record<string, unknown> = { type: "extension_ui_response", id: answer.id };
    if ("value" in answer) frame.value = answer.value;
    else if ("confirmed" in answer) frame.confirmed = answer.confirmed;
    else if ("cancelled" in answer) frame.cancelled = true;
    else frame.answers = answer.answers;
    rpc.write(frame);
    this.done(entry, answer.id);
    return { resolved: path };
  }

  agentInfo(path: string): AgentInfo | null {
    const entry = this.paths.get(path);
    return entry ? this.info(entry) : null;
  }

  /** A `/space` session binds itself as the agent of its space (and rebinds after a reconnect). */
  bindExtension(raw: string, peer: AgentPeer, hello: { sessionId: string; cwd: string; title: string }): string {
    const path = this.resolvePath(raw);
    const entry = this.entry(path);
    if (entry.rpc) {
      entry.rpc.kill();
      entry.rpc = null; // its onExit is ignored from here on, so its open cards are closed now
      entry.ready = false;
      for (const id of [...entry.pending.keys()]) this.done(entry, id);
    }
    const cwd = this.safeDir(hello.cwd) ?? entry.cwd;
    entry.cwd = cwd;
    entry.title = hello.title || `omp · ${basename(cwd)}`;
    entry.ext = { peer, sessionId: hello.sessionId, title: entry.title, cwd };
    entry.ready = true;
    entry.running = false;
    this.touch(entry);
    this.broadcastState(entry);
    return path;
  }

  /** Events forwarded by a bound `/space` session (including turns typed in its terminal). */
  extensionEvent(raw: string, peer: AgentPeer, ev: ChatEvent): void {
    let path: string;
    try {
      path = this.resolvePath(raw);
    } catch {
      return;
    }
    const entry = this.paths.get(path);
    if (!entry?.ext || entry.ext.peer !== peer) return;
    if (ev.kind === "state") entry.running = ev.state !== "";
    // A bound session's dialogs are answered in its terminal: a card it forwards is a notice, not a question.
    const asks = ev.kind === "ui_request" && ev.request.readonly !== true;
    if (asks) entry.pending.set(ev.request.id, ev.request);
    if (ev.kind === "ui_done") entry.pending.delete(ev.id);
    this.emit(entry, ev);
    if (ev.kind === "state" || ev.kind === "ui_done" || asks) this.broadcastState(entry);
  }

  extensionBye(raw: string, peer: AgentPeer): void {
    let path: string;
    try {
      path = this.resolvePath(raw);
    } catch {
      return;
    }
    const entry = this.paths.get(path);
    if (!entry?.ext || entry.ext.peer !== peer) return;
    this.extGone(entry);
  }

  /** Drops a closed connection from every subscription and binding. */
  unbindPeer(peer: AgentPeer): void {
    for (const entry of this.paths.values()) {
      entry.subs.delete(peer);
      if (entry.ext?.peer === peer) this.extGone(entry);
    }
  }

  dispose(): void {
    for (const entry of this.paths.values()) {
      clearTimeout(entry.idle ?? undefined);
      entry.idle = null;
      entry.rpc?.kill();
      entry.rpc = null;
    }
    this.paths.clear();
  }

  // ---------------------------------------------------------------- entries

  private entry(path: string): Entry {
    let entry = this.paths.get(path);
    if (!entry) {
      const meta = this.meta(path);
      entry = {
        path,
        log: [],
        loaded: false,
        pending: new Map(),
        subs: new Map(),
        ext: null,
        rpc: null,
        ready: false,
        running: false,
        title: meta.title,
        cwd: meta.cwd,
        idle: null,
      };
      this.paths.set(path, entry);
    }
    return entry;
  }

  /** The space's `root` (when it is a real folder under $HOME) as omp's cwd, else the space file's folder. */
  private meta(path: string): { cwd: string; title: string } {
    let cwd = dirname(path);
    try {
      const { doc } = parse(readFileSync(path, "utf8"));
      const root = resolve(doc).root;
      const dir = root ? this.safeDir(root) : null;
      if (dir) cwd = dir;
    } catch {
      /* missing or unreadable: the file's folder is the conservative cwd */
    }
    return { cwd, title: `omp · ${basename(cwd)}` };
  }

  private refreshMeta(entry: Entry): void {
    if (entry.ext) return;
    const meta = this.meta(entry.path);
    entry.cwd = meta.cwd;
    entry.title = meta.title;
  }

  private safeDir(raw: string): string | null {
    if (!raw) return null;
    try {
      const p = resolveUnderHome(raw, this.opts.home);
      return statSync(p).isDirectory() ? p : null;
    } catch {
      return null;
    }
  }

  private target(entry: Entry): string {
    return entry.ext ? `ext:${entry.ext.sessionId}` : `rpc:${entry.path}`;
  }

  private info(entry: Entry): AgentInfo | null {
    if (!entry.ext && !entry.rpc) return null;
    return {
      target: this.target(entry),
      title: entry.title,
      ready: entry.ext ? true : !!(entry.rpc && entry.ready),
      state: entry.pending.size ? "asking" : entry.running ? "working" : "",
    };
  }

  private extGone(entry: Entry): void {
    entry.ext = null;
    entry.running = false;
    for (const id of [...entry.pending.keys()]) this.done(entry, id);
    this.broadcastState(entry);
  }

  // ---------------------------------------------------------------- conversation

  private work(entry: Entry): void {
    entry.running = true;
    this.touch(entry);
    this.broadcastState(entry);
  }

  private appendUser(entry: Entry, text: string): void {
    this.emit(entry, { kind: "user", text });
  }

  private emit(entry: Entry, ev: ChatEvent): void {
    entry.log.push(ev);
    const trimmed = this.trim(entry);
    if (entry.loaded) {
      if (trimmed) this.chats.write(entry.path, entry.log);
      else this.chats.append(entry.path, ev);
    }
    for (const [peer, requested] of entry.subs) {
      try {
        peer.send({ t: "chat_event", path: requested, ev });
      } catch {
        /* closed socket */
      }
    }
  }

  /** The saved conversation joins what arrived while nobody had asked for it yet (once, on the first history). */
  private load(entry: Entry): void {
    if (entry.loaded) return;
    entry.loaded = true;
    const saved = this.chats.load(entry.path);
    if (!saved.length) return;
    const arrived = entry.log;
    entry.log = [...saved, ...arrived];
    this.trim(entry);
    // The events that arrived before the load were never written; the merged log becomes the file.
    if (arrived.length) this.chats.write(entry.path, entry.log);
  }

  /** Caps the log without dropping approval cards that are still waiting for an answer; true when it removed one. */
  private trim(entry: Entry): boolean {
    let removed = false;
    while (entry.log.length > this.logCap) {
      const i = entry.log.findIndex((ev) => !(ev.kind === "ui_request" && entry.pending.has(ev.request.id)));
      if (i < 0) return removed;
      entry.log.splice(i, 1);
      removed = true;
    }
    return removed;
  }

  private done(entry: Entry, id: string): void {
    if (!entry.pending.delete(id)) return;
    this.emit(entry, { kind: "ui_done", id });
    this.broadcastState(entry);
  }

  private broadcastState(entry: Entry): void {
    const agent = this.info(entry);
    for (const [peer, requested] of entry.subs) {
      try {
        peer.send({ t: "agent_state", path: requested, agent });
      } catch {
        /* closed socket */
      }
    }
  }

  // ---------------------------------------------------------------- rpc

  private startRpc(entry: Entry, record: { sessionId: string; sessionFile: string } | undefined): void {
    const rpc = new Rpc({
      bin: this.omp,
      cwd: entry.cwd,
      env: this.env,
      resume: record?.sessionId ?? null,
      onFrame: (frame) => this.onFrame(entry, rpc, frame),
      onReady: () => {
        entry.ready = true;
        this.touch(entry);
        this.broadcastState(entry);
      },
      onExit: (code, stderr) => this.onExit(entry, rpc, code, stderr),
    });
    entry.rpc = rpc;
    entry.ready = false;
    entry.running = false;
    this.touch(entry);
    rpc.start();
  }

  private onExit(entry: Entry, rpc: Rpc, code: number, stderr: string): void {
    if (entry.rpc !== rpc) return;
    entry.rpc = null;
    entry.ready = false;
    entry.running = false;
    for (const id of [...entry.pending.keys()]) this.done(entry, id);
    if (!rpc.killed) {
      const tail = stderr.trim().split("\n").slice(-3).join("\n");
      this.emit(entry, {
        kind: "notice",
        text: `omp exited (${code})${tail ? `: ${tail}` : ""}`,
        level: "warning",
      });
    }
    this.broadcastState(entry);
  }

  private onFrame(entry: Entry, rpc: Rpc, frame: Record<string, unknown>): void {
    if (entry.rpc !== rpc) return;
    const type = typeof frame.type === "string" ? frame.type : "";
    const messageId = typeof frame.messageId === "string" ? frame.messageId : "";
    switch (type) {
      case "response": {
        if (frame.command === "get_state" && frame.success === true) this.recordState(entry, frame.data);
        else if (frame.success === false && typeof frame.error === "string" && frame.command === "prompt") {
          this.emit(entry, { kind: "notice", text: frame.error, level: "error" });
        }
        break;
      }
      case "agent_start":
        entry.running = true;
        this.emit(entry, { kind: "state", state: "working" });
        this.broadcastState(entry);
        break;
      case "agent_end":
        // `yielded: false` means omp is still on its own work (retry, compaction); older runtimes omit it.
        if (frame.yielded !== false) {
          entry.running = false;
          this.emit(entry, { kind: "state", state: "" });
          this.broadcastState(entry);
        }
        break;
      case "message_update": {
        const ev = frame.assistantMessageEvent;
        if (!isObject(ev) || ev.type !== "text_delta" || typeof ev.delta !== "string" || !messageId) break;
        this.emit(entry, { kind: "delta", id: messageId, text: ev.delta });
        break;
      }
      case "message_end": {
        const msg = frame.message;
        if (!isObject(msg) || msg.role !== "assistant") break;
        const text = assistantText(msg);
        if (text) this.emit(entry, { kind: "message", id: messageId || randomId(), text });
        break;
      }
      case "tool_execution_start": {
        const id = typeof frame.toolCallId === "string" ? frame.toolCallId : randomId();
        const name = typeof frame.toolName === "string" ? frame.toolName : "tool";
        const summary = toolSummary(frame.args, frame.intent);
        rpc.summaries.set(id, summary);
        this.emit(entry, { kind: "tool", id, name, status: "start", summary });
        break;
      }
      case "tool_execution_end": {
        const id = typeof frame.toolCallId === "string" ? frame.toolCallId : "";
        const name = typeof frame.toolName === "string" ? frame.toolName : "tool";
        const status = frame.isError === true ? "error" : "end";
        this.emit(entry, { kind: "tool", id: id || randomId(), name, status, summary: rpc.summaries.get(id) });
        if (id) rpc.summaries.delete(id);
        break;
      }
      case "extension_ui_request":
        this.onUiRequest(entry, frame);
        break;
      case "prompt_result": {
        if (frame.status === "error") {
          const err = isObject(frame.error) ? frame.error.message : frame.error;
          this.emit(entry, { kind: "notice", text: typeof err === "string" ? err : "the prompt failed", level: "error" });
        }
        break;
      }
      case "notice": {
        if (typeof frame.message !== "string") break;
        const level = frame.level === "warning" || frame.level === "error" ? frame.level : "info";
        this.emit(entry, { kind: "notice", text: frame.message, level });
        break;
      }
    }
  }

  private onUiRequest(entry: Entry, frame: Record<string, unknown>): void {
    const method = typeof frame.method === "string" ? frame.method : "";
    if (method === "cancel") {
      if (typeof frame.targetId === "string") this.done(entry, frame.targetId);
      return;
    }
    if (method === "notify") {
      const level = frame.notifyType === "warning" || frame.notifyType === "error" ? frame.notifyType : "info";
      this.emit(entry, { kind: "notice", text: typeof frame.message === "string" ? frame.message : "", level });
      return;
    }
    if (!(UI_METHODS as readonly string[]).includes(method)) return;
    const request = uiRequestOf(frame, method);
    if (!request) return;
    entry.pending.set(request.id, request);
    this.emit(entry, { kind: "ui_request", request });
    this.broadcastState(entry);
  }

  private recordState(entry: Entry, data: unknown): void {
    if (!isObject(data)) return;
    const sessionId = typeof data.sessionId === "string" ? data.sessionId : "";
    const sessionFile = typeof data.sessionFile === "string" ? data.sessionFile : "";
    if (!sessionId && !sessionFile) return;
    this.records[entry.path] = { sessionId, sessionFile };
    try {
      this.opts.state.writeAgents(this.records);
    } catch {
      /* the conversation works without the record; the next start is simply fresh */
    }
  }

  private forget(path: string): void {
    delete this.records[path];
    try {
      this.opts.state.writeAgents(this.records);
    } catch {
      /* as above */
    }
  }

  private touch(entry: Entry): void {
    clearTimeout(entry.idle ?? undefined);
    entry.idle = null;
    if (this.idleMs <= 0) return;
    const timer = setTimeout(() => {
      entry.idle = null;
      if (!entry.rpc) return;
      if (entry.running) {
        this.touch(entry);
        return;
      }
      entry.rpc.kill();
    }, this.idleMs);
    timer.unref?.();
    entry.idle = timer;
  }
}

// ---------------------------------------------------------------- rpc process

interface RpcOptions {
  bin: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  resume: string | null;
  onFrame: (frame: Record<string, unknown>) => void;
  onReady: () => void;
  onExit: (code: number, stderr: string) => void;
}

type RpcProcess = Bun.Subprocess<"pipe", "pipe", "pipe">;

class Rpc {
  readonly summaries = new Map<string, string | undefined>();
  ready = false;
  killed = false;
  private proc: RpcProcess | null = null;
  private buffer = "";
  private decoder = new TextDecoder();
  private queue: string[] = [];
  private stderr = "";

  constructor(private readonly opts: RpcOptions) {}

  start(): void {
    const args = [this.opts.bin, "--mode", "rpc-ui", "--cwd", this.opts.cwd];
    if (this.opts.resume) args.push("--resume", this.opts.resume);
    let proc: RpcProcess;
    try {
      proc = Bun.spawn(args, {
        cwd: this.opts.cwd,
        env: this.opts.env,
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      });
    } catch (e) {
      this.opts.onExit(-1, (e as Error).message);
      return;
    }
    this.proc = proc;
    void this.readStdout();
    void this.readStderr();
    void proc.exited.then((code) => {
      this.proc = null;
      this.ready = false;
      this.opts.onExit(code ?? 0, this.stderr);
    });
  }

  /** Queues a prompt until the process wrote its `ready` frame. */
  prompt(text: string): boolean {
    if (!this.ready) {
      this.queue.push(text);
      return true;
    }
    return this.write({ type: "prompt", message: text });
  }

  write(message: Record<string, unknown>): boolean {
    const stdin = this.proc?.stdin;
    if (!stdin) return false;
    try {
      stdin.write(JSON.stringify(message) + "\n");
      stdin.flush();
      return true;
    } catch {
      return false;
    }
  }

  kill(): void {
    const proc = this.proc;
    if (!proc) return;
    this.killed = true;
    try {
      proc.stdin?.end();
    } catch {
      /* already closed */
    }
    try {
      proc.kill("SIGTERM");
    } catch {
      /* already gone */
    }
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        /* gone */
      }
    }, 3000);
    timer.unref?.();
  }

  private async readStdout(): Promise<void> {
    const stream = this.proc?.stdout;
    if (!stream) return;
    const reader = stream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        this.buffer += this.decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = this.buffer.indexOf("\n")) >= 0) {
          const line = this.buffer.slice(0, nl).trim();
          this.buffer = this.buffer.slice(nl + 1);
          if (!line) continue;
          let frame: unknown;
          try {
            frame = JSON.parse(line);
          } catch {
            continue; // not the JSONL protocol's line: ignore rather than break the stream
          }
          if (!isObject(frame)) continue;
          this.dispatch(frame);
        }
      }
    } catch {
      /* the pipe closed with the process; exit handling follows */
    } finally {
      reader.releaseLock();
    }
  }

  private dispatch(frame: Record<string, unknown>): void {
    if (frame.type === "ready") {
      this.ready = true;
      this.write({ type: "set_ask_dialog", enabled: true });
      this.write({ type: "get_state" });
      this.opts.onReady();
      const queued = this.queue;
      this.queue = [];
      for (const text of queued) this.write({ type: "prompt", message: text });
      return;
    }
    try {
      this.opts.onFrame(frame);
    } catch {
      /* one bad frame must not stop the conversation */
    }
  }

  private async readStderr(): Promise<void> {
    const stream = this.proc?.stderr;
    if (!stream) return;
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        this.stderr = (this.stderr + decoder.decode(value, { stream: true })).slice(-4000);
      }
    } catch {
      /* stdin/stdout handling owns the lifecycle */
    } finally {
      reader.releaseLock();
    }
  }
}

// ---------------------------------------------------------------- frame helpers

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** The text of an assistant message (`content` is a string or a list of blocks). */
function assistantText(message: Record<string, unknown>): string {
  const content = message.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (isObject(block) && block.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  return parts.join("");
}

const SUMMARY_KEYS = ["path", "file_path", "command", "pattern", "query", "url", "cmd"];

/** One short human line for a tool row: its intent, else the most telling argument. */
function toolSummary(args: unknown, intent: unknown): string | undefined {
  if (typeof intent === "string" && intent.trim()) return intent.trim().slice(0, 120);
  if (!isObject(args)) return undefined;
  for (const key of SUMMARY_KEYS) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return `${key}: ${value.trim().slice(0, 100)}`;
  }
  return undefined;
}

/** omp's extension UI request → the browser's approval card; null for an unusable frame. */
function uiRequestOf(frame: Record<string, unknown>, method: string): UiRequest | null {
  const id = typeof frame.id === "string" ? frame.id : "";
  if (!id) return null;
  const req: UiRequest = { id, method: method as UiRequest["method"] };
  if (typeof frame.title === "string") req.title = frame.title;
  if (typeof frame.message === "string") req.message = frame.message;
  if (typeof frame.placeholder === "string") req.placeholder = frame.placeholder;
  if (typeof frame.prefill === "string") req.prefill = frame.prefill;
  if (method === "select") {
    if (!Array.isArray(frame.options)) return null;
    req.options = frame.options.filter((o): o is string => typeof o === "string");
  }
  if (method === "ask") {
    if (!Array.isArray(frame.questions)) return null;
    const questions: NonNullable<UiRequest["questions"]> = [];
    for (const q of frame.questions) {
      if (!isObject(q) || typeof q.id !== "string" || typeof q.question !== "string" || !Array.isArray(q.options)) continue;
      const options = q.options
        .map((o) => (isObject(o) && typeof o.label === "string" ? o : null))
        .filter((o): o is Record<string, unknown> => o !== null)
        .map((o) => ({ label: o.label as string, description: typeof o.description === "string" ? o.description : undefined }));
      questions.push({
        id: q.id,
        question: q.question,
        header: typeof q.header === "string" ? q.header : undefined,
        options,
        multi: q.multi === true,
        recommended: typeof q.recommended === "number" ? q.recommended : undefined,
      });
    }
    if (!questions.length) return null;
    req.questions = questions;
  }
  return req;
}
