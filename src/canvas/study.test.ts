// Study canvas surface (STUDY.md "Growth mirror and companion"): the trail shows the learner's own earlier and later
// reasoning, falling back to their check replies when omp has not filled Concept.first/mine yet.
import { describe, expect, test } from "bun:test";
import { parse, resolve } from "../spacedoc";
import { growthMirror, shellArg } from "./study";

describe("growthMirror", () => {
  test("Concept.first and Concept.mine are shown side by side", () => {
    const m = resolve(
      parse(`space "S"
use study

node subject: Subject "S" { strictness: normal; mode: plan }
node vectors: Concept "Vectors" { progress: known; first: "arrows with length"; mine: "a magnitude and a direction"; lit: "2026-11-16"; order: 1 }
node old: Check "Vectors" { ask: "What is a vector?"; type: explain; reply: "an arrow"; status: passed; on: "2026-11-10" }
old -checks-> vectors
`).doc,
    );
    expect(growthMirror(m, m.nodes.get("vectors")!).map(({ title, text }) => ({ title, text }))).toEqual([
      { title: "First guess", text: "arrows with length" },
      { title: "Now", text: "a magnitude and a direction" },
    ]);
  });

  test("without first/mine, the earliest and latest written replies are the mirror", () => {
    const m = resolve(
      parse(`space "S"
use study

node subject: Subject "S" { strictness: normal; mode: plan }
node vectors: Concept "Vectors" { progress: known; lit: "2026-11-16"; order: 1 }
node old: Check "Vectors" { ask: "What is a vector?"; type: explain; reply: "an arrow"; status: passed; on: "2026-11-10" }
node guess: Check "Vectors" { ask: "Guess?"; type: guess; reply: "a point"; status: passed; on: "2026-11-11" }
node sketch: Check "Vectors" { ask: "Draw it"; type: sketch; reply: "(sketch) ~/vectors.png"; status: passed; on: "2026-11-12" }
node fresh: Check "Vectors" { ask: "Where does it apply?"; type: apply; reply: "a move with direction"; status: passed; on: "2026-11-14" }
old -checks-> vectors
guess -checks-> vectors
sketch -checks-> vectors
fresh -checks-> vectors
`).doc,
    );
    expect(growthMirror(m, m.nodes.get("vectors")!)).toEqual([
      { title: "Earlier answer", text: "an arrow", when: "2026-11-10" },
      { title: "Latest answer", text: "a move with direction", when: "2026-11-14" },
    ]);
  });

  test("repeating the same answer is not growth", () => {
    const m = resolve(
      parse(`space "S"
use study

node subject: Subject "S" { strictness: normal; mode: plan }
node vectors: Concept "Vectors" { progress: known; first: "an arrow"; lit: "2026-11-16"; order: 1 }
node one: Check "Vectors" { ask: "What is a vector?"; type: explain; reply: "an arrow"; status: passed; on: "2026-11-10" }
one -checks-> vectors
`).doc,
    );
    expect(growthMirror(m, m.nodes.get("vectors")!).map(({ title, text }) => ({ title, text }))).toEqual([{ title: "First guess", text: "an arrow" }]);
  });
});

describe("shellArg", () => {
  test("plain values stay readable and risky ones become one shell word", () => {
    expect(shellArg("algebra")).toBe("algebra");
    expect(shellArg("./algebra.space")).toBe("./algebra.space");
    expect(shellArg("/home/me/my spaces/algebra.space")).toBe("'/home/me/my spaces/algebra.space'");
    expect(shellArg("it's $HOME")).toBe("'it'\\''s $HOME'");
  });
});
