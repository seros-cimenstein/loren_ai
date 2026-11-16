import { describe, expect, test } from "bun:test";
import { applyOp, autoPlace, boxSize, edgeKey, emptyLayout, NODE_H, NODE_W, OpError, parse, print, pruneLayout, resolve, sym, tidyLayout, toMermaid, type Layout, type Model } from "./spacedoc";

const SAMPLE = `# Auth overview
space "Auth system"
root "~/projects/auth"
use software

# queues we run
kind Queue {
  shape: store
  color: c4
  fields {
    broker: enum(kafka, nats)!
    retention: number
  }
}
link publishes { arrow: open; style: dashed; to: [Queue] }

node api: Service "Auth API" { owner: "sabetay"; lang: "go" }  # main entry
node q: Queue "Login events" { broker: nats }
node idea "Rate limit?" {
  body: """
line one
line "two"
"""
}

api -publishes-> q
api --> idea "maybe"
frame identity "Identity" { api q }

# end notes
`;

describe("parse/print", () => {
  test("canonical text round-trips with comments, gaps and multi-line strings", () => {
    const { doc, errors } = parse(SAMPLE);
    expect(errors).toEqual([]);
    const out = print(doc);
    expect(out).toBe(SAMPLE);
    expect(print(parse(out).doc)).toBe(out);
    const idea = doc.stmts.find((s) => s.t === "node" && s.id === "idea");
    expect(idea && idea.t === "node" && idea.fields[0][1]).toBe('line one\nline "two"\n');
  });

  test("a syntax error is reported with its line and the rest still parses", () => {
    const { doc, errors } = parse(`node a "A"\nnode b: { oops\nnode c "C"\na --> c\n`);
    expect(errors.length).toBe(1);
    expect(errors[0].line).toBe(2);
    expect(doc.stmts.map((s) => s.t)).toEqual(["node", "node", "edge"]);
  });

  test("negative numbers and edges with a dash do not collide", () => {
    const { doc, errors } = parse(`node a { x: -3 }\nnode b\na -calls-> b\n`);
    expect(errors).toEqual([]);
    expect(doc.stmts[0].t === "node" && doc.stmts[0].fields[0][1]).toBe(-3);
    expect(doc.stmts[2]).toMatchObject({ t: "edge", from: "a", to: "b", kind: "calls" });
  });
});

describe("resolve", () => {
  test("sample has no errors and pack kinds resolve", () => {
    const m = resolve(parse(SAMPLE).doc);
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
    expect(m.kinds.get("Service")?.pack).toBe("software");
    expect(m.kinds.get("Queue")?.shape).toBe("store");
  });

  test("errors and warnings for broken graphs", () => {
    const m = resolve(
      parse(`use study
node a: Concept { progress: maybe }
node a: Concept
node b: Nope
node c: Concept
a -prereq_of-> c
c -prereq_of-> a
a -cites-> c
a --> ghost
frame f { a f }
`).doc,
    );
    const msgs = m.diags.map((d) => `${d.severity}: ${d.msg}`);
    expect(msgs).toContain("error: id 'a' is used twice");
    expect(msgs).toContain("error: node 'b': unknown kind 'Nope'");
    expect(msgs).toContain("error: edge a -> ghost: unknown node 'ghost'");
    expect(msgs).toContain("error: frame 'f' contains itself");
    expect(msgs).toContain("warning: Concept 'a': progress should be one of unseen, learning, known");
    expect(msgs.some((s) => s.startsWith("warning: 'prereq_of' should have no cycles"))).toBe(true);
    expect(msgs).toContain("warning: 'cites' expects to end at Source, not Concept 'c'");
  });
});

