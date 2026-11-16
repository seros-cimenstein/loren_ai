// loren: check, format, create, inspect and edit .space files (see FORMAT.md).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve as resolvePath } from "node:path";
import {
  type Doc,
  type Layout,
  type Op,
  OpError,
  PACKS,
  SPACE_FIELD,
  applyOp,
  autoPlace,
  emptyLayout,
  isSym,
  parse,
  print,
  pruneLayout,
  resolve,
  summary,
  tidyLayout,
  toMermaid,
} from "../src/spacedoc";
import { LockBusy, lockPathFor, withSpaceLock } from "../src/lock";
import { resolveSpaceRef } from "../src/subspace";
import { serveCommand } from "../src/server/cli";
import {
  DESK_KINDS,
  DeskError,
  RISK_LEVELS,
  type RiskLevel,
  answer as deskAnswer,
  isDeskKind,
  markSeen,
  put as deskPut,
  status as deskStatus,
  step as deskStep,
  strike as deskStrike,
} from "../src/desk";
import {
  type CheckType,
  type Mode,
  type Strictness,
  StudyError,
  answer,
  check,
  door,
  far,
  fringe,
  grade,
  pass,
  planText,
  reveal,
  startStudy,
  status,
  wonder,
} from "../src/study";

const USAGE = `usage:
  loren check FILE...          syntax and graph checks (exit 1 on errors)
  loren fmt [-w] FILE          canonical text (-w: rewrite the file)
  loren new FILE [--title T] [--root PROJECT_DIR] [--pack P]...
  loren show FILE              summary, nodes and links
  loren apply FILE OP|-        apply a JSON op or array of ops (- reads stdin); see 'loren guide'
  loren mermaid FILE           Mermaid flowchart of the space
  loren tidy FILE              lay every box out again with as few crossing links as possible
  loren serve [--port N] [--open [FILE]]  the browser canvas on 127.0.0.1 (one server per user)
  loren packs                  starter packs and their kinds
  loren study SUB ...          study mode: new, status, fringe, door, reveal, check, grade, pass, wonder, answer, far
  loren desk SUB ...           omp at the desk: put, step, answer, strike, status
  loren guide                  the format and op reference (for agents)`;

const STUDY_USAGE = `usage:
  loren study new FILE --subject "S" [--about "one line"] [--mode plan|grow] [--strictness normal] [--root DIR]
  loren study status FILE
  loren study fringe FILE
  loren study door FILE ID "teaser" [--from QUESTION]
  loren study reveal FILE ID [--from QUESTION]
  loren study check FILE CONCEPT [--type explain|solve|apply|quiz|sketch] "question" [--options "a|b|c"]
  loren study grade FILE CHECK passed|not_yet ["feedback"]
  loren study pass FILE CONCEPT [--prior]
  loren study wonder FILE "question"
  loren study answer FILE WONDER "answer"
  loren study far FILE CONCEPT "label" "body" [--from "field or person"]`;

const DESK_USAGE = `usage:
  loren desk put FILE todo|ask|finding|decision|risk "label" [--on NODE,...] [--body "..."] [--steps "a|b|c"] [--why "..."] [--options "a|b|c"] [--many] [--level low|medium|high] [--source "path:lines"]
  loren desk step FILE CARD N done|open
  loren desk answer FILE CARD "text"
  loren desk strike FILE CARD [--undo]
  loren desk status FILE`;

const die = (msg: string, code = 2): never => {
  console.error(msg);
  process.exit(code);
};

