// Desk cards: what omp leaves on the table (todo, ask, finding, decision, risk) (docs/PROJECT.md "Akışlar" 9,
// "v6: masa kartları"). Pure logic: every function edits a Doc and its Layout in memory; the CLI writes both
// (like `loren apply` and `loren study`).

import {
  type Doc,
  type FrameStmt,
  type Layout,
  type Model,
  type NodeStmt,
  type Value,
  applyOp,
  autoPlace,
  isSym,
  makeId,
  pruneLayout,
  resolve,
  sym,
} from "./spacedoc";

export const DESK_KINDS = ["todo", "ask", "finding", "decision", "risk"] as const;
export type DeskKind = (typeof DESK_KINDS)[number];
export const RISK_LEVELS = ["low", "medium", "high"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export type By = "omp" | "user";

/** The id prefix of each desk card (t_migrate, a_auth, f_cache, d_db, r_lock). */
const ID_PREFIX: Record<DeskKind, string> = { todo: "t", ask: "a", finding: "f", decision: "d", risk: "r" };

export class DeskError extends Error {}

export function isDeskKind(kind: string): kind is DeskKind {
  return (DESK_KINDS as readonly string[]).includes(kind);
}

// ---------- todo steps ----------

export interface Step {
  done: boolean;
  text: string;
  owner?: string;
  due?: string;
}

const STEP_RE = /^\s*\[([ xX])\]\s*(.*)$/;
const OWNER_RE = /^@([^\s@~]+)$/;
const DUE_RE = /^~(\d{4}-\d{2}-\d{2})$/;

/**
 * One todo step: `[ ] buy milk @omp ~2026-12-01`. The marker, the owner and the due date are optional, but the
 * canonical form always writes the marker; the owner and the date are read from the end of the line.
 */
export function parseStep(s: string): Step {
  const m = STEP_RE.exec(s);
  let rest = m ? m[2] : s.trim();
  const done = !!m && m[1].toLowerCase() === "x";
  const words = rest.split(/\s+/).filter(Boolean);
  let owner: string | undefined;
  let due: string | undefined;
  while (words.length) {
    const w = words[words.length - 1];
    const d = DUE_RE.exec(w);
    if (d && !due) {
      due = d[1];
      words.pop();
      continue;
    }
    const o = OWNER_RE.exec(w);
    if (o && !owner) {
      owner = o[1];
      words.pop();
      continue;
    }
    break;
  }
  rest = words.join(" ");
  const st: Step = { done, text: rest };
  if (owner) st.owner = owner;
  if (due) st.due = due;
  return st;
}

/** The canonical text of a step: `[x] text @owner ~YYYY-MM-DD`. */
export function printStep(s: Step): string {
  return [s.done ? "[x]" : "[ ]", s.text, s.owner && "@" + s.owner, s.due && "~" + s.due].filter(Boolean).join(" ");
}

// ---------- field helpers ----------

const text = (v: Value | undefined): string | undefined =>
  v === undefined ? undefined : isSym(v) ? v.sym : typeof v === "string" ? v : undefined;
/** The entries of a list field, whether they were written as bare words or quoted text. */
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

function frameOf(doc: Doc, id: string): FrameStmt | undefined {
  const s = doc.stmts.find((x) => x.t === "frame" && x.id === id);
  return s?.t === "frame" ? s : undefined;
}

/** The node of a desk card, checked against the card it shows; a plain box or another card is an error. */
function deskCard(doc: Doc, id: string): { node: NodeStmt; card: DeskKind } {
  const node = nodeOf(doc, id);
  if (!node) throw new DeskError(`no node '${id}'`);
  const card = resolve(doc).kinds.get(node.kind)?.card;
  if (!card || !isDeskKind(card)) throw new DeskError(`'${id}' is a ${node.kind}, not a desk card`);
  return { node, card };
}

/** Prunes vanished nodes from the layout and places the new ones, exactly as `loren apply` does. */
function settle(doc: Doc, layout: Layout) {
  const m = resolve(doc);
  pruneLayout(m, layout);
  autoPlace(m, layout);
}

// ---------- finished cards ----------

/**
 * A finished card stays in place, drawn faint: stuck out, an answered ask, or a todo whose steps are all ticked
 * (at least one). docs/PROJECT.md "v6: masa kartları" "Biten kart".
 */
export function isFinished(m: Model, id: string): boolean {
  const n = m.nodes.get(id);
  if (!n) return false;
  if (fieldOf(n, "struck") === true) return true;
  const card = m.kinds.get(n.kind)?.card;
  if (card === "ask") return fieldOf(n, "answered") === true;
  if (card === "todo") {
    const steps = words(fieldOf(n, "steps")).map(parseStep);
    return steps.length > 0 && steps.every((s) => s.done);
  }
  return false;
}

/** Every desk card of the space, in file order. */
export function deskCards(m: Model): NodeStmt[] {
  return [...m.nodes.values()].filter((n) => {
    const card = m.kinds.get(n.kind)?.card;
    return card !== undefined && isDeskKind(card);
  });
}

// ---------- putting a card ----------

export interface PutOptions {
  /** Nodes the card is about; each gets an `about` link. */
  on?: string[];
  /** The body; on an ask it is the prompt, on a decision the chosen thing. */
  body?: string;
  /** Todo steps, in the `[ ] text @owner ~YYYY-MM-DD` syntax (or plain text). */
  steps?: string[];
  /** A decision's reason. */
  why?: string;
  /** An ask's choices. */
  options?: string[];
  /** The ask takes several options (select: many). */
  many?: boolean;
  /** A risk's level. */
  level?: RiskLevel;
  /** A finding's `path:lines` or web address. */
  source?: string;
  by?: By;
}

export interface PutResult {
  card: string;
  kind: DeskKind;
  /** Nodes the card was linked `about`. */
  links: string[];
  /** The "Desk" frame, when the card belongs to no node. */
  frame?: string;
}

/** A fresh card id from the label: t_migrate, a_auth, ... unique among nodes and frames. */
function cardId(doc: Doc, kind: DeskKind, label: string): string {
  const slug = makeId({ stmts: [], tail: [] }, label);
  const base = `${ID_PREFIX[kind]}_${slug}`;
  const taken = new Set(doc.stmts.flatMap((s) => (s.t === "node" || s.t === "frame" ? [s.id] : [])));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** The frame for cards that are about nothing in particular: "Desk", made the first time. */
function deskFrame(doc: Doc, id: string): string {
  const f =
    frameOf(doc, "desk") ?? doc.stmts.find((s): s is FrameStmt => s.t === "frame" && s.label === "Desk");
  if (f) {
    if (!f.members.includes(id)) applyOp(doc, { op: "setFrame", id: f.id, members: [...f.members, id] });
    return f.id;
  }
  return applyOp(doc, { op: "addFrame", label: "Desk", members: [id] })!;
}

/**
 * Puts a desk card on the table: created by omp and already seen, linked `about` to every `--on` node, or put in
 * the "Desk" frame when it belongs to no node. docs/PROJECT.md "Akışlar" 9.
 */
export function put(doc: Doc, layout: Layout, kind: DeskKind, label: string, o: PutOptions = {}): PutResult {
  if (!isDeskKind(kind)) throw new DeskError(`unknown desk card '${kind}' (have: ${DESK_KINDS.join(", ")})`);
  const title = label.trim();
  if (!title) throw new DeskError("a desk card needs a label");
  const on = [...new Set(o.on ?? [])];
  for (const id of on) if (!nodeOf(doc, id)) throw new DeskError(`no node '${id}'`);
  if (o.level !== undefined && !RISK_LEVELS.includes(o.level))
    throw new DeskError(`--level must be ${RISK_LEVELS.join(", ")}`);
  const used = <K extends keyof PutOptions>(flag: K, forKind: DeskKind, set = o[flag] !== undefined) => {
    if (set && kind !== forKind) throw new DeskError(`--${flag} is for ${forKind} cards`);
  };
  used("steps", "todo");
  used("options", "ask");
  used("many", "ask", o.many === true);
  used("why", "decision");
  used("level", "risk");
  used("source", "finding");
  if (o.many && !o.options?.length) throw new DeskError("--many needs --options");

  const fields: Record<string, Value> = { by: sym(o.by ?? "omp"), seen: true };
  if (kind === "todo") {
    if (o.steps?.length) fields.steps = o.steps.map((s) => printStep(parseStep(s)));
    if (o.body?.trim()) fields.body = o.body;
  } else if (kind === "ask") {
    fields.prompt = o.body?.trim() || title;
    if (o.options?.length) fields.options = o.options;
    if (o.many) fields.select = sym("many");
  } else if (kind === "finding") {
    if (o.body?.trim()) fields.body = o.body;
    if (o.source?.trim()) fields.source = o.source;
  } else if (kind === "decision") {
    fields.chosen = o.body?.trim() || title;
    if (o.why?.trim()) fields.why = o.why;
  } else if (kind === "risk") {
    if (o.body?.trim()) fields.body = o.body;
    if (o.level) fields.level = sym(o.level);
  }

  const id = cardId(doc, kind, title);
  applyOp(doc, { op: "addNode", id, kind, label: title, fields });
  for (const to of on) applyOp(doc, { op: "addLink", from: id, to, kind: "about" });
  const frame = on.length ? undefined : deskFrame(doc, id);
  settle(doc, layout);
  return { card: id, kind, links: on, frame };
}

// ---------- step, answer, strike ----------

export interface StepResult {
  card: string;
  /** 1-based, as the user counts the steps. */
  index: number;
  step: Step;
  total: number;
  done: number;
}

/** Ticks or unticks one todo step (1-based) and writes the canonical step list back. */
export function step(doc: Doc, id: string, index: number, done: boolean): StepResult {
  const { node, card } = deskCard(doc, id);
  if (card !== "todo") throw new DeskError(`'${id}' is a ${card} card, not a todo`);
  const raw = words(fieldOf(node, "steps"));
  if (!Number.isInteger(index) || index < 1 || index > raw.length)
    throw new DeskError(`${id} has ${raw.length} step(s); the step is counted from 1`);
  const steps = raw.map(parseStep);
  steps[index - 1] = { ...steps[index - 1], done };
  applyOp(doc, { op: "setNode", id, fields: { steps: steps.map(printStep) } });
  return { card: id, index, step: steps[index - 1], total: steps.length, done: steps.filter((s) => s.done).length };
}

export interface AnswerResult {
  card: string;
  reply: string;
}

/** Answers an ask card: the reply and `answered: true` (a finished card stays in place). */
export function answer(doc: Doc, id: string, reply: string): AnswerResult {
  const { card } = deskCard(doc, id);
  if (card !== "ask") throw new DeskError(`'${id}' is a ${card} card, not an ask`);
  const body = reply.trim();
  if (!body) throw new DeskError("the answer is empty");
  applyOp(doc, { op: "setNode", id, fields: { reply: body, answered: true } });
  return { card: id, reply: body };
}

export interface StrikeResult {
  card: string;
  struck: boolean;
}

/** Strikes a card through (it stays on the table, faint); `undo` takes the line away again. */
export function strike(doc: Doc, id: string, undo = false): StrikeResult {
  deskCard(doc, id);
  applyOp(doc, { op: "setNode", id, fields: { struck: !undo } });
  return { card: id, struck: !undo };
}

// ---------- status ----------

export interface DeskItem {
  id: string;
  kind: DeskKind;
  label: string;
  /** Not finished yet (see isFinished). */
  open: boolean;
  /** omp has not looked at it since its last change. */
  seen: boolean;
  /** What changed, from the card's own fields (there is no history to compare against). */
  detail: string;
}

const quote = (s: string) => JSON.stringify(s);
const brief = (s: string, max = 80): string => (s.length > max ? s.slice(0, max - 3) + "..." : s);

/** What the card holds now; the closest a stateless reader gets to "what changed". */
function detailOf(n: NodeStmt, card: DeskKind): string {
  const bits = [`by ${text(fieldOf(n, "by")) ?? "?"}`];
  if (card === "todo") {
    const steps = words(fieldOf(n, "steps")).map(parseStep);
    const done = steps.filter((s) => s.done).length;
    bits.push(steps.length ? `steps ${done}/${steps.length} done` : "no steps");
    const next = steps.find((s) => !s.done);
    if (next) bits.push(`next ${quote(printStep(next))}`);
  } else if (card === "ask") {
    const reply = text(fieldOf(n, "reply"));
    bits.push(fieldOf(n, "answered") === true ? `answered ${quote(brief(reply ?? ""))}` : reply ? `reply ${quote(brief(reply))}` : "no reply yet");
    const options = words(fieldOf(n, "options"));
    if (options.length) bits.push(`${options.length} option(s)${text(fieldOf(n, "select")) === "many" ? ", many" : ""}`);
  } else if (card === "finding") {
    const source = text(fieldOf(n, "source"));
    if (source) bits.push(`source ${quote(brief(source))}`);
    const body = text(fieldOf(n, "body"));
    if (body) bits.push(`body ${quote(brief(body))}`);
  } else if (card === "decision") {
    const chosen = text(fieldOf(n, "chosen"));
    if (chosen) bits.push(`chosen ${quote(brief(chosen))}`);
    const why = text(fieldOf(n, "why"));
    if (why) bits.push(`why ${quote(brief(why))}`);
  } else if (card === "risk") {
    bits.push(`level ${text(fieldOf(n, "level")) ?? "?"}`);
    const body = text(fieldOf(n, "body"));
    if (body) bits.push(`body ${quote(brief(body))}`);
  }
  return bits.join(" · ");
}

/**
 * The cards omp should look at: every open card and every card it has not seen, with what the card holds now.
 * docs/PROJECT.md "Akışlar" 9 `loren desk status`.
 */
export function deskStatus(doc: Doc): DeskItem[] {
  const m = resolve(doc);
  return deskCards(m).flatMap((n) => {
    const kind = m.kinds.get(n.kind)!.card as DeskKind;
    const open = !isFinished(m, n.id);
    const seen = fieldOf(n, "seen") === true;
    return open || !seen ? [{ id: n.id, kind, label: n.label, open, seen, detail: detailOf(n, kind) }] : [];
  });
}

/** A compact list for the terminal; the canvas shows the pretty version. */
export function status(doc: Doc): string {
  const m = resolve(doc);
  const cards = deskCards(m);
  if (!cards.length) return "desk: no cards";
  const items = deskStatus(doc);
  if (!items.length) return `desk: nothing new (${cards.length} cards, all finished and seen)`;
  const head = `desk: ${items.filter((x) => x.open).length} open, ${items.filter((x) => !x.seen).length} unseen (${cards.length} cards)`;
  return [
    head,
    ...items.map(
      (x) => `${x.kind} ${x.id} ${quote(x.label)} · ${x.open ? "open" : "done"}${x.seen ? "" : " · unseen"} · ${x.detail}`,
    ),
  ].join("\n");
}

/** Marks every unseen card seen; returns the ids it changed. Run after reading `status`. */
export function markSeen(doc: Doc): string[] {
  const changed: string[] = [];
  for (const n of deskCards(resolve(doc))) {
    if (fieldOf(n, "seen") === true) continue;
    applyOp(doc, { op: "setNode", id: n.id, fields: { seen: true } });
    changed.push(n.id);
  }
  return changed;
}
