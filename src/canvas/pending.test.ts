// Unsaved edits replayed over newer text (docs/PROJECT.md Akışlar 3): omp changed the file while the canvas held
// ops; the ops that still fit are kept and the rest are dropped, so neither side's work disappears silently.
import { describe, expect, test } from "bun:test";
import { parse, print, type Op } from "../spacedoc";
import { replayOps } from "./pending";

const text = `space "demo"
use software

node api: Service "API"
node db: Service "DB"
`;

describe("replayOps", () => {
  test("edits that fit are applied and kept", () => {
    const doc = parse(text).doc;
    const ops: Op[] = [
      { op: "setNode", id: "api", fields: { note: "gateway" } },
      { op: "addNode", id: "queue", kind: "Service", label: "Queue" },
    ];
    const { kept, dropped } = replayOps(doc, ops);
    expect(dropped).toBe(0);
    expect(kept).toEqual(ops);
    expect(print(doc)).toContain("node queue: Service \"Queue\"");
  });

  test("an edit whose node the PC removed is dropped, the others land", () => {
    const doc = parse(`space "demo"
use software

node api: Service "API"
`).doc;
    const ops: Op[] = [
      { op: "setNode", id: "db", label: "Database" }, // db is gone in the newer text
      { op: "addNode", id: "queue", kind: "Service", label: "Queue" },
    ];
    const { kept, dropped } = replayOps(doc, ops);
    expect(dropped).toBe(1);
    expect(kept.map((o) => o.op)).toEqual(["addNode"]);
    const out = print(doc);
    expect(out).toContain("node api");
    expect(out).toContain("node queue");
    expect(out).not.toContain("Database");
  });

  test("a link to a node that is gone is dropped too", () => {
    const doc = parse(`space "demo"
use software

node api: Service "API"
`).doc;
    const { kept, dropped } = replayOps(doc, [{ op: "addLink", from: "api", to: "db" }]);
    expect(dropped).toBe(1);
    expect(kept).toEqual([]);
  });
});
