// Loren Space document model: parse, print, resolve (packs + validation), ops, auto-placement, Mermaid export.
// Dependency-free; DevDeck+ copies this file verbatim as web/src/spacedoc.ts (tested here).

// ---------- types ----------

export interface Sym {
  sym: string;
}
export type Value = string | number | boolean | Sym | Value[];

export interface FieldDef {
  name: string;
  type: string; // text md number bool enum list ref url code date
  options?: string[]; // enum(a, b)
  required?: boolean; // trailing !
}

interface StmtBase {
  line: number;
  comments: string[]; // own-line comments directly above, without '#'
  trail?: string; // same-line comment after the statement
  gap?: boolean; // blank line before it
}
export interface TitleStmt extends StmtBase {
  t: "space";
  title: string;
}
/** The project folder the space describes; an agent working on the space starts there. */
export interface RootStmt extends StmtBase {
  t: "root";
  path: string;
}
export interface UseStmt extends StmtBase {
  t: "use";
  packs: string[];
}
export interface KindStmt extends StmtBase {
  t: "kind";
  name: string;
  props: [string, Value][];
  fields: FieldDef[];
}
export interface LinkKindStmt extends StmtBase {
  t: "link";
  name: string;
  props: [string, Value][];
}
export interface NodeStmt extends StmtBase {
  t: "node";
  id: string;
  kind: string;
  label: string;
  fields: [string, Value][];
}
export interface EdgeStmt extends StmtBase {
  t: "edge";
  from: string;
  to: string;
  kind: string; // "" = plain
  label?: string;
}
export interface FrameStmt extends StmtBase {
  t: "frame";
  id: string;
  label: string;
  members: string[];
}
export type Stmt = TitleStmt | RootStmt | UseStmt | KindStmt | LinkKindStmt | NodeStmt | EdgeStmt | FrameStmt;

export interface Doc {
  stmts: Stmt[];
  tail: string[]; // comments after the last statement
}

export interface Diag {
  severity: "error" | "warning";
  line: number;
  col?: number;
  msg: string;
  ref?: string; // node / frame id it concerns
}

export const SHAPES = ["box", "round", "circle", "diamond", "hex", "note", "store", "pill"] as const;
export const COLORS = ["c1", "c2", "c3", "c4", "c5", "c6", "muted", "accent", "success", "warning", "error"] as const;
export const FIELD_TYPES = ["text", "md", "number", "bool", "enum", "list", "ref", "url", "code", "date"] as const;
/** Every kind carries this field besides its own (`docs/PROJECT.md` "Veri", sub-space link): the file to open inside. */
export const SPACE_FIELD = "space";
export const ARROWS = ["filled", "open", "none", "diamond"] as const;
export const STYLES = ["solid", "dashed", "dotted"] as const;
const KEYWORDS = new Set(["space", "root", "use", "kind", "link", "node", "frame", "true", "false"]);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const isSym = (v: unknown): v is Sym => typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as Sym).sym === "string";
export const sym = (s: string): Sym => ({ sym: s });

// ---------- tokenizer ----------

type TokT = "id" | "str" | "num" | "nl" | "sym" | "comment" | "eof";
interface Tok {
  t: TokT;
  v: string;
  line: number;
  col: number;
  own?: boolean; // comment alone on its line
  blank?: boolean; // nl token that ends a blank line
}

export class ParseError extends Error {
  constructor(
    msg: string,
    public line: number,
    public col: number,
  ) {
    super(msg);
  }
}

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0,
    line = 1,
    col = 1,
    lineHasTok = false;
  const adv = (n: number) => {
    for (let k = 0; k < n; k++) {
      if (src[i] === "\n") {
        line++;
        col = 1;
      } else col++;
      i++;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") {
      toks.push({ t: "nl", v: "\n", line, col, blank: !lineHasTok });
      lineHasTok = false;
      adv(1);
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      adv(1);
      continue;
    }
    const l = line,
      cl = col;
    if (c === "#") {
      let j = i;
      while (j < src.length && src[j] !== "\n") j++;
      toks.push({ t: "comment", v: src.slice(i + 1, j).replace(/^ /, "").trimEnd(), line: l, col: cl, own: !lineHasTok });
      adv(j - i);
      lineHasTok = true;
      continue;
    }
    lineHasTok = true;
    if (src.startsWith('"""', i)) {
      const end = src.indexOf('"""', i + 3);
      if (end < 0) throw new ParseError("unterminated \"\"\" string", l, cl);
      let body = src.slice(i + 3, end);
      if (body.startsWith("\n")) body = body.slice(1);
      toks.push({ t: "str", v: body, line: l, col: cl });
      adv(end + 3 - i);
      continue;
    }
    if (c === '"') {
      let j = i + 1,
        out = "";
      while (j < src.length && src[j] !== '"') {
        if (src[j] === "\n") throw new ParseError("unterminated string", l, cl);
        if (src[j] === "\\") {
          const e = src[j + 1];
          out += e === "n" ? "\n" : e === "t" ? "\t" : (e ?? "");
          j += 2;
        } else out += src[j++];
      }
      if (j >= src.length) throw new ParseError("unterminated string", l, cl);
      toks.push({ t: "str", v: out, line: l, col: cl });
      adv(j + 1 - i);
      continue;
    }
    const num = /^-?(\d+(\.\d+)?|\.\d+)/.exec(src.slice(i, i + 40));
    if (num && (c !== "-" || /[\s:,[(]/.test(prevNonSpace(src, i)))) {
      toks.push({ t: "num", v: num[0], line: l, col: cl });
      adv(num[0].length);
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i, i + 200));
    if (id) {
      toks.push({ t: "id", v: id[0], line: l, col: cl });
      adv(id[0].length);
      continue;
    }
    for (const s of ["-->", "->", "{", "}", "[", "]", "(", ")", ":", ";", ",", "!", "-"]) {
      if (src.startsWith(s, i)) {
        toks.push({ t: "sym", v: s, line: l, col: cl });
        adv(s.length);
        break;
      }
    }
    if (l === line && cl === col) throw new ParseError(`unexpected character '${c}'`, l, cl);
  }
  toks.push({ t: "eof", v: "", line, col });
  return toks;
}

function prevNonSpace(src: string, i: number): string {
  let j = i - 1;
  while (j >= 0 && (src[j] === " " || src[j] === "\t")) j--;
  return j < 0 ? "\n" : src[j];
}

// ---------- parser ----------

export interface ParseResult {
  doc: Doc;
  errors: Diag[];
}

