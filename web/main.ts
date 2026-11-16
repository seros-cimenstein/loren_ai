// The browser app behind `loren serve` (docs/PROJECT.md "Yapılacak 2"): a SpaceHost over the local WebSocket
// (src/protocol.ts), the shared canvas mounted on `#app`, and the welcome page for a missing `?space=`.
import type { SpaceHandle } from "../src/canvas/index";
import { mountSpace } from "../src/canvas/index";
import { h } from "../src/canvas/dom";
import { HostError, type LayoutPatch, type ReadReply, type SpaceGetReply, type SpaceHost } from "../src/canvas/host";
import { dirOf } from "../src/canvas/paths";
import { Sheet, toast } from "../src/canvas/ui";
import type { ServerMessage } from "../src/protocol";
import { WsChatHost } from "./chat";

const CACHE_PREFIX = "loren.cache.";
const PREF_PREFIX = "loren.pref.";
const REQUEST_MS = 30_000;

interface Pending {
  resolve(message: ServerMessage): void;
  reject(error: unknown): void;
  timer: Timer;
}

/** SpaceHost over `ws://127.0.0.1:<port>/ws` (the page's cookie authenticates); reconnects with backoff. */
class WsSpaceHost implements SpaceHost {
  readonly chat: WsChatHost;
  private socket: WebSocket | null = null;
  private connected = false;
  private seq = 0;
  private attempts = 0;
  private reconnect: Timer | null = null;
  private readonly pending = new Map<string, Pending>();
  private outbox: Record<string, unknown>[] = [];
  private watchPath: string | null = null;
  private watchCb: ((path: string) => void) | null = null;
  private readonly hideFns: (() => void)[] = [];
  private handle: SpaceHandle | null = null;

