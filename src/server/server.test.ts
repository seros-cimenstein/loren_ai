// Logic tests for `loren serve` (docs/PROJECT.md "Test ve doğrulama" → Mantık): rev conflicts, change pushes,
// token/Host/Origin rules, single instance, port choice, .plan/$HOME refusal and layout merges. Everything runs
// in-process on a free port against a temp $HOME (`testkit.ts`).
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostAllowed, originAllowed, sameToken, startServerOnce, type ServeApp } from "./app";
import { resolveUnderHome } from "./paths";
import { lockPathFor } from "../lock";
import { StateFiles } from "./state";
import { connect, harness, type Harness, type TestClient } from "./testkit";

const SPACE = 'space "Test"\nroot "~/proj"\n\nnode a: Service "A"\n';

async function withClient(run: (h: Harness, c: TestClient) => Promise<void>): Promise<void> {
  const h = await harness({ watchMs: 50 });
  const client = await connect(h.app);
  try {
    await run(h, client);
  } finally {
    await client.close();
    await h.cleanup();
  }
}

describe("storage", () => {
  test("space_get carries text, layout and revs; both revs make it unchanged", async () => {
    await withClient(async (h, c) => {
      writeFileSync(join(h.home, "a.space"), SPACE);
      writeFileSync(join(h.home, "a.space.layout"), '{"v":1,"nodes":{"a":{"x":10,"y":20}}}\n');
      const first = await c.request({ t: "space_get", path: "~/a.space" });
      expect(first.t).toBe("space_get");
      if (first.t !== "space_get") return;
      expect(first.path).toBe(join(h.home, "a.space"));
      expect(first.text).toBe(SPACE);
      expect(first.rev).toHaveLength(12);
      expect(first.layout?.nodes?.a).toEqual({ x: 10, y: 20 });

      const again = await c.request({ t: "space_get", path: "~/a.space", have: first.rev, lhave: first.lrev });
      if (again.t !== "space_get") return;
      expect(again.unchanged).toBe(true);
      expect(again.text).toBeUndefined();
    });
  });

  test("a stale space_put is rejected and a later space_get returns the current text", async () => {
    await withClient(async (h, c) => {
      const file = join(h.home, "a.space");
      writeFileSync(file, SPACE);
      const got = await c.request({ t: "space_get", path: "~/a.space" });
      if (got.t !== "space_get") throw new Error("no space_get");
      writeFileSync(file, `${SPACE}\nnode b: Service "B"\n`);
      const written = await c.request({ t: "space_put", path: "~/a.space", base: got.rev, text: "mine" });
      expect(written.t).toBe("error");
      if (written.t === "error") expect(written.code).toBe("stale");

      const current = await c.request({ t: "space_get", path: "~/a.space" });
      if (current.t !== "space_get") throw new Error("no space_get");
      expect(current.text).toContain('node b: Service "B"');
      expect(current.rev).not.toBe(got.rev);
      const ok = await c.request({ t: "space_put", path: "~/a.space", base: current.rev, text: "mine" });
      expect(ok.t).toBe("space_put");
      expect(readFileSync(file, "utf8")).toBe("mine");
    });
  });

  test("space_put creates only when absent, caps at 2 MiB, and refuses .plan and outside $HOME", async () => {
    await withClient(async (h, c) => {
      const made = await c.request({ t: "space_put", path: "~/new/sub.space", base: null, text: SPACE });
      expect(made.t).toBe("space_put");
      expect(existsSync(join(h.home, "new/sub.space"))).toBe(true);
      const again = await c.request({ t: "space_put", path: "~/new/sub.space", base: null, text: SPACE });
      expect(again.t).toBe("error");
      if (again.t === "error") expect(again.code).toBe("exists");

      const huge = await c.request({ t: "space_put", path: "~/huge.space", base: null, text: "x".repeat(2 * 1024 * 1024 + 1) });
      expect(huge.t).toBe("error");

      const plan = await c.request({ t: "space_put", path: "~/secret.plan", base: null, text: "no" });
      expect(plan.t).toBe("error");
      if (plan.t === "error") expect(plan.code).toBe("forbidden");

      const outside = await c.request({ t: "space_put", path: "/etc/loren-test.space", base: null, text: "no" });
      expect(outside.t).toBe("error");
      if (outside.t === "error") expect(outside.code).toBe("forbidden");
    });
  });

  test("space_layout merges nodes, edges, ink and routing; null drops entries", async () => {
    await withClient(async (h, c) => {
      writeFileSync(join(h.home, "a.space"), SPACE);
      const made = await c.request({
        t: "space_layout",
        path: "~/a.space",
        nodes: { a: { x: 1, y: 2, w: 100, h: 50 }, b: { x: 3, y: 4 } },
        edges: { "a>link>b": [{ x: 5, y: 6 }, { x: 7, y: 8 }] },
        ink: { s1: { pts: [0, 0, 10, 10], color: "accent", w: 2 } },
        routing: "orthogonal",
      });
      expect(made.t).toBe("space_layout");
      const file = join(h.home, "a.space.layout");
      const layout = JSON.parse(readFileSync(file, "utf8"));
      expect(layout.nodes.b).toEqual({ x: 3, y: 4 });
      expect(layout.nodes.a).toEqual({ x: 1, y: 2, w: 100, h: 50 });
      expect(layout.edges["a>link>b"]).toHaveLength(2);
      expect(layout.ink.s1.color).toBe("accent");
      expect(layout.routing).toBe("orthogonal");

      const dropped = await c.request({
        t: "space_layout",
        path: "~/a.space",
        nodes: { a: null },
        edges: { "a>link>b": null },
        ink: { s1: null },
        routing: null,
      });
      expect(dropped.t).toBe("space_layout");
      const after = JSON.parse(readFileSync(file, "utf8"));
      expect(after.nodes).toEqual({ b: { x: 3, y: 4 } });
      expect(after.edges).toBeUndefined();
      expect(after.ink).toBeUndefined();
      expect(after.routing).toBeUndefined();

      const bad = await c.request({ t: "space_layout", path: "~/a.space", nodes: {}, edges: {}, ink: {}, routing: "zigzag" });
      expect(bad.t).toBe("error");

      const gone = await c.request({ t: "space_layout", path: "~/missing.space", nodes: { a: { x: 1, y: 1 } }, edges: {}, ink: {} });
      expect(gone.t).toBe("error");
      if (gone.t === "error") expect(gone.code).toBe("gone");
    });
  });

  test("space_layout drops an existing ink stroke when the new value does not convert", async () => {
    await withClient(async (h, c) => {
      writeFileSync(join(h.home, "a.space"), SPACE);
      const file = join(h.home, "a.space.layout");
      const stroke = { pts: [0, 0, 10, 10], color: "accent", w: 2 };
      writeFileSync(file, `${JSON.stringify({ v: 1, nodes: {}, ink: { keep: stroke, bad: stroke } })}\n`);
      // an odd point count is not a stroke: the entry goes, exactly as a null does, instead of staying in the file
      const sent = await c.request({ t: "space_layout", path: "~/a.space", nodes: {}, edges: {}, ink: { bad: { pts: [0, 0, 10], color: "accent", w: 2 } } });
      expect(sent.t).toBe("space_layout");
      const layout = JSON.parse(readFileSync(file, "utf8"));
      expect(layout.ink).toEqual({ keep: stroke });
    });
  });

  test("read refuses .plan and $HOME escapes, and sends a picture as base64", async () => {
    await withClient(async (h, c) => {
      writeFileSync(join(h.home, "code.ts"), "export const n = 1;\n");
      writeFileSync(join(h.home, "secret.plan"), "private\n");
      const picture = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
      writeFileSync(join(h.home, "pic.png"), picture);

      const text = await c.request({ t: "read", path: "~/code.ts" });
      if (text.t !== "read") throw new Error("no read");
      expect(text.kind).toBe("text");
      expect(text.text).toBe("export const n = 1;\n");

      const image = await c.request({ t: "read", path: "~/pic.png" });
      if (image.t !== "read") throw new Error("no read");
      expect(image.kind).toBe("image");
      expect(Buffer.from(image.data ?? "", "base64")).toEqual(picture);

      const plan = await c.request({ t: "read", path: "~/secret.plan" });
      expect(plan.t).toBe("error");
      if (plan.t === "error") expect(plan.code).toBe("forbidden");

      const outside = await c.request({ t: "read", path: "/etc/passwd" });
      expect(outside.t).toBe("error");
      if (outside.t === "error") expect(outside.code).toBe("forbidden");

      const outsideFile = join(h.dir, "outside.space");
      writeFileSync(outsideFile, SPACE);
      symlinkSync(outsideFile, join(h.home, "link.space"));
      const linked = await c.request({ t: "space_get", path: "~/link.space" });
      expect(linked.t).toBe("error");
      if (linked.t === "error") expect(linked.code).toBe("forbidden");
    });
  });

  test("space_exists answers for files and refuses .plan", async () => {
    await withClient(async (h, c) => {
      writeFileSync(join(h.home, "a.space"), SPACE);
      writeFileSync(join(h.home, "secret.plan"), "private\n");
      const yes = await c.request({ t: "space_exists", path: "~/a.space" });
      if (yes.t !== "space_exists") throw new Error("no reply");
      expect(yes.exists).toBe(true);
      const no = await c.request({ t: "space_exists", path: "~/nope.space" });
      if (no.t !== "space_exists") throw new Error("no reply");
      expect(no.exists).toBe(false);
      const plan = await c.request({ t: "space_exists", path: "~/secret.plan" });
      expect(plan.t).toBe("error");
    });
  });

  test("space_asset stores pictures in NAME.assets without overwriting", async () => {
    await withClient(async (h, c) => {
      writeFileSync(join(h.home, "a.space"), SPACE);
      const data = Buffer.from("picture-bytes").toString("base64");
      const first = await c.request({ t: "space_asset", path: "~/a.space", name: "../../evil.png", data });
      if (first.t !== "space_asset") throw new Error("no asset reply");
      expect(first.src).toBe("a.assets/evil.png");
      expect(readFileSync(join(h.home, "a.assets/evil.png"))).toEqual(Buffer.from("picture-bytes"));
      const second = await c.request({ t: "space_asset", path: "~/a.space", name: "evil.png", data });
      if (second.t !== "space_asset") throw new Error("no asset reply");
      expect(second.src).toBe("a.assets/evil-2.png");

      const badExt = await c.request({ t: "space_asset", path: "~/a.space", name: "x.exe", data });
      expect(badExt.t).toBe("error");
      const badData = await c.request({ t: "space_asset", path: "~/a.space", name: "x.png", data: "not base64!" });
      expect(badData.t).toBe("error");
      const gone = await c.request({ t: "space_asset", path: "~/none.space", name: "x.png", data });
      expect(gone.t).toBe("error");
    });
  });

  test("space_delete needs the current rev and removes the layout", async () => {
    await withClient(async (h, c) => {
      writeFileSync(join(h.home, "a.space"), SPACE);
      writeFileSync(join(h.home, "a.space.layout"), '{"v":1,"nodes":{}}\n');
      const got = await c.request({ t: "space_get", path: "~/a.space" });
      if (got.t !== "space_get") throw new Error("no space_get");
      const wrong = await c.request({ t: "space_delete", path: "~/a.space", base: "000000000000" });
      expect(wrong.t).toBe("error");
      if (wrong.t === "error") expect(wrong.code).toBe("stale");
      expect(existsSync(join(h.home, "a.space"))).toBe(true);
      const ok = await c.request({ t: "space_delete", path: "~/a.space", base: got.rev });
      expect(ok.t).toBe("space_delete");
      expect(existsSync(join(h.home, "a.space"))).toBe(false);
      expect(existsSync(join(h.home, "a.space.layout"))).toBe(false);
    });
  });

  test("the write lock is released after a put", async () => {
    await withClient(async (h, c) => {
      await c.request({ t: "space_put", path: "~/locked.space", base: null, text: SPACE });
      expect(existsSync(lockPathFor(join(h.home, "locked.space")))).toBe(false);
    });
  });
});

