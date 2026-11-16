// `loren serve`: the local HTTP + WebSocket server behind the browser canvas (docs/PROJECT.md "Yapılacak 4",
// "Kurulum"). It binds 127.0.0.1 only; every request must carry the per-start token (cookie or `?t=`), the Host
// must be this server and a WebSocket Origin must be the page's own. Storage, watching and the omp bridge live in
// store.ts, watch.ts and agents.ts; this file only routes (src/protocol.ts).
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Server, ServerWebSocket } from "bun";
import { LockBusy, withFileLock } from "../lock";
import { DEFAULT_PORT, type AgentInfo, type ChatEvent, type ClientRequest, type ExtensionMessage, type ServerInfo, type UiAnswer } from "../protocol";
import type { LayoutPatch } from "../canvas/host";
import { buildWeb, webDistStale } from "../../web/build";
import { SpaceAgents, type AgentPeer } from "./agents";
import { ServerError } from "./paths";
import { StateFiles, homeDir } from "./state";
import { SpaceStore } from "./store";
import { SpaceWatcher } from "./watch";

const COOKIE = "loren_t";
const PORT_TRIES = 50;
const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

export interface ServeOptions {
  /** The user's home: the root every served file must stay under. Tests pass a temp folder. */
  home?: string;
  /** `$XDG_STATE_HOME/loren`; tests pass a temp folder. */
  stateDir?: string;
  state?: StateFiles;
  /** The first port tried (7357 by default); the next free one is used when it is taken. 0 = any free port. */
  port?: number;
  /** Build `web/dist/` before serving when it is missing or older than `web/`. */
  buildWeb?: boolean;
  distDir?: string;
  idleMs?: number;
  /** How often watched spaces are stat-polled (500 ms by default; tests use a short interval). */
  watchMs?: number;
  omp?: string;
  env?: NodeJS.ProcessEnv;
  log?: (line: string) => void;
  /**
   * Test mode (`bun run e2e`): the page gets `<meta name="loren-test">`, which makes the canvas install its
   * test-only query interface (`window.__lorenTest`); a normal server never adds it (docs/PROJECT.md "Test").
   */
  test?: boolean;
}

export interface ServeApp {
  readonly port: number;
  readonly token: string;
  readonly home: string;
  readonly host: "127.0.0.1";
  urlFor(space?: string | null): string;
  stop(): Promise<void>;
}

interface PeerImpl extends AgentPeer {
  ws: ServerWebSocket<ConnData> | null;
}

interface ConnData {
  peer: PeerImpl;
}

