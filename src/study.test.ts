import { describe, expect, test } from "bun:test";
import { type Doc, type NodeStmt, type Value, applyOp, emptyLayout, isSym, parse, resolve } from "./spacedoc";
import {
  StudyError,
  answer,
  check,
  door,
  far,
  fringe,
  grade,
  localDate,
  pass,
  planText,
  reveal,
  settingsOf,
  startStudy,
  status,
  wonder,
} from "./study";

const PLAN = `space "Plan: Physics"
use study

node motion: Concept "Motion" { summary: "how things move" }
node intro: Concept "Intro"
node speed: Concept "Speed"
node accel: Concept "Acceleration"
frame kinematics "Kinematics" { motion speed accel }

motion -prereq_of-> speed
speed -prereq_of-> accel
`;

const SPACE = `space "Physics"
use study

node subject: Subject "Physics" { strictness: normal; mode: plan }
node motion: Concept "Motion" { progress: known; lit: "2026-11-01"; order: 1 }
`;

const parseDoc = (src: string): Doc => parse(src).doc;

const nodeAt = (doc: Doc, id: string): NodeStmt | undefined => {
  const s = doc.stmts.find((x) => x.t === "node" && x.id === id);
  return s?.t === "node" ? s : undefined;
};

const value = (doc: Doc, id: string, name: string): Value | undefined =>
  nodeAt(doc, id)?.fields.find(([k]) => k === name)?.[1];

const word = (v: Value | undefined): string | undefined => (isSym(v) ? v.sym : typeof v === "string" ? v : undefined);

/** Writes the learner's answer onto a check card, as the canvas does before it asks omp to grade it. */
const reply = (doc: Doc, id: string, answer: string) =>
  applyOp(doc, { op: "setNode", id, fields: { reply: answer } });

describe("study fringe", () => {
  test("only unrevealed plan concepts whose prerequisites are all known", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    expect(fringe(space, plan)).toEqual([
      { id: "intro", label: "Intro" },
      { id: "speed", label: "Speed" },
    ]);

    const layout = emptyLayout();
    reveal(space, layout, plan, "speed");
    expect(fringe(space, plan)).toEqual([{ id: "intro", label: "Intro" }]);

    pass(space, layout, plan, "speed", { prior: true, today: "2026-11-02" });
    expect(fringe(space, plan)).toEqual([
      { id: "intro", label: "Intro" },
      { id: "accel", label: "Acceleration" },
    ]);
  });
});