function atomicWrite(path: string, text: string) {
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

function load(file: string): { doc: Doc; src: string } {
  if (!existsSync(file)) die(`${file}: no such file`);
  const src = readFileSync(file, "utf8");
  const { doc, errors } = parse(src);
  if (errors.length) {
    for (const e of errors) console.error(`${file}:${e.line}:${e.col ?? 1}: error: ${e.msg}`);
    process.exit(1);
  }
  return { doc, src };
}

function readLayout(file: string): Layout {
  try {
    const l = JSON.parse(readFileSync(file + ".layout", "utf8"));
    return l && typeof l.nodes === "object" ? l : emptyLayout();
  } catch {
    return emptyLayout();
  }
}

/** An absolute path written with ~ for the home folder, so the file still means the same folder later. */
function homePath(root: string): string {
  const home = process.env.HOME ?? "";
  const abs = root.startsWith("~") ? root : resolvePath(root);
  return home && abs.startsWith(home + "/") ? "~" + abs.slice(home.length) : abs;
}

/** Positional arguments plus the `--flag value` and boolean flags a subcommand takes. */
function parseOpts(args: string[], valued: string[], flags: string[] = []) {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  const set = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (valued.includes(a)) {
      const v = args[++i];
      if (v === undefined) die(`${a} needs a value`);
      opt[a] = v;
    } else if (flags.includes(a)) set.add(a);
    else if (a.startsWith("--")) die(`unknown option ${a}`);
    else pos.push(a);
  }
  return { pos, opt, flags: set };
}

/**
 * Runs `fn` under the space's file lock (shared with `loren serve` and the DevDeck+ daemon); a busy space exits 1.
 * Only `create` callers (new, study new) may lock a file that does not exist yet, so no stray lock is left beside it.
 */
async function locked<T>(file: string, fn: () => T | Promise<T>, create = false): Promise<T> {
  if (!create && !existsSync(file)) die(`${file}: no such file`);
  try {
    return await withSpaceLock(file, fn);
  } catch (e) {
    if (e instanceof LockBusy) die(e.message, 1);
    if ((e as NodeJS.ErrnoException).path === lockPathFor(file)) die(`${file}: no such file`); // its folder is gone
    throw e;
  }
}

