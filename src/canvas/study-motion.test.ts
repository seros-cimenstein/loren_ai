// Study canvas motion: where a new card grows from, when a card glides, how a link draws out, and where the edge
// arrows for off-screen waiting cards sit. These are the functions the renderer calls, tested without a browser.
import { describe, expect, test } from "bun:test";
import { parse, resolve, type Model } from "../spacedoc";
import {
  easedProgress,
  growthGeometry,
  isStartupQuestionId,
  layoutAttentionMarkers,
  partialPath,
  planMoves,
  planStudyGrowth,
  studyOrigin,
} from "./study-motion";

const model = (src: string): Model => resolve(parse(src).doc);

const SUBJECT = `space "Study"
use study

node subject: Subject "Algebra" { strictness: normal; mode: plan }
node vectors: Concept "Vectors"
`;

describe("planStudyGrowth", () => {
  test("the first load grows nothing", () => {
    const next = model(`${SUBJECT}node dot: Concept "Dot product"\n`);
    expect(planStudyGrowth(null, next)).toEqual({ spawns: [], edgeKeys: [] });
  });

  test("a new concept branches from its branches_to parent and its link grows with it", () => {
    const prev = model(SUBJECT);
    const next = model(`${SUBJECT}node dot: Concept "Dot product"\nvectors -branches_to-> dot\n`);
    const growth = planStudyGrowth(prev, next);
    expect(growth.spawns).toEqual([{ id: "dot", origin: "vectors", kind: "branches_to" }]);
    expect(growth.edgeKeys).toEqual(["vectors>branches_to>dot"]);
  });

  test("branches_to wins over checks when a card has both", () => {
    const prev = model(`${SUBJECT}node wonder: Wonder "Why arrows?" { answered: false }\n`);
    const next = model(
      `${SUBJECT}node wonder: Wonder "Why arrows?" { answered: false }
node dot: Concept "Dot product"
vectors -checks-> dot
wonder -branches_to-> dot
`,
    );
    expect(studyOrigin(next, "dot", new Set(prev.nodes.keys()))).toEqual({ id: "wonder", kind: "branches_to" });
  });

  test("checks, prereq_of, opens and about supply the stated origins", () => {
    const m = model(`${SUBJECT}node check: Check "What is a vector?" { ask: "What is a vector?"; status: passed }
node parent: Concept "Numbers"
node later: Concept "Later"
node door: Door "Determinants" { teaser: "What does a matrix do to area?" }
node note "A note"
check -checks-> vectors
parent -prereq_of-> later
vectors -opens-> door
note -about-> vectors
`);
    expect(studyOrigin(m, "check")).toEqual({ id: "vectors", kind: "checks" });
    expect(studyOrigin(m, "later")).toEqual({ id: "parent", kind: "prereq_of" });
    expect(studyOrigin(m, "door")).toEqual({ id: "vectors", kind: "opens" });
    expect(studyOrigin(m, "note")).toEqual({ id: "vectors", kind: "about" });
  });

  test("without a semantic link the card fades in place", () => {
    const m = model(`${SUBJECT}node dot: Concept "Dot product"\n`);
    expect(studyOrigin(m, "dot")).toBeNull();
    expect(planStudyGrowth(model(SUBJECT), m).spawns).toEqual([{ id: "dot", origin: null, kind: null }]);
  });

  test("a non-study space does not animate ordinary cards, but grows the first study question", () => {
    const prev = model(`space "Project"\nuse software\nnode api: Service "API"\n`);
    const ordinary = model(`space "Project"\nuse software\nnode api: Service "API"\nnode idea "Idea" { body: "later" }\n`);
    expect(planStudyGrowth(prev, ordinary).spawns).toEqual([]);
    const asked = model(`space "Project"\nuse software\nnode api: Service "API"\nnode study_start: ask "Where should we start?" { prompt: "Where should we start?"; by: omp; seen: false }\n`);
    expect(isStartupQuestionId("study_start_3")).toBe(true);
    expect(isStartupQuestionId("study_started")).toBe(false);
    expect(planStudyGrowth(prev, asked).spawns).toEqual([{ id: "study_start", origin: null, kind: null }]);
  });

  test("a whole new document is not growth", () => {
    const prev = model(`space "One"\nuse study\nnode a: Concept "A"\n`);
    const next = model(`space "Two"\nuse study\nnode b: Concept "B"\n`);
    expect(planStudyGrowth(prev, next)).toEqual({ spawns: [], edgeKeys: [] });
  });

  test("an unchanged model plans nothing", () => {
    const m = model(`${SUBJECT}node dot: Concept "Dot product"\nvectors -branches_to-> dot\n`);
    expect(planStudyGrowth(m, m)).toEqual({ spawns: [], edgeKeys: [] });
  });
});

