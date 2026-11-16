// The omp bridge (docs/PROJECT.md "Akışlar 5", "Akışlar 8", "Riskler"): chat through the server-started
// `omp --mode rpc-ui` stand-in (e2e/fake-omp.ts), approval cards, the recorded session, and a bound `/space`
// session as the space's agent (its own user turns forwarded, no duplicates).
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CHAT_LOG_CAP, SpaceAgents, type AgentPeer } from "./agents";
import { StateFiles } from "./state";
import { startServer } from "./app";
import { connect, harness, until } from "./testkit";

const FAKE_OMP = resolve(import.meta.dir, "../../e2e/fake-omp.ts");
const SPACE = 'space "Test"\nroot "~/proj"\n\nnode a: Service "A"\n';

describe("rpc-ui agent", () => {
  test("chat_send starts omp once per space, streams an answer and records the session", async () => {
    const h = await harness({ omp: FAKE_OMP, idleMs: 0, watchMs: 50 });
    mkdirSync(join(h.home, "proj"), { recursive: true });
    writeFileSync(join(h.home, "a.space"), SPACE);
    const c = await connect(h.app);
    try {
      const sub = await c.request({ t: "chat_history", path: "~/a.space" });
      if (sub.t !== "chat_history") throw new Error("no history");
      expect(sub.events).toEqual([]);
      expect(sub.agent).toBeNull();

      const agent = await c.request({ t: "space_agent", path: "~/a.space" });
      if (agent.t !== "space_agent") throw new Error("no agent reply");
      expect(agent.target).toBe(`rpc:${join(h.home, "a.space")}`);
      expect(agent.state).toBe("created");
      expect(agent.cwd).toBe(join(h.home, "proj"));

      await c.request({ t: "chat_send", path: "~/a.space", text: "hello" });
      const user = await c.waitFor((m) => m.t === "chat_event" && m.ev.kind === "user");
      if (user.t !== "chat_event" || user.ev.kind !== "user") throw new Error("no user event");
      expect(user.ev.text).toBe("hello");
      const message = await c.waitFor((m) => m.t === "chat_event" && m.ev.kind === "message", 8000);
      if (message.t !== "chat_event" || message.ev.kind !== "message") throw new Error("no message event");
      expect(message.ev.text).toBe("echo: hello");

      const idle = await c.waitFor(
        (m) => m.t === "agent_state" && m.agent !== null && m.agent.ready && m.agent.state === "",
        8000,
      );
      if (idle.t !== "agent_state") throw new Error("no state");
      expect(idle.agent?.target).toBe(`rpc:${join(h.home, "a.space")}`);
      expect(idle.agent?.title).toBe("omp · proj");

      await until(() => Object.keys(new StateFiles(h.home, undefined, h.stateDir).readAgents()).length > 0, 4000);
      const record = new StateFiles(h.home, undefined, h.stateDir).readAgents()[join(h.home, "a.space")];
      expect(record.sessionId).toStartWith("fake-");
      expect(record.sessionFile).toBe(join(h.home, "proj/.fake-omp-session.jsonl"));
    } finally {
      await c.close();
      await h.cleanup();
    }
  });

  test("an approval card is pushed, kept in chat_history while pending, and answered", async () => {
    const h = await harness({ omp: FAKE_OMP, idleMs: 0, watchMs: 50 });
    mkdirSync(join(h.home, "proj"), { recursive: true });
    writeFileSync(join(h.home, "a.space"), SPACE);
    const c = await connect(h.app);
    try {
      await c.request({ t: "chat_history", path: "~/a.space" });
      await c.request({ t: "chat_send", path: "~/a.space", text: "please approve the change" });
      const ask = await c.waitFor((m) => m.t === "chat_event" && m.ev.kind === "ui_request", 8000);
      if (ask.t !== "chat_event" || ask.ev.kind !== "ui_request") throw new Error("no ui request");
      expect(ask.ev.request.method).toBe("confirm");
      expect(ask.ev.request.message).toContain("please approve the change");

      const pending = await c.request({ t: "chat_history", path: "~/a.space" });
      if (pending.t !== "chat_history") throw new Error("no history");
      const card = pending.events.find((ev) => ev.kind === "ui_request");
      expect(card).toBeDefined();
      expect(pending.agent?.state).toBe("asking");

      const answered = await c.request({
        t: "chat_ui_answer",
        path: "~/a.space",
        answer: { id: ask.ev.request.id, confirmed: true },
      });
      expect(answered.t).toBe("chat_ui_answer");
      await c.waitFor((m) => m.t === "chat_event" && m.ev.kind === "ui_done", 4000);
      const final = await c.waitFor((m) => m.t === "chat_event" && m.ev.kind === "message", 8000);
      if (final.t !== "chat_event" || final.ev.kind !== "message") throw new Error("no message");
      expect(final.ev.text).toBe("approved: please approve the change");
    } finally {
      await c.close();
      await h.cleanup();
    }
  });

  test("a bound /space session is the agent: it gets the prompt and its own user turn is not duplicated", async () => {
    const h = await harness({ omp: FAKE_OMP, idleMs: 0, watchMs: 50 });
    mkdirSync(join(h.home, "proj"), { recursive: true });
    writeFileSync(join(h.home, "a.space"), SPACE);
    const browser = await connect(h.app);
    const ext = await connect(h.app);
    try {
      await browser.request({ t: "chat_history", path: "~/a.space" });
      ext.ws.send(
        JSON.stringify({
          t: "agent_hello",
          path: "~/a.space",
          sessionId: "sess-ext",
          cwd: join(h.home, "proj"),
          title: "omp · bound",
        }),
      );
      // Same socket: the request lands after the (reply-less) hello.
      await ext.request({ t: "space_exists", path: "~/a.space" });
      const bound = await browser.waitFor((m) => m.t === "agent_state" && m.agent?.target === "ext:sess-ext", 4000);
      if (bound.t !== "agent_state") throw new Error("no bound state");
      expect(bound.agent?.ready).toBe(true);

      const prompt = Promise.withResolvers<{ t: string; text?: string }>();
      ext.ws.addEventListener("message", (event) => {
        const message = JSON.parse(String(event.data)) as { t?: unknown; text?: unknown };
        if (message.t === "agent_prompt" && typeof message.text === "string") prompt.resolve({ t: message.t, text: message.text });
      });
      await browser.request({ t: "chat_send", path: "~/a.space", text: "from the browser" });
      const got = await prompt.promise;
      expect(got.text).toBe("from the browser");

      // The extension forwards the session's user turn itself; the server must not add a second one.
      ext.ws.send(JSON.stringify({ t: "agent_event", path: "~/a.space", ev: { kind: "user", text: "from the browser" } }));
      ext.ws.send(
        JSON.stringify({
          t: "agent_event",
          path: "~/a.space",
          ev: { kind: "message", id: "x1", text: "bound answer" },
        }),
      );
      const message = await browser.waitFor((m) => m.t === "chat_event" && m.ev.kind === "message", 4000);
      if (message.t !== "chat_event" || message.ev.kind !== "message") throw new Error("no message");
      expect(message.ev.text).toBe("bound answer");

      const history = await browser.request({ t: "chat_history", path: "~/a.space" });
      if (history.t !== "chat_history") throw new Error("no history");
      const users = history.events.filter((ev) => ev.kind === "user");
      expect(users).toHaveLength(1);
      expect(history.agent?.target).toBe("ext:sess-ext");

      const refused = await browser.request({
        t: "chat_ui_answer",
        path: "~/a.space",
        answer: { id: "nope", confirmed: true },
      });
      expect(refused.t).toBe("error");
    } finally {
      await ext.close();
      await browser.close();
      await h.cleanup();
    }
  });

  test("space_agent fresh starts an empty conversation, dropping the old turns", async () => {
    const h = await harness({ omp: FAKE_OMP, idleMs: 0, watchMs: 50 });
    mkdirSync(join(h.home, "proj"), { recursive: true });
    writeFileSync(join(h.home, "a.space"), SPACE);
    const c = await connect(h.app);
    try {
      await c.request({ t: "chat_history", path: "~/a.space" });
      await c.request({ t: "chat_send", path: "~/a.space", text: "one" });
      const message = await c.waitFor((m) => m.t === "chat_event" && m.ev.kind === "message", 8000);
      if (message.t !== "chat_event" || message.ev.kind !== "message") throw new Error("no message");
      expect(message.ev.text).toBe("echo: one");
      const before = await c.request({ t: "chat_history", path: "~/a.space" });
      if (before.t !== "chat_history") throw new Error("no history");
      expect(before.events.some((ev) => ev.kind === "user" && ev.text === "one")).toBe(true);

      const fresh = await c.request({ t: "space_agent", path: "~/a.space", fresh: true });
      expect(fresh.t).toBe("space_agent");
      const after = await c.request({ t: "chat_history", path: "~/a.space" });
      if (after.t !== "chat_history") throw new Error("no history");
      // the drawer reloads from this log: the conversation before `fresh` must not come back
      expect(after.events.some((ev) => ev.kind === "user" || (ev.kind === "message" && ev.text.includes("one")))).toBe(false);
    } finally {
      await c.close();
      await h.cleanup();
    }
  });

  test("binding a /space session closes the pending approval card of the rpc it replaces", async () => {
    const h = await harness({ omp: FAKE_OMP, idleMs: 0, watchMs: 50 });
    mkdirSync(join(h.home, "proj"), { recursive: true });
    writeFileSync(join(h.home, "a.space"), SPACE);
    const browser = await connect(h.app);
    const ext = await connect(h.app);
    try {
      await browser.request({ t: "chat_history", path: "~/a.space" });
      await browser.request({ t: "chat_send", path: "~/a.space", text: "please approve the change" });
      const ask = await browser.waitFor((m) => m.t === "chat_event" && m.ev.kind === "ui_request", 8000);
      if (ask.t !== "chat_event" || ask.ev.kind !== "ui_request") throw new Error("no ui request");
      const id = ask.ev.request.id;
      const pending = await browser.request({ t: "chat_history", path: "~/a.space" });
      if (pending.t !== "chat_history") throw new Error("no history");
      expect(pending.agent?.state).toBe("asking");

      // the extension takes over the space: the rpc it replaces is killed, so its card must close (ui_done)
      ext.ws.send(
        JSON.stringify({ t: "agent_hello", path: "~/a.space", sessionId: "sess-ext", cwd: join(h.home, "proj"), title: "omp · bound" }),
      );
      await ext.request({ t: "space_exists", path: "~/a.space" });
      const closed = await browser.waitFor((m) => m.t === "chat_event" && m.ev.kind === "ui_done" && m.ev.id === id, 4000);
      expect(closed.t).toBe("chat_event");

      const after = await browser.request({ t: "chat_history", path: "~/a.space" });
      if (after.t !== "chat_history") throw new Error("no history");
      expect(after.agent?.target).toBe("ext:sess-ext");
      expect(after.agent?.state).not.toBe("asking");
    } finally {
      await ext.close();
      await browser.close();
      await h.cleanup();
    }
  });
});