export async function startServer(opts: ServeOptions = {}): Promise<ServeApp> {
  const env = opts.env ?? process.env;
  const home = opts.home ? realpathSync(opts.home) : homeDir(env);
  const state = opts.state ?? new StateFiles(home, env, opts.stateDir);
  const log = opts.log ?? ((line: string) => console.log(line));
  const token = randomToken();
  const distDir = opts.distDir ?? join(import.meta.dir, "..", "..", "web", "dist");

  if (opts.buildWeb !== false && (await webDistStale(distDir))) {
    log("loren serve: building the browser app (web/dist is missing or out of date)");
    await buildWeb({ outdir: distDir });
  }

  const store = new SpaceStore(home);
  const agents = new SpaceAgents({ home, state, omp: opts.omp, env, idleMs: opts.idleMs });
  let port = opts.port ?? DEFAULT_PORT;

  const watcher = new SpaceWatcher(
    (peer, requested) => {
      peer.send({ t: "space_changed", path: requested });
    },
    opts.watchMs,
  );

  const fetchHandler = async (req: Request, server: Server<ConnData>): Promise<Response | undefined> => {
    const url = new URL(req.url);
    const host = req.headers.get("host");
    if (!hostAllowed(host, port)) return plain(403, "loren serve: wrong Host header");
    const fromQuery = url.searchParams.get("t");
    const given = fromQuery ?? cookieToken(req.headers.get("cookie"));
    if (!given || !sameToken(given, token)) return plain(403, "loren serve: open the URL it printed (token missing or wrong)");

    if (url.pathname === "/health") {
      return Response.json({ ok: true, pid: process.pid, port }, { headers: SECURITY_HEADERS });
    }
    if (url.pathname === "/ws") {
      if ((req.headers.get("upgrade") ?? "").toLowerCase() !== "websocket") return plain(400, "expected a WebSocket upgrade");
      if (!originAllowed(req.headers.get("origin"), host)) return plain(403, "loren serve: wrong Origin");
      const data: ConnData = {
        peer: {
          ws: null,
          send(message: unknown) {
            try {
              this.ws?.send(JSON.stringify(message));
            } catch {
              /* closing */
            }
          },
        },
      };
      return server.upgrade(req, { data }) ? undefined : plain(400, "upgrade failed");
    }
    if (fromQuery !== null) {
      // The token moves into an HttpOnly cookie so it leaves the address bar and the history.
      url.searchParams.delete("t");
      const rest = url.searchParams.toString();
      const location = `${url.pathname}${rest ? `?${rest}` : ""}`;
      return new Response(null, {
        status: 302,
        headers: {
          ...SECURITY_HEADERS,
          location,
          "set-cookie": `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/`,
        },
      });
    }
    return await serveStatic(url.pathname, distDir, home, opts.test === true);
  };

  const tryListen = (at: number): Server<ConnData> =>
    Bun.serve<ConnData>({
      hostname: "127.0.0.1",
      port: at,
      fetch: fetchHandler,
      websocket: {
        data: {} as ConnData,
        open(ws) {
          ws.data.peer.ws = ws;
        },
        message(ws, raw) {
          const text = typeof raw === "string" ? raw : raw.toString("utf8");
          void onMessage(ws, text);
        },
        close(ws) {
          ws.data.peer.ws = null;
          watcher.unwatch(ws.data.peer);
          agents.unbindPeer(ws.data.peer);
        },
      },
    });

  let server: Server<ConnData> | null = null;
  let lastError: unknown = null;
  if (port === 0) {
    server = tryListen(0);
  } else {
    for (let p = port; p < port + PORT_TRIES && p <= 65_535; p++) {
      try {
        server = tryListen(p);
        break;
      } catch (e) {
        lastError = e;
        if (!addressInUse(e)) throw e;
      }
    }
    if (!server) {
      try {
        server = tryListen(0);
      } catch (e) {
        throw lastError ?? e;
      }
    }
  }
  port = server.port ?? port;
  const bound = server;
  const info: ServerInfo = { pid: process.pid, port, token };
  try {
    mkdirSync(state.dir, { recursive: true, mode: 0o700 });
    state.writeServerInfo(info);
  } catch (e) {
    await bound.stop(true);
    throw e;
  }

  const connect = (): string => `http://127.0.0.1:${port}`;
  const urlFor = (space?: string | null): string =>
    `${connect()}/${space ? `?space=${encodeURIComponent(space)}&t=${encodeURIComponent(token)}` : `?t=${encodeURIComponent(token)}`}`;

  async function onMessage(ws: ServerWebSocket<ConnData>, text: string): Promise<void> {
    let msg: unknown;
    try {
      msg = JSON.parse(text);
    } catch {
      return reply(ws, { t: "error", error: "not JSON", code: "bad" });
    }
    // Parsed JSON boundary: `t` is checked first, then the protocol's request shapes are trusted (src/protocol.ts).
    const obj = msg as Record<string, unknown>;
    if (typeof obj.t !== "string") return reply(ws, { t: "error", error: "no message type", code: "bad" });
    if (obj.t === "agent_hello" || obj.t === "agent_event" || obj.t === "agent_bye") {
      handleExtension(ws, obj as unknown as ExtensionMessage);
      return;
    }
    await handleRequest(ws, obj as unknown as ClientRequest);
  }

  function handleExtension(ws: ServerWebSocket<ConnData>, m: ExtensionMessage): void {
    const peer = ws.data.peer;
    if (typeof m.path !== "string" || !m.path) return reply(ws, { t: "error", error: "no space path", code: "bad" });
    try {
      if (m.t === "agent_hello") {
        if (typeof m.sessionId !== "string" || !m.sessionId) return reply(ws, { t: "error", error: "no session id", code: "bad" });
        agents.bindExtension(m.path, peer, {
          sessionId: m.sessionId,
          cwd: typeof m.cwd === "string" ? m.cwd : "",
          title: typeof m.title === "string" ? m.title : "",
        });
        return;
      }
      if (m.t === "agent_bye") {
        agents.extensionBye(m.path, peer);
        return;
      }
      if (!m.ev || typeof m.ev !== "object") return;
      agents.extensionEvent(m.path, peer, m.ev as ChatEvent);
    } catch (e) {
      reply(ws, { t: "error", error: errorText(e), code: errorCode(e) });
    }
  }

  async function handleRequest(ws: ServerWebSocket<ConnData>, m: ClientRequest): Promise<void> {
    const req = "req" in m ? m.req : undefined;
    const type: string = m.t;
    try {
      switch (m.t) {
        case "space_get": {
          const r = await store.get(m.path, m.have, m.lhave);
          reply(ws, { t: "space_get", req, ...r });
          return;
        }
        case "space_put": {
          const r = await store.put(m.path, m.base ?? null, m.text);
          reply(ws, { t: "space_put", req, path: r.path, rev: r.rev });
          return;
        }
        case "space_layout": {
          const patch: LayoutPatch = { nodes: m.nodes, edges: m.edges, ink: m.ink };
          if ("routing" in m) patch.routing = m.routing;
          const r = await store.layout(m.path, patch);
          reply(ws, { t: "space_layout", req, path: r.path, lrev: r.lrev });
          return;
        }
        case "space_asset": {
          const r = await store.asset(m.path, m.name, m.data);
          reply(ws, { t: "space_asset", req, path: r.path, src: r.src });
          return;
        }
        case "space_delete": {
          const r = await store.remove(m.path, m.base);
          reply(ws, { t: "space_delete", req, path: r.path });
          return;
        }
        case "read": {
          const r = await store.read(m.path);
          reply(ws, { t: "read", req, ...r });
          return;
        }
        case "space_exists": {
          const exists = await store.exists(m.path);
          reply(ws, { t: "space_exists", req, path: m.path, exists });
          return;
        }
        case "space_watch": {
          if (m.path === null) {
            watcher.unwatch(ws.data.peer);
            return;
          }
          const resolved = store.resolveSpace(m.path);
          watcher.watch(resolved, m.path, ws.data.peer);
          return;
        }
        case "space_agent": {
          const r = await agents.ensure(m.path, { target: m.target, fresh: m.fresh });
          reply(ws, { t: "space_agent", req, path: m.path, ...r.reply });
          pushAgent(ws, m.path, agents.agentInfo(r.resolved));
          return;
        }
        case "chat_send": {
          const r = await agents.chat(m.path, m.text);
          reply(ws, { t: "chat_send", req, path: m.path });
          pushAgent(ws, m.path, agents.agentInfo(r.resolved));
          return;
        }
        case "chat_history": {
          const r = agents.history(m.path, ws.data.peer);
          reply(ws, { t: "chat_history", req, path: m.path, events: r.events, agent: r.agent });
          return;
        }
        case "chat_ui_answer": {
          if (!validAnswer(m.answer)) throw new ServerError("bad answer", "bad");
          const r = await agents.answer(m.path, m.answer);
          reply(ws, { t: "chat_ui_answer", req, path: m.path });
          pushAgent(ws, m.path, agents.agentInfo(r.resolved));
          return;
        }
        default:
          throw new ServerError(`unknown request ${type}`, "bad");
      }
    } catch (e) {
      reply(ws, { t: "error", req, error: errorText(e), code: errorCode(e) });
    }
  }

  function reply(ws: ServerWebSocket<ConnData>, message: Record<string, unknown>): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      /* closing */
    }
  }

  function pushAgent(ws: ServerWebSocket<ConnData>, path: string, agent: AgentInfo | null): void {
    reply(ws, { t: "agent_state", path, agent });
  }

  let stopped = false;
  return {
    port,
    token,
    home,
    host: "127.0.0.1",
    urlFor,
    async stop(): Promise<void> {
      if (stopped) return;
      stopped = true;
      watcher.stop();
      agents.dispose();
      state.removeServerInfo(process.pid);
      await bound.stop(true);
    },
  };
}