  constructor(private readonly home: string) {
    this.chat = new WsChatHost({
      request: (message, timeoutMs) => this.request(message, timeoutMs),
      errorText: (e) => this.errorText(e),
      toast: (text, kind) => toast(text, kind),
      openUrl: (url) => this.openUrl(url),
    });
    this.connect();
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) for (const fn of this.hideFns) fn();
    });
    window.addEventListener("pagehide", () => {
      for (const fn of this.hideFns) fn();
    });
  }

  useHandle(handle: SpaceHandle): void {
    this.handle = handle;
  }

  async get(path: string, have?: { rev: string; lrev: string }): Promise<SpaceGetReply> {
    const m = await this.request({ t: "space_get", path, have: have?.rev, lhave: have?.lrev });
    if (m.t !== "space_get") throw new HostError("unexpected reply from loren serve");
    return { path: m.path, rev: m.rev, lrev: m.lrev, unchanged: m.unchanged, text: m.text, layout: m.layout };
  }

  async put(path: string, base: string | null, text: string): Promise<{ rev: string }> {
    const m = await this.request({ t: "space_put", path, base, text });
    if (m.t !== "space_put") throw new HostError("unexpected reply from loren serve");
    return { rev: m.rev };
  }

  async layout(path: string, patch: LayoutPatch): Promise<{ lrev: string }> {
    const m = await this.request({
      t: "space_layout",
      path,
      nodes: patch.nodes,
      edges: patch.edges,
      ink: patch.ink,
      routing: patch.routing,
    });
    if (m.t !== "space_layout") throw new HostError("unexpected reply from loren serve");
    return { lrev: m.lrev };
  }

  async asset(path: string, name: string, data: string): Promise<{ src: string }> {
    const m = await this.request({ t: "space_asset", path, name, data }, 60_000);
    if (m.t !== "space_asset") throw new HostError("unexpected reply from loren serve");
    return { src: m.src };
  }

  async remove(path: string, base: string): Promise<void> {
    const m = await this.request({ t: "space_delete", path, base });
    if (m.t !== "space_delete") throw new HostError("unexpected reply from loren serve");
  }

  async read(path: string): Promise<ReadReply> {
    const m = await this.request({ t: "read", path }, 60_000);
    if (m.t !== "read") throw new HostError("unexpected reply from loren serve");
    return { path: m.path, size: m.size, mime: m.mime, kind: m.kind, text: m.text, data: m.data, truncated: m.truncated };
  }

  async exists(path: string): Promise<boolean> {
    const m = await this.request({ t: "space_exists", path });
    if (m.t !== "space_exists") throw new HostError("unexpected reply from loren serve");
    return m.exists;
  }

  watch(path: string | null, onChange: (path: string) => void): void {
    this.watchPath = path;
    this.watchCb = onChange;
    if (this.socket?.readyState === WebSocket.OPEN) this.send({ t: "space_watch", path });
  }

  online(): boolean {
    return this.connected;
  }

  errorText(e: unknown): string {
    if (e instanceof HostError) return e.message;
    if (e instanceof Error) return e.message;
    return String(e);
  }

  async cacheGet<T>(key: string): Promise<T | undefined> {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    } catch {
      return undefined;
    }
  }

  async cachePut(key: string, value: unknown): Promise<void> {
    try {
      if (value === undefined) localStorage.removeItem(CACHE_PREFIX + key);
      else localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
    } catch {
      /* full or private storage: the canvas keeps its in-memory copy */
    }
  }

  prefGet<T>(key: string, def: T): T {
    try {
      const raw = localStorage.getItem(PREF_PREFIX + key);
      return raw === null ? def : (JSON.parse(raw) as T);
    } catch {
      return def;
    }
  }

  prefSet(key: string, value: unknown): void {
    try {
      localStorage.setItem(PREF_PREFIX + key, JSON.stringify(value));
    } catch {
      /* as above */
    }
  }

  homeDir(): string {
    return this.home;
  }

  openUrl(url: string): void {
    window.open(url, "_blank", "noopener,noreferrer");
  }

  openFile(path: string): void {
    if (/\.space$/i.test(path)) {
      this.handle?.open(path);
      return;
    }
    void this.viewFile(path);
  }

  copyText(text: string): void {
    void navigator.clipboard?.writeText(text).catch(() => this.fallbackCopy(text));
  }

  onHide(fn: () => void): () => void {
    this.hideFns.push(fn);
    return () => {
      const i = this.hideFns.indexOf(fn);
      if (i >= 0) this.hideFns.splice(i, 1);
    };
  }

  // ---------------------------------------------------------------- transport

  private connect(): void {
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${scheme}//${location.host}/ws`);
    this.socket = socket;
    socket.addEventListener("open", () => {
      if (this.socket !== socket) return;
      this.connected = true;
      this.attempts = 0;
      if (this.watchPath !== null) this.send({ t: "space_watch", path: this.watchPath });
      const queued = this.outbox;
      this.outbox = [];
      for (const message of queued) socket.send(JSON.stringify(message));
      this.chat.reconnected();
    });
    socket.addEventListener("message", (event) => {
      if (this.socket === socket) this.onMessage(String(event.data));
    });
    socket.addEventListener("error", () => {
      /* close follows and schedules the reconnect */
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket) return;
      this.connected = false;
      this.failAll(new HostError("connection to loren serve lost", ""));
      this.chat.offline();
      this.scheduleReconnect();
    });
  }

  private scheduleReconnect(): void {
    clearTimeout(this.reconnect ?? undefined);
    const delay = Math.min(8000, 400 * 2 ** this.attempts++);
    this.reconnect = setTimeout(() => {
      this.reconnect = null;
      this.connect();
    }, delay);
    this.reconnect.unref?.();
  }

  private failAll(error: HostError): void {
    this.outbox = [];
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  private send(message: Record<string, unknown>): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) throw new HostError("not connected to loren serve", "");
    this.socket.send(JSON.stringify(message));
  }

  private request(message: Record<string, unknown>, timeoutMs = REQUEST_MS): Promise<ServerMessage> {
    const req = `r${++this.seq}`;
    const { promise, resolve, reject } = Promise.withResolvers<ServerMessage>();
    const timer = setTimeout(() => {
      this.pending.delete(req);
      reject(new HostError("loren serve did not answer", ""));
    }, timeoutMs);
    this.pending.set(req, { resolve, reject, timer });
    const payload = { ...message, req };
    // The first page load mounts the canvas before the socket opens: hold the request instead of failing it.
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(payload));
    else this.outbox.push(payload);
    return promise;
  }

  private take(req: string): Pending | null {
    const pending = this.pending.get(req);
    if (!pending) return null;
    clearTimeout(pending.timer);
    this.pending.delete(req);
    return pending;
  }

  private onMessage(raw: string): void {
    let message: ServerMessage;
    try {
      // Parsed JSON boundary: `t` picks the protocol's shape (src/protocol.ts).
      message = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }
    if (message.t === "error") {
      const pending = message.req ? this.take(message.req) : null;
      if (pending) pending.reject(new HostError(message.error, message.code));
      else console.warn(`loren serve: ${message.error}`);
      return;
    }
    if (message.t === "space_changed") {
      if (this.watchPath !== null && message.path === this.watchPath) this.watchCb?.(message.path);
      return;
    }
    if (message.t === "chat_event" || message.t === "agent_state") {
      this.chat.push(message);
      return;
    }
    if ("req" in message && typeof message.req === "string") {
      const pending = this.take(message.req);
      pending?.resolve(message);
    }
  }

  private async viewFile(path: string): Promise<void> {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const sheet = new Sheet(name, dirOf(path), "viewer");
    try {
      const file = await this.read(path);
      const meta = h("div.viewer-meta", {
        text: `${file.kind} · ${file.size} bytes${file.truncated ? " · truncated" : ""}${file.mime ? ` · ${file.mime}` : ""}`,
      });
      sheet.body.append(meta);
      if (file.kind === "image" && file.data) {
        const img = h("img.viewer-img", { alt: name }) as HTMLImageElement;
        img.src = `data:${file.mime ?? "application/octet-stream"};base64,${file.data}`;
        sheet.body.append(img);
      } else if (file.kind === "text") {
        sheet.body.append(h("pre.viewer-pre", { text: file.text ?? "" }));
      } else {
        sheet.body.append(h("p.sheet-text", { text: "A binary file; the canvas cannot show it." }));
      }
    } catch (e) {
      sheet.close();
      toast(this.errorText(e), "err");
    }
  }

  private fallbackCopy(text: string): void {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try {
      document.execCommand("copy");
    } catch {
      toast("copy failed", "err");
    }
    area.remove();
  }
}