/** Parses a .space source. Syntax errors are reported per statement; the parser skips to the next line and continues. */
export function parse(src: string): ParseResult {
  const errors: Diag[] = [];
  let toks: Tok[];
  try {
    toks = tokenize(src);
  } catch (e) {
    if (e instanceof ParseError) return { doc: { stmts: [], tail: [] }, errors: [{ severity: "error", line: e.line, col: e.col, msg: e.message }] };
    throw e;
  }
  let p = 0;
  const peek = (k = 0) => toks[p + k];
  const next = () => toks[p++];
  const fail = (msg: string, t = peek()): never => {
    throw new ParseError(msg, t.line, t.col);
  };
  const expect = (t: TokT, v?: string): Tok => {
    const k = peek();
    if (k.t !== t || (v !== undefined && k.v !== v)) fail(`expected ${v ? `'${v}'` : t}, got ${k.t === "eof" ? "end of file" : `'${k.v}'`}`);
    return next();
  };
  const skipInBlock = () => {
    while (peek().t === "nl" || peek().t === "comment" || (peek().t === "sym" && peek().v === ";")) next();
  };
  const ident = (what: string): string => {
    const k = peek();
    if (k.t !== "id") fail(`expected ${what}`);
    return next().v;
  };
  const value = (): Value => {
    const k = peek();
    if (k.t === "str") return next().v;
    if (k.t === "num") return Number(next().v);
    if (k.t === "id") {
      next();
      if (k.v === "true") return true;
      if (k.v === "false") return false;
      return sym(k.v);
    }
    if (k.t === "sym" && k.v === "[") {
      next();
      const out: Value[] = [];
      skipInBlock();
      while (!(peek().t === "sym" && peek().v === "]")) {
        out.push(value());
        skipInBlock();
        if (peek().t === "sym" && peek().v === ",") next();
        skipInBlock();
        if (peek().t === "eof") fail("unterminated list");
      }
      next();
      return out;
    }
    return fail("expected a value");
  };
  // { key: value; ... }  with an optional handler for nested `fields { }`
  const block = (onFields?: () => void): [string, Value][] => {
    expect("sym", "{");
    const props: [string, Value][] = [];
    skipInBlock();
    while (!(peek().t === "sym" && peek().v === "}")) {
      if (peek().t === "eof") fail("unterminated block");
      const key = ident("a property name");
      if (key === "fields" && onFields && peek().t === "sym" && peek().v === "{") onFields();
      else {
        expect("sym", ":");
        props.push([key, value()]);
      }
      skipInBlock();
    }
    next();
    return props;
  };
  const fieldDefs = (): FieldDef[] => {
    const out: FieldDef[] = [];
    expect("sym", "{");
    skipInBlock();
    while (!(peek().t === "sym" && peek().v === "}")) {
      if (peek().t === "eof") fail("unterminated fields block");
      const name = ident("a field name");
      expect("sym", ":");
      const type = ident("a field type");
      const f: FieldDef = { name, type };
      if (peek().t === "sym" && peek().v === "(") {
        next();
        f.options = [];
        while (!(peek().t === "sym" && peek().v === ")")) {
          const o = peek();
          if (o.t !== "id" && o.t !== "str" && o.t !== "num") fail("expected an option");
          f.options.push(next().v);
          if (peek().t === "sym" && peek().v === ",") next();
        }
        next();
      }
      if (peek().t === "sym" && peek().v === "!") {
        next();
        f.required = true;
      }
      out.push(f);
      skipInBlock();
    }
    next();
    return out;
  };

  const stmts: Stmt[] = [];
  let pending: string[] = [];
  let gap = false;
  const isEdgeOp = (k: Tok) => k.t === "sym" && (k.v === "-->" || k.v === "-");

  while (peek().t !== "eof") {
    const k = peek();
    if (k.t === "nl") {
      if (k.blank) gap = true;
      next();
      continue;
    }
    if (k.t === "comment") {
      next();
      if (k.own) {
        if (gap && pending.length) pending.push("");
        pending.push(k.v);
      }
      continue;
    }
    if (k.t === "sym" && k.v === ";") {
      next();
      continue;
    }
    const start = p;
    try {
      const base = { line: k.line, comments: pending, gap: gap || undefined };
      let st: Stmt;
      if (k.t !== "id") fail(`unexpected '${k.v}'`);
      if (KEYWORDS.has(k.v) && !isEdgeOp(peek(1))) {
        next();
        switch (k.v) {
          case "space":
            st = { t: "space", ...base, title: expect("str").v };
            break;
          case "root":
            st = { t: "root", ...base, path: expect("str").v };
            break;
          case "use": {
            const packs = [ident("a pack name")];
            while (peek().t === "sym" && peek().v === ",") {
              next();
              packs.push(ident("a pack name"));
            }
            st = { t: "use", ...base, packs };
            break;
          }
          case "kind": {
            const name = ident("a kind name");
            let fields: FieldDef[] = [];
            const props = peek().t === "sym" && peek().v === "{" ? block(() => (fields = fieldDefs())) : [];
            st = { t: "kind", ...base, name, props, fields };
            break;
          }
          case "link": {
            const name = ident("a link kind name");
            st = { t: "link", ...base, name, props: peek().t === "sym" && peek().v === "{" ? block() : [] };
            break;
          }
          case "node": {
            const id = ident("a node id");
            let kind = "note";
            if (peek().t === "sym" && peek().v === ":") {
              next();
              kind = ident("a kind name");
            }
            const label = peek().t === "str" ? next().v : id;
            const fields = peek().t === "sym" && peek().v === "{" ? block() : [];
            st = { t: "node", ...base, id, kind, label, fields };
            break;
          }
          case "frame": {
            const id = ident("a frame id");
            const label = peek().t === "str" ? next().v : id;
            expect("sym", "{");
            const members: string[] = [];
            skipInBlock();
            while (!(peek().t === "sym" && peek().v === "}")) {
              members.push(ident("a member id"));
              skipInBlock();
              if (peek().t === "sym" && peek().v === ",") next();
              skipInBlock();
            }
            next();
            st = { t: "frame", ...base, id, label, members };
            break;
          }
          default:
            fail(`'${k.v}' cannot start a statement`);
        }
      } else {
        const from = next().v;
        let kind = "";
        const op = peek();
        if (op.t === "sym" && op.v === "-->") next();
        else if (op.t === "sym" && op.v === "-") {
          next();
          kind = ident("a link kind");
          expect("sym", "->");
        } else fail(`expected a statement keyword or an edge like '${from} -kind-> other'`);
        const to = ident("a target node id");
        const label = peek().t === "str" ? next().v : undefined;
        st = { t: "edge", ...base, from, to, kind, label };
      }
      const after = peek();
      if (after.t === "comment" && !after.own) {
        st!.trail = after.v;
        next();
      }
      const end = peek();
      if (!(end.t === "nl" || end.t === "eof" || (end.t === "sym" && end.v === ";"))) fail(`unexpected '${end.v}' after statement`);
      stmts.push(st!);
      pending = [];
      gap = false;
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      errors.push({ severity: "error", line: e.line, col: e.col, msg: e.message });
      // recover: skip to the next newline at brace depth 0
      p = start;
      let depth = 0;
      while (peek().t !== "eof") {
        const t = next();
        if (t.t === "sym" && (t.v === "{" || t.v === "[")) depth++;
        else if (t.t === "sym" && (t.v === "}" || t.v === "]")) depth = Math.max(0, depth - 1);
        else if (t.t === "nl" && (depth === 0 || (peek().t === "id" && peek().col === 1 && KEYWORDS.has(peek().v)))) break;
      }
      pending = [];
      gap = false;
    }
  }
  return { doc: { stmts, tail: pending }, errors };
}

// ---------- printer ----------

function quote(s: string): string {
  if (s.includes("\n") && !s.includes('"""')) return `"""\n${s}"""`;
  return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"';
}