/** How many times a starter that lost the lock race waits/retries before giving up. */
const START_LOCK_TRIES = 3;

/** Either the server this call started (`loren serve` keeps running it) or the one already running. */
export type ServeStart = { kind: "started"; app: ServeApp } | { kind: "running"; info: ServerInfo };

/**
 * Starts the one `loren serve` of this user (docs/PROJECT.md "Kurulum" → "Eşzamanlı başlatma"): the startup
 * lock `server.lock` is taken, the recorded server is probed with its `/health`, and either that address is
 * returned or a port is bound and `server.json` written, all before the lock is released. A second starter
 * waits at most 2 s for the lock, re-checks, and repeats when the first one is still building.
 */
export async function startServerOnce(opts: ServeOptions = {}): Promise<ServeStart> {
  const env = opts.env ?? process.env;
  const home = opts.home ? realpathSync(opts.home) : homeDir(env);
  const state = opts.state ?? new StateFiles(home, env, opts.stateDir);
  mkdirSync(state.dir, { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < START_LOCK_TRIES; attempt++) {
    try {
      return await withFileLock(
        state.serverLock,
        async (): Promise<ServeStart> => {
          const live = await state.findLiveServer();
          if (live) return { kind: "running", info: live };
          return { kind: "started", app: await startServer({ ...opts, home, state }) };
        },
        { label: "loren serve" },
      );
    } catch (e) {
      if (!(e instanceof LockBusy)) throw e;
      const live = await state.findLiveServer();
      if (live) return { kind: "running", info: live };
    }
  }
  throw new Error("another loren serve is still starting; try again in a moment");
}

// ---------------------------------------------------------------- security helpers

/** Only this server's own names answer: 127.0.0.1:<port> or localhost:<port> (docs/PROJECT.md "Kurulum"). */
export function hostAllowed(host: string | null, port: number): boolean {
  if (!host) return false;
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** A browser WebSocket's Origin must be the page's own origin; tools without Origin are allowed. */
export function originAllowed(origin: string | null, host: string | null): boolean {
  if (origin === null) return true;
  if (!host) return false;
  return origin === `http://${host}`;
}

export function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function timingSafeEqual(a: Buffer, b: Buffer): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function cookieToken(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return null; // malformed cookie: treated as no token
      }
    }
  }
  return null;
}