describe("study doors and reveal", () => {
  test("a door names the plan concept and opens from its known prerequisites", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    const res = door(space, layout, plan, "speed", "Why does speed never go backwards?");
    expect(res.door).toBe("door_speed");
    expect(res.links).toEqual(["motion"]);
    const d = nodeAt(space, "door_speed")!;
    expect(d.kind).toBe("Door");
    expect(d.label).toBe("?");
    expect(word(value(space, "door_speed", "teaser"))).toBe("Why does speed never go backwards?");
    expect(word(value(space, "door_speed", "leads"))).toBe("speed");
    expect(resolve(space).edges.some((e) => e.from === "motion" && e.to === "door_speed" && e.kind === "opens")).toBe(true);
    expect(layout.nodes.door_speed).toBeDefined();
  });

  test("reveal makes the plan label, links revealed prerequisites, uses the plan region and removes the door", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    door(space, layout, plan, "speed", "teaser");
    const res = reveal(space, layout, plan, "speed");
    expect(res).toMatchObject({ concept: "speed", frame: "kinematics", createdFrame: true, removedDoor: true, links: ["motion"] });
    const n = nodeAt(space, "speed")!;
    expect(n.kind).toBe("Concept");
    expect(n.label).toBe("Speed");
    expect(word(value(space, "speed", "progress"))).toBe("learning");
    expect(nodeAt(space, "speed")!.fields.some(([k]) => k === "summary")).toBe(false);
    expect(nodeAt(space, "door_speed")).toBeUndefined();
    expect(resolve(space).edges.some((e) => e.from === "motion" && e.to === "speed" && e.kind === "prereq_of")).toBe(true);
    const frame = space.stmts.find((s) => s.t === "frame" && s.id === "kinematics");
    expect(frame && frame.t === "frame" && frame.members).toEqual(["speed"]);
    expect(frame && frame.t === "frame" && frame.label).toBe("Kinematics");
    expect(resolve(space).diags.filter((d) => d.severity === "error")).toEqual([]);
  });

  test("reveal joins an existing region frame", () => {
    const space = parseDoc(`space "Physics"
use study

node motion: Concept "Motion" { progress: known }
frame kinematics "Kinematics" { motion }
`);
    reveal(space, emptyLayout(), parseDoc(PLAN), "speed");
    const frame = resolve(space).frames.get("kinematics")!;
    expect(frame.members).toEqual(["motion", "speed"]);
  });

  test("reveal keeps the door guess as the concept's first answer and moves its card along", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    door(space, layout, plan, "speed", "Why does speed never go backwards?");
    const guess = check(space, layout, "door_speed", { type: "guess", ask: "Your guess?" });
    reply(space, guess.check, "how far you go in a time");
    // the skill reveals before grading the guess, so the answer has to survive an ungraded card
    reveal(space, layout, plan, "speed");
    expect(word(value(space, "speed", "first"))).toBe("how far you go in a time");
    expect(nodeAt(space, guess.check)).toBeDefined();
    expect(resolve(space).edges.some((e) => e.from === guess.check && e.to === "speed" && e.kind === "checks")).toBe(true);
    expect(resolve(space).edges.some((e) => e.from === guess.check && e.to === "door_speed")).toBe(false);
    grade(space, guess.check, "passed", "the distance-over-time idea is right", { today: "2026-11-02" });
    expect(word(value(space, "speed", "first"))).toBe("how far you go in a time");
    expect(word(value(space, "speed", "mine"))).toBeUndefined(); // a guess is not a later explanation
    expect(() => pass(space, layout, plan, "speed", { today: "2026-11-02" })).toThrow(/normal needs 2/);
    expect(resolve(space).diags.filter((x) => x.severity === "error")).toEqual([]);
  });

  test("a concept already in the space cannot be revealed or doored again", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    expect(() => reveal(space, emptyLayout(), plan, "motion")).toThrow(StudyError);
    expect(() => door(space, emptyLayout(), plan, "motion", "?")).toThrow(StudyError);
  });

  test("a door and its reveal carry the branch from the question that started the detour", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    const q = check(space, layout, "motion", { type: "explain", ask: "Why does speed never go backwards?" });
    const made = door(space, layout, plan, "speed", "Where does speed come from?", { from: q.check });
    const branchTo = (to: string) => resolve(space).edges.filter((e) => e.kind === "branches_to" && e.to === to);
    expect(branchTo(made.door).map((e) => e.from)).toEqual([q.check]);
    // asking again does not duplicate the branch
    door(space, layout, plan, "speed", "Where does speed come from?", { from: q.check });
    expect(branchTo(made.door).length).toBe(1);
    const w = wonder(space, layout, "Where does the noise come from?");
    door(space, layout, plan, "speed", "Where does speed come from?", { from: w.wonder });
    expect(branchTo(made.door).map((e) => e.from)).toEqual([q.check, w.wonder]);

    const at = { ...layout.nodes[made.door] };
    const res = reveal(space, layout, plan, "speed");
    expect(res.removedDoor).toBe(true);
    const m = resolve(space);
    // both branches point at the revealed concept and nothing still points at the gone door
    expect(m.edges.some((e) => e.kind === "branches_to" && e.from === q.check && e.to === "speed")).toBe(true);
    expect(m.edges.some((e) => e.kind === "branches_to" && e.from === w.wonder && e.to === "speed")).toBe(true);
    expect(m.edges.some((e) => e.kind === "branches_to" && (e.from === made.door || e.to === made.door))).toBe(false);
    expect(m.diags.filter((d) => d.severity === "error")).toEqual([]);
    // the concept takes the door's place instead of jumping elsewhere
    expect(layout.nodes.speed).toEqual(at);
    // a check added after the reveal sits beside the concept where it now is
    const later = check(space, layout, "speed", { type: "explain", ask: "What is speed?" });
    expect(layout.nodes[later.check].y).toBe(layout.nodes.speed.y);
    expect(layout.nodes[later.check].x).toBeGreaterThan(layout.nodes.speed.x);
  });

  test("reveal can start a branch when the space had no door, and refuses an origin that is not there", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    const q = check(space, layout, "motion", { type: "explain", ask: "What is speed?" });
    reveal(space, layout, plan, "speed", { from: q.check });
    expect(resolve(space).edges.some((e) => e.kind === "branches_to" && e.from === q.check && e.to === "speed")).toBe(true);

    const other = parseDoc(SPACE);
    const l2 = emptyLayout();
    expect(() => door(other, l2, plan, "speed", "?", { from: "ghost" })).toThrow(/no card 'ghost'/);
    expect(() => reveal(other, l2, plan, "speed", { from: "ghost" })).toThrow(/no card 'ghost'/);
    expect(() => door(other, l2, plan, "speed", "?", { from: "subject" })).toThrow(/branch starts at a Concept, Check or Wonder/);
    // a refused origin leaves the space untouched
    expect(nodeAt(other, "door_speed")).toBeUndefined();
    expect(nodeAt(other, "speed")).toBeUndefined();
  });
});

