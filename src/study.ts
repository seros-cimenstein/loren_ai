// Study mode: the hidden plan, the fringe, doors, checks, gates and the wonder wall (see STUDY.md).
// Pure logic: every function edits a Doc and its Layout in memory; the CLI writes both (like `loren apply`).

import {
  type Doc,
  type EdgeStmt,
  type FrameStmt,
  type Layout,
  type Model,
  type NodeStmt,
  type Value,
  applyOp,
  autoPlace,
  frameNodes,
  isSym,
  makeId,
  print,
  pruneLayout,
  resolve,
  sym,
} from "./spacedoc";

export type Strictness = "gentle" | "normal" | "strict";
export type Mode = "plan" | "grow";
export type CheckType = "guess" | "explain" | "solve" | "apply" | "quiz" | "sketch";
export const CHECK_TYPES: CheckType[] = ["guess", "explain", "solve", "apply", "quiz", "sketch"];
const STRICTNESSES: Strictness[] = ["gentle", "normal", "strict"];
const CHECK_STATUSES = ["open", "passed", "not_yet"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export class StudyError extends Error {}

/** Today's date as YYYY-MM-DD in the machine's own time zone (not UTC). */
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------- field helpers ----------

const text = (v: Value | undefined): string | undefined =>
  v === undefined ? undefined : isSym(v) ? v.sym : typeof v === "string" ? v : undefined;
const count = (v: Value | undefined): number | undefined => (typeof v === "number" ? v : undefined);
/** The ids of a list field, whether they were written as bare words or quoted text. */
const words = (v: Value | undefined): string[] =>
  v === undefined
    ? []
    : (Array.isArray(v) ? v : [v]).flatMap((x) => (isSym(x) ? [x.sym] : typeof x === "string" ? [x] : []));

function fieldOf(n: NodeStmt, name: string): Value | undefined {
  return n.fields.find(([k]) => k === name)?.[1];
}

function nodeOf(doc: Doc, id: string): NodeStmt | undefined {
  const s = doc.stmts.find((x) => x.t === "node" && x.id === id);
  return s?.t === "node" ? s : undefined;
}

function edgesOf(doc: Doc, kind: string): EdgeStmt[] {
  return doc.stmts.filter((s): s is EdgeStmt => s.t === "edge" && s.kind === kind);
}

function frameOf(doc: Doc, id: string): FrameStmt | undefined {
  const s = doc.stmts.find((x) => x.t === "frame" && x.id === id);
  return s?.t === "frame" ? s : undefined;
}

function addMember(doc: Doc, frame: string, id: string) {
  const f = frameOf(doc, frame)!;
  if (!f.members.includes(id)) applyOp(doc, { op: "setFrame", id: frame, members: [...f.members, id] });
}

/** Prunes vanished nodes from the layout and places the new ones, exactly as `loren apply` does. */
function settle(doc: Doc, layout: Layout) {
  const m = resolve(doc);
  pruneLayout(m, layout);
  autoPlace(m, layout);
}

// ---------- settings ----------

export interface StudySettings {
  /** The Subject node, when the space has one. */
  node?: NodeStmt;
  label: string;
  about: string;
  strictness: Strictness;
  mode: Mode;
  /** Region ids already finished, as recorded on the Subject. */
  done: string[];
}

export function settingsOf(doc: Doc): StudySettings {
  const node = doc.stmts.find((s): s is NodeStmt => s.t === "node" && s.kind === "Subject");
  const strictness = text(node && fieldOf(node, "strictness")) as Strictness | undefined;
  const mode = text(node && fieldOf(node, "mode")) as Mode | undefined;
  return {
    node,
    label: node?.label ?? "",
    about: (node && text(fieldOf(node, "about"))) ?? "",
    strictness: strictness && STRICTNESSES.includes(strictness) ? strictness : "normal",
    mode: mode === "grow" ? "grow" : "plan",
    done: words(node && fieldOf(node, "done")),
  };
}

export interface StartOptions {
  subject: string;
  about?: string;
  mode?: Mode;
  strictness?: Strictness;
}

/** Turns a space into a study space: `use study` and the Subject card. Refuses a second Subject. */
export function startStudy(doc: Doc, o: StartOptions): string {
  if (doc.stmts.some((s) => s.t === "node" && s.kind === "Subject"))
    throw new StudyError("this space already has a Subject (it is already a study space)");
  applyOp(doc, { op: "use", pack: "study", on: true });
  const fields: Record<string, Value> = {
    strictness: sym(o.strictness ?? "normal"),
    mode: sym(o.mode ?? "plan"),
  };
  if (o.about) fields.about = o.about;
  return applyOp(doc, { op: "addNode", id: "subject", kind: "Subject", label: o.subject, fields })!;
}

/** The text of an empty plan file for a subject. */
export function planText(subject: string): string {
  const doc: Doc = { stmts: [], tail: [] };
  applyOp(doc, { op: "setTitle", title: `Plan: ${subject}` });
  applyOp(doc, { op: "use", pack: "study", on: true });
  return print(doc);
}

// ---------- the fringe ----------

export interface FringeItem {
  id: string;
  label: string;
}

/** Plan ids of the concepts that come just before it (prereq_of links point at the later one). */
export function planPrereqs(plan: Doc, id: string): string[] {
  return plan.stmts.flatMap((s) => (s.t === "edge" && s.kind === "prereq_of" && s.to === id ? [s.from] : []));
}

/**
 * The outer fringe (ALEKS): plan concepts not in the space yet whose plan prerequisites are all known here.
 * A concept with no prerequisites is in the fringe until it is revealed.
 */
export function fringe(doc: Doc, plan: Doc): FringeItem[] {
  const here = resolve(doc).nodes;
  const known = new Set(
    [...here.values()].flatMap((n) => (n.kind === "Concept" && text(fieldOf(n, "progress")) === "known" ? [n.id] : [])),
  );
  const out: FringeItem[] = [];
  for (const n of resolve(plan).nodes.values()) {
    if (n.kind !== "Concept" || here.has(n.id)) continue;
    if (planPrereqs(plan, n.id).every((p) => known.has(p))) out.push({ id: n.id, label: n.label });
  }
  return out;
}

// ---------- doors ----------

export interface DoorResult {
  door: string;
  links: string[];
  created: boolean;
}

/** Cards a detour may start at: a question, or a concept that raises one. */
const BRANCH_ORIGINS: Record<string, true> = { Check: true, Wonder: true, Concept: true };

/** Validates a branch origin before anything is written; undefined means no branch. */
function branchOrigin(doc: Doc, from: string | undefined): NodeStmt | undefined {
  if (from === undefined) return undefined;
  const n = nodeOf(doc, from);
  if (!n) throw new StudyError(`no card '${from}' in the space to branch from`);
  if (BRANCH_ORIGINS[n.kind] !== true)
    throw new StudyError(`'${from}' is a ${n.kind}; a branch starts at a Concept, Check or Wonder`);
  return n;
}

/** Links an origin to the child it opened, once. Direction is origin -> child, like `prereq_of`. */
function addBranch(doc: Doc, from: string | undefined, to: string) {
  if (from === undefined) return;
  if (from === to) throw new StudyError(`'${from}' cannot branch to itself`);
  if (edgesOf(doc, "branches_to").some((e) => e.from === from && e.to === to)) return;
  applyOp(doc, { op: "addLink", from, to, kind: "branches_to" });
}

/**
 * A fogged door to a plan concept, opened from every prerequisite already in the space. `from` makes the door a
 * detour off that question: a `branches_to` link keeps the branch visibly attached.
 */
export function door(doc: Doc, layout: Layout, plan: Doc, id: string, teaser: string, o: { from?: string } = {}): DoorResult {
  const p = resolve(plan).nodes.get(id);
  if (!p || p.kind !== "Concept") throw new StudyError(`no plan concept '${id}'`);
  if (nodeOf(doc, id)) throw new StudyError(`'${id}' is already in the space`);
  if (!teaser.trim()) throw new StudyError("a door needs a teaser question");
  branchOrigin(doc, o.from);
  const doorId = `door_${id}`;
  const existing = nodeOf(doc, doorId);
  if (existing) applyOp(doc, { op: "setNode", id: doorId, fields: { teaser, leads: id } });
  else applyOp(doc, { op: "addNode", id: doorId, kind: "Door", label: "?", fields: { teaser, leads: id } });
  const links: string[] = [];
  for (const pre of planPrereqs(plan, id)) {
    const n = nodeOf(doc, pre);
    if (!n || n.kind !== "Concept") continue;
    if (edgesOf(doc, "opens").some((e) => e.from === pre && e.to === doorId)) continue;
    applyOp(doc, { op: "addLink", from: pre, to: doorId, kind: "opens" });
    links.push(pre);
  }
  addBranch(doc, o.from, doorId);
  settle(doc, layout);
  return { door: doorId, links, created: !existing };
}

// ---------- reveal ----------

export interface RevealResult {
  concept: string;
  frame?: string;
  createdFrame: boolean;
  removedDoor: boolean;
  links: string[];
}

/** The plan region (frame) a concept belongs to: direct membership first, else the frame it sits in through nesting. */
function regionFrame(plan: Model, id: string): FrameStmt | undefined {
  const frames = [...plan.frames.values()];
  return frames.find((f) => f.members.includes(id)) ?? frames.find((f) => frameNodes(plan, f.id).includes(id));
}

/**
 * Opens a door: the plan concept becomes a learning Concept in its plan region, linked to its revealed prerequisites.
 * Incoming branches follow the card from the door to the concept, and the concept takes the door's place on the map,
 * so the branch does not jump or dangle. `from` starts a fresh branch when the space had no door yet.
 */
export function reveal(doc: Doc, layout: Layout, plan: Doc, id: string, o: { from?: string } = {}): RevealResult {
  const pm = resolve(plan);
  const p = pm.nodes.get(id);
  if (!p || p.kind !== "Concept") throw new StudyError(`no plan concept '${id}'`);
  if (nodeOf(doc, id)) throw new StudyError(`'${id}' is already in the space`);
  branchOrigin(doc, o.from);
  const doorId = `door_${id}`;
  const doorBranches = edgesOf(doc, "branches_to").flatMap((e) => (e.to === doorId ? [e.from] : []));
  // The guesses asked at the door are the learner's first thinking about it: keep the cards and their first
  // answer with the concept, instead of deleting them with the door (the growth mirror starts here).
  const guesses = edgesOf(doc, "checks").flatMap((e) => {
    const n = e.to === doorId ? nodeOf(doc, e.from) : undefined;
    return n && n.kind === "Check" && text(fieldOf(n, "type")) === "guess" ? [n] : [];
  });
  const first = guesses.flatMap((n) => {
    const reply = text(fieldOf(n, "reply"));
    return reply?.trim() ? [reply] : [];
  })[0];
  const fields: Record<string, Value> = { progress: sym("learning") };
  if (first) fields.first = first;
  applyOp(doc, { op: "addNode", id, kind: "Concept", label: p.label, fields });
  const links: string[] = [];
  for (const pre of planPrereqs(plan, id)) {
    const n = nodeOf(doc, pre);
    if (!n || n.kind !== "Concept") continue;
    if (edgesOf(doc, "prereq_of").some((e) => e.from === pre && e.to === id)) continue;
    applyOp(doc, { op: "addLink", from: pre, to: id, kind: "prereq_of" });
    links.push(pre);
  }
  const region = regionFrame(pm, id);
  let createdFrame = false;
  if (region) {
    if (frameOf(doc, region.id)) addMember(doc, region.id, id);
    else {
      applyOp(doc, { op: "addFrame", id: region.id, label: region.label, members: [id] });
      createdFrame = true;
    }
  }
  for (const g of guesses) {
    if (edgesOf(doc, "checks").some((e) => e.from === g.id && e.to === id)) continue;
    applyOp(doc, { op: "deleteLink", from: g.id, to: doorId, kind: "checks" });
    applyOp(doc, { op: "addLink", from: g.id, to: id, kind: "checks" });
  }
  // Every branch that ended at the door now ends at the concept, so no `branches_to` link dangles.
  for (const from of doorBranches) addBranch(doc, from, id);
  const doorBox = layout.nodes[doorId];
  const removedDoor = !!nodeOf(doc, doorId);
  if (removedDoor) applyOp(doc, { op: "deleteNode", id: doorId });
  // The concept takes the door's place: revealing reads as the fog lifting, not as a card jumping elsewhere.
  if (doorBox) layout.nodes[id] = { ...doorBox };
  addBranch(doc, o.from, id);
  settle(doc, layout);
  return { concept: id, frame: region?.id, createdFrame, removedDoor, links };
}

// ---------- checks ----------

export interface CheckOptions {
  type: CheckType;
  ask: string;
  options?: string[];
  /** Pick every option that fits (e.g. "select all the true ones"), not just one. */
  many?: boolean;
}

export interface CheckResult {
  check: string;
  concept: string;
}

/**
 * A question card linked to its concept (a gate check) or to a door (a `guess`, asked before the door opens).
 * Ids count up per target: check_<target>_<n>. Guesses never count towards the gate.
 */
export function check(doc: Doc, layout: Layout, concept: string, o: CheckOptions): CheckResult {
  const c = nodeOf(doc, concept);
  if (!c) throw new StudyError(`no concept or door '${concept}' in the space`);
  if (c.kind !== "Concept" && !(c.kind === "Door" && o.type === "guess"))
    throw new StudyError(`'${concept}' is a ${c.kind}; checks go on a Concept (a guess may go on a Door)`);
  if (!CHECK_TYPES.includes(o.type)) throw new StudyError(`unknown check type '${o.type}' (have: ${CHECK_TYPES.join(", ")})`);
  if (!o.ask.trim()) throw new StudyError("a check needs a question");
  let n = 1;
  while (doc.stmts.some((s) => (s.t === "node" || s.t === "frame") && s.id === `check_${concept}_${n}`)) n++;
  const id = `check_${concept}_${n}`;
  const fields: Record<string, Value> = { ask: o.ask, type: sym(o.type), status: sym("open") };
  if (o.many && !o.options?.length) throw new StudyError("--many needs --options");
  if (o.options?.length) fields.options = o.options;
  if (o.many) fields.select = sym("many");
  applyOp(doc, { op: "addNode", id, kind: "Check", label: c.kind === "Door" ? "Your guess" : c.label, fields });
  applyOp(doc, { op: "addLink", from: id, to: concept, kind: "checks" });
  settle(doc, layout);
  return { check: id, concept };
}

/** Records a verdict: status, the day it happened, and feedback about the work (never the person). */
export function grade(
  doc: Doc,
  id: string,
  status: CheckStatus,
  feedback?: string,
  opts: { today?: string } = {},
): CheckResult {
  const c = nodeOf(doc, id);
  if (!c) throw new StudyError(`no check '${id}'`);
  if (c.kind !== "Check") throw new StudyError(`'${id}' is a ${c.kind}, not a Check`);
  if (!CHECK_STATUSES.includes(status))
    throw new StudyError(`unknown check status '${status}' (have: ${CHECK_STATUSES.join(", ")})`);
  const fields: Record<string, Value | null> = { status: sym(status), on: opts.today ?? localDate() };
  if (feedback?.trim()) fields.feedback = feedback;
  applyOp(doc, { op: "setNode", id, fields });
  const target = edgesOf(doc, "checks").find((e) => e.from === id)?.to;
  // The trail keeps the learner's own words: the first answer ever given stays, the latest explanation moves on.
  // A guess is their thinking before the lesson, so it may seed `first` but never becomes `mine`.
  const reply = text(fieldOf(c, "reply"));
  const concept = target ? nodeOf(doc, target) : undefined;
  if (reply?.trim() && concept?.kind === "Concept") {
    const update: Record<string, Value> = {};
    if (!text(fieldOf(concept, "first"))?.trim()) update.first = reply;
    if (text(fieldOf(c, "type")) !== "guess") update.mine = reply;
    if (Object.keys(update).length) applyOp(doc, { op: "setNode", id: concept.id, fields: update });
  }
  return { check: id, concept: target ?? "" };
}

/** The Check cards linked `checks -> concept`. */
export function checksFor(doc: Doc, concept: string): NodeStmt[] {
  return edgesOf(doc, "checks").flatMap((e) => {
    const n = e.to === concept ? nodeOf(doc, e.from) : undefined;
    return n && n.kind === "Check" ? [n] : [];
  });
}

// ---------- the gate ----------

/** What the strictness still lacks, or undefined when the gate is open. */
export function gateMissing(strictness: Strictness, checks: NodeStmt[]): string | undefined {
  const passed = checks.filter((c) => text(fieldOf(c, "status")) === "passed" && text(fieldOf(c, "type")) !== "guess");
  // A verdict on an empty card is not evidence: the learner's answer has to be on it (a guess is not evidence).
  const answered = passed.filter((c) => !!text(fieldOf(c, "type")) && !!text(fieldOf(c, "reply"))?.trim());
  const types = new Set(answered.map((c) => text(fieldOf(c, "type"))!));
  const days = new Set(answered.flatMap((c) => text(fieldOf(c, "on")) ?? []));
  const have = types.size
    ? `; passed: ${[...types].join(", ")}`
    : passed.length
      ? "; the passed cards have no answer on them"
      : "; no passed checks yet";
  if (strictness === "gentle") return types.size >= 1 ? undefined : `gentle needs 1 passed check of any type${have}`;
  if (strictness === "normal") return types.size >= 2 ? undefined : `normal needs 2 passed checks of different types${have}`;
  const gaps: string[] = [];
  if (types.size < 3) gaps.push(`3 passed checks of different types${have}`);
  if (!types.has("apply")) gaps.push("one of them an apply check");
  if (days.size < 2) gaps.push(`${gaps.length ? "and " : ""}passes on 2 different days (have ${days.size})`);
  return gaps.length ? `strict needs ${gaps.join(", ")}` : undefined;
}

export interface PassResult {
  concept: string;
  order: number;
  lit: string;
  /** Regions (frames) whose Concept members all became known with this pass. */
  regions: FringeItem[];
  /** The fringe after the pass (empty when there is no plan to read). */
  fringe: FringeItem[];
}

function nextOrder(doc: Doc): number {
  let max = 0;
  for (const s of doc.stmts) {
    if (s.t !== "node" || s.kind !== "Concept") continue;
    const v = count(fieldOf(s, "order"));
    if (v !== undefined && v > max) max = v;
  }
  return max + 1;
}

/**
 * The plan's region rule: a region is done when every plan member of its frame is known in the space.
 * Records that on the Subject once and returns only the regions this pass finished.
 */
function closeRegions(doc: Doc, plan: Doc | undefined, id: string): FringeItem[] {
  const s = settingsOf(doc);
  if (!plan || !s.node) return [];
  const pm = resolve(plan);
  const frame = regionFrame(pm, id);
  if (!frame || s.done.includes(frame.id)) return [];
  const m = resolve(doc);
  const allKnown = frameNodes(pm, frame.id).every((x) => {
    const n = m.nodes.get(x);
    return !!n && n.kind === "Concept" && text(fieldOf(n, "progress")) === "known";
  });
  if (!allKnown) return [];
  applyOp(doc, { op: "setNode", id: s.node.id, fields: { done: [...s.done.map(sym), sym(frame.id)] } });
  return [{ id: frame.id, label: frame.label }];
}

/** The gate: refused unless the strictness's check rule is met (or `prior`: something already known). */
export function pass(
  doc: Doc,
  layout: Layout,
  plan: Doc | undefined,
  id: string,
  o: { today?: string; prior?: boolean } = {},
): PassResult {
  const n = nodeOf(doc, id);
  if (!n) throw new StudyError(`no concept '${id}' in the space`);
  if (n.kind !== "Concept") throw new StudyError(`'${id}' is a ${n.kind}, not a Concept`);
  const was = text(fieldOf(n, "progress")) ?? "unseen";
  if (was === "known") throw new StudyError(`'${id}' is already known (lit ${text(fieldOf(n, "lit")) ?? "?"})`);
  const { strictness } = settingsOf(doc);
  const checks = checksFor(doc, id);
  if (!o.prior) {
    const missing = gateMissing(strictness, checks);
    if (missing) throw new StudyError(`not yet: ${missing}`);
  }
  const today = o.today ?? localDate();
  const order = nextOrder(doc);
  // A card can be graded before its answer is written (omp grades from chat, the canvas writes the reply just
  // after) and a revealed door already holds the first guess. Fill any missing mirror fields before lighting it.
  const replied = checks.filter((c) => !!text(fieldOf(c, "type")) && !!text(fieldOf(c, "reply"))?.trim());
  const answers = replied.map((c) => text(fieldOf(c, "reply"))!);
  const latest = [...replied].reverse().find((c) => text(fieldOf(c, "type")) !== "guess");
  const latestAnswer = latest ? text(fieldOf(latest, "reply")) : undefined;
  const history: Record<string, Value> = {};
  if (!text(fieldOf(n, "first"))?.trim() && answers.length) history.first = answers[0];
  if (!text(fieldOf(n, "mine"))?.trim() && latestAnswer) history.mine = latestAnswer;
  if (Object.keys(history).length) applyOp(doc, { op: "setNode", id, fields: history });
  applyOp(doc, { op: "setNode", id, fields: { progress: sym("known"), lit: today, order } });
  const regions = closeRegions(doc, plan, id);
  const fresh = plan ? fringe(doc, plan) : [];
  settle(doc, layout);
  return { concept: id, order, lit: today, regions, fringe: fresh };
}

// ---------- wonders ----------

export interface WonderResult {
  wonder: string;
  frame: string;
}

/** A question on the wonder wall; the wall frame is created the first time. */
export function wonder(doc: Doc, layout: Layout, question: string): WonderResult {
  if (!question.trim()) throw new StudyError("a wonder needs a question");
  const id = makeId(doc, question);
  applyOp(doc, { op: "addNode", id, kind: "Wonder", label: question, fields: { answered: false } });
  const frame = "wonders";
  if (frameOf(doc, frame)) addMember(doc, frame, id);
  else applyOp(doc, { op: "addFrame", id: frame, label: "Wonder wall", members: [id] });
  settle(doc, layout);
  return { wonder: id, frame };
}

/** Closes the loop: the learner can answer their own question now. */
export function answer(doc: Doc, id: string, body: string): WonderResult {
  const w = nodeOf(doc, id);
  if (!w) throw new StudyError(`no wonder '${id}'`);
  if (w.kind !== "Wonder") throw new StudyError(`'${id}' is a ${w.kind}, not a Wonder`);
  applyOp(doc, { op: "setNode", id, fields: { answered: true, answer: body } });
  return { wonder: id, frame: "wonders" };
}

// ---------- far neighbours ----------

/** A far neighbour: the same idea from another field, a person, a story. */
export function far(
  doc: Doc,
  layout: Layout,
  concept: string,
  label: string,
  body: string,
  o: { from?: string } = {},
): string {
  const c = nodeOf(doc, concept);
  if (!c) throw new StudyError(`no concept '${concept}' in the space`);
  if (c.kind !== "Concept") throw new StudyError(`'${concept}' is a ${c.kind}, not a Concept`);
  const fields: Record<string, Value> = { body };
  if (o.from) fields.from = o.from;
  const id = applyOp(doc, { op: "addNode", kind: "Far", label, fields })!;
  applyOp(doc, { op: "addLink", from: id, to: concept, kind: "example_of" });
  settle(doc, layout);
  return id;
}

// ---------- status ----------

const quote = (s: string) => JSON.stringify(s);

/** A compact, human-readable state of the study space (the phone shows the pretty version). */
export function status(doc: Doc, plan?: Doc): string {
  const m = resolve(doc);
  const s = settingsOf(doc);
  if (!s.node) return "not a study space: no Subject (run `loren study new FILE --subject \"...\"`)";
  const out: string[] = [];
  out.push(`subject ${quote(s.label)} · ${s.strictness} · ${s.mode}${s.about ? ` · ${s.about}` : ""}`);
  const progress = (n: NodeStmt) => text(fieldOf(n, "progress")) ?? "unseen";
  const concepts = [...m.nodes.values()].filter((n) => n.kind === "Concept");
  const known = concepts
    .filter((n) => progress(n) === "known")
    .sort((a, b) => (count(fieldOf(a, "order")) ?? 0) - (count(fieldOf(b, "order")) ?? 0));
  out.push(
    known.length
      ? `trail: ${known.map((n) => `${count(fieldOf(n, "order")) ?? "?"}. ${n.label} (${text(fieldOf(n, "lit")) ?? "?"})`).join(" · ")}`
      : "trail: empty",
  );
  const learning = concepts.filter((n) => progress(n) === "learning");
  out.push(learning.length ? `learning: ${learning.map((n) => n.label).join(", ")}` : "learning: none");
  const doneIds = new Set(s.done);
  const pm = plan ? resolve(plan) : undefined;
  const regions: string[] = [];
  for (const f of m.frames.values()) {
    const members = frameNodes(m, f.id).flatMap((x) => {
      const n = m.nodes.get(x);
      return n && n.kind === "Concept" ? [n] : [];
    });
    if (!members.length) continue;
    const planIds = pm && pm.frames.has(f.id) ? frameNodes(pm, f.id) : [];
    const done =
      doneIds.has(f.id) ||
      (planIds.length > 0 &&
        planIds.every((x) => {
          const n = m.nodes.get(x);
          return !!n && n.kind === "Concept" && text(fieldOf(n, "progress")) === "known";
        }));
    regions.push(`${quote(f.label)} ${done ? "done" : "open"} — ${members.map((n) => `${n.label} ${progress(n)}`).join(", ")}`);
  }
  out.push(regions.length ? `regions: ${regions.join(" · ")}` : "regions: none");
  const doors = [...m.nodes.values()].filter((n) => n.kind === "Door");
  out.push(doors.length ? `doors: ${doors.map((n) => `${n.id} -> ${text(fieldOf(n, "leads")) ?? "?"}`).join(", ")}` : "doors: none");
  // every open question card (gate checks and door guesses), with what the learner answered on it
  const open = [...m.nodes.values()].filter((c) => c.kind === "Check" && text(fieldOf(c, "status")) === "open");
  out.push(
    open.length
      ? `checks open: ${open
          .map((c) => {
            const reply = text(fieldOf(c, "reply"));
            const on = edgesOf(doc, "checks").find((e) => e.from === c.id)?.to ?? "?";
            return `${c.id} [${text(fieldOf(c, "type")) ?? "?"}] on ${on}: ${text(fieldOf(c, "ask")) ?? ""}${reply ? ` | reply: ${reply}` : " | no reply yet"}`;
          })
          .join(" · ")}`
      : "checks open: none",
  );
  const wonders = [...m.nodes.values()].filter((n) => n.kind === "Wonder" && fieldOf(n, "answered") !== true);
  out.push(wonders.length ? `wonders: ${wonders.map((n) => `${n.id} ${quote(n.label)}`).join(", ")}` : "wonders: none");
  if (plan) {
    const f = fringe(doc, plan);
    out.push(f.length ? `fringe: ${f.map((x) => `${x.id} ${quote(x.label)}`).join(", ")}` : "fringe: none");
  }
  return out.join("\n");
}