describe("ops", () => {
  test("rename updates edges, frames and refs; delete cascades", () => {
    const { doc } = parse(SAMPLE);
    applyOp(doc, { op: "renameNode", id: "api", to: "auth" });
    let m = resolve(doc);
    expect(m.edges.every((e) => e.from === "auth")).toBe(true);
    expect(m.frames.get("identity")?.members).toEqual(["auth", "q"]);
    applyOp(doc, { op: "deleteNode", id: "q" });
    m = resolve(doc);
    expect(m.edges.length).toBe(1);
    expect(m.frames.get("identity")?.members).toEqual(["auth"]);
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
  });

  test("addNode makes unique ids and lands after the last node", () => {
    const { doc } = parse(SAMPLE);
    expect(applyOp(doc, { op: "addNode", kind: "Service", label: "Auth API" })).toBe("auth_api");
    expect(applyOp(doc, { op: "addNode", kind: "Service", label: "Auth API" })).toBe("auth_api_2");
    expect(applyOp(doc, { op: "addNode", kind: "note", label: "frame" })).toBe("n_frame");
    const kinds = doc.stmts.map((s) => s.t);
    expect(kinds.lastIndexOf("node")).toBeLessThan(kinds.indexOf("edge"));
    expect(() => applyOp(doc, { op: "addLink", from: "auth_api", to: "nowhere" })).toThrow(OpError);
  });

  test("setKind on a pack kind starts from the pack definition", () => {
    const { doc } = parse(`use software\n`);
    applyOp(doc, { op: "setKind", name: "Service", props: { color: sym("c3") } });
    const m = resolve(doc);
    expect(m.kinds.get("Service")).toMatchObject({ color: "c3", shape: "box", pack: undefined });
    expect(m.kinds.get("Service")?.fields.map((f) => f.name)).toContain("owner");
  });

  test("first layout keeps each frame's members apart from other frames and loose nodes", () => {
    const doc = parse(`node a\nnode b\nnode c\nnode d\nnode e\na --> c\nb --> d\nc --> e\nframe f1 { a b }\nframe f2 { c d }\n`).doc;
    const m = resolve(doc);
    const l = emptyLayout();
    autoPlace(m, l);
    const box = (ids: string[]) => ({ y0: Math.min(...ids.map((i) => l.nodes[i].y)), y1: Math.max(...ids.map((i) => l.nodes[i].y)) });
    const f1 = box(["a", "b"]),
      f2 = box(["c", "d"]),
      loose = box(["e"]);
    for (const [p, q] of [[f1, f2], [f1, loose], [f2, loose]]) expect(p.y1 + NODE_H <= q.y0 || q.y1 + NODE_H <= p.y0).toBe(true);
  });

  test("ops on an empty doc produce a canonical file", () => {
    const doc = parse("").doc;
    applyOp(doc, { op: "addNode", kind: "note", label: "First" });
    applyOp(doc, { op: "setTitle", title: "T" });
    applyOp(doc, { op: "use", pack: "project", on: true });
    applyOp(doc, { op: "setKind", name: "Idea", props: { shape: sym("pill") } });
    applyOp(doc, { op: "addNode", kind: "Idea", label: "Second" });
    applyOp(doc, { op: "addLink", from: "first", to: "second", kind: "blocks" });
    expect(print(doc)).toBe(`space "T"\nuse project\n\nkind Idea { shape: pill }\n\nnode first "First"\nnode second: Idea "Second"\n\nfirst -blocks-> second\n`);
  });
});

