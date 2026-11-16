import { describe, expect, test } from "bun:test";
import { emptyLayout, parse, resolve } from "../spacedoc";
import { DeskMailbox, deskMessage, nearestNode, parseSource, type DeskEvent, type DeskTimer, type DeskWhere } from "./desk";

const WHERE: DeskWhere = { path: "/home/ann/spaces/auth.space", home: "/home/ann" };

const events: DeskEvent[] = [
  { t: "answer", kind: "ask", id: "a_auth", reply: "JWT kullan" },
  { t: "step", kind: "todo", id: "t_migrate", index: 2, done: true },
  { t: "strike", kind: "finding", id: "f_cache", struck: true },
  { t: "add", kind: "decision", id: "d_db", label: "Postgres", by: "user" },
  { t: "link", kind: "risk", id: "r_lock", node: "api" },
  { t: "move", kind: "finding", id: "f_cache", next: "db" },
];

describe("desk messages", () => {
  test("one header line, then a Desk: line per change, as PROJECT.md shows them", () => {
    expect(deskMessage(WHERE, events)).toBe(
      [
        "[Space ~/spaces/auth.space]",
        'Desk: answered ask a_auth "JWT kullan"',
        "Desk: ticked step 2 of todo t_migrate",
        "Desk: struck finding f_cache",
        'Desk: added decision d_db "Postgres" (by user)',
        "Desk: linked risk r_lock -> api",
        "Desk: moved finding f_cache next to db",
      ].join("\n"),
    );
  });

  test("the space's root rides on the header; the other directions read right", () => {
    const text = deskMessage({ ...WHERE, root: "~/projects/auth" }, [
      { t: "step", kind: "todo", id: "t_a", index: 1, done: false },
      { t: "strike", kind: "risk", id: "r_a", struck: false },
      { t: "link", kind: "finding", id: "f_a", node: "api", unlink: true },
      { t: "move", kind: "risk", id: "r_a" },
      { t: "delete", kind: "ask", id: "a_old" },
      { t: "edit", kind: "todo", id: "t_a" },
    ]);
    expect(text).toBe(
      [
        "[Space ~/spaces/auth.space · root ~/projects/auth]",
        "Desk: unticked step 1 of todo t_a",
        "Desk: unstruck risk r_a",
        "Desk: unlinked finding f_a -> api",
        "Desk: moved risk r_a",
        "Desk: deleted ask a_old",
        "Desk: edited todo t_a",
      ].join("\n"),
    );
  });

  test("a reply is one line, whatever the user typed", () => {
    const text = deskMessage(WHERE, [{ t: "answer", kind: "ask", id: "a_auth", reply: "  use\n  JWT  " }]);
    expect(text.split("\n")[1]).toBe('Desk: answered ask a_auth "use JWT"');
  });
});

describe("the two-second mailbox", () => {
  test("a burst becomes one message; nothing goes out before the wait is over", () => {
    let fire: (() => void) | null = null;
    let wait = 0;
    const sent: string[] = [];
    const box = new DeskMailbox(
      (text) => sent.push(text),
      2000,
      {
        set: (fn, ms) => {
          fire = fn;
          wait = ms;
          return 1;
        },
        clear: () => {
          fire = null;
        },
      },
    );
    for (const ev of events.slice(0, 3)) box.add(ev, WHERE);
    expect(sent).toEqual([]);
    expect(wait).toBe(2000);
    expect(box.pending).toBe(3);
    fire!();
    expect(box.pending).toBe(0);
    expect(sent.length).toBe(1);
    expect(sent[0].split("\n").length).toBe(4);
    expect(sent[0]).toContain("ticked step 2 of todo t_migrate");
  });

  test("a later burst is a later message", () => {
    const timers: (() => void)[] = [];
    const sent: string[] = [];
    let cleared = 0;
    const box = new DeskMailbox(
      (text) => sent.push(text),
      2000,
      {
        set: (fn) => (timers.push(fn), timers.length as DeskTimer),
        clear: () => {
          cleared++;
        },
      },
    );
    box.add(events[0], WHERE);
    timers.shift()!();
    box.add(events[1], WHERE);
    timers.shift()!();
    expect(sent.length).toBe(2);
    expect(sent[0]).not.toContain("ticked");
    expect(sent[1]).toContain("ticked");
    expect(cleared).toBe(2);
  });

  test("changes in another space do not share a message with the first", () => {
    const timers: (() => void)[] = [];
    const sent: string[] = [];
    const box = new DeskMailbox(
      (text) => sent.push(text),
      2000,
      {
        set: (fn) => (timers.push(fn), timers.length as DeskTimer),
        clear: () => {},
      },
    );
    box.add(events[0], WHERE);
    box.add(events[1], { path: "/home/ann/spaces/db.space", home: "/home/ann" });
    expect(sent.length).toBe(1);
    expect(sent[0]).toContain("[Space ~/spaces/auth.space]");
    expect(sent[0]).toContain("answered ask");
    expect(sent[0]).not.toContain("ticked");
    timers.at(-1)!();
    expect(sent.length).toBe(2);
    expect(sent[1]).toContain("[Space ~/spaces/db.space]");
    expect(sent[1]).toContain("ticked");
  });
});

describe("a moved card's neighbour", () => {
  const model = resolve(parse(`space "Desk"\nnode db: Store "Postgres"\nnode api: Service "API"\nnode f_a: finding "A"\nnode f_b: finding "B"\n`).doc);

  test("the nearest ordinary node within reach; cards do not count", () => {
    const layout = emptyLayout();
    layout.nodes = { db: { x: 40, y: 0 }, api: { x: 700, y: 0 }, f_a: { x: 8, y: 4 }, f_b: { x: 1000, y: 1000 } };
    expect(nearestNode(model, layout, "f_a")).toBe("db");
  });

  test("nothing nearby: no guessed neighbour", () => {
    const layout = emptyLayout();
    layout.nodes = { db: { x: 900, y: 900 }, api: { x: 1400, y: 0 }, f_a: { x: 0, y: 0 }, f_b: { x: 1000, y: 1000 } };
    expect(nearestNode(model, layout, "f_a")).toBeUndefined();
  });
});

describe("a finding's source", () => {
  test("web addresses open in the browser, files with lines in the viewer", () => {
    expect(parseSource("https://example.com/doc")).toEqual({ url: "https://example.com/doc" });
    expect(parseSource("~/proj/src/auth.ts:12-40")).toEqual({ path: "~/proj/src/auth.ts", lines: "12-40" });
    expect(parseSource("src/lock.ts")).toEqual({ path: "src/lock.ts" });
    expect(parseSource("   ")).toBeNull();
  });
});