// ---------------------------------------------------------------- conversation on disk

/** A manager whose home/state live in a temp folder, as `loren serve` starts one. */
function chatManager(dir: string, logCap?: number): { agents: SpaceAgents; home: string; stateDir: string } {
  const home = join(dir, "home");
  const stateDir = join(dir, "state");
  mkdirSync(join(home, "proj"), { recursive: true });
  writeFileSync(join(home, "a.space"), SPACE);
  const state = new StateFiles(home, {}, stateDir);
  return { agents: new SpaceAgents({ home, state, idleMs: 0, logCap }), home, stateDir };
}

/** A bound `/space` connection the manager can push to; nothing reads it. */
const silentPeer: AgentPeer = { send: () => {} };

describe("chat history on disk", () => {
  test("the conversation is saved under chats/<sha1[:16]>.jsonl and comes back in a new instance", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "loren-chats-")));
    try {
      const first = chatManager(dir);
      try {
        const path = first.agents.resolvePath("~/a.space");
        first.agents.history("~/a.space", silentPeer);
        first.agents.bindExtension("~/a.space", silentPeer, { sessionId: "s-1", cwd: join(first.home, "proj"), title: "omp · proj" });
        first.agents.extensionEvent("~/a.space", silentPeer, { kind: "user", text: "hello" });
        first.agents.extensionEvent("~/a.space", silentPeer, { kind: "delta", id: "m1", text: "half" });
        first.agents.extensionEvent("~/a.space", silentPeer, { kind: "delta", id: "m1", text: " done" });
        first.agents.extensionEvent("~/a.space", silentPeer, { kind: "message", id: "m1", text: "half done" });
        first.agents.extensionEvent("~/a.space", silentPeer, { kind: "tool", id: "t1", name: "read", status: "end", summary: "path: a" });

        const file = join(first.stateDir, "chats", `${createHash("sha1").update(path).digest("hex").slice(0, 16)}.jsonl`);
        expect(readFileSync(file, "utf8")).toBe(
          [
            JSON.stringify({ kind: "user", text: "hello" }),
            JSON.stringify({ kind: "message", id: "m1", text: "half done" }),
            JSON.stringify({ kind: "tool", id: "t1", name: "read", status: "end", summary: "path: a" }),
            "",
          ].join("\n"),
        );
      } finally {
        first.agents.dispose();
      }

      const second = chatManager(dir);
      try {
        const back = second.agents.history("~/a.space", silentPeer);
        expect(back.events).toEqual([
          { kind: "user", text: "hello" },
          { kind: "message", id: "m1", text: "half done" },
          { kind: "tool", id: "t1", name: "read", status: "end", summary: "path: a" },
        ]);
      } finally {
        second.agents.dispose();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the file is capped at 400 events, deltas are never written, a waiting card is not restored", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "loren-chats-")));
    try {
      const first = chatManager(dir);
      let file = "";
      try {
        const path = first.agents.resolvePath("~/a.space");
        first.agents.history("~/a.space", silentPeer);
        first.agents.bindExtension("~/a.space", silentPeer, { sessionId: "s-1", cwd: join(first.home, "proj"), title: "omp · proj" });
        for (let i = 0; i < 405; i++) first.agents.extensionEvent("~/a.space", silentPeer, { kind: "message", id: `m${i}`, text: `answer ${i}` });
        first.agents.extensionEvent("~/a.space", silentPeer, {
          kind: "ui_request",
          request: { id: "approval:t1", method: "confirm", title: "Approval needed", message: "Waiting for approval in the terminal: bash", readonly: true },
        });

        file = join(first.stateDir, "chats", `${createHash("sha1").update(path).digest("hex").slice(0, 16)}.jsonl`);
        const lines = readFileSync(file, "utf8").trimEnd().split("\n");
        expect(lines).toHaveLength(CHAT_LOG_CAP);
        expect(lines.some((line) => line.includes('"delta"'))).toBe(false);
        expect(lines.at(-1)).toContain('"ui_request"');
      } finally {
        first.agents.dispose();
      }

      const second = chatManager(dir);
      try {
        const back = second.agents.history("~/a.space", silentPeer);
        expect(back.events).toHaveLength(CHAT_LOG_CAP - 1);
        expect(back.events.some((ev) => ev.kind === "ui_request")).toBe(false);
        expect(back.events[0]).toEqual({ kind: "message", id: "m6", text: "answer 6" });
        expect(back.events.at(-1)).toEqual({ kind: "message", id: "m404", text: "answer 404" });
        expect(back.agent).toBeNull(); // no session is bound to the fresh server yet
      } finally {
        second.agents.dispose();
      }
      expect(readFileSync(file, "utf8")).toContain('"ui_request"'); // the dropped card stays a file line until the next write
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a restarted loren serve serves the saved conversation from chat_history", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "loren-chats-")));
    const home = join(dir, "home");
    const stateDir = join(dir, "state");
    const distDir = join(dir, "dist");
    mkdirSync(join(home, "proj"), { recursive: true });
    mkdirSync(distDir, { recursive: true });
    writeFileSync(join(home, "a.space"), SPACE);
    writeFileSync(join(distDir, "index.html"), '<!doctype html><html><head></head><body><div id="app"></div></body></html>');
    writeFileSync(join(distDir, "app.js"), "// test\n");
    writeFileSync(join(distDir, "app.css"), "/* test */\n");
    const opts = { home, stateDir, distDir, buildWeb: false, port: 0, omp: FAKE_OMP, idleMs: 0, watchMs: 50, log: () => {} };
    try {
      const first = await startServer(opts);
      const c1 = await connect(first);
      try {
        await c1.request({ t: "chat_history", path: "~/a.space" });
        await c1.request({ t: "chat_send", path: "~/a.space", text: "remember me" });
        const answer = await c1.waitFor((m) => m.t === "chat_event" && m.ev.kind === "message", 8000);
        if (answer.t !== "chat_event" || answer.ev.kind !== "message") throw new Error("no message");
        expect(answer.ev.text).toBe("echo: remember me");
      } finally {
        await c1.close();
        await first.stop();
      }

      const second = await startServer(opts);
      const c2 = await connect(second);
      try {
        const back = await c2.request({ t: "chat_history", path: "~/a.space" });
        if (back.t !== "chat_history") throw new Error("no history");
        expect(back.agent).toBeNull(); // opening the drawer does not start an omp
        expect(back.events).toContainEqual({ kind: "user", text: "remember me" });
        expect(back.events).toContainEqual({ kind: "message", id: "m1", text: "echo: remember me" });
      } finally {
        await c2.close();
        await second.stop();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a bound session's approvals", () => {
  test("a pending approval is a card without buttons, and the terminal's answer closes it", async () => {
    const h = await harness({ idleMs: 0, watchMs: 50 });
    mkdirSync(join(h.home, "proj"), { recursive: true });
    writeFileSync(join(h.home, "a.space"), SPACE);
    const browser = await connect(h.app);
    const ext = await connect(h.app);
    try {
      ext.ws.send(
        JSON.stringify({ t: "agent_hello", path: "~/a.space", sessionId: "sess-ext", cwd: join(h.home, "proj"), title: "omp · bound" }),
      );
      await ext.request({ t: "space_exists", path: "~/a.space" });
      await browser.request({ t: "chat_history", path: "~/a.space" });

      ext.ws.send(
        JSON.stringify({
          t: "agent_event",
          path: "~/a.space",
          ev: {
            kind: "ui_request",
            request: {
              id: "approval:tool-1",
              method: "confirm",
              title: "Approval needed",
              message: "Waiting for approval in the terminal: bash command: rm -rf build",
              readonly: true,
            },
          },
        }),
      );
      const card = await browser.waitFor((m) => m.t === "chat_event" && m.ev.kind === "ui_request", 4000);
      if (card.t !== "chat_event" || card.ev.kind !== "ui_request") throw new Error("no approval card");
      expect(card.ev.request.readonly).toBe(true);
      expect(card.ev.request.message).toContain("Waiting for approval in the terminal: bash");

      // It is a notice, not a question: the drawer does not claim to need an answer and cannot answer it.
      const pending = await browser.request({ t: "chat_history", path: "~/a.space" });
      if (pending.t !== "chat_history") throw new Error("no history");
      expect(pending.agent?.state).not.toBe("asking");
      const refused = await browser.request({
        t: "chat_ui_answer",
        path: "~/a.space",
        answer: { id: "approval:tool-1", confirmed: true },
      });
      expect(refused.t).toBe("error");
      if (refused.t === "error") expect(refused.code).toBe("stale");

      ext.ws.send(
        JSON.stringify({
          t: "agent_event",
          path: "~/a.space",
          ev: { kind: "ui_done", id: "approval:tool-1" },
        }),
      );
      const closed = await browser.waitFor((m) => m.t === "chat_event" && m.ev.kind === "ui_done", 4000);
      if (closed.t !== "chat_event" || closed.ev.kind !== "ui_done") throw new Error("no ui_done");
      expect(closed.ev.id).toBe("approval:tool-1");
    } finally {
      await ext.close();
      await browser.close();
      await h.cleanup();
    }
  });
});