describe("study checks and the gate", () => {
  const gateDoc = (strictness: string) =>
    parseDoc(`space "S"
use study

node subject: Subject "S" { strictness: ${strictness}; mode: plan }
node force: Concept "Force" { progress: learning }
`);

  const passed = (doc: Doc, id: string, today: string) => {
    reply(doc, id, "my answer, in my own words");
    return grade(doc, id, "passed", "solid step", { today });
  };

  test("check cards link to the concept and number up", () => {
    const d = gateDoc("gentle");
    const a = check(d, emptyLayout(), "force", { type: "explain", ask: "Why does a push change motion?" });
    const b = check(d, emptyLayout(), "force", { type: "quiz", ask: "Pick one", options: ["mass", "weight"] });
    expect(a.check).toBe("check_force_1");
    expect(b.check).toBe("check_force_2");
    expect(word(value(d, "check_force_1", "status"))).toBe("open");
    expect(value(d, "check_force_2", "options")).toEqual(["mass", "weight"]);
    expect(resolve(d).edges.some((e) => e.from === "check_force_1" && e.to === "force" && e.kind === "checks")).toBe(true);
  });

  test("a select-all check keeps its options and asks for many picks", () => {
    const d = gateDoc("gentle");
    const c = check(d, emptyLayout(), "force", { type: "quiz", ask: "Select all the true ones", options: ["a", "b", "c"], many: true });
    expect(word(value(d, c.check, "select"))).toBe("many");
    expect(() => check(d, emptyLayout(), "force", { type: "quiz", ask: "?", many: true })).toThrow(StudyError);
    expect(resolve(d).diags.filter((x) => x.severity === "error")).toEqual([]);
  });

  test("gentle needs one passed check of any type", () => {
    const d = gateDoc("gentle");
    const c = check(d, emptyLayout(), "force", { type: "quiz", ask: "Which?" });
    expect(() => pass(d, emptyLayout(), undefined, "force")).toThrow(/gentle needs 1 passed check/);
    passed(d, c.check, "2026-11-10");
    const r = pass(d, emptyLayout(), undefined, "force", { today: "2026-11-10" });
    expect(r.order).toBe(1);
    expect(r.lit).toBe("2026-11-10");
    expect(word(value(d, "force", "progress"))).toBe("known");
  });

  test("normal needs two passed checks of different types", () => {
    const d = gateDoc("normal");
    const a = check(d, emptyLayout(), "force", { type: "explain", ask: "Explain it" });
    const b = check(d, emptyLayout(), "force", { type: "solve", ask: "Solve it" });
    passed(d, a.check, "2026-11-10");
    expect(() => pass(d, emptyLayout(), undefined, "force")).toThrow(/normal needs 2 passed checks of different types/);
    passed(d, b.check, "2026-11-10");
    expect(pass(d, emptyLayout(), undefined, "force", { prior: false }).concept).toBe("force");
  });

  test("same type twice does not open the normal gate", () => {
    const d = gateDoc("normal");
    for (const type of ["explain", "explain"] as const) {
      const c = check(d, emptyLayout(), "force", { type, ask: "Explain it" });
      passed(d, c.check, "2026-11-10");
    }
    expect(() => pass(d, emptyLayout(), undefined, "force")).toThrow(/2 passed checks of different types/);
  });

  test("a guess may sit on a door but never counts towards the gate", () => {
    const d = parseDoc(`space "S"
use study

node subject: Subject "S" { strictness: gentle; mode: plan }
node force: Concept "Force" { progress: learning }
node door_mass: Door "?" { teaser: "Why is a full trolley harder to start?"; leads: mass }
`);
    const onDoor = check(d, emptyLayout(), "door_mass", { type: "guess", ask: "Your guess?" });
    expect(onDoor.check).toBe("check_door_mass_1");
    expect(() => check(d, emptyLayout(), "door_mass", { type: "quiz", ask: "Pick" })).toThrow(StudyError);
    const g = check(d, emptyLayout(), "force", { type: "guess", ask: "Guess first" });
    passed(d, g.check, "2026-11-10");
    expect(() => pass(d, emptyLayout(), undefined, "force")).toThrow(/gentle needs 1 passed check/);
    expect(resolve(d).diags.filter((x) => x.severity === "error")).toEqual([]);
  });

  test("strict needs three types including apply, passed on two different days", () => {
    const d = gateDoc("strict");
    const explain = check(d, emptyLayout(), "force", { type: "explain", ask: "Explain it" });
    const solve = check(d, emptyLayout(), "force", { type: "solve", ask: "Solve it" });
    const quiz = check(d, emptyLayout(), "force", { type: "quiz", ask: "Pick one" });
    for (const c of [explain, solve, quiz]) passed(d, c.check, "2026-11-10");
    expect(() => pass(d, emptyLayout(), undefined, "force")).toThrow(/one of them an apply check/);

    const apply = check(d, emptyLayout(), "force", { type: "apply", ask: "Use it somewhere new" });
    passed(d, apply.check, "2026-11-10");
    expect(() => pass(d, emptyLayout(), undefined, "force")).toThrow(/2 different days/);

    grade(d, apply.check, "passed", "now it transfers", { today: "2026-11-11" });
    expect(pass(d, emptyLayout(), undefined, "force", { today: "2026-11-11" }).lit).toBe("2026-11-11");
  });

  test("--prior skips the rule", () => {
    const d = gateDoc("strict");
    const r = pass(d, emptyLayout(), undefined, "force", { prior: true, today: "2026-11-10" });
    expect(r.concept).toBe("force");
    expect(word(value(d, "force", "progress"))).toBe("known");
  });

  test("a passed card with no answer on it is not gate evidence", () => {
    const d = gateDoc("gentle");
    const c = check(d, emptyLayout(), "force", { type: "explain", ask: "Why does a push change motion?" });
    grade(d, c.check, "passed", "solid step", { today: "2026-11-10" });
    expect(() => pass(d, emptyLayout(), undefined, "force")).toThrow(/no answer on them/);
    reply(d, c.check, "a force changes how motion changes");
    const r = pass(d, emptyLayout(), undefined, "force", { today: "2026-11-10" });
    expect(r.concept).toBe("force");
    // the answer arrived after the verdict: lighting the concept still puts it in the growth mirror
    expect(word(value(d, "force", "first"))).toBe("a force changes how motion changes");
    expect(word(value(d, "force", "mine"))).toBe("a force changes how motion changes");
  });

  test("grading keeps the first answer and moves the latest explanation", () => {
    const d = gateDoc("gentle");
    const first = check(d, emptyLayout(), "force", { type: "explain", ask: "What is force?" });
    reply(d, first.check, "a push or a pull");
    grade(d, first.check, "passed", "that is the idea", { today: "2026-11-10" });
    expect(word(value(d, "force", "first"))).toBe("a push or a pull");
    expect(word(value(d, "force", "mine"))).toBe("a push or a pull");

    const later = check(d, emptyLayout(), "force", { type: "solve", ask: "Which force moves a 2 kg cart at 3 m/s²?" });
    reply(d, later.check, "6 newtons, from mass times acceleration");
    grade(d, later.check, "not_yet", "the number is right; say what the force does", { today: "2026-11-11" });
    expect(word(value(d, "force", "first"))).toBe("a push or a pull"); // the first answer stays put
    expect(word(value(d, "force", "mine"))).toBe("6 newtons, from mass times acceleration"); // an attempt also counts

    const guess = check(d, emptyLayout(), "force", { type: "guess", ask: "What would happen without force?" });
    reply(d, guess.check, "things keep moving forever");
    grade(d, guess.check, "passed", "you have the idea", { today: "2026-11-11" });
    expect(word(value(d, "force", "first"))).toBe("a push or a pull");
    expect(word(value(d, "force", "mine"))).toBe("6 newtons, from mass times acceleration"); // a guess never replaces it
  });

  test("grade records status, day and feedback", () => {
    const d = gateDoc("gentle");
    const c = check(d, emptyLayout(), "force", { type: "sketch", ask: "Draw the forces" });
    grade(d, c.check, "not_yet", "the arrow points the wrong way", { today: "2026-11-09" });
    expect(word(value(d, c.check, "status"))).toBe("not_yet");
    expect(word(value(d, c.check, "on"))).toBe("2026-11-09");
    expect(word(value(d, c.check, "feedback"))).toBe("the arrow points the wrong way");
  });
});