function report(file: string, doc: Doc): number {
  const m = resolve(doc);
  for (const d of m.diags) console.log(`${file}:${d.line}: ${d.severity}: ${d.msg}`);
  const abs = resolvePath(file);
  const home = process.env.HOME ?? "~";
  for (const n of m.nodes.values()) {
    const v = n.fields.find(([k]) => k === SPACE_FIELD)?.[1];
    const ref = typeof v === "string" ? v : isSym(v) ? v.sym : undefined;
    if (ref === undefined) continue; // not text: resolve() already warned about it
    const target = resolveSpaceRef(abs, ref, home);
    if (!existsSync(target)) console.log(`${file}:${n.line}: warning: ${n.id}: space: file not found: ${ref} (${target})`);
  }
  return m.diags.some((d) => d.severity === "error") ? 1 : 0;
}

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case "check": {
    if (!args.length) die(USAGE);
    let bad = 0;
    for (const f of args) {
      const src = existsSync(f) ? readFileSync(f, "utf8") : die(`${f}: no such file`);
      const { doc, errors } = parse(src);
      for (const e of errors) console.log(`${f}:${e.line}:${e.col ?? 1}: error: ${e.msg}`);
      bad |= errors.length ? 1 : report(f, doc);
    }
    if (!bad) console.log("ok");
    process.exit(bad);
  }
  case "fmt": {
    const write = args[0] === "-w";
    const f = write ? args[1] : args[0];
    if (!f) die(USAGE);
    if (!write) {
      process.stdout.write(print(load(f).doc));
      break;
    }
    await locked(f, () => {
      const { doc, src } = load(f);
      const out = print(doc);
      if (out !== src) atomicWrite(f, out);
    });
    break;
  }
  case "new": {
    const f = args[0];
    if (!f) die(USAGE);
    let title = basename(f).replace(/\.space$/, "");
    const packs: string[] = [];
    let root = "";
    for (let i = 1; i < args.length; i++) {
      if (args[i] === "--title") title = args[++i] ?? die("--title needs a value");
      else if (args[i] === "--pack") packs.push(args[++i] ?? die("--pack needs a value"));
      else if (args[i] === "--root") root = args[++i] ?? die("--root needs a value");
      else die(USAGE);
    }
    mkdirSync(dirname(resolvePath(f)), { recursive: true });
    await locked(f, () => {
      if (existsSync(f)) die(`${f} already exists`);
      const doc: Doc = { stmts: [], tail: [] };
      applyOp(doc, { op: "setTitle", title });
      if (root) {
        applyOp(doc, { op: "setRoot", path: homePath(root) });
      }
      for (const p of packs) {
        try {
          applyOp(doc, { op: "use", pack: p, on: true });
        } catch (e) {
          die(e instanceof OpError ? e.message : String(e));
        }
      }
      atomicWrite(f, print(doc));
    }, true);
    console.log(`created ${f}`);
    break;
  }
  case "show": {
    const f = args[0] ?? die(USAGE);
    const m = resolve(load(f).doc);
    console.log(summary(m));
    for (const n of m.nodes.values()) {
      const fields = n.fields.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" ");
      console.log(`node ${n.id} [${n.kind}] ${JSON.stringify(n.label)}${fields ? " " + fields : ""}`);
    }
    for (const e of m.edges) console.log(`link ${e.from} -${e.kind || ""}-> ${e.to}${e.label ? " " + JSON.stringify(e.label) : ""}`);
    for (const fr of m.frames.values()) console.log(`frame ${fr.id} ${JSON.stringify(fr.label)}: ${fr.members.join(" ")}`);
    for (const d of m.diags) console.log(`${d.severity}: line ${d.line}: ${d.msg}`);
    break;
  }
  case "apply": {
    const f = args[0] ?? die(USAGE);
    const raw = args[1] === "-" ? await Bun.stdin.text() : (args[1] ?? die(USAGE));
    let ops: Op[];
    try {
      const j = JSON.parse(raw);
      ops = Array.isArray(j) ? j : [j];
    } catch (e) {
      die(`bad JSON: ${(e as Error).message}`);
    }
    await locked(f, () => {
      const { doc } = load(f);
      const before = resolve(doc).diags.filter((d) => d.severity === "error").length;
      const made: string[] = [];
      ops!.forEach((op, i) => {
        try {
          const id = applyOp(doc, op);
          if (id) made.push(id);
        } catch (e) {
          if (e instanceof OpError) die(`op ${i + 1} (${op.op}): ${e.message}; nothing was written`, 1);
          throw e;
        }
      });
      const m = resolve(doc);
      const errs = m.diags.filter((d) => d.severity === "error");
      if (errs.length > before) {
        for (const d of errs) console.error(`error: ${d.msg}`);
        die("the ops leave the space with new errors; nothing was written", 1);
      }
      atomicWrite(f, print(doc));
      const layout = readLayout(f);
      pruneLayout(m, layout);
      autoPlace(m, layout);
      atomicWrite(f + ".layout", JSON.stringify(layout) + "\n");
      console.log(`applied ${ops!.length} op(s)${made.length ? `; ids: ${made.join(", ")}` : ""}`);
      for (const d of m.diags) console.log(`${d.severity}: line ${d.line}: ${d.msg}`);
    });
    break;
  }
  case "tidy": {
    const f = args[0] ?? die(USAGE);
    await locked(f, () => {
      const layout = readLayout(f);
      tidyLayout(resolve(load(f).doc), layout);
      atomicWrite(f + ".layout", JSON.stringify(layout) + "\n");
      console.log(`laid out ${Object.keys(layout.nodes).length} nodes`);
    });
    break;
  }
  case "mermaid": {
    const f = args[0] ?? die(USAGE);
    process.stdout.write(toMermaid(resolve(load(f).doc)));
    break;
  }
  case "packs": {
    for (const [name, p] of Object.entries(PACKS)) {
      const m = resolve(parse(`use ${name}`).doc);
      const kinds = [...m.kinds.values()].filter((k) => k.pack === name).map((k) => k.name);
      const links = [...m.linkKinds.values()].filter((k) => k.pack === name).map((k) => k.name);
      console.log(`${name}: ${p.about}\n  kinds: ${kinds.join(", ")}\n  links: ${links.join(", ")}`);
    }
    break;
  }
  case "study": {
    const sub = args[0] ?? die(STUDY_USAGE);
    const file = args[1] ?? die(STUDY_USAGE);
    const rest = args.slice(2);
    const planFile = file.endsWith(".space") ? file.slice(0, -".space".length) + ".plan" : file + ".plan";
    const loadPlan = () => (existsSync(planFile) ? load(planFile).doc : undefined);
    const needPlan = () => loadPlan() ?? die(`no plan at ${planFile} (make one with \`loren study new\`)`, 1);
    const act = <T>(fn: () => T): T => {
      try {
        return fn();
      } catch (e) {
        if (e instanceof StudyError || e instanceof OpError) die(e.message, 1);
        throw e;
      }
    };
    const save = (doc: Doc, layout: Layout) => {
      const m = resolve(doc);
      const errs = m.diags.filter((d) => d.severity === "error");
      if (errs.length) {
        for (const d of errs) console.error(`error: ${d.msg}`);
        die(`${file} was not written`, 1);
      }
      atomicWrite(file, print(doc));
      atomicWrite(file + ".layout", JSON.stringify(layout) + "\n");
    };
    /** Reads, changes and saves the space (and its layout) while holding its file lock. */
    const mutate = (fn: (doc: Doc, layout: Layout) => void) =>
      locked(file, () => {
        const { doc } = load(file);
        const layout = readLayout(file);
        fn(doc, layout);
      });
    if (sub === "new") {
      const { pos, opt } = parseOpts(rest, ["--subject", "--about", "--mode", "--strictness", "--root"]);
      if (pos.length) die(STUDY_USAGE);
      const f = file;
      const subject = opt["--subject"] ?? die('study new needs --subject "..."');
      const mode = opt["--mode"] ?? "plan";
      const strictness = opt["--strictness"] ?? "normal";
      if (mode !== "plan" && mode !== "grow") die("--mode must be plan or grow");
      if (!["gentle", "normal", "strict"].includes(strictness)) die("--strictness must be gentle, normal or strict");
      mkdirSync(dirname(resolvePath(f)), { recursive: true });
      await locked(f, () => {
        const fresh = !existsSync(f);
        const doc = fresh ? ({ stmts: [], tail: [] } satisfies Doc) : load(f).doc;
        if (fresh) {
          applyOp(doc, { op: "setTitle", title: subject });
          if (opt["--root"]) applyOp(doc, { op: "setRoot", path: homePath(opt["--root"]) });
        }
        const layout = readLayout(f);
        act(() => startStudy(doc, { subject, about: opt["--about"], mode: mode as Mode, strictness: strictness as Strictness }));
        save(doc, layout);
        if (!existsSync(planFile)) atomicWrite(planFile, planText(subject));
        console.log(`${fresh ? "created" : "converted"} ${f}; subject '${subject}'; plan ${planFile}`);
      }, true);
      break;
    }
    if (sub === "status") {
      process.stdout.write(status(load(file).doc, loadPlan()) + "\n");
      break;
    }
    if (sub === "fringe") {
      const { doc } = load(file);
      const items = act(() => fringe(doc, needPlan()));
      if (!items.length) console.log("nothing ready");
      for (const x of items) console.log(`${x.id} ${JSON.stringify(x.label)}`);
      break;
    }
    if (sub === "door") {
      const { pos, opt } = parseOpts(rest, ["--from"]);
      const id = pos[0] ?? die('study door needs a plan concept id and a teaser: loren study door FILE ID "teaser"');
      const teaser = pos[1] ?? die("study door needs a teaser question");
      await mutate((doc, layout) => {
        const r = act(() => door(doc, layout, needPlan(), id, teaser, { from: opt["--from"] }));
        save(doc, layout);
        console.log(`${r.created ? "created" : "updated"} ${r.door}${r.links.length ? `; opened from ${r.links.join(", ")}` : ""}`);
      });
      break;
    }
    if (sub === "reveal") {
      const { pos, opt } = parseOpts(rest, ["--from"]);
      const id = pos[0] ?? die("study reveal needs a plan concept id");
      await mutate((doc, layout) => {
        const r = act(() => reveal(doc, layout, needPlan(), id, { from: opt["--from"] }));
        save(doc, layout);
        const bits = [`revealed ${r.concept}${r.links.length ? ` after ${r.links.join(", ")}` : ""}`];
        if (r.frame) bits.push(`region ${r.frame}${r.createdFrame ? " (new)" : ""}`);
        if (r.removedDoor) bits.push(`removed door_${r.concept}`);
        console.log(bits.join("; "));
      });
      break;
    }
    if (sub === "check") {
      const { pos, opt, flags } = parseOpts(rest, ["--type", "--options"], ["--many"]);
      const concept = pos[0] ?? die("study check needs a concept id");
      const ask = pos[1] ?? die("study check needs the question");
      const type = (opt["--type"] ?? "explain") as CheckType;
      const options = opt["--options"]?.split("|").map((s) => s.trim()).filter(Boolean);
      await mutate((doc, layout) => {
        const r = act(() => check(doc, layout, concept, { type, ask, options, many: flags.has("--many") }));
        save(doc, layout);
        console.log(`added ${r.check} (${type}) -> ${r.concept}`);
      });
      break;
    }
    if (sub === "grade") {
      const id = rest[0] ?? die("study grade needs a check id");
      const raw = rest[1];
      const verdict = raw === "passed" || raw === "not_yet" ? raw : die('study grade: the verdict is passed or not_yet: loren study grade FILE CHECK passed|not_yet ["feedback"]');
      await mutate((doc, layout) => {
        const r = act(() => grade(doc, id, verdict, rest[2]));
        save(doc, layout);
        console.log(`graded ${r.check} ${verdict}${r.concept ? ` (${r.concept})` : ""}`);
      });
      break;
    }
    if (sub === "pass") {
      const { pos, flags } = parseOpts(rest, [], ["--prior"]);
      const id = pos[0] ?? die("study pass needs a concept id");
      await mutate((doc, layout) => {
        const plan = loadPlan();
        const r = act(() => pass(doc, layout, plan, id, { prior: flags.has("--prior") }));
        save(doc, layout);
        console.log(`passed ${r.concept}: known, lit ${r.lit}, order ${r.order}`);
        for (const region of r.regions) console.log(`region done: ${region.label} (${region.id})`);
        if (plan)
          console.log(r.fringe.length ? `fringe: ${r.fringe.map((x) => `${x.id} ${JSON.stringify(x.label)}`).join(", ")}` : "fringe: nothing ready");
      });
      break;
    }
    if (sub === "wonder") {
      const question = rest[0] ?? die("study wonder needs a question");
      await mutate((doc, layout) => {
        const r = act(() => wonder(doc, layout, question));
        save(doc, layout);
        console.log(`added wonder ${r.wonder} (in ${r.frame})`);
      });
      break;
    }
    if (sub === "answer") {
      const id = rest[0] ?? die("study answer needs a wonder id");
      const body = rest[1] ?? die("study answer needs the answer");
      await mutate((doc, layout) => {
        const r = act(() => answer(doc, id, body));
        save(doc, layout);
        console.log(`answered ${r.wonder}`);
      });
      break;
    }
    if (sub === "far") {
      const { pos, opt } = parseOpts(rest, ["--from"]);
      const concept = pos[0] ?? die("study far needs a concept id");
      const label = pos[1] ?? die("study far needs a label");
      const body = pos[2] ?? die("study far needs a body");
      await mutate((doc, layout) => {
        const id = act(() => far(doc, layout, concept, label, body, { from: opt["--from"] }));
        save(doc, layout);
        console.log(`added far ${id} -> ${concept}`);
      });
      break;
    }
    die(STUDY_USAGE);
  }
  case "desk": {
    const sub = args[0] ?? die(DESK_USAGE);
    const file = args[1] ?? die(DESK_USAGE);
    const rest = args.slice(2);
    const act = <T>(fn: () => T): T => {
      try {
        return fn();
      } catch (e) {
        if (e instanceof DeskError || e instanceof OpError) die(e.message, 1);
        throw e;
      }
    };
    const save = (doc: Doc, layout: Layout) => {
      const m = resolve(doc);
      pruneLayout(m, layout);
      autoPlace(m, layout);
      const errs = m.diags.filter((d) => d.severity === "error");
      if (errs.length) {
        for (const d of errs) console.error(`error: ${d.msg}`);
        die(`${file} was not written`, 1);
      }
      atomicWrite(file, print(doc));
      atomicWrite(file + ".layout", JSON.stringify(layout) + "\n");
    };
    /** Reads, changes and saves the space (and its layout) while holding its file lock. */
    const mutate = (fn: (doc: Doc, layout: Layout) => void) =>
      locked(file, () => {
        const { doc } = load(file);
        const layout = readLayout(file);
        fn(doc, layout);
      });
    if (sub === "put") {
      const { pos, opt, flags } = parseOpts(
        rest,
        ["--on", "--body", "--steps", "--why", "--options", "--level", "--source"],
        ["--many"],
      );
      const rawKind = pos[0] ?? die(DESK_USAGE);
      const kind = isDeskKind(rawKind) ? rawKind : die(`unknown desk card '${rawKind}' (have: ${DESK_KINDS.join(", ")})`);
      const label = pos[1] ?? die('desk put needs a label: loren desk put FILE KIND "label"');
      if (pos.length > 2) die(DESK_USAGE);
      const level = opt["--level"];
      if (level !== undefined && !(RISK_LEVELS as readonly string[]).includes(level))
        die(`--level must be ${RISK_LEVELS.join(", ")}`);
      const steps = opt["--steps"]?.split("|").map((s) => s.trim()).filter(Boolean);
      const options = opt["--options"]?.split("|").map((s) => s.trim()).filter(Boolean);
      await mutate((doc, layout) => {
        const r = act(() =>
          deskPut(doc, layout, kind, label, {
            on: opt["--on"]?.split(",").map((s) => s.trim()).filter(Boolean),
            body: opt["--body"],
            steps,
            why: opt["--why"],
            options,
            many: flags.has("--many"),
            level: level as RiskLevel | undefined,
            source: opt["--source"],
          }),
        );
        save(doc, layout);
        console.log(r.card);
      });
      break;
    }
    if (sub === "step") {
      const id = rest[0] ?? die("desk step needs a card id and a step number: loren desk step FILE CARD N done|open");
      const n = Number(rest[1]);
      const state = rest[2] ?? die("desk step needs done or open");
      if (!Number.isInteger(n) || n < 1) die("desk step: N is counted from 1");
      if (state !== "done" && state !== "open") die("desk step: the state is done or open");
      await mutate((doc, layout) => {
        const r = act(() => deskStep(doc, id, n, state === "done"));
        save(doc, layout);
        console.log(`step ${r.index}/${r.total} of ${r.card}: ${state} (${r.done} done)`);
      });
      break;
    }
    if (sub === "answer") {
      const id = rest[0] ?? die('desk answer needs a card id and the text: loren desk answer FILE CARD "text"');
      const body = rest[1] ?? die("desk answer needs the text");
      await mutate((doc, layout) => {
        act(() => deskAnswer(doc, id, body));
        save(doc, layout);
        console.log(`answered ${id}`);
      });
      break;
    }
    if (sub === "strike") {
      const { pos, flags } = parseOpts(rest, [], ["--undo"]);
      const id = pos[0] ?? die("desk strike needs a card id");
      await mutate((doc, layout) => {
        const r = act(() => deskStrike(doc, id, flags.has("--undo")));
        save(doc, layout);
        console.log(`${r.struck ? "struck" : "unstruck"} ${r.card}`);
      });
      break;
    }
    if (sub === "status") {
      await locked(file, () => {
        const { doc } = load(file);
        const layout = readLayout(file);
        console.log(deskStatus(doc));
        if (markSeen(doc).length) save(doc, layout);
      });
      break;
    }
    die(DESK_USAGE);
  }
  case "guide": {
    process.stdout.write(readFileSync(resolvePath(import.meta.dir, "../FORMAT.md"), "utf8"));
    break;
  }
  case "serve": {
    await serveCommand(args);
    break;
  }
  default:
    die(USAGE);
}