export function printValue(v: Value): string {
  if (typeof v === "string") return quote(v);
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "0";
  if (typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return "[" + v.map(printValue).join(", ") + "]";
  return IDENT.test(v.sym) && !KEYWORDS.has(v.sym) ? v.sym : quote(v.sym);
}

function printField(f: FieldDef): string {
  return `${f.name}: ${f.type}${f.options ? "(" + f.options.map((o) => (IDENT.test(o) ? o : quote(o))).join(", ") + ")" : ""}${f.required ? "!" : ""}`;
}

function inlineProps(props: [string, Value][]): string {
  return props.map(([k, v]) => `${k}: ${printValue(v)}`).join("; ");
}

const multiline = (props: [string, Value][]) => props.some(([, v]) => typeof v === "string" && v.includes("\n"));

function printStmt(s: Stmt): string {
  switch (s.t) {
    case "space":
      return `space ${quote(s.title)}`;
    case "root":
      return `root ${quote(s.path)}`;
    case "use":
      return `use ${s.packs.join(", ")}`;
    case "kind": {
      if (!s.fields.length) return `kind ${s.name}` + (s.props.length ? ` { ${inlineProps(s.props)} }` : "");
      const lines = [`kind ${s.name} {`];
      for (const [k, v] of s.props) lines.push(`  ${k}: ${printValue(v)}`);
      lines.push("  fields {");
      for (const f of s.fields) lines.push(`    ${printField(f)}`);
      lines.push("  }", "}");
      return lines.join("\n");
    }
    case "link":
      return `link ${s.name}` + (s.props.length ? ` { ${inlineProps(s.props)} }` : "");
    case "node": {
      let head = `node ${s.id}`;
      if (s.kind !== "note") head += `: ${s.kind}`;
      if (s.label !== s.id) head += ` ${quote(s.label)}`;
      if (!s.fields.length) return head;
      const one = `${head} { ${inlineProps(s.fields)} }`;
      if (!multiline(s.fields) && one.length <= 100) return one;
      return [`${head} {`, ...s.fields.map(([k, v]) => `  ${k}: ${printValue(v)}`), "}"].join("\n");
    }
    case "edge":
      return `${s.from} ${s.kind ? `-${s.kind}->` : "-->"} ${s.to}` + (s.label !== undefined ? ` ${quote(s.label)}` : "");
    case "frame":
      return `frame ${s.id}` + (s.label !== s.id ? ` ${quote(s.label)}` : "") + ` { ${s.members.join(" ")} }`;
  }
}

/** Canonical text of a document. Comments and blank-line breaks between statements are kept; parse(print(d)) == d. */
export function print(doc: Doc): string {
  const out: string[] = [];
  doc.stmts.forEach((s, i) => {
    if (s.gap && i > 0) out.push("");
    for (const c of s.comments) out.push(c === "" ? "" : `# ${c}`.trimEnd());
    out.push(printStmt(s) + (s.trail !== undefined ? `  # ${s.trail}`.trimEnd() : ""));
  });
  if (doc.tail.length) {
    if (out.length) out.push("");
    for (const c of doc.tail) out.push(c === "" ? "" : `# ${c}`.trimEnd());
  }
  return out.length ? out.join("\n") + "\n" : "";
}

// ---------- packs ----------

export const PACKS: Record<string, { about: string; src: string }> = {
  software: {
    about: "UML-lite: services, modules, data and who calls whom",
    src: `
kind Service { shape: box; color: c1; fields { owner: text; lang: text; about: md } }
kind Module { shape: round; color: c2; fields { path: text; about: md } }
kind Entity { shape: box; color: c3; fields { attrs: list; about: md } }
kind Actor { shape: circle; color: c4; fields { about: md } }
kind Event { shape: hex; color: c5; fields { payload: text } }
kind Store { shape: store; color: c6; fields { engine: text } }
link calls { arrow: filled }
link depends_on { arrow: open; style: dashed }
link owns { arrow: diamond }
link emits { arrow: filled; style: dashed; to: [Event] }
link reads { arrow: open; to: [Store, Entity] }
link writes { arrow: filled; to: [Store, Entity] }
`,
  },
  project: {
    about: "Goals, tasks, milestones, risks and decisions",
    src: `
kind Goal { shape: hex; color: accent; fields { why: md } }
kind Task { shape: round; color: c1; fields { status: enum(todo, doing, done); due: date; notes: md } }
kind Milestone { shape: diamond; color: c4; fields { due: date } }
kind Risk { shape: note; color: warning; fields { impact: enum(low, medium, high); mitigation: md } }
kind Decision { shape: box; color: c3; fields { choice: text; why: md } }
kind Person { shape: circle; color: c2; fields { role: text } }
link blocks { arrow: filled; color: error; acyclic: true }
link part_of { arrow: open; acyclic: true }
link owned_by { arrow: open; style: dashed; to: [Person] }
link decided_by { arrow: open; style: dotted; to: [Person] }
`,
  },
  study: {
    about: "Learning a subject: concepts lit up one by one, teaser doors, checks, wonders; progress and a hidden plan (STUDY.md)",
    src: `
kind Subject { shape: box; color: accent; card: subject; fields { about: md; strictness: enum(gentle, normal, strict); mode: enum(plan, grow); done: list } }
kind Concept { shape: circle; color: c1; fields { progress: enum(unseen, learning, known); summary: md; first: md; mine: md; lit: date; order: number } }
kind Door { shape: pill; color: muted; card: door; fields { teaser: text!; leads: text } }
kind Check { shape: diamond; color: c4; card: check; fields { ask: md!; type: enum(guess, explain, solve, apply, quiz, sketch); options: list; select: enum(one, many); reply: md; status: enum(open, passed, not_yet); feedback: md; on: date } }
kind Wonder { shape: note; color: c5; card: wonder; fields { answered: bool; answer: md } }
kind Far { shape: note; color: c3; card: far; fields { body: md; from: text } }
kind Example { shape: note; color: c2; fields { body: md } }
kind Question { shape: diamond; color: c4; fields { answer: md; progress: enum(unseen, learning, known) } }
kind Source { shape: note; color: c6; fields { url: url; pages: text } }
kind Exercise { shape: box; color: c3; fields { task: md; progress: enum(unseen, learning, known) } }
link prereq_of { arrow: filled; acyclic: true }
link branches_to { arrow: filled; style: dashed; acyclic: true; from: [Check, Wonder, Concept]; to: [Door, Concept] }
link opens { arrow: open; style: dashed; to: [Door] }
link checks { arrow: open; style: dotted; from: [Check]; to: [Concept, Door] }
link explains { arrow: open }
link example_of { arrow: open; style: dashed }
link contradicts { arrow: none; style: dotted; color: error }
link cites { arrow: open; style: dotted; to: [Source] }
`,
  },
};

// Always there: plain notes and the cards that carry material (a card shows its content, not only a label).
// The five desk cards are what omp leaves on the table (docs/PROJECT.md "Akışlar" 9, "v6: masa kartları").
const BUILTIN_SRC = `
kind note { shape: note; color: muted; card: note; fields { body: md } }
kind image { shape: box; color: muted; card: image; fields { src: text!; caption: text } }
kind code { shape: box; color: c6; card: code; fields { body: code; lang: text; path: text; lines: text } }
kind weblink { shape: pill; color: accent; card: link; fields { url: url!; title: text } }
kind todo { shape: note; color: muted; card: todo; fields { steps: list; body: md; by: enum(omp, user); struck: bool; seen: bool } }
kind ask { shape: note; color: accent; card: ask; fields { prompt: md!; options: list; select: enum(one, many); reply: md; answered: bool; by: enum(omp, user); struck: bool; seen: bool } }
kind finding { shape: note; color: c6; card: finding; fields { body: md; source: text; by: enum(omp, user); struck: bool; seen: bool } }
kind decision { shape: note; color: c3; card: decision; fields { chosen: md!; why: md; by: enum(omp, user); struck: bool; seen: bool } }
kind risk { shape: note; color: warning; card: risk; fields { body: md; level: enum(low, medium, high); by: enum(omp, user); struck: bool; seen: bool } }
link about { arrow: none; style: dotted }
`;

const packCache = new Map<string, Doc>();
function packDoc(name: string): Doc | undefined {
  const src = name === "" ? BUILTIN_SRC : PACKS[name]?.src;
  if (src === undefined) return undefined;
  let d = packCache.get(name);
  if (!d) {
    d = parse(src).doc;
    packCache.set(name, d);
  }
  return d;
}

// ---------- resolve + validate ----------

export interface Kind {
  name: string;
  shape: string;
  color: string;
  fields: FieldDef[];
  pack?: string; // undefined = defined in this file
  /** How the node shows its material (note, image, code, link); a plain labelled shape when absent. */
  card?: string;
  props: [string, Value][];
}
export interface LinkKind {
  name: string;
  arrow: string;
  style: string;
  color?: string;
  from?: string[];
  to?: string[];
  acyclic: boolean;
  /** How these links are drawn (curved, straight, orthogonal); the layout's routing when absent. */
  route?: string;
  pack?: string;
}
export interface Model {
  title: string;
  /** The project folder (`root`), "" when none. */
  root: string;
  packs: string[];
  kinds: Map<string, Kind>;
  linkKinds: Map<string, LinkKind>;
  nodes: Map<string, NodeStmt>;
  edges: EdgeStmt[];
  frames: Map<string, FrameStmt>;
  diags: Diag[];
}

const prop = (props: [string, Value][], k: string): Value | undefined => props.find(([n]) => n === k)?.[1];
const symStr = (v: Value | undefined): string | undefined => (v === undefined ? undefined : isSym(v) ? v.sym : typeof v === "string" ? v : undefined);
const symList = (v: Value | undefined): string[] | undefined =>
  v === undefined ? undefined : (Array.isArray(v) ? v : [v]).map((x) => symStr(x)).filter((x): x is string => !!x);
/** `space` is text on every kind; resolve() validates it without `kind { fields }` having to declare it. */
const SPACE_FIELD_DEF: FieldDef = { name: SPACE_FIELD, type: "text" };

function kindOf(s: KindStmt, pack?: string): Kind {
  const card = symStr(prop(s.props, "card"));
  return { name: s.name, shape: symStr(prop(s.props, "shape")) ?? "box", color: symStr(prop(s.props, "color")) ?? "muted", fields: s.fields, pack, props: s.props, card };
}
function linkKindOf(s: LinkKindStmt, pack?: string): LinkKind {
  return {
    name: s.name,
    arrow: symStr(prop(s.props, "arrow")) ?? "filled",
    style: symStr(prop(s.props, "style")) ?? "solid",
    color: symStr(prop(s.props, "color")),
    from: symList(prop(s.props, "from")),
    to: symList(prop(s.props, "to")),
    acyclic: prop(s.props, "acyclic") === true,
    route: symStr(prop(s.props, "route")),
    pack,
  };
}

/** Resolves packs and local definitions and validates the graph. Errors make a file unsafe to edit; warnings are hints. */
export function resolve(doc: Doc): Model {
  const diags: Diag[] = [];
  const err = (line: number, msg: string, ref?: string) => diags.push({ severity: "error", line, msg, ref });
  const warn = (line: number, msg: string, ref?: string) => diags.push({ severity: "warning", line, msg, ref });
  const m: Model = { title: "", root: "", packs: [], kinds: new Map(), linkKinds: new Map(), nodes: new Map(), edges: [], frames: new Map(), diags };

  const load = (pd: Doc, pack: string) => {
    for (const s of pd.stmts) {
      if (s.t === "kind") m.kinds.set(s.name, kindOf(s, pack));
      else if (s.t === "link") m.linkKinds.set(s.name, linkKindOf(s, pack));
    }
  };
  load(packDoc("")!, "builtin");
  for (const s of doc.stmts) {
    if (s.t === "space") m.title = s.title;
    if (s.t === "root") m.root = s.path;
    if (s.t !== "use") continue;
    for (const p of s.packs) {
      const pd = packDoc(p);
      if (!pd) err(s.line, `unknown pack '${p}' (have: ${Object.keys(PACKS).join(", ")})`);
      else if (!m.packs.includes(p)) {
        m.packs.push(p);
        load(pd, p);
      }
    }
  }
  const localKinds = new Set<string>();
  for (const s of doc.stmts) {
    if (s.t === "kind") {
      if (localKinds.has(s.name)) err(s.line, `kind '${s.name}' is defined twice`);
      localKinds.add(s.name);
      const k = kindOf(s);
      if (!(SHAPES as readonly string[]).includes(k.shape)) warn(s.line, `kind '${s.name}': unknown shape '${k.shape}' (have: ${SHAPES.join(", ")})`);
      if (k.card && !(CARDS as readonly string[]).includes(k.card)) warn(s.line, `kind '${s.name}': unknown card '${k.card}' (have: ${CARDS.join(", ")})`);
      const seen = new Set<string>();
      for (const f of s.fields) {
        if (seen.has(f.name)) err(s.line, `kind '${s.name}': field '${f.name}' is declared twice`);
        seen.add(f.name);
        if (!(FIELD_TYPES as readonly string[]).includes(f.type)) warn(s.line, `kind '${s.name}': unknown field type '${f.type}' (have: ${FIELD_TYPES.join(", ")})`);
        if (f.type === "enum" && !f.options?.length) warn(s.line, `kind '${s.name}': enum field '${f.name}' has no options`);
      }
      m.kinds.set(s.name, k);
    } else if (s.t === "link") {
      const lk = linkKindOf(s);
      if (lk.route && !(ROUTES as readonly string[]).includes(lk.route)) warn(s.line, `link '${s.name}': unknown route '${lk.route}' (have: ${ROUTES.join(", ")})`);
      m.linkKinds.set(s.name, lk);
    }
  }
  for (const s of doc.stmts) {
    if (s.t === "node") {
      if (KEYWORDS.has(s.id)) err(s.line, `'${s.id}' is a keyword and cannot be a node id`, s.id);
      if (m.nodes.has(s.id) || m.frames.has(s.id)) err(s.line, `id '${s.id}' is used twice`, s.id);
      else m.nodes.set(s.id, s);
    } else if (s.t === "frame") {
      if (m.nodes.has(s.id) || m.frames.has(s.id)) err(s.line, `id '${s.id}' is used twice`, s.id);
      else m.frames.set(s.id, s);
    } else if (s.t === "edge") m.edges.push(s);
  }
  for (const n of m.nodes.values()) {
    const k = m.kinds.get(n.kind);
    if (!k) {
      err(n.line, `node '${n.id}': unknown kind '${n.kind}'`, n.id);
      continue;
    }
    const have = new Map(n.fields);
    for (const f of k.fields) {
      const v = have.get(f.name);
      if (v === undefined) {
        if (f.required) warn(n.line, `${n.kind} '${n.id}' needs '${f.name}'`, n.id);
        continue;
      }
      const bad = checkValue(f, v, m);
      if (bad) warn(n.line, `${n.kind} '${n.id}': ${f.name} ${bad}`, n.id);
    }
    for (const [name, v] of n.fields) {
      if (name === SPACE_FIELD) {
        // Built in for every kind, declared or not: the node's sub-space file, a text path (checked on disk by `loren check`).
        const bad = checkValue(SPACE_FIELD_DEF, v, m);
        if (bad) warn(n.line, `${n.kind} '${n.id}': space ${bad}`, n.id);
      } else if (!k.fields.some((f) => f.name === name)) warn(n.line, `${n.kind} '${n.id}': field '${name}' is not declared on kind ${n.kind}`, n.id);
    }
  }
  for (const e of m.edges) {
    for (const end of [e.from, e.to]) if (!m.nodes.has(end) && !m.frames.has(end)) err(e.line, `edge ${e.from} -> ${e.to}: unknown node '${end}'`, end);
    if (!e.kind) continue;
    const lk = m.linkKinds.get(e.kind);
    if (!lk) {
      err(e.line, `edge ${e.from} -> ${e.to}: unknown link kind '${e.kind}'`);
      continue;
    }
    const fk = m.nodes.get(e.from)?.kind,
      tk = m.nodes.get(e.to)?.kind;
    if (lk.from && fk && !lk.from.includes(fk)) warn(e.line, `'${e.kind}' expects to start at ${lk.from.join("/")}, not ${fk} '${e.from}'`, e.from);
    if (lk.to && tk && !lk.to.includes(tk)) warn(e.line, `'${e.kind}' expects to end at ${lk.to.join("/")}, not ${tk} '${e.to}'`, e.to);
  }
  for (const lk of m.linkKinds.values()) {
    if (!lk.acyclic) continue;
    const cyc = findCycle(m.edges.filter((e) => e.kind === lk.name));
    if (cyc) warn(m.edges.find((e) => e.kind === lk.name && e.from === cyc[0])!.line, `'${lk.name}' should have no cycles: ${cyc.join(" -> ")}`, cyc[0]);
  }
  for (const f of m.frames.values()) {
    for (const id of f.members) if (!m.nodes.has(id) && !m.frames.has(id)) err(f.line, `frame '${f.id}': unknown member '${id}'`, f.id);
    if (frameContains(m, f.id, f.id, new Set())) err(f.line, `frame '${f.id}' contains itself`, f.id);
  }
  diags.sort((a, b) => a.line - b.line);
  return m;
}

function checkValue(f: FieldDef, v: Value, m: Model): string | undefined {
  switch (f.type) {
    case "number":
      return typeof v === "number" ? undefined : "should be a number";
    case "bool":
      return typeof v === "boolean" ? undefined : "should be true or false";
    case "list":
      return Array.isArray(v) ? undefined : "should be a list [a, b]";
    case "enum": {
      const s = symStr(v);
      return s !== undefined && f.options?.includes(s) ? undefined : `should be one of ${f.options?.join(", ")}`;
    }
    case "ref": {
      const s = symStr(v);
      return s !== undefined && (m.nodes.has(s) || m.frames.has(s)) ? undefined : "should name a node";
    }
    default:
      return typeof v === "string" || isSym(v) ? undefined : "should be text";
  }
}

function findCycle(edges: EdgeStmt[]): string[] | undefined {
  const adj = new Map<string, string[]>();
  for (const e of edges) adj.set(e.from, [...(adj.get(e.from) ?? []), e.to]);
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const dfs = (n: string): string[] | undefined => {
    state.set(n, 1);
    stack.push(n);
    for (const t of adj.get(n) ?? []) {
      if (state.get(t) === 1) return [...stack.slice(stack.indexOf(t)), t];
      if (!state.has(t)) {
        const c = dfs(t);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(n, 2);
    return undefined;
  };
  for (const n of adj.keys()) if (!state.has(n)) {
    const c = dfs(n);
    if (c) return c;
  }
  return undefined;
}

function frameContains(m: Model, frame: string, target: string, seen: Set<string>): boolean {
  const f = m.frames.get(frame);
  if (!f || seen.has(frame)) return false;
  seen.add(frame);
  return f.members.some((id) => m.frames.has(id) && (id === target || frameContains(m, id, target, seen)));
}

/** All node ids inside a frame, nested frames flattened. */
export function frameNodes(m: Model, frame: string, seen = new Set<string>()): string[] {
  const f = m.frames.get(frame);
  if (!f || seen.has(frame)) return [];
  seen.add(frame);
  return f.members.flatMap((id) => (m.frames.has(id) ? frameNodes(m, id, seen) : m.nodes.has(id) ? [id] : []));
}

// ---------- ops ----------

export type Op =
  | { op: "setTitle"; title: string }
  | { op: "setRoot"; path: string | null }
  | { op: "use"; pack: string; on: boolean }
  | { op: "addNode"; id?: string; kind: string; label: string; fields?: Record<string, Value> }
  | { op: "setNode"; id: string; label?: string; kind?: string; fields?: Record<string, Value | null> }
  | { op: "renameNode"; id: string; to: string }
  | { op: "deleteNode"; id: string }
  | { op: "addLink"; from: string; to: string; kind?: string; label?: string }
  | { op: "setLink"; from: string; to: string; kind: string; label?: string | null; newKind?: string; reverse?: boolean }
  | { op: "deleteLink"; from: string; to: string; kind: string }
  | { op: "addFrame"; id?: string; label: string; members: string[] }
  | { op: "setFrame"; id: string; label?: string; members?: string[] }
  | { op: "deleteFrame"; id: string }
  | { op: "setKind"; name: string; props?: Record<string, Value | null>; fields?: FieldDef[] }
  | { op: "deleteKind"; name: string }
  | { op: "setLinkKind"; name: string; props?: Record<string, Value | null> }
  | { op: "deleteLinkKind"; name: string };

export class OpError extends Error {}

const stmtsOf = <T extends Stmt["t"]>(doc: Doc, t: T) => doc.stmts.filter((s): s is Extract<Stmt, { t: T }> => s.t === t);
const base = (gap = false) => ({ line: 0, comments: [] as string[], gap: gap || undefined });

function insertAfterLast(doc: Doc, s: Stmt, after: Stmt["t"][]) {
  for (let i = doc.stmts.length - 1; i >= 0; i--) {
    if (after.includes(doc.stmts[i].t)) {
      doc.stmts.splice(i + 1, 0, s);
      return;
    }
  }
  s.gap = doc.stmts.length ? true : undefined;
  // keep definitions above nodes, nodes above edges/frames
  const order: Stmt["t"][] = ["space", "root", "use", "kind", "link", "node", "edge", "frame"];
  const rank = order.indexOf(s.t);
  const at = doc.stmts.findIndex((x) => order.indexOf(x.t) > rank);
  if (at < 0) doc.stmts.push(s);
  else {
    if (doc.stmts[at].gap === undefined && at > 0) doc.stmts[at].gap = true;
    doc.stmts.splice(at, 0, s);
  }
}

/** A fresh id from a label: lowercase snake case, unique among nodes and frames. */
export function makeId(doc: Doc, label: string): string {
  let b = label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24)
    .replace(/_+$/, "");
  if (!b || !/^[a-z_]/.test(b) || KEYWORDS.has(b)) b = "n_" + (b || "node");
  const taken = new Set(doc.stmts.flatMap((s) => (s.t === "node" || s.t === "frame" ? [s.id] : [])));
  if (!taken.has(b)) return b;
  for (let i = 2; ; i++) if (!taken.has(`${b}_${i}`)) return `${b}_${i}`;
}

function setProps(props: [string, Value][], patch: Record<string, Value | null>) {
  for (const [k, v] of Object.entries(patch)) {
    const i = props.findIndex(([n]) => n === k);
    if (v === null) {
      if (i >= 0) props.splice(i, 1);
    } else if (i >= 0) props[i] = [k, v];
    else props.push([k, v]);
  }
}

function needIdent(s: string, what: string) {
  if (!IDENT.test(s) || KEYWORDS.has(s)) throw new OpError(`${what} '${s}' must be a letter or _ followed by letters, digits or _ (and not a keyword)`);
}

/** Applies one edit in place. Throws OpError when the op does not fit the document. Returns the affected id when it creates one. */
export function applyOp(doc: Doc, op: Op): string | undefined {
  const node = (id: string) => {
    const n = stmtsOf(doc, "node").find((s) => s.id === id);
    if (!n) throw new OpError(`no node '${id}'`);
    return n;
  };
  const frame = (id: string) => {
    const f = stmtsOf(doc, "frame").find((s) => s.id === id);
    if (!f) throw new OpError(`no frame '${id}'`);
    return f;
  };
  const idTaken = (id: string) => doc.stmts.some((s) => (s.t === "node" || s.t === "frame") && s.id === id);
  switch (op.op) {
    case "setTitle": {
      const t = stmtsOf(doc, "space")[0];
      if (t) t.title = op.title;
      else doc.stmts.unshift({ t: "space", ...base(), title: op.title });
      return;
    }
    case "setRoot": {
      const r = stmtsOf(doc, "root")[0];
      if (op.path === null) doc.stmts = doc.stmts.filter((s) => s.t !== "root");
      else if (r) r.path = op.path;
      else insertAfterLast(doc, { t: "root", ...base(), path: op.path }, ["space"]);
      return;
    }
    case "use": {
      if (!PACKS[op.pack]) throw new OpError(`unknown pack '${op.pack}'`);
      const uses = stmtsOf(doc, "use");
      if (op.on) {
        if (uses.some((u) => u.packs.includes(op.pack))) return;
        if (uses[0]) uses[0].packs.push(op.pack);
        else insertAfterLast(doc, { t: "use", ...base(), packs: [op.pack] }, ["space", "root"]);
      } else {
        for (const u of uses) u.packs = u.packs.filter((p) => p !== op.pack);
        doc.stmts = doc.stmts.filter((s) => s.t !== "use" || s.packs.length);
      }
      return;
    }
    case "addNode": {
      const id = op.id ?? makeId(doc, op.label);
      needIdent(id, "node id");
      if (idTaken(id)) throw new OpError(`id '${id}' is already used`);
      needIdent(op.kind, "kind");
      insertAfterLast(doc, { t: "node", ...base(), id, kind: op.kind, label: op.label || id, fields: Object.entries(op.fields ?? {}) }, ["node"]);
      return id;
    }
    case "setNode": {
      const n = node(op.id);
      if (op.label !== undefined) n.label = op.label || n.id;
      if (op.kind !== undefined) {
        needIdent(op.kind, "kind");
        n.kind = op.kind;
      }
      if (op.fields) setProps(n.fields, op.fields);
      return;
    }
    case "renameNode": {
      const n = node(op.id);
      needIdent(op.to, "node id");
      if (op.to === op.id) return op.to;
      if (idTaken(op.to)) throw new OpError(`id '${op.to}' is already used`);
      if (n.label === n.id) n.label = op.id; // keep the visible label
      n.id = op.to;
      for (const s of doc.stmts) {
        if (s.t === "edge") {
          if (s.from === op.id) s.from = op.to;
          if (s.to === op.id) s.to = op.to;
        } else if (s.t === "frame") s.members = s.members.map((m) => (m === op.id ? op.to : m));
        else if (s.t === "node")
          s.fields = s.fields.map(([k, v]) => [k, isSym(v) && v.sym === op.id ? sym(op.to) : v]);
      }
      return op.to;
    }
    case "deleteNode": {
      node(op.id);
      doc.stmts = doc.stmts.filter((s) => !(s.t === "node" && s.id === op.id) && !(s.t === "edge" && (s.from === op.id || s.to === op.id)));
      for (const f of stmtsOf(doc, "frame")) f.members = f.members.filter((m) => m !== op.id);
      return;
    }
    case "addLink": {
      if (!idTaken(op.from)) throw new OpError(`no node '${op.from}'`);
      if (!idTaken(op.to)) throw new OpError(`no node '${op.to}'`);
      if (op.kind) needIdent(op.kind, "link kind");
      insertAfterLast(doc, { t: "edge", ...base(), from: op.from, to: op.to, kind: op.kind ?? "", label: op.label || undefined }, ["edge"]);
      return;
    }
    case "setLink": {
      const e = stmtsOf(doc, "edge").find((s) => s.from === op.from && s.to === op.to && s.kind === op.kind);
      if (!e) throw new OpError(`no link ${op.from} -${op.kind}-> ${op.to}`);
      if (op.label !== undefined) e.label = op.label || undefined;
      if (op.newKind !== undefined) {
        if (op.newKind) needIdent(op.newKind, "link kind");
        e.kind = op.newKind;
      }
      if (op.reverse) [e.from, e.to] = [e.to, e.from];
      return;
    }
    case "deleteLink": {
      const i = doc.stmts.findIndex((s) => s.t === "edge" && s.from === op.from && s.to === op.to && s.kind === op.kind);
      if (i < 0) throw new OpError(`no link ${op.from} -${op.kind}-> ${op.to}`);
      doc.stmts.splice(i, 1);
      return;
    }
    case "addFrame": {
      const id = op.id ?? makeId(doc, op.label);
      needIdent(id, "frame id");
      if (idTaken(id)) throw new OpError(`id '${id}' is already used`);
      for (const m of op.members) if (!idTaken(m)) throw new OpError(`no node '${m}'`);
      insertAfterLast(doc, { t: "frame", ...base(), id, label: op.label || id, members: [...op.members] }, ["frame"]);
      return id;
    }
    case "setFrame": {
      const f = frame(op.id);
      if (op.label !== undefined) f.label = op.label || f.id;
      if (op.members) {
        for (const m of op.members) if (!idTaken(m) || m === f.id) throw new OpError(`cannot put '${m}' in frame '${f.id}'`);
        f.members = [...op.members];
      }
      return;
    }
    case "deleteFrame": {
      frame(op.id);
      doc.stmts = doc.stmts.filter((s) => !(s.t === "frame" && s.id === op.id));
      for (const f of stmtsOf(doc, "frame")) f.members = f.members.filter((m) => m !== op.id);
      return;
    }
    case "setKind": {
      needIdent(op.name, "kind");
      let k = stmtsOf(doc, "kind").find((s) => s.name === op.name);
      if (!k) {
        // first local edit of a pack kind starts from the pack's definition
        const packs = ["", ...stmtsOf(doc, "use").flatMap((u) => u.packs)];
        const from = packs
          .map((p) => packDoc(p)?.stmts.find((s): s is KindStmt => s.t === "kind" && s.name === op.name))
          .filter(Boolean)
          .pop();
        k = { t: "kind", ...base(), name: op.name, props: from ? from.props.map(([a, b]) => [a, b]) : [], fields: from ? from.fields.map((f) => ({ ...f })) : [] };
        insertAfterLast(doc, k, ["kind"]);
      }
      if (op.props) setProps(k.props, op.props);
      if (op.fields) {
        const names = new Set<string>();
        for (const f of op.fields) {
          needIdent(f.name, "field");
          if (names.has(f.name)) throw new OpError(`field '${f.name}' twice`);
          names.add(f.name);
        }
        k.fields = op.fields.map((f) => ({ ...f, options: f.type === "enum" ? f.options : undefined, required: f.required || undefined }));
      }
      return;
    }
    case "deleteKind": {
      doc.stmts = doc.stmts.filter((s) => !(s.t === "kind" && s.name === op.name));
      return;
    }
    case "setLinkKind": {
      needIdent(op.name, "link kind");
      let l = stmtsOf(doc, "link").find((s) => s.name === op.name);
      if (!l) {
        const packs = stmtsOf(doc, "use").flatMap((u) => u.packs);
        const from = packs
          .map((p) => packDoc(p)?.stmts.find((s): s is LinkKindStmt => s.t === "link" && s.name === op.name))
          .filter(Boolean)
          .pop();
        l = { t: "link", ...base(), name: op.name, props: from ? from.props.map(([a, b]) => [a, b]) : [] };
        insertAfterLast(doc, l, ["link", "kind"]);
      }
      if (op.props) setProps(l.props, op.props);
      return;
    }
    case "deleteLinkKind": {
      doc.stmts = doc.stmts.filter((s) => !(s.t === "link" && s.name === op.name));
      return;
    }
  }
}

// ---------- layout ----------

export interface Pos {
  x: number;
  y: number;
}
export const ROUTES = ["curved", "straight", "orthogonal"] as const;
/** A node's place, and its size when it was resized (cards); the size of its kind's card or a plain box otherwise. */
export interface NodeBox extends Pos {
  w?: number;
  h?: number;
}
/** A freehand stroke of the sketch layer: points as x0, y0, x1, y1, ... in space coordinates. */
export interface Stroke {
  pts: number[];
  color: string;
  w: number;
}
export interface Layout {
  v: 1;
  nodes: Record<string, NodeBox>;
  /** Bend points of long links from the last tidy, by edgeKey; dropped when an end moves. */
  edges?: Record<string, Pos[]>;
  /** How links are drawn unless their kind says otherwise; curved when absent. */
  routing?: (typeof ROUTES)[number];
  /** The sketch layer: strokes by id. */
  ink?: Record<string, Stroke>;
  view?: { x: number; y: number; z: number };
}

/** The layout key of a link: from>kind>to. */
export const edgeKey = (e: { from: string; to: string; kind: string }) => `${e.from}>${e.kind}>${e.to}`;
export const NODE_W = 168;
export const NODE_H = 64;
const GAP_X = 72,
  GAP_Y = 36;

/** How each kind of card shows its material, and its size until resized. */
export const CARDS = ["note", "image", "code", "link", "subject", "door", "check", "wonder", "far", "todo", "ask", "finding", "decision", "risk"] as const;
export const CARD_SIZE: Record<string, { w: number; h: number }> = {
  note: { w: 220, h: 140 },
  image: { w: 240, h: 180 },
  code: { w: 280, h: 170 },
  link: { w: 220, h: 64 },
  subject: { w: 280, h: 110 },
  door: { w: 200, h: 110 },
  check: { w: 250, h: 200 },
  wonder: { w: 190, h: 100 },
  far: { w: 230, h: 130 },
  todo: { w: 230, h: 170 },
  ask: { w: 250, h: 200 },
  finding: { w: 240, h: 150 },
  decision: { w: 230, h: 150 },
  risk: { w: 220, h: 130 },
};

/** The size a node takes on the canvas, for layout: as resized, else its card's default, else a plain box. */
export function boxSize(m: Model, layout: Layout, id: string): { w: number; h: number } {
  const b = layout.nodes[id];
  const card = m.kinds.get(m.nodes.get(id)?.kind ?? "")?.card;
  const d = (card && CARD_SIZE[card]) || { w: NODE_W, h: NODE_H };
  return { w: b?.w ?? d.w, h: b?.h ?? d.h };
}

export function emptyLayout(): Layout {
  return { v: 1, nodes: {} };
}

// ---------- study layout ----------

/** Links that carry the learning tree downward: a concept below its prerequisite, a door below its concept. */
const TREE_LINKS: Record<string, true> = { prereq_of: true, opens: true, branches_to: true };
const TREE_KINDS: Record<string, true> = { Subject: true, Concept: true, Door: true };
const CARD_GAP = GAP_X / 2;

/** A study space carries a Subject card; its layout follows the learning tree, not the frames. */
function hasSubject(m: Model): boolean {
  for (const n of m.nodes.values()) if (n.kind === "Subject") return true;
  return false;
}

interface StudyPositions {
  pos: Map<string, Pos>;
  /** The tree card a check or material card sits beside. */
  owner: Map<string, string>;
  /** The primary learning-tree parent, and whether the link is a branch. */
  parent: Map<string, { id: string; kind: string }>;
}

/**
 * Positions for a study space. The learning tree grows downward: layer 0 is the Subject, layer n+1 the concepts a
 * layer-n prerequisite opens, and siblings share a layer. A Check or a piece of material (a note, a far neighbour)
 * sits beside its owner on the owner's layer. A child reached through `branches_to` hangs below the question that
 * branched there, in a lane of its own to the right. Frames do not order the layers. Unattached cards (the wonder
 * wall) form one last layer. Every layer is as tall as its tallest resized card and every card keeps its own width,
 * so nothing overlaps.
 */
function studyPositions(m: Model, layout: Layout): StudyPositions {
  const ids = [...m.nodes.keys()];
  const size = (id: string) => boxSize(m, layout, id);
  const kindOf = (id: string) => m.nodes.get(id)?.kind ?? "";
  const treeKinds = (id: string) => TREE_KINDS[kindOf(id)] === true;
  const hier = m.edges.filter((e) => TREE_LINKS[e.kind] === true && m.nodes.has(e.from) && m.nodes.has(e.to) && e.from !== e.to);
  const outgoingHier = new Set(hier.map((e) => e.from));

  // The card a satellite belongs beside: the check card's own target wins, else the tree card its material is
  // linked to. Learning links never make an origin a satellite of the child it opened.
  const owner = new Map<string, string>();
  for (const id of ids) {
    if (treeKinds(id)) continue;
    const check = m.edges.find((x) => x.kind === "checks" && x.from === id && m.nodes.has(x.to) && treeKinds(x.to));
    if (check) owner.set(id, check.to);
    else {
      const e = m.edges.find(
        (x) =>
          TREE_LINKS[x.kind] !== true &&
          x.kind !== "checks" &&
          ((x.from === id && m.nodes.has(x.to) && treeKinds(x.to)) || (x.to === id && m.nodes.has(x.from) && treeKinds(x.from))),
      );
      if (e) owner.set(id, e.from === id ? e.to : e.from);
    }
  }

  // Layers: the Subject is 0, a prerequisite-opened child one below its parent; satellites share their owner's.
  const depth = new Map<string, number>();
  for (const id of ids) if (kindOf(id) === "Subject") depth.set(id, 0);
  for (let it = 0; it < ids.length + 2; it++) {
    let changed = false;
    const set = (id: string, d: number) => {
      const was = depth.get(id);
      if (was === undefined || was < d) {
        depth.set(id, d);
        changed = true;
      }
    };
    for (const e of hier) {
      const d = depth.get(e.from);
      if (d !== undefined) set(e.to, d + 1);
    }
    for (const id of ids) {
      if (depth.has(id)) continue;
      if (treeKinds(id) || outgoingHier.has(id)) {
        depth.set(id, 1);
        changed = true;
      }
    }
    for (const id of ids) {
      if (treeKinds(id)) continue;
      const o = owner.get(id);
      if (o === undefined) continue;
      const d = depth.get(o);
      if (d === undefined) continue;
      if (depth.get(id) !== d) {
        depth.set(id, d);
        changed = true;
      }
    }
    if (!changed) break;
  }
  let deepest = 0;
  for (const d of depth.values()) deepest = Math.max(deepest, d);
  for (const id of ids) if (!depth.has(id)) depth.set(id, deepest + 1); // the wonder wall, below the tree

  // The primary parent: a branch wins (its child keeps that lane), then a prerequisite, then a door's opener.
  const weight = (kind: string) => (kind === "branches_to" ? 2 : kind === "prereq_of" ? 1 : 0);
  const parent = new Map<string, { id: string; kind: string }>();
  for (const id of ids) {
    const d = depth.get(id)!;
    const candidates = hier.filter((e) => e.to === id && (depth.get(e.from) ?? Infinity) < d);
    if (!candidates.length) continue;
    candidates.sort((a, b) => weight(b.kind) - weight(a.kind) || depth.get(b.from)! - depth.get(a.from)!);
    parent.set(id, { id: candidates[0].from, kind: candidates[0].kind });
  }

  const kids = new Map<string, string[]>();
  const branches = new Map<string, string[]>();
  const sats = new Map<string, string[]>();
  const push = (mp: Map<string, string[]>, k: string, v: string) => {
    const a = mp.get(k);
    if (a) a.push(v);
    else mp.set(k, [v]);
  };
  for (const id of ids) {
    const p = parent.get(id);
    if (!p) continue;
    push(p.kind === "branches_to" ? branches : kids, p.id, id);
  }
  const roots: string[] = [];
  for (const id of ids) {
    if (parent.has(id)) continue;
    const o = owner.get(id);
    if (o !== undefined && !treeKinds(id)) push(sats, o, id);
    else if (treeKinds(id) || outgoingHier.has(id)) roots.push(id);
  }
  roots.sort((a, b) => (kindOf(a) === "Subject" ? 0 : 1) - (kindOf(b) === "Subject" ? 0 : 1));

  // Tree drawing: measure each subtree with real card sizes, then place children under their parent; a branch
  // lane starts to the right of the parent's own subtree, so the branch visibly leaves the trunk.
  const measured = new Map<string, number>();
  const regularW = new Map<string, number>();
  const measure = (id: string): number => {
    const had = measured.get(id);
    if (had !== undefined) return had;
    const ownW = size(id).w;
    const ks = kids.get(id) ?? [];
    let kidSpan = 0;
    ks.forEach((k, i) => (kidSpan += measure(k) + (i ? GAP_X : 0)));
    const ss = sats.get(id) ?? [];
    let satSpan = 0;
    ss.forEach((s, i) => (satSpan += measure(s) + (i ? CARD_GAP : 0)));
    const ownBlock = ownW + (ss.length ? CARD_GAP + satSpan : 0);
    const reg = Math.max(kidSpan, ownBlock);
    regularW.set(id, reg);
    const bs = branches.get(id) ?? [];
    let branchSpan = 0;
    bs.forEach((b, i) => (branchSpan += measure(b) + (i ? GAP_X : 0)));
    const total = reg + (bs.length ? GAP_X + branchSpan : 0);
    measured.set(id, total);
    return total;
  };
  const desired = new Map<string, number>();
  const place = (id: string, left: number): number => {
    const ks = kids.get(id) ?? [];
    let cur = left;
    const centers: number[] = [];
    for (const k of ks) {
      centers.push(place(k, cur));
      cur += measure(k) + GAP_X;
    }
    const ownW = size(id).w;
    const ss = sats.get(id) ?? [];
    const reg = regularW.get(id) ?? ownW;
    let center = ss.length ? left + ownW / 2 : centers.length ? (centers[0] + centers[centers.length - 1]) / 2 : left + ownW / 2;
    center = Math.max(center, left + ownW / 2);
    center = Math.min(center, left + reg - ownW / 2);
    desired.set(id, center);
    let sx = center + ownW / 2 + CARD_GAP;
    for (const s of ss) {
      place(s, sx);
      sx += measure(s) + CARD_GAP;
    }
    let bx = left + reg + GAP_X;
    for (const b of branches.get(id) ?? []) {
      place(b, bx);
      bx += measure(b) + GAP_X;
    }
    return center;
  };
  let left = 0;
  for (const r of roots) {
    place(r, left);
    left += measure(r) + GAP_X * 2;
  }
  let tailX = left;
  for (const id of ids) {
    if (desired.has(id)) continue;
    desired.set(id, tailX + size(id).w / 2);
    tailX += size(id).w + GAP_X;
  }

  // Layers sit on rows as tall as their tallest card; inside a row cards keep their tree x but the real widths
  // decide the spacing, so a resized card always stays clear of its neighbours.
  const bands = [...new Set(depth.values())].sort((a, b) => a - b);
  const rowH = new Map<number, number>();
  for (const b of bands) rowH.set(b, Math.max(NODE_H, ...ids.filter((id) => depth.get(id) === b).map((id) => size(id).h)));
  const rowY = new Map<number, number>();
  let top = 0;
  for (const b of bands) {
    const h = rowH.get(b)!;
    rowY.set(b, top + h / 2);
    top += h + GAP_Y * 2;
  }
  const pos = new Map<string, Pos>();
  for (const b of bands) {
    const row = ids.filter((id) => depth.get(id) === b).sort((a, c) => desired.get(a)! - desired.get(c)!);
    let right = -Infinity;
    for (const id of row) {
      const w = size(id).w;
      const x = Math.max(desired.get(id)!, right + GAP_X + w / 2);
      pos.set(id, { x, y: rowY.get(b)! });
      right = x + w / 2;
    }
  }
  const xs = [...pos.values()].map((p) => p.x);
  const mid = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  for (const [id, p] of pos) pos.set(id, { x: Math.round(p.x - mid), y: Math.round(p.y) });
  return { pos, owner, parent };
}

/** Lays a study space out along its learning tree; keeps the sizes the learner gave the cards. */
function studyLayout(m: Model, layout: Layout): void {
  const boxes = new Map(Object.entries(layout.nodes).map(([id, b]) => [id, b] as const));
  const { pos } = studyPositions(m, layout);
  layout.nodes = {};
  for (const [id, p] of pos) {
    const b = boxes.get(id);
    layout.nodes[id] = { x: p.x, y: p.y, ...(b?.w !== undefined ? { w: b.w } : {}), ...(b?.h !== undefined ? { h: b.h } : {}) };
  }
  delete layout.edges;
}

/** Places only the new ids at their tree positions, nudging around cards the learner already placed. */
function studyPlaceMissing(m: Model, layout: Layout, missing: string[]): void {
  const { pos, owner, parent } = studyPositions(m, layout);
  const rect = (id: string, p: Pos) => {
    const s = boxSize(m, layout, id);
    return { x0: p.x - s.w / 2, x1: p.x + s.w / 2, y0: p.y - s.h / 2, y1: p.y + s.h / 2 };
  };
  const free = (id: string, p: Pos) => {
    const a = rect(id, p);
    return !Object.entries(layout.nodes).some(([q, qp]) => {
      if (q === id) return false;
      const b = rect(q, qp);
      return a.x0 < b.x1 + GAP_X / 2 && a.x1 > b.x0 - GAP_X / 2 && a.y0 < b.y1 + GAP_Y / 2 && a.y1 > b.y0 - GAP_Y / 2;
    });
  };
  for (const id of missing) {
    const size = boxSize(m, layout, id);
    const stepX = size.w + GAP_X;
    const stepY = Math.max(size.h, NODE_H) + GAP_Y * 2;
    let at = pos.get(id) ?? { x: 0, y: 0 };
    // A card whose owner or parent is already on the map grows out of where that card actually is, not out of
    // where the fresh tree would have put it (a revealed door keeps its place, a learner may have moved a card).
    const p = parent.get(id);
    const ownerId = owner.get(id);
    const anchor = p ? layout.nodes[p.id] : ownerId ? layout.nodes[ownerId] : undefined;
    if (p && anchor) {
      const from = boxSize(m, layout, p.id);
      at =
        p.kind === "branches_to"
          ? { x: anchor.x + from.w / 2 + GAP_X + size.w / 2, y: anchor.y + from.h / 2 + size.h / 2 + GAP_Y * 2 }
          : { x: anchor.x, y: anchor.y + from.h / 2 + size.h / 2 + GAP_Y * 2 };
      // Match an existing sibling's band even when its card has a different height.
      for (const [other, relation] of parent) {
        if (other !== id && relation.id === p.id &&
            (relation.kind === "branches_to") === (p.kind === "branches_to") && layout.nodes[other]) {
          at.y = layout.nodes[other].y;
          break;
        }
      }
    } else if (ownerId && anchor) {
      const from = boxSize(m, layout, ownerId);
      at = { x: anchor.x + from.w / 2 + CARD_GAP + size.w / 2, y: anchor.y };
    }
    let placed = { ...at };
    for (let k = 1; k < 200 && !free(id, placed); k++) {
      const shift = Math.ceil(k / 2) * (k % 2 ? 1 : -1);
      placed = k % 10 === 0 ? { x: at.x, y: at.y + (k / 10) * stepY } : { x: at.x + shift * stepX, y: at.y };
    }
    layout.nodes[id] = { ...layout.nodes[id], x: placed.x, y: placed.y };
  }
}

/**
 * Gives every node without a position one. With nothing placed yet: one block per top-level frame (plus one for
 * the nodes in no frame), each laid out top to bottom by link depth (phones are tall), blocks stacked so frames do
 * not overlap. Otherwise next to its placed neighbours (or its frame's members), without overlapping. Returns the ids it placed.
 * A study space (one with a Subject) instead grows down its learning tree; its placed cards are never moved.
 */
export function autoPlace(m: Model, layout: Layout): string[] {
  const ids = [...m.nodes.keys()];
  const missing = ids.filter((id) => !layout.nodes[id]);
  if (!missing.length) return [];
  const placed = ids.filter((id) => layout.nodes[id]);
  const rect = (id: string, p: Pos) => {
    const s = boxSize(m, layout, id);
    return { x0: p.x - s.w / 2, x1: p.x + s.w / 2, y0: p.y - s.h / 2, y1: p.y + s.h / 2 };
  };
  const free = (id: string, p: Pos) => {
    const a = rect(id, p);
    return !Object.entries(layout.nodes).some(([q, qp]) => {
      if (q === id) return false;
      const b = rect(q, qp);
      return a.x0 < b.x1 + GAP_X / 2 && a.x1 > b.x0 - GAP_X / 2 && a.y0 < b.y1 + GAP_Y / 2 && a.y1 > b.y0 - GAP_Y / 2;
    });
  };
  if (!placed.length) {
    if (hasSubject(m)) studyLayout(m, layout);
    else tidyLayout(m, layout);
    return missing;
  }
  if (hasSubject(m)) {
    studyPlaceMissing(m, layout, missing);
    return missing;
  }
  for (const id of missing) {
    const size = boxSize(m, layout, id);
    const stepX = size.w + GAP_X,
      stepY = Math.max(size.h, NODE_H) + GAP_Y;
    const nb = m.edges.flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : [])).filter((n) => layout.nodes[n]);
    const mates = [...m.frames.keys()].flatMap((f) => {
      const g = frameNodes(m, f);
      return g.includes(id) ? g.filter((n) => layout.nodes[n]) : [];
    });
    let p: Pos;
    if (nb.length) {
      const cx = nb.reduce((s, n) => s + layout.nodes[n].x, 0) / nb.length;
      const cy = nb.reduce((s, n) => s + layout.nodes[n].y, 0) / nb.length;
      const isTarget = m.edges.some((e) => e.to === id && layout.nodes[e.from]);
      p = { x: cx, y: cy + (isTarget ? stepY : -stepY) };
    } else {
      const near = (mates.length ? mates : Object.keys(layout.nodes)).map((n) => layout.nodes[n]);
      p = { x: Math.min(...near.map((q) => q.x)), y: Math.max(...near.map((q) => q.y)) + stepY };
    }
    // try base, one column right, one left, two right, ... until it overlaps nothing
    const at = p;
    for (let k = 1; k < 400 && !free(id, p); k++) p = { x: at.x + stepX * Math.ceil(k / 2) * (k % 2 ? 1 : -1), y: at.y };
    layout.nodes[id] = { ...layout.nodes[id], x: p.x, y: p.y };
  }
  return missing;
}

