import { describe, expect, test } from "bun:test";
import { type Doc, type NodeStmt, type Value, applyOp, emptyLayout, isSym, parse, print, resolve } from "./spacedoc";
import {
  DESK_KINDS,
  DeskError,
  answer,
  isDeskKind,
  isFinished,
  markSeen,
  parseStep,
  printStep,
  put,
  status,
  step,
  strike,
} from "./desk";

const SPACE = `space "Desk"
use software
node db: Store "Postgres"
node lock: Store "Lock"
`;

const parseDoc = (src: string): Doc => parse(src).doc;

const nodeAt = (doc: Doc, id: string): NodeStmt | undefined => {
  const s = doc.stmts.find((x) => x.t === "node" && x.id === id);
  return s?.t === "node" ? s : undefined;
};

const value = (doc: Doc, id: string, name: string): Value | undefined =>
  nodeAt(doc, id)?.fields.find(([k]) => k === name)?.[1];

const word = (v: Value | undefined): string | undefined => (isSym(v) ? v.sym : typeof v === "string" ? v : undefined);

describe("desk cards are built in", () => {
  test("every space has the five kinds and the about link", () => {
    const m = resolve(parseDoc(`space "Empty"\n`));
    for (const kind of DESK_KINDS) {
      expect(m.kinds.get(kind)?.card).toBe(kind);
      expect(isDeskKind(kind)).toBe(true);
    }
    expect(isDeskKind("note")).toBe(false);
    expect(m.linkKinds.get("about")).toMatchObject({ arrow: "none", style: "dotted" });
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
  });
});

describe("todo steps", () => {
  test("parse and print round-trip the marker, the owner and the due date", () => {
    expect(parseStep("[ ] Move the schema @omp ~2026-12-01")).toEqual({
      done: false,
      text: "Move the schema",
      owner: "omp",
      due: "2026-12-01",
    });
    expect(parseStep("[x] Check by hand")).toEqual({ done: true, text: "Check by hand" });
    expect(parseStep("no marker")).toEqual({ done: false, text: "no marker" });
    const st = { done: true, text: "Check by hand", owner: "sabetay", due: "2026-12-02" };
    expect(printStep(st)).toBe("[x] Check by hand @sabetay ~2026-12-02");
    expect(parseStep(printStep(st))).toEqual(st);
    expect(parseStep(printStep({ done: false, text: "" }))).toEqual({ done: false, text: "" });
  });
});

describe("put", () => {
  test("a card about a node is linked about, placed next to it and already seen", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const r = put(doc, layout, "risk", "Lock staleness", {
      on: ["lock"],
      body: "A write lock older than 5 s may be lost",
      level: "medium",
    });
    expect(r.card).toBe("r_lock_staleness");
    expect(r.links).toEqual(["lock"]);
    expect(r.frame).toBeUndefined();
    const m = resolve(doc);
    expect(nodeAt(doc, r.card)?.kind).toBe("risk");
    expect(word(value(doc, r.card, "by"))).toBe("omp");
    expect(value(doc, r.card, "seen")).toBe(true);
    expect(word(value(doc, r.card, "level"))).toBe("medium");
    expect(m.edges.find((e) => e.from === r.card && e.to === "lock")?.kind).toBe("about");
    expect(layout.nodes[r.card]).toBeDefined();
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
  });

  test("a card about nothing goes into the Desk frame, made the first time", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const r = put(doc, layout, "todo", "Migration", {
      steps: ["[x] Export the schema @omp", "[ ] Write the script @omp ~2026-12-01", "Check by hand"],
    });
    expect(r.frame).toBe("desk");
    expect(value(doc, r.card, "steps")).toEqual([
      "[x] Export the schema @omp",
      "[ ] Write the script @omp ~2026-12-01",
      "[ ] Check by hand",
    ]);
    const r2 = put(doc, layout, "finding", "Stale cache", { body: "The cache keeps old rows", source: "src/db.ts:10-20" });
    const frame = resolve(doc).frames.get("desk");
    expect(frame?.label).toBe("Desk");
    expect(frame?.members).toEqual([r.card, r2.card]);
    expect(resolve(doc).diags.filter((d) => d.severity === "error")).toEqual([]);
  });

  test("ask turns --body into prompt with options; decision turns it into chosen plus why", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const a = put(doc, layout, "ask", "Auth tokens", {
      body: "JWT or a server session?",
      options: ["JWT", "session"],
      many: true,
    });
    expect(word(value(doc, a.card, "prompt"))).toBe("JWT or a server session?");
    expect(value(doc, a.card, "options")).toEqual(["JWT", "session"]);
    expect(word(value(doc, a.card, "select"))).toBe("many");
    const d = put(doc, layout, "decision", "Database", { body: "Postgres", why: "the team knows it" });
    expect(word(value(doc, d.card, "chosen"))).toBe("Postgres");
    expect(word(value(doc, d.card, "why"))).toBe("the team knows it");
  });
});

