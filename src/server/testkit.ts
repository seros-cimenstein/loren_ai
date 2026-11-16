// Test-only helpers for src/server: a temp $HOME / state / dist folder with a running `loren serve`, and a small
// WebSocket client with `request` and `waitFor` (pushes). Not part of the CLI.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerMessage } from "../protocol";
import { startServer, type ServeApp } from "./app";

export interface Harness {
  app: ServeApp;
  dir: string;
  home: string;
  stateDir: string;
  distDir: string;
  cleanup(): Promise<void>;
}

export async function harness(opts: { omp?: string; idleMs?: number; watchMs?: number; port?: number; test?: boolean } = {}): Promise<Harness> {
  // macOS puts temp dirs under the /var -> /private/var symlink; the server realpaths its home and refuses paths
  // that are not literally under it, so the harness must hand it the canonical path from the start.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "loren-serve-")));
  const home = join(dir, "home");
  const stateDir = join(dir, "state");
  const distDir = join(dir, "dist");
  mkdirSync(home, { recursive: true });
  mkdirSync(distDir, { recursive: true });
  writeFileSync(join(distDir, "index.html"), '<!doctype html><html><head></head><body><div id="app"></div></body></html>');
  writeFileSync(join(distDir, "app.js"), "// test\n");
  writeFileSync(join(distDir, "app.css"), "/* test */\n");
  const app = await startServer({
    home,
    stateDir,
    distDir,
    buildWeb: false,
    port: opts.port ?? 0,
    omp: opts.omp,
    idleMs: opts.idleMs ?? 0,
    watchMs: opts.watchMs,
    test: opts.test,
    log: () => {},
  });
  return {
    app,
    dir,
    home,
    stateDir,
    distDir,
    async cleanup() {
      await app.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

interface Waiter {
  pred: (m: ServerMessage) => boolean;
  resolve: (m: ServerMessage) => void;
  reject: (e: Error) => void;
  timer: Timer;
}

export interface TestClient {
  request(message: Record<string, unknown>, timeoutMs?: number): Promise<ServerMessage>;
  waitFor(pred: (m: ServerMessage) => boolean, timeoutMs?: number): Promise<ServerMessage>;
  close(): Promise<void>;
  ws: WebSocket;
}

/** A browser-side client: `?t=` carries the token, no Origin (allowed for tools). */
export async function connect(app: ServeApp): Promise<TestClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws?t=${encodeURIComponent(app.token)}`);
  const opened = Promise.withResolvers<void>();
  ws.addEventListener("open", () => opened.resolve(), { once: true });
  ws.addEventListener("error", () => opened.reject(new Error("WebSocket connection failed")), { once: true });
  await opened.promise;
  const pending = new Map<string, { resolve: (m: ServerMessage) => void; reject: (e: Error) => void; timer: Timer }>();
  const received: ServerMessage[] = [];
  const waiters: Waiter[] = [];
  let seq = 0;
  ws.addEventListener("message", (event) => {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(String(event.data)) as ServerMessage;
    } catch {
      return;
    }
    if (msg.t === "error") {
      if (!msg.req) return;
      const p = pending.get(msg.req);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(msg.req);
      p.resolve(msg); // tests inspect error.code/error instead of catching
      return;
    }
    if ("req" in msg && typeof msg.req === "string") {
      const p = pending.get(msg.req);
      if (p) {
        clearTimeout(p.timer);
        pending.delete(msg.req);
        p.resolve(msg);
        return;
      }
    }
    const i = waiters.findIndex((w) => w.pred(msg));
    if (i >= 0) {
      const [w] = waiters.splice(i, 1);
      clearTimeout(w.timer);
      w.resolve(msg);
      return;
    }
    received.push(msg);
  });

  const request = (message: Record<string, unknown>, timeoutMs = 5000): Promise<ServerMessage> => {
    const req = `test${++seq}`;
    const { promise, resolve, reject } = Promise.withResolvers<ServerMessage>();
    const timer = setTimeout(() => {
      pending.delete(req);
      reject(new Error(`no reply to ${String(message.t)}`));
    }, timeoutMs);
    pending.set(req, { resolve, reject, timer });
    ws.send(JSON.stringify({ ...message, req }));
    return promise;
  };

  const waitFor = (pred: (m: ServerMessage) => boolean, timeoutMs = 5000): Promise<ServerMessage> => {
    const i = received.findIndex(pred);
    if (i >= 0) return Promise.resolve(received.splice(i, 1)[0]);
    const { promise, resolve, reject } = Promise.withResolvers<ServerMessage>();
    const timer = setTimeout(() => {
      const at = waiters.findIndex((w) => w.timer === timer);
      if (at >= 0) waiters.splice(at, 1);
      reject(new Error("no matching push"));
    }, timeoutMs);
    waiters.push({ pred, resolve, reject, timer });
    return promise;
  };

  return {
    ws,
    request,
    waitFor,
    async close() {
      for (const w of waiters) clearTimeout(w.timer);
      for (const p of pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error("client closed"));
      }
      waiters.length = 0;
      pending.clear();
      ws.close();
      const closed = Promise.withResolvers<void>();
      ws.addEventListener("close", () => closed.resolve(), { once: true });
      setTimeout(closed.resolve, 500);
      await closed.promise;
    },
  };
}

/** Waits for a condition, for checks against files the server wrote asynchronously. */
export async function until(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (check()) return;
    await Bun.sleep(25);
  }
  throw new Error("condition not reached");
}