// ---------------------------------------------------------------- page

const homeMeta = document.querySelector('meta[name="loren-home"]');
const home = homeMeta?.getAttribute("content") ?? "";
const appEl = document.getElementById("app");
if (!(appEl instanceof HTMLElement)) throw new Error("loren: no #app element");

const host = new WsSpaceHost(home);

const space = new URLSearchParams(location.search).get("space");
if (space && space.trim()) {
  try {
    host.useHandle(mountSpace(appEl, host, space.trim()));
  } catch (e) {
    appEl.append(h("div.welcome", null, h("h1", { text: "Loren Space" }), h("p.w-err", { text: host.errorText(e) })));
  }
} else {
  renderWelcome(appEl, home);
}

function renderWelcome(root: HTMLElement, home: string): void {
  const input = h("input", { type: "text", placeholder: "~/spaces/project.space" }) as HTMLInputElement;
  const error = h("div.w-err", { hidden: true });
  const form = h(
    "form.welcome",
    null,
    h("h1", { text: "Loren Space" }),
    h("p", { text: "Open a space: a plain-text .space diagram of a project, a code base or a working topic." }),
    input,
    h("button", { type: "submit", text: "Open" }),
    h("div.w-hint", { text: `Paths are under ${home || "your home folder"}; ~ is allowed.` }),
    error,
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const path = input.value.trim();
    if (!path) {
      error.textContent = "Enter a .space path.";
      error.hidden = false;
      return;
    }
    location.href = `/?space=${encodeURIComponent(path)}`;
  });
  root.append(form);
  input.focus();
}