describe("planMoves", () => {
  test("glides changed settled nodes, never the dragged ones or new ones", () => {
    const before = new Map([
      ["a", { x: 0, y: 0 }],
      ["b", { x: 10, y: 10 }],
      ["c", { x: 20, y: 20 }],
    ]);
    const after = new Map([
      ["a", { x: 30, y: 0 }],
      ["b", { x: 10, y: 10 }],
      ["c", { x: 40, y: 20 }],
      ["d", { x: 50, y: 50 }],
    ]);
    expect(planMoves(before, after, new Set(["c"]))).toEqual([{ id: "a", from: { x: 0, y: 0 }, to: { x: 30, y: 0 } }]);
  });
});

describe("growth timing", () => {
  test("a zero duration is done at once, for reduced motion", () => {
    expect(easedProgress(5000, 5000, 0)).toBe(1);
    expect(easedProgress(5000, 9000, 0)).toBe(1);
  });

  test("growth starts at the origin and lands on the placed card", () => {
    const start = growthGeometry({ x: 10, y: 20 }, { x: 110, y: 220 }, 0);
    expect(start.x).toBe(10);
    expect(start.y).toBe(20);
    expect(start.alpha).toBeLessThan(0.2);
    expect(start.scale).toBeLessThan(0.7);
    const end = growthGeometry({ x: 10, y: 20 }, { x: 110, y: 220 }, 1);
    expect(end.x).toBe(110);
    expect(end.y).toBe(220);
    expect(end.scale).toBeCloseTo(1);
    expect(end.alpha).toBeCloseTo(1);
  });

  test("a fade has no travel but still grows in place", () => {
    const g = growthGeometry(null, { x: 40, y: 50 }, 0.5);
    expect(g.x).toBe(40);
    expect(g.y).toBe(50);
    expect(g.scale).toBeGreaterThan(0.7);
    expect(g.scale).toBeLessThan(1);
  });

  test("a link is drawn out length by length", () => {
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(partialPath(line, 0)).toEqual([{ x: 0, y: 0 }]);
    expect(partialPath(line, 0.5).at(-1)).toEqual({ x: 50, y: 0 });
    expect(partialPath(line, 1)).toEqual(line);
  });
});

describe("layoutAttentionMarkers", () => {
  const view = { w: 400, h: 600 };

  test("a card to the right gets an arrow on the right edge pointing at it", () => {
    const [mark] = layoutAttentionMarkers([{ id: "q", x: 900, y: 300 }], view);
    expect(mark.edge).toBe("right");
    expect(mark.x).toBe(400 - 18);
    expect(Math.abs(mark.angle)).toBeLessThan(0.01);
  });

  test("markers stay above the card sheet's bottom inset", () => {
    const [mark] = layoutAttentionMarkers([{ id: "q", x: 200, y: 900 }], { w: 400, h: 600, bottomInset: 150 });
    expect(mark.edge).toBe("bottom");
    expect(mark.y).toBe(600 - 150 - 18);
  });

  test("many off-screen cards share markers instead of piling up, and every card keeps a target", () => {
    const targets = Array.from({ length: 18 }, (_, i) => ({ id: `q${i}`, x: 900, y: 40 + i * 30 }));
    const marks = layoutAttentionMarkers(targets, view);
    expect(marks.length).toBeLessThan(targets.length);
    const ids = marks.flatMap((m) => m.ids).sort();
    expect(ids).toEqual(targets.map((t) => t.id).sort());
    for (let i = 0; i < marks.length; i++)
      for (let j = i + 1; j < marks.length; j++) expect(Math.hypot(marks[i].x - marks[j].x, marks[i].y - marks[j].y)).toBeGreaterThan(29);
    for (const m of marks) expect(m.ids.length).toBeGreaterThan(0);
  });

  test("markers stay inside the safe viewport", () => {
    const targets = [
      { id: "a", x: -500, y: -400 },
      { id: "b", x: 1200, y: 1400 },
      { id: "c", x: 1200, y: -300 },
    ];
    for (const m of layoutAttentionMarkers(targets, { w: 400, h: 600, bottomInset: 80 })) {
      expect(m.x).toBeGreaterThanOrEqual(18);
      expect(m.x).toBeLessThanOrEqual(382);
      expect(m.y).toBeGreaterThanOrEqual(18);
      expect(m.y).toBeLessThanOrEqual(502);
    }
  });
});