/**
 * Lays every node out again, so that links cross as little as possible: one block per top-level frame (plus one
 * for the nodes in no frame), stacked top to bottom; inside a block a layered drawing (Sugiyama): ranks by link
 * depth, long links get bend points through the ranks they cross, the order inside each rank is improved by
 * barycenter sweeps (keeping the order with the fewest crossings), then x positions are pulled towards
 * neighbours. Replaces the layout's positions and bend points.
 */
export function tidyLayout(m: Model, layout: Layout): void {
  if (hasSubject(m)) {
    studyLayout(m, layout);
    return;
  }
  const ids = [...m.nodes.keys()];
  const nested = new Set([...m.frames.values()].flatMap((f) => f.members.filter((id) => m.frames.has(id))));
  const taken = new Set<string>();
  const groups: string[][] = [];
  for (const f of m.frames.values()) {
    if (nested.has(f.id)) continue;
    const g = frameNodes(m, f.id).filter((id) => !taken.has(id));
    for (const id of g) taken.add(id);
    if (g.length) groups.push(g);
  }
  const loose = ids.filter((id) => !taken.has(id));
  if (loose.length) groups.unshift(loose);
  // positions are replaced; sizes the user gave cards stay
  const sizes = new Map(ids.map((id) => [id, boxSize(m, layout, id)]));
  const keep = new Map(Object.entries(layout.nodes).filter(([, b]) => b.w !== undefined || b.h !== undefined));
  layout.nodes = {};
  layout.edges = {};
  let top = 0;
  for (const g of groups) {
    const r = layered(m, g, (id) => sizes.get(id) ?? { w: NODE_W, h: NODE_H });
    for (const [id, p] of r.pos) {
      const k = keep.get(id);
      layout.nodes[id] = { x: p.x, y: top + p.y, ...(k?.w !== undefined ? { w: k.w } : {}), ...(k?.h !== undefined ? { h: k.h } : {}) };
    }
    for (const [k, pts] of r.bends) layout.edges[k] = pts.map((p) => ({ x: p.x, y: top + p.y }));
    top += r.height + 72 + GAP_Y; // room for the frame's padding and title
  }
  if (!Object.keys(layout.edges).length) delete layout.edges;
}

