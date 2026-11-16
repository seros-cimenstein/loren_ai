import { expect, test } from "bun:test";
import type { EdgeStmt } from "../spacedoc";
import { pickHit } from "./spaceview";

const edge = (from: string, to: string): EdgeStmt => ({ t: "edge", from, to, kind: "calls", line: 1 }) as EdgeStmt;
const ab = edge("a", "b");
// a at (0,0) 100x60; a link running through (0,0) to (300,0); a frame whose title strip covers y -10..18 at x 0..400
const boxes = new Map([["a", { x: 0, y: 0, w: 100, h: 60 }]]);
const paths = [{ e: ab, pts: [{ x: -200, y: 0 }, { x: 300, y: 0 }] }];
const frames = new Map([["f", { x0: -400, x1: 400, y0: -10, depth: 0 }]]);

test("a node wins over a link and a frame title at the same point", () => {
  expect(pickHit({ x: 0, y: 0 }, 1, 6, ["a"], boxes, paths, frames)).toEqual({ t: "node", id: "a" });
});

test("a link wins over a frame title where no node is", () => {
  expect(pickHit({ x: 200, y: 2 }, 1, 6, ["a"], boxes, paths, frames)).toEqual({ t: "edge", edge: ab });
});

test("a frame is hit by its title strip only, once no node or link is near", () => {
  expect(pickHit({ x: 200, y: 15 }, 1, 6, ["a"], boxes, paths, frames)).toEqual({ t: "frame", id: "f" });
  expect(pickHit({ x: 200, y: 200 }, 1, 6, ["a"], boxes, paths, frames)).toBeNull();
});

test("of overlapping nodes the last drawn (topmost) wins, and an outer frame before an inner one", () => {
  const two = new Map([...boxes, ["b", { x: 20, y: 0, w: 100, h: 60 }]]);
  expect(pickHit({ x: 10, y: 0 }, 1, 6, ["a", "b"], two, [], frames)).toEqual({ t: "node", id: "b" });
  const nested = new Map([["inner", { x0: -400, x1: 400, y0: -10, depth: 1 }], ["outer", { x0: -400, x1: 400, y0: -10, depth: 0 }]]);
  expect(pickHit({ x: 300, y: 5 }, 1, 6, [], new Map(), [], nested)).toEqual({ t: "frame", id: "outer" });
});

test("the slack is in screen pixels: zoomed out, the same screen distance covers more of the world", () => {
  expect(pickHit({ x: 0, y: 40 }, 1, 6, ["a"], boxes, [], new Map())).toBeNull(); // 10 past the edge, slack 6
  expect(pickHit({ x: 0, y: 40 }, 0.5, 6, ["a"], boxes, [], new Map())).toEqual({ t: "node", id: "a" }); // slack 12
});