describe("study pass", () => {
  test("orders lit concepts and folds the new fringe in", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    reveal(space, layout, plan, "intro");
    const a = pass(space, layout, plan, "intro", { prior: true, today: "2026-11-02" });
    expect(a.order).toBe(2); // motion is 1
    expect(a.fringe.map((f) => f.id)).toEqual(["speed"]);
    expect(a.regions).toEqual([]);
    reveal(space, layout, plan, "speed");
    const b = pass(space, layout, plan, "speed", { prior: true, today: "2026-11-03" });
    expect(b.order).toBe(3);
    expect(b.lit).toBe("2026-11-03");
    expect(b.regions).toEqual([]); // acceleration is a plan member still unrevealed
  });

  test("a region closes only when every plan member is known", () => {
    const space = parseDoc(`space "Physics"
use study

node subject: Subject "Physics" { strictness: gentle; mode: plan }
node motion: Concept "Motion" { progress: learning }
frame kinematics "Kinematics" { motion }
`);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    reveal(space, layout, plan, "speed");
    expect(pass(space, layout, plan, "speed", { prior: true, today: "2026-11-02" }).regions).toEqual([]);
    // every revealed member is known, but the plan still holds Acceleration: the region stays open
    expect(pass(space, layout, plan, "motion", { prior: true, today: "2026-11-02" }).regions).toEqual([]);
    const regionsLine = status(space, plan).split("\n").find((l) => l.startsWith("regions:"))!;
    expect(regionsLine).toContain('"Kinematics" open');
    expect(regionsLine).not.toContain("Acceleration"); // a hidden plan member is never listed

    reveal(space, layout, plan, "accel");
    const res = pass(space, layout, plan, "accel", { prior: true, today: "2026-11-03" });
    expect(res.regions).toEqual([{ id: "kinematics", label: "Kinematics" }]);
    const done = value(space, "subject", "done");
    expect(Array.isArray(done) ? done.map((v) => word(v)) : []).toEqual(["kinematics"]);
    expect(status(space, plan)).toContain('regions: "Kinematics" done');
  });

  test("refuses a known concept and a space with no plan still works", () => {
    const space = parseDoc(SPACE);
    expect(() => pass(space, emptyLayout(), undefined, "motion")).toThrow(/already known/);
    expect(() => pass(space, emptyLayout(), undefined, "nope")).toThrow(StudyError);
  });
});