describe("watching", () => {
  test("a repeated space_watch keeps the change baseline instead of swallowing a change", async () => {
    // A long poll interval: no tick can slip in between the file write and the second watch, so only the baseline
    // rule decides whether the change ever arrives. The canvas re-sends space_watch on every poll of its own.
    const h = await harness({ watchMs: 1500 });
    const c = await connect(h.app);
    try {
      const file = join(h.home, "again.space");
      writeFileSync(file, SPACE);
      c.ws.send(JSON.stringify({ t: "space_watch", path: "~/again.space" }));
      await c.request({ t: "space_exists", path: "~/again.space" }); // a request after the reply-less watch orders it
      writeFileSync(file, `${SPACE}\nnode b: Service "B"\n`);
      c.ws.send(JSON.stringify({ t: "space_watch", path: "~/again.space" }));
      await c.request({ t: "space_exists", path: "~/again.space" });
      const pushed = await c.waitFor((m) => m.t === "space_changed" && m.path === "~/again.space", 5000);
      expect(pushed.t).toBe("space_changed");

      let extra = false;
      try {
        await c.waitFor((m) => m.t === "space_changed", 400);
        extra = true;
      } catch {
        /* the signature was adopted with the push: no repeat */
      }
      expect(extra).toBe(false);
    } finally {
      await c.close();
      await h.cleanup();
    }
  }, 15_000);

  test("space_changed is pushed for the watched space, and stops after unwatch", async () => {
    await withClient(async (h, c) => {
      const file = join(h.home, "w.space");
      writeFileSync(file, SPACE);
      c.ws.send(JSON.stringify({ t: "space_watch", path: "~/w.space" }));
      // A request after the (reply-less) watch: the socket's order makes it a registration barrier.
      await c.request({ t: "space_exists", path: "~/w.space" });
      writeFileSync(file, `${SPACE}\nnode b: Service "B"\n`);
      const pushed = await c.waitFor((m) => m.t === "space_changed" && m.path === "~/w.space", 3000);
      expect(pushed.t).toBe("space_changed");

      writeFileSync(join(h.home, "w.space.layout"), '{"v":1,"nodes":{"a":{"x":1,"y":1}}}\n');
      await c.waitFor((m) => m.t === "space_changed", 3000);

      c.ws.send(JSON.stringify({ t: "space_watch", path: null }));
      await c.request({ t: "space_exists", path: "~/w.space" });
      writeFileSync(file, 'space "Gone"\n');
      let failed = false;
      try {
        // Integration with the real poll timer: no notification after unwatching is checked by waiting out a few ticks.
        await c.waitFor((m) => m.t === "space_changed", 300);
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
    });
  });
});

describe("security", () => {
  test("HTTP needs the token; the page load sets the cookie and drops ?t=", async () => {
    const h = await harness();
    try {
      const base = `http://127.0.0.1:${h.app.port}`;
      const none = await fetch(`${base}/`);
      expect(none.status).toBe(403);
      const wrong = await fetch(`${base}/?t=nope`);
      expect(wrong.status).toBe(403);
      const health = await fetch(`${base}/health?t=${encodeURIComponent(h.app.token)}`);
      expect(health.status).toBe(200);
      const body = (await health.json()) as { pid: number };
      expect(body.pid).toBe(process.pid);

      const page = await fetch(`${base}/?space=${encodeURIComponent("~/a.space")}&t=${encodeURIComponent(h.app.token)}`, {
        redirect: "manual",
      });
      expect(page.status).toBe(302);
      const cookie = page.headers.get("set-cookie") ?? "";
      expect(cookie).toContain("loren_t=");
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Strict");
      const location = page.headers.get("location") ?? "";
      const target = new URL(location, base);
      expect(target.searchParams.get("space")).toBe("~/a.space");
      expect(target.searchParams.get("t")).toBeNull();

      const html = await fetch(`${base}/`, { headers: { cookie: `loren_t=${encodeURIComponent(h.app.token)}` } });
      expect(html.status).toBe(200);
      expect(await html.text()).toContain(`name="loren-home" content="${h.home}"`);
    } finally {
      await h.cleanup();
    }
  });

  test("Host and Origin rules, and token comparison", () => {
    const port = 7357;
    expect(hostAllowed(`127.0.0.1:${port}`, port)).toBe(true);
    expect(hostAllowed(`localhost:${port}`, port)).toBe(true);
    expect(hostAllowed(`evil.example:${port}`, port)).toBe(false);
    expect(hostAllowed(`127.0.0.1:9999`, port)).toBe(false);
    expect(hostAllowed(null, port)).toBe(false);

    expect(originAllowed(null, `127.0.0.1:${port}`)).toBe(true);
    expect(originAllowed(`http://127.0.0.1:${port}`, `127.0.0.1:${port}`)).toBe(true);
    expect(originAllowed(`http://localhost:${port}`, `127.0.0.1:${port}`)).toBe(false);
    expect(originAllowed(`http://evil.example`, `127.0.0.1:${port}`)).toBe(false);
    expect(originAllowed(`http://127.0.0.1:${port}`, null)).toBe(false);

    expect(sameToken("abc", "abc")).toBe(true);
    expect(sameToken("abc", "abd")).toBe(false);
    expect(sameToken("abc", "abcd")).toBe(false);
  });

  test("a foreign Host is refused at the HTTP boundary, even with the right token", async () => {
    const h = await harness();
    try {
      const path = `/health?t=${encodeURIComponent(h.app.token)}`;
      const good = await rawGet(h.app.port, `127.0.0.1:${h.app.port}`, path);
      expect(good.status).toBe(200);
      const evil = await rawGet(h.app.port, "evil.example", path);
      expect(evil.status).toBe(403);
      expect(evil.body).toContain("Host");
    } finally {
      await h.cleanup();
    }
  });

  test("a WebSocket with a foreign Origin is refused and the page's own Origin accepted, for the same token", async () => {
    const h = await harness();
    try {
      const url = `ws://127.0.0.1:${h.app.port}/ws?t=${encodeURIComponent(h.app.token)}`;
      expect(await wsAccepted(url, "http://evil.example")).toBe(false);
      expect(await wsAccepted(url, `http://127.0.0.1:${h.app.port}`)).toBe(true);
    } finally {
      await h.cleanup();
    }
  });

  test("a WebSocket with a wrong token is refused", async () => {
    const h = await harness();
    try {
      const rejected = await wsRejected(`ws://127.0.0.1:${h.app.port}/ws?t=wrong`);
      expect(rejected).toBe(true);
      const accepted = await connect(h.app);
      await accepted.close();
    } finally {
      await h.cleanup();
    }
  });
});

describe("process", () => {
  test("a running server is found through server.json; a live pid that does not answer is not", async () => {
    const h = await harness();
    const state = new StateFiles(h.home, undefined, h.stateDir);
    try {
      const live = await state.findLiveServer();
      expect(live).not.toBeNull();
      expect(live?.port).toBe(h.app.port);
      expect(live?.token).toBe(h.app.token);

      await h.app.stop();
      expect(await state.findLiveServer()).toBeNull();

      const jsonFile = join(h.stateDir, "server.json");
      writeFileSync(jsonFile, JSON.stringify({ pid: process.pid, port: 1, token: "x" }));
      expect(await state.findLiveServer()).toBeNull();

      writeFileSync(jsonFile, JSON.stringify({ pid: 999_999, port: 7357, token: "x" }));
      expect(await state.findLiveServer()).toBeNull();
      expect(existsSync(jsonFile)).toBe(false);
    } finally {
      await h.cleanup();
    }
  });

  test("a taken port moves to the next free one", async () => {
    const first = await harness();
    const second = await harness({ port: first.app.port });
    try {
      expect(second.app.port).not.toBe(first.app.port);
      expect(second.app.port).toBeGreaterThan(0);
      const res = await fetch(`http://127.0.0.1:${second.app.port}/health?t=${encodeURIComponent(second.app.token)}`);
      expect(res.status).toBe(200);
      const firstRes = await fetch(`http://127.0.0.1:${first.app.port}/health?t=${encodeURIComponent(first.app.token)}`);
      expect(firstRes.status).toBe(200);
    } finally {
      await second.cleanup();
      await first.cleanup();
    }
  });

  test("two concurrent starts share one server", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "loren-once-")));
    const home = join(dir, "home");
    const stateDir = join(dir, "state");
    const distDir = join(dir, "dist");
    mkdirSync(home, { recursive: true });
    mkdirSync(distDir, { recursive: true });
    writeFileSync(join(distDir, "index.html"), '<!doctype html><html><head></head><body><div id="app"></div></body></html>');
    writeFileSync(join(distDir, "app.js"), "// test\n");
    writeFileSync(join(distDir, "app.css"), "/* test */\n");
    let server: ServeApp | null = null;
    try {
      // `port: 0` so the free-port machinery cannot hide a second server; both share home and state, as the CLI's
      // two starts do. The startup lock makes one bind and the other find it through server.json + /health.
      const opts = { home, stateDir, distDir, buildWeb: false, port: 0 };
      const [a, b] = await Promise.all([startServerOnce(opts), startServerOnce(opts)]);
      expect([a.kind, b.kind].sort()).toEqual(["running", "started"]);
      const started = a.kind === "started" ? a.app : b.kind === "started" ? b.app : null;
      const running = a.kind === "running" ? a.info : b.kind === "running" ? b.info : null;
      if (!started || !running) throw new Error("expected one started and one running server");
      server = started;
      expect(running.port).toBe(started.port);
      expect(running.token).toBe(started.token);
      expect(running.pid).toBe(process.pid);
      expect(existsSync(join(stateDir, "server.lock"))).toBe(false);
      const res = await fetch(`http://127.0.0.1:${started.port}/health?t=${encodeURIComponent(started.token)}`);
      expect(res.status).toBe(200);
    } finally {
      if (server) await server.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15_000);

  test("server.json is 0600", async () => {
    const h = await harness();
    try {
      const file = join(h.stateDir, "server.json");
      expect(existsSync(file)).toBe(true);
      const mode = (await Bun.file(file).stat()).mode & 0o777;
      expect(mode).toBe(0o600);
    } finally {
      await h.cleanup();
    }
  });
});