describe("layout", () => {
  test("autoPlace lays out ranks and never overlaps", () => {
    const m = resolve(parse(SAMPLE).doc);
    const l = emptyLayout();
    expect(autoPlace(m, l).sort()).toEqual(["api", "idea", "q"]);
    expect(l.nodes.q.y).toBeGreaterThan(l.nodes.api.y);
    const doc = parse(SAMPLE).doc;
    for (let i = 0; i < 12; i++) applyOp(doc, { op: "addNode", kind: "note", label: `n${i}` });
    applyOp(doc, { op: "addLink", from: "api", to: "n0" });
    const m2 = resolve(doc);
    autoPlace(m2, l);
    const ps = Object.values(l.nodes);
    expect(ps.length).toBe(15);
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++)
        expect(Math.abs(ps[i].x - ps[j].x) >= NODE_W || Math.abs(ps[i].y - ps[j].y) >= NODE_H).toBe(true);
  });

  test("tidyLayout removes avoidable crossings and bends long links through the ranks", () => {
    // doc order a b / c d with a->d, b->c crosses; a layered drawing without crossings exists
    const m = resolve(parse(`node a\nnode b\nnode c\nnode d\na --> d\nb --> c\n`).doc);
    const l = emptyLayout();
    tidyLayout(m, l);
    const crosses = (p: string, q: string, r: string, s: string) => (l.nodes[p].x - l.nodes[r].x) * (l.nodes[q].x - l.nodes[s].x) < 0;
    expect(crosses("a", "d", "b", "c")).toBe(false);
    // a -> b -> c plus a -> c: the long link gets a bend point on b's rank, beside b
    const m2 = resolve(parse(`node a\nnode b\nnode c\na --> b\nb --> c\na --> c\n`).doc);
    const l2 = emptyLayout();
    tidyLayout(m2, l2);
    const bend = l2.edges?.[edgeKey({ from: "a", to: "c", kind: "" })];
    expect(bend?.length).toBe(1);
    expect(bend![0].y).toBe(l2.nodes.b.y);
    expect(Math.abs(bend![0].x - l2.nodes.b.x)).toBeGreaterThan(NODE_W / 2);
    // deleting the link drops its bend points
    const doc = parse(`node a\nnode b\nnode c\na --> b\nb --> c\na --> c\n`).doc;
    applyOp(doc, { op: "deleteLink", from: "a", to: "c", kind: "" });
    pruneLayout(resolve(doc), l2);
    expect(l2.edges?.[edgeKey({ from: "a", to: "c", kind: "" })]).toBeUndefined();
  });

  test("tidyLayout keeps the crossing count of a bigger graph at its minimum", () => {
    // two interleaved chains: naive doc order crosses at every rank
    const src = `node a1\nnode b1\nnode a2\nnode b2\nnode a3\nnode b3\nnode b4\nnode a4\na1 --> a2\na2 --> a3\na3 --> a4\nb1 --> b2\nb2 --> b3\nb3 --> b4\n`;
    const m = resolve(parse(src).doc);
    const l = emptyLayout();
    tidyLayout(m, l);
    for (const [p, q] of [["1", "2"], ["2", "3"], ["3", "4"]]) expect((l.nodes["a" + p].x - l.nodes["b" + p].x) * (l.nodes["a" + q].x - l.nodes["b" + q].x)).toBeGreaterThan(0);
  });

  test("cards of any size never overlap after tidy or autoPlace, and resized sizes survive a tidy", () => {
    const doc = parse(`node a "A"\nnode p: image "Photo" { src: "x.png" }\nnode c: code "Snippet" { body: "x" }\nnode n: note "Idea"\na --> p\na --> c\np --> n\n`).doc;
    const m = resolve(doc);
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
    expect(m.kinds.get("image")?.card).toBe("image");
    const l = emptyLayout();
    l.nodes.p = { x: 0, y: 0, w: 600, h: 400 }; // resized photo
    tidyLayout(m, l);
    expect(l.nodes.p.w).toBe(600);
    applyOp(doc, { op: "addNode", kind: "weblink", label: "Docs", fields: { url: "https://example.com" } });
    applyOp(doc, { op: "addLink", from: "n", to: "docs" });
    const m2 = resolve(doc);
    autoPlace(m2, l);
    const ids = [...m2.nodes.keys()];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const [a, b] = [ids[i], ids[j]];
        const sa = boxSize(m2, l, a),
          sb = boxSize(m2, l, b);
        const apart = Math.abs(l.nodes[a].x - l.nodes[b].x) >= (sa.w + sb.w) / 2 || Math.abs(l.nodes[a].y - l.nodes[b].y) >= (sa.h + sb.h) / 2;
        expect(apart).toBe(true);
      }
  });
});

test("mermaid export", () => {
  const out = toMermaid(resolve(parse(SAMPLE).doc));
  expect(out).toContain('subgraph n_identity["Identity"]');
  expect(out).toContain('n_q[("Login events")]');
  expect(out).toContain('n_api -.->|"publishes"| n_q');
  expect(out).toContain('n_api -->|"maybe"| n_idea');
});