/** Crossings between two adjacent ranks, each segment as [index above, index below]. */
function crossings(segs: [number, number][]): number {
  let n = 0;
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const [a1, b1] = segs[i],
        [a2, b2] = segs[j];
      if ((a1 - a2) * (b1 - b2) < 0) n++;
    }
  return n;
}

function layered(m: Model, g: string[], size: (id: string) => { w: number; h: number }): { pos: Map<string, Pos>; bends: Map<string, Pos[]>; height: number } {
  const dummyX = 48;
  const inGroup = new Set(g);
  const edges = m.edges.filter((e) => inGroup.has(e.from) && inGroup.has(e.to) && e.from !== e.to);
  // ranks: longest path from the sources, cycles broken by visit order
  const incoming = new Map<string, string[]>();
  for (const e of edges) incoming.set(e.to, [...(incoming.get(e.to) ?? []), e.from]);
  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (id: string): number => {
    if (rank.has(id)) return rank.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let r = 0;
    for (const src of incoming.get(id) ?? []) r = Math.max(r, depth(src) + 1);
    visiting.delete(id);
    rank.set(id, r);
    return r;
  };
  g.forEach(depth);
  // vertices per rank (real ids, then "~n" dummies for long links); links between adjacent ranks
  const layers: string[][] = [];
  const put = (v: string, r: number) => (layers[r] ??= []).push(v);
  for (const id of g) put(id, rank.get(id)!);
  const down = new Map<string, string[]>(); // vertex -> vertices one rank lower
  const up = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    down.set(a, [...(down.get(a) ?? []), b]);
    up.set(b, [...(up.get(b) ?? []), a]);
  };
  const chains = new Map<string, { chain: string[]; reversed: boolean }>();
  let dn = 0;
  for (const e of edges) {
    const key = edgeKey(e);
    if (chains.has(key)) continue;
    let a = e.from,
      b = e.to;
    const reversed = rank.get(a)! > rank.get(b)!;
    if (reversed) [a, b] = [b, a];
    const ra = rank.get(a)!,
      rb = rank.get(b)!;
    if (ra === rb) continue; // a link inside one rank: drawn directly
    const chain = [a];
    for (let r = ra + 1; r < rb; r++) {
      const d = `~${dn++}`;
      put(d, r);
      chain.push(d);
    }
    chain.push(b);
    for (let i = 0; i + 1 < chain.length; i++) link(chain[i], chain[i + 1]);
    chains.set(key, { chain, reversed });
  }
  for (let r = 0; r < layers.length; r++) layers[r] ??= [];
  // order: barycenter sweeps down and up, keeping the best order seen
  const index = () => {
    const at = new Map<string, number>();
    for (const l of layers) l.forEach((v, i) => at.set(v, i));
    return at;
  };
  const total = () => {
    const at = index();
    let n = 0;
    for (let r = 0; r + 1 < layers.length; r++) n += crossings(layers[r].flatMap((v) => (down.get(v) ?? []).map((w) => [at.get(v)!, at.get(w)!] as [number, number])));
    return n;
  };
  const sortBy = (r: number, nbrs: Map<string, string[]>) => {
    const at = index();
    const bary = new Map(
      layers[r].map((v, i) => {
        const ns = (nbrs.get(v) ?? []).map((w) => at.get(w)!);
        return [v, ns.length ? ns.reduce((s, x) => s + x, 0) / ns.length : i] as [string, number];
      }),
    );
    layers[r] = [...layers[r]].sort((a, b) => bary.get(a)! - bary.get(b)!);
  };
  let best = layers.map((l) => [...l]);
  let bestN = total();
  for (let it = 0; it < 12 && bestN > 0; it++) {
    if (it % 2 === 0) for (let r = 1; r < layers.length; r++) sortBy(r, up);
    else for (let r = layers.length - 2; r >= 0; r--) sortBy(r, down);
    const n = total();
    if (n < bestN) {
      bestN = n;
      best = layers.map((l) => [...l]);
    }
  }
  for (let r = 0; r < layers.length; r++) layers[r] = best[r];
  // x: start packed, then pull each vertex towards the mean of its neighbours while keeping the order and the gaps
  const x = new Map<string, number>();
  // centres sit half a width apart plus a gap; a long link's bend point is a thin vertex
  const half = (v: string) => (v.startsWith("~") ? dummyX / 2 : size(v).w / 2);
  const gap = (a: string, b: string) => half(a) + half(b) + (a.startsWith("~") || b.startsWith("~") ? GAP_X / 3 : GAP_X);
  for (const l of layers) {
    let cx = 0;
    l.forEach((v, i) => {
      if (i) cx += gap(l[i - 1], v);
      x.set(v, cx);
    });
  }
  // Sweep down then up, each vertex towards the median x of its neighbours in the rank just swept from (only that
  // side, so a chain lines up vertically instead of sliding into a diagonal); dummies (long links) count twice so
  // long links run straight. The order and the gaps stay: the wanted positions are made feasible by moving
  // blocks of touching vertices to the mean of what they want (a simple balanced placement).
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const place = (l: string[], want: number[]) => {
    const blocks: { from: number; to: number; x: number }[] = [];
    for (let i = 0; i < l.length; i++) {
      // a block's x is its first vertex's x; members follow at their gaps
      let b = { from: i, to: i, x: want[i] };
      while (blocks.length) {
        const prev = blocks[blocks.length - 1];
        let end = prev.x;
        for (let j = prev.from + 1; j <= prev.to; j++) end += gap(l[j - 1], l[j]);
        if (end + gap(l[prev.to], l[b.from]) <= b.x) break;
        // overlap: merge, x = mean of what the members want minus their offsets
        blocks.pop();
        const from = prev.from,
          to = b.to;
        let off = 0,
          sum = 0;
        for (let j = from; j <= to; j++) {
          if (j > from) off += gap(l[j - 1], l[j]);
          sum += want[j] - off;
        }
        b = { from, to, x: sum / (to - from + 1) };
      }
      blocks.push(b);
    }
    for (const b of blocks) {
      let cx = b.x;
      for (let j = b.from; j <= b.to; j++) {
        if (j > b.from) cx += gap(l[j - 1], l[j]);
        x.set(l[j], cx);
      }
    }
  };
  for (let it = 0; it < 8; it++) {
    const downward = it % 2 === 0;
    const rs = downward ? layers.map((_, i) => i).slice(1) : layers.map((_, i) => layers.length - 2 - i).filter((r) => r >= 0);
    for (const r of rs) {
      const l = layers[r];
      const want = l.map((v) => {
        const ns = (downward ? up : down).get(v) ?? [];
        if (!ns.length) return x.get(v)!;
        const xs = ns.flatMap((w) => (w.startsWith("~") ? [x.get(w)!, x.get(w)!] : [x.get(w)!]));
        return median(xs);
      });
      place(l, want);
    }
  }
  const xs = [...x.values()];
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  // rows as tall as their tallest card; a rank's y is its centre, the first rank's top at 0
  const rowH = layers.map((l) => Math.max(NODE_H, ...l.filter((v) => !v.startsWith("~")).map((v) => size(v).h)));
  const rowY: number[] = [];
  rowH.forEach((hgt, r) => rowY.push(r ? rowY[r - 1] + rowH[r - 1] / 2 + GAP_Y + 24 + hgt / 2 : hgt / 2));
  const posOf = (v: string, r: number): Pos => ({ x: Math.round(x.get(v)! - mid), y: Math.round(rowY[r]) });
  const pos = new Map<string, Pos>();
  layers.forEach((l, r) => l.forEach((v) => !v.startsWith("~") && pos.set(v, posOf(v, r))));
  const rankOf = new Map<string, number>();
  layers.forEach((l, r) => l.forEach((v) => rankOf.set(v, r)));
  const bends = new Map<string, Pos[]>();
  for (const [key, { chain, reversed }] of chains) {
    if (chain.length < 3) continue;
    const pts = chain.slice(1, -1).map((d) => posOf(d, rankOf.get(d)!));
    bends.set(key, reversed ? pts.reverse() : pts);
  }
  return { pos, bends, height: rowY.length ? rowY[rowY.length - 1] + rowH[rowH.length - 1] / 2 : 0 };
}