function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64url");
}

function addressInUse(e: unknown): boolean {
  const err = e as { code?: unknown; message?: unknown };
  return err?.code === "EADDRINUSE" || /EADDRINUSE|address already in use/i.test(String(err?.message ?? ""));
}

function errorCode(e: unknown): string {
  if (e instanceof ServerError) return e.code;
  if (e instanceof LockBusy) return "busy";
  return "";
}

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function validAnswer(a: unknown): a is UiAnswer {
  if (typeof a !== "object" || a === null) return false;
  const answer = a as Record<string, unknown>;
  if (typeof answer.id !== "string") return false;
  if (typeof answer.value === "string") return true;
  if (typeof answer.confirmed === "boolean") return true;
  if (answer.cancelled === true) return true;
  return Array.isArray(answer.answers);
}

// ---------------------------------------------------------------- static files

async function serveStatic(pathname: string, distDir: string, home: string, test: boolean): Promise<Response> {
  if (pathname === "/" || pathname === "/index.html") {
    let html: string;
    try {
      html = await Bun.file(join(distDir, "index.html")).text();
    } catch {
      return plain(500, "loren serve: web/dist is missing; run `bun web/build.ts`");
    }
    const meta = `<meta name="loren-home" content="${attr(home)}">`;
    html = /<meta\s+name="loren-home"[^>]*>/i.test(html)
      ? html.replace(/<meta\s+name="loren-home"[^>]*>/i, meta)
      : html.replace(/<\/head>/i, `${meta}\n</head>`);
    // test mode: the canvas installs `window.__lorenTest` only for a page that carries this (src/canvas/panel.ts)
    if (test && !/<meta\s+name="loren-test"[^>]*>/i.test(html)) html = html.replace(/<\/head>/i, `<meta name="loren-test">\n</head>`);
    return new Response(html, {
      headers: { ...SECURITY_HEADERS, "content-type": "text/html; charset=utf-8" },
    });
  }
  if (pathname === "/app.js" || pathname === "/app.css") {
    const file = Bun.file(join(distDir, pathname.slice(1)));
    if (!(await file.exists())) return plain(404, "not built; run `bun web/build.ts`");
    return new Response(file, {
      headers: {
        ...SECURITY_HEADERS,
        "content-type": pathname.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8",
      },
    });
  }
  return plain(404, "not found");
}

function plain(status: number, body: string): Response {
  return new Response(`${body}\n`, {
    status,
    headers: { ...SECURITY_HEADERS, "content-type": "text/plain; charset=utf-8" },
  });
}

function attr(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}