describe("study new, wonders, far neighbours and status", () => {
  test("new turns a plain space into a study space and refuses a second Subject", () => {
    const d = parseDoc(`space "Auth"
node api "Auth API"
`);
    expect(resolve(d).diags.filter((x) => x.severity === "error")).toEqual([]);
    expect(startStudy(d, { subject: "Physics", about: "matter and motion", mode: "grow", strictness: "strict" })).toBe("subject");
    const s = settingsOf(d);
    expect(s.label).toBe("Physics");
    expect(s.about).toBe("matter and motion");
    expect(s.strictness).toBe("strict");
    expect(s.mode).toBe("grow");
    expect(d.stmts.some((x) => x.t === "use" && x.packs.includes("study"))).toBe(true);
    expect(resolve(d).diags.filter((x) => x.severity === "error")).toEqual([]);
    expect(() => startStudy(d, { subject: "Again" })).toThrow(/already has a Subject/);
  });

  test("the plan file starts empty with the pack", () => {
    const text = planText("Physics");
    expect(text).toContain('space "Plan: Physics"');
    expect(text).toContain("use study");
    const p = parseDoc(text);
    expect(resolve(p).diags.filter((d) => d.severity === "error")).toEqual([]);
  });

  test("wonders land on the wonder wall and can be answered", () => {
    const d = parseDoc(SPACE);
    const layout = emptyLayout();
    const w = wonder(d, layout, "Why is the sky blue?");
    expect(w.frame).toBe("wonders");
    const wall = resolve(d).frames.get("wonders")!;
    expect(wall.label).toBe("Wonder wall");
    expect(wall.members).toEqual([w.wonder]);
    const second = wonder(d, layout, "Where does lightning come from?");
    expect(resolve(d).frames.get("wonders")!.members).toEqual([w.wonder, second.wonder]);
    answer(d, w.wonder, "Scattering.");
    expect(value(d, w.wonder, "answered")).toBe(true);
    expect(word(value(d, w.wonder, "answer"))).toBe("Scattering.");
  });

  test("far neighbours link to the concept they widen", () => {
    const d = parseDoc(SPACE);
    const id = far(d, emptyLayout(), "motion", "Sailing", "Tacking is motion under sail.", { from: "sport" });
    expect(nodeAt(d, id)!.kind).toBe("Far");
    expect(word(value(d, id, "from"))).toBe("sport");
    expect(resolve(d).edges.some((e) => e.from === id && e.to === "motion" && e.kind === "example_of")).toBe(true);
  });

  test("status shows settings, trail, regions, checks, wonders and fringe", () => {
    const space = parseDoc(SPACE);
    const plan = parseDoc(PLAN);
    const layout = emptyLayout();
    reveal(space, layout, plan, "speed");
    check(space, layout, "motion", { type: "apply", ask: "Throw something" });
    wonder(space, layout, "what is mass?");
    const out = status(space, plan);
    expect(out).toContain('subject "Physics" · normal · plan');
    expect(out).toContain("trail: 1. Motion (2026-11-01)");
    expect(out).toContain('regions: "Kinematics" open — Speed learning');
    expect(out).toContain("checks open: check_motion_1");
    expect(out).toContain("wonders: ");
    expect(out).toContain("fringe: intro \"Intro\"");
    expect(localDate(new Date(2026, 0, 2))).toBe("2026-01-02");
  });
});
