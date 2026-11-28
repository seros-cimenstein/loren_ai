import { afterEach, expect, test } from "bun:test";
import { applyOp, emptyLayout, parse, print, resolve, sym, type NodeStmt, type Op } from "../spacedoc";
import { CanvasRequests } from "./canvas-requests";
import type { SpaceHost } from "./host";

const controllers: CanvasRequests[] = [];
afterEach(() => { for (const controller of controllers.splice(0)) controller.destroy(); });

function field(node: NodeStmt, key: string) {
  return node.fields.find(([name]) => name === key)?.[1];
}

function lab() {
  const doc = parse('space "Requests"\nnode source: note "My title" { body: "My material" }\n').doc;
  const layout = emptyLayout();
  layout.nodes.source = { x: 0, y: 0, w: 300, h: 180 };
  let online = true;
  let path = "/tmp/canvas-request-test.space";
  let start: () => Promise<{ target: string; state: "running"; cwd: string }> = async () => ({ target: "agent", state: "running", cwd: "/tmp" });
  const sent: string[] = [];
  const edit = (ops: Op[]) => { for (const op of ops) applyOp(doc, op); return true; };
  const host = {
    online: () => online,
    errorText: (e: unknown) => String(e),
    get: async () => ({ path, rev: "r", lrev: "l", text: print(doc), layout }),
    chat: {
      ensureAgent: () => start(),
      send: (_target: string, text: string) => { sent.push(text); },
      status: () => ({ title: "agent", ready: true, state: "working" }),
    },
  } as unknown as SpaceHost;
  const adapter = { path: () => path, model: () => resolve(doc), layout: () => layout, edit, save: async () => {}, changed: () => {} };
  const controller = new CanvasRequests(host, adapter);
  controllers.push(controller);
  return {
    controller, doc, layout, sent, edit,
    model: () => resolve(doc),
    setOnline: (value: boolean) => { online = value; },
    setPath: (value: string) => { path = value; },
    startWith: (value: typeof start) => { start = value; },
  };
}

test("an offline request remains recoverable on its existing reply without duplicating the thread", async () => {
  const l = lab();
  l.setOnline(false);
  await l.controller.send("source", "Compare these possibilities", "context");
  let m = l.model();
  const reply = [...m.nodes.values()].find((n) => n.kind === "CanvasReply")!;
  expect(field(reply, "status")).toEqual(sym("failed"));
  expect(field(reply, "error")).toContain("offline");
  expect(field(reply, "request")).toBe("Compare these possibilities");
  expect(l.sent).toHaveLength(0);
  const threadIds = [...m.nodes.keys()];
  l.setOnline(true);
  await l.controller.retry(reply.id, "context");
  m = l.model();
  expect([...m.nodes.keys()]).toEqual(threadIds);
  expect(field(m.nodes.get(reply.id)!, "status")).toEqual(sym("working"));
  expect(m.nodes.get("source")?.label).toBe("My title");
  expect(l.sent).toHaveLength(1);
});

test("two retry activations during agent startup cannot send the same request twice", async () => {
  const l = lab();
  l.setOnline(false);
  await l.controller.send("source", "A single operation", "context");
  const reply = [...l.model().nodes.values()].find((n) => n.kind === "CanvasReply")!;
  const gate = Promise.withResolvers<{ target: string; state: "running"; cwd: string }>();
  const entered = Promise.withResolvers<void>();
  l.setOnline(true);
  l.startWith(() => { entered.resolve(); return gate.promise; });
  const first = l.controller.retry(reply.id, "context");
  await entered.promise;
  const second = l.controller.retry(reply.id, "context");
  gate.resolve({ target: "agent", state: "running", cwd: "/tmp" });
  await Promise.all([first, second]);
  expect(l.sent).toHaveLength(1);
});

test("deleting a source while its agent starts leaves a local failure instead of sending a dangling request", async () => {
  const l = lab();
  const gate = Promise.withResolvers<{ target: string; state: "running"; cwd: string }>();
  const entered = Promise.withResolvers<void>();
  l.startWith(() => { entered.resolve(); return gate.promise; });
  const sending = l.controller.send("source", "Use this source", "context");
  await entered.promise;
  l.edit([{ op: "deleteNode", id: "source" }]);
  gate.resolve({ target: "agent", state: "running", cwd: "/tmp" });
  await sending;
  const reply = [...l.model().nodes.values()].find((n) => n.kind === "CanvasReply")!;
  expect(field(reply, "status")).toEqual(sym("failed"));
  expect(field(reply, "error")).toMatch(/source|deleted|gone/i);
  expect(l.sent).toHaveLength(0);
});

test("switching spaces during startup cannot dispatch or change the newly opened space", async () => {
  const l = lab();
  const gate = Promise.withResolvers<{ target: string; state: "running"; cwd: string }>();
  const entered = Promise.withResolvers<void>();
  l.startWith(() => { entered.resolve(); return gate.promise; });
  const sending = l.controller.send("source", "Stay with this space", "context");
  await entered.promise;
  const before = print(l.doc);
  l.setPath("/tmp/another-space.space");
  gate.resolve({ target: "agent", state: "running", cwd: "/tmp" });
  await sending;
  expect(l.sent).toHaveLength(0);
  expect(print(l.doc)).toBe(before);
});