describe("study layout", () => {
  const STUDY = `space "Physics"
use study

node subject: Subject "Physics"
node intro: Concept "Intro" { progress: known }
node speed: Concept "Speed"
node accel: Concept "Acceleration"
node vectors: Concept "Vectors"
node ask_intro: Check "Why does it move?" { ask: "Why?"; type: explain }
node probe: Wonder "Where does the noise come from?"
node margin: note "a margin note"

intro -prereq_of-> speed
speed -prereq_of-> accel
ask_intro -checks-> intro
ask_intro -branches_to-> vectors
frame kinematics { accel vectors }
`;

  const studyModel = () => {
    const m = resolve(parse(STUDY).doc);
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
    return m;
  };

  const apart = (m: Model, l: Layout) => {
    const ids = [...m.nodes.keys()];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const [a, b] = [ids[i], ids[j]];
        const sa = boxSize(m, l, a),
          sb = boxSize(m, l, b);
        const clear = Math.abs(l.nodes[a].x - l.nodes[b].x) >= (sa.w + sb.w) / 2 || Math.abs(l.nodes[a].y - l.nodes[b].y) >= (sa.h + sb.h) / 2;
        expect(clear).toBe(true);
      }
  };

  test("the learning tree grows down, peers share a band and checks sit beside their concept", () => {
    const m = studyModel();
    const l = emptyLayout();
    autoPlace(m, l);
    expect(l.nodes.subject.y).toBeLessThan(l.nodes.intro.y);
    expect(l.nodes.intro.y).toBeLessThan(l.nodes.speed.y);
    expect(l.nodes.speed.y).toBeLessThan(l.nodes.accel.y);
    // a check is material, not depth: same row as the concept it belongs to
    expect(l.nodes.ask_intro.y).toBe(l.nodes.intro.y);
    expect(l.nodes.ask_intro.x).toBeGreaterThan(l.nodes.intro.x);
    // a question's branch hangs below the question, in a lane of its own
    expect(l.nodes.vectors.y).toBe(l.nodes.speed.y);
    expect(l.nodes.vectors.y).toBeGreaterThan(l.nodes.ask_intro.y);
    expect(l.nodes.vectors.x).toBeGreaterThan(l.nodes.ask_intro.x);
    // the wonder wall is not a prerequisite layer: it sits below the tree
    expect(l.nodes.probe.y).toBeGreaterThan(l.nodes.accel.y);
    apart(m, l);
  });

  test("frames do not order the layers", () => {
    const m = studyModel();
    const l = emptyLayout();
    autoPlace(m, l);
    // kinematics holds the deepest concept and its branch peer, in that written order
    expect(l.nodes.speed.y).toBeLessThan(l.nodes.accel.y);
    expect(l.nodes.intro.y).toBeLessThan(l.nodes.speed.y);
  });

  test("resized cards keep their size and never overlap after an explicit tidy", () => {
    const m = studyModel();
    const l = emptyLayout();
    l.nodes.ask_intro = { x: 0, y: 0, w: 620, h: 460 };
    tidyLayout(m, l);
    expect(l.nodes.ask_intro.w).toBe(620);
    expect(l.nodes.ask_intro.h).toBe(460);
    expect(l.nodes.ask_intro.y).toBe(l.nodes.intro.y);
    apart(m, l);
  });

  test("a differently sized peer added later keeps its existing sibling's band", () => {
    const doc = parse(`use study
node subject: Subject "Study"
node intro: Concept "Intro"
node child: Concept "Child"
intro -prereq_of-> child
`).doc;
    const l = emptyLayout();
    autoPlace(resolve(doc), l);
    const child = { ...l.nodes.child };
    applyOp(doc, { op: "addNode", id: "peer", kind: "Door", label: "Peer", fields: { teaser: "Another angle?", leads: "later" } });
    applyOp(doc, { op: "addLink", from: "intro", to: "peer", kind: "opens" });
    const m = resolve(doc);
    autoPlace(m, l);
    expect(l.nodes.child).toEqual(child);
    expect(l.nodes.peer.y).toBe(child.y);
    apart(m, l);
  });

  test("autoPlace adds cards at tree positions and never moves a card the learner placed", () => {
    const m = studyModel();
    const l = emptyLayout();
    autoPlace(m, l);
    const intro = { ...l.nodes.intro };
    l.nodes.speed = { x: 900, y: 700 };
    const doc = parse(STUDY).doc;
    applyOp(doc, { op: "addNode", kind: "note", label: "side thought", fields: { body: "later" } });
    applyOp(doc, { op: "addLink", from: "side_thought", to: "intro", kind: "about" });
    const m2 = resolve(doc);
    expect(autoPlace(m2, l)).toEqual(["side_thought"]);
    expect(l.nodes.speed).toEqual({ x: 900, y: 700 });
    expect(l.nodes.intro).toEqual(intro);
    // the new note is about-material: same band as its concept
    expect(l.nodes.side_thought.y).toBe(l.nodes.intro.y);
  });
});