describe("isFinished", () => {
  test("struck, answered ask, or a todo with every step ticked (and at least one)", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const todo = put(doc, layout, "todo", "Migration", { steps: ["[ ] one", "[x] two"] });
    expect(isFinished(resolve(doc), todo.card)).toBe(false);
    step(doc, todo.card, 1, true);
    expect(isFinished(resolve(doc), todo.card)).toBe(true);
    const empty = put(doc, layout, "todo", "Empty");
    expect(isFinished(resolve(doc), empty.card)).toBe(false);

    const ask = put(doc, layout, "ask", "Which token?");
    expect(isFinished(resolve(doc), ask.card)).toBe(false);
    answer(doc, ask.card, "JWT");
    expect(word(value(doc, ask.card, "reply"))).toBe("JWT");
    expect(value(doc, ask.card, "answered")).toBe(true);
    expect(isFinished(resolve(doc), ask.card)).toBe(true);

    const found = put(doc, layout, "finding", "Old rows");
    strike(doc, found.card);
    expect(isFinished(resolve(doc), found.card)).toBe(true);
    strike(doc, found.card, true);
    expect(isFinished(resolve(doc), found.card)).toBe(false);

    const risk = put(doc, layout, "risk", "Lock staleness");
    expect(isFinished(resolve(doc), risk.card)).toBe(false);
    expect(isFinished(resolve(doc), "nope")).toBe(false);
  });

  test("checking and answering need the right kind of card and a step that exists", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const todo = put(doc, layout, "todo", "Migration", { steps: ["[ ] one"] });
    expect(() => step(doc, todo.card, 0, true)).toThrow(DeskError);
    expect(() => step(doc, todo.card, 2, true)).toThrow(DeskError);
    const ask = put(doc, layout, "ask", "Which token?");
    expect(() => step(doc, ask.card, 1, true)).toThrow(DeskError);
    expect(() => answer(doc, todo.card, "x")).toThrow(DeskError);
    expect(() => strike(doc, "missing")).toThrow(DeskError);
  });
});

describe("status", () => {
  test("lists open and unseen cards with their current fields, then marks them seen", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const todo = put(doc, layout, "todo", "Migration", { steps: ["[ ] one", "[ ] two"] });
    applyOp(doc, { op: "setNode", id: todo.card, fields: { seen: false } });
    const out = status(doc);
    expect(out).toContain(`todo ${todo.card}`);
    expect(out).toContain("1 open, 1 unseen");
    expect(out).toContain("unseen");
    expect(out).toContain("steps 0/2 done");
    expect(out).toContain("next");

    expect(markSeen(doc)).toEqual([todo.card]);
    expect(value(doc, todo.card, "seen")).toBe(true);
    expect(status(doc)).toContain("1 open, 0 unseen");
    expect(markSeen(doc)).toEqual([]);
  });

  test("a finished card that omp has seen is not listed; an unseen finish is", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const decision = put(doc, layout, "decision", "Postgres");
    strike(doc, decision.card);
    expect(status(doc)).not.toContain(decision.card);

    applyOp(doc, { op: "setNode", id: decision.card, fields: { seen: false } });
    const out = status(doc);
    expect(out).toContain(`decision ${decision.card}`);
    expect(out).toContain("done · unseen");
    expect(out).toContain("chosen");
  });
});

describe("the file stays canonical", () => {
  test("print and parse keep the cards, their steps and the about link", () => {
    const doc = parseDoc(SPACE);
    const layout = emptyLayout();
    const r = put(doc, layout, "todo", "Migration", { on: ["db"], steps: ["[ ] one @omp ~2026-12-01"] });
    const again = parse(print(doc));
    expect(again.errors).toEqual([]);
    const m = resolve(again.doc);
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
    expect(value(again.doc, r.card, "steps")).toEqual(["[ ] one @omp ~2026-12-01"]);
    expect(m.edges.find((e) => e.from === r.card && e.to === "db")?.kind).toBe("about");
  });
});