/** Drops positions of nodes and bend points of links that no longer exist. */
export function pruneLayout(m: Model, layout: Layout): void {
  for (const id of Object.keys(layout.nodes)) if (!m.nodes.has(id)) delete layout.nodes[id];
  if (!layout.edges) return;
  const keys = new Set(m.edges.map(edgeKey));
  for (const k of Object.keys(layout.edges)) if (!keys.has(k)) delete layout.edges[k];
}

// ---------- export ----------

export function toMermaid(m: Model): string {
  const mid = (id: string) => "n_" + id;
  const esc = (s: string) => s.replace(/"/g, "#quot;").replace(/\n/g, "<br/>");
  const shape = (k: string | undefined, l: string) => {
    const q = `"${esc(l)}"`;
    switch (k) {
      case "round":
        return `(${q})`;
      case "circle":
        return `((${q}))`;
      case "diamond":
        return `{${q}}`;
      case "hex":
        return `{{${q}}}`;
      case "note":
        return `>${q}]`;
      case "store":
        return `[(${q})]`;
      case "pill":
        return `([${q}])`;
      default:
        return `[${q}]`;
    }
  };
  const lines = ["flowchart LR"];
  const inFrame = new Set<string>();
  const emitNode = (n: NodeStmt, ind: string) => lines.push(`${ind}${mid(n.id)}${shape(m.kinds.get(n.kind)?.shape, n.label)}`);
  const emitFrame = (f: FrameStmt, ind: string, seen: Set<string>) => {
    if (seen.has(f.id)) return;
    seen.add(f.id);
    lines.push(`${ind}subgraph ${mid(f.id)}["${esc(f.label)}"]`);
    for (const id of f.members) {
      inFrame.add(id);
      const sub = m.frames.get(id);
      if (sub) emitFrame(sub, ind + "  ", seen);
      else if (m.nodes.has(id)) emitNode(m.nodes.get(id)!, ind + "  ");
    }
    lines.push(`${ind}end`);
  };
  const nested = new Set([...m.frames.values()].flatMap((f) => f.members.filter((id) => m.frames.has(id))));
  const seen = new Set<string>();
  for (const f of m.frames.values()) if (!nested.has(f.id)) emitFrame(f, "  ", seen);
  for (const n of m.nodes.values()) if (!inFrame.has(n.id)) emitNode(n, "  ");
  for (const e of m.edges) {
    const lk = e.kind ? m.linkKinds.get(e.kind) : undefined;
    const label = [e.kind.replace(/_/g, " "), e.label].filter(Boolean).join(": ");
    const arrow = lk?.style === "dashed" || lk?.style === "dotted" ? (lk.arrow === "none" ? "-.-" : "-.->") : lk?.arrow === "none" ? "---" : "-->";
    lines.push(`  ${mid(e.from)} ${arrow}${label ? `|"${esc(label)}"|` : ""} ${mid(e.to)}`);
  }
  return lines.join("\n") + "\n";
}

/** Short text summary for agents and the CLI. */
export function summary(m: Model): string {
  const byKind = new Map<string, number>();
  for (const n of m.nodes.values()) byKind.set(n.kind, (byKind.get(n.kind) ?? 0) + 1);
  const errs = m.diags.filter((d) => d.severity === "error").length;
  const warns = m.diags.length - errs;
  return [
    `${m.title || "(untitled)"}: ${m.nodes.size} nodes, ${m.edges.length} links, ${m.frames.size} frames`,
    ...(m.root ? [`root: ${m.root}`] : []),
    `packs: ${m.packs.join(", ") || "none"}`,
    `kinds used: ${[...byKind].map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`,
    `${errs} errors, ${warns} warnings`,
  ].join("\n");
}