describe("paths", () => {
  test("a home reached through a symlink resolves to its real path, and an escape is still refused", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "loren-paths-")));
    try {
      const real = join(dir, "home");
      mkdirSync(real);
      const link = join(dir, "link");
      symlinkSync(real, link);
      // the user opened the link (or macOS's /var); a new file below it is accepted, as the real path
      expect(resolveUnderHome(join(link, "spaces", "a.space"), link)).toBe(join(real, "spaces", "a.space"));
      // `..` still walks out of the real home
      expect(() => resolveUnderHome(join(link, "..", "x.space"), link)).toThrow("outside your home directory");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** A raw GET whose Host header is whatever the test says (fetch and WebSocket clients do not let it be set). */
function rawGet(port: number, host: string, path: string): Promise<{ status: number; body: string }> {
  const { promise, resolve, reject } = Promise.withResolvers<{ status: number; body: string }>();
  const req = request({ host: "127.0.0.1", port, path, method: "GET", headers: { host } }, (res) => {
    let body = "";
    res.setEncoding("utf8");
    res.on("data", (chunk) => (body += chunk));
    res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
  });
  req.on("error", reject);
  req.end();
  return promise;
}

/** Opens a WebSocket with an explicit Origin header; true when the server accepts the upgrade. */
async function wsAccepted(url: string, origin: string): Promise<boolean> {
  // Bun's client takes a headers map here; the DOM type says the second argument is the subprotocol list.
  const ws = new WebSocket(url, { headers: { origin } } as unknown as string[]);
  const result = Promise.withResolvers<boolean>();
  const finish = (accepted: boolean) => {
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    result.resolve(accepted);
  };
  ws.addEventListener("open", () => finish(true), { once: true });
  ws.addEventListener("error", () => finish(false), { once: true });
  ws.addEventListener("close", () => finish(false), { once: true });
  const timer = setTimeout(() => finish(false), 2000);
  const value = await result.promise;
  clearTimeout(timer);
  return value;
}

async function wsRejected(url: string): Promise<boolean> {
  const ws = new WebSocket(url);
  const result = Promise.withResolvers<boolean>();
  const finish = (rejected: boolean) => {
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    result.resolve(rejected);
  };
  ws.addEventListener("open", () => finish(false), { once: true });
  ws.addEventListener("error", () => finish(true), { once: true });
  ws.addEventListener("close", () => finish(true), { once: true });
  const timer = setTimeout(() => finish(true), 2000);
  const value = await result.promise;
  clearTimeout(timer);
  return value;
}
