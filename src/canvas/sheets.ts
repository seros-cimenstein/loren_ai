// The editors the canvas opens as bottom sheets: node, link, link kind, node kind, frame, checks, source, title and
// line style. They change the space through the panel (`edit`), which applies the op and saves the whole text.
import { isDeskKind, parseStep, printStep } from "../desk";
import {
  ARROWS,
  COLORS,
  FIELD_TYPES,
  type FieldDef,
  type Layout,
  type Op,
  type Value,
  type EdgeStmt,
  type Kind,
  type LinkKind,
  type Pos,
  PACKS,
  ROUTES,
  SHAPES,
  STYLES,
  makeId,
  print,
  sym,
} from "../spacedoc";
import type { PanelApi } from "./api";
import { h, icon } from "./dom";
import { tildify } from "./paths";
import { confirmSheet, openMenu, Sheet, toast } from "./ui";
import { valueText } from "./values";

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function labelOf(p: PanelApi, id: string): string {
  return p.model.nodes.get(id)?.label ?? p.model.frames.get(id)?.label ?? id;
}

/** Text from a form field back to a value of the field's type; "" means no value. */
function textValue(type: string, s: string): Value | null {
  const t = s.trim();
  if (!t) return null;
  switch (type) {
    case "number":
      return Number.isFinite(Number(t)) ? Number(t) : t;
    case "enum":
    case "ref":
      return sym(t);
    case "list":
      return t
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => (Number.isFinite(Number(x)) ? Number(x) : /^[A-Za-z_]\w*$/.test(x) ? sym(x) : x));
    case "md":
    case "code":
      return s.replace(/\s+$/, "");
    default:
      return t;
  }
}

export function colorVar(c: string | undefined): string {
  return c && (COLORS as readonly string[]).includes(c) ? `var(--${c})` : "var(--muted)";
}

/** Kinds in picking order: this file's, then each pack's, then the built-in note. */
export function kindList(p: PanelApi): Kind[] {
  const all = [...p.model.kinds.values()];
  const rank = (k: Kind) => (!k.pack ? 0 : k.pack === "builtin" ? 2 + p.model.packs.length : 1 + p.model.packs.indexOf(k.pack));
  return all.sort((a, b) => rank(a) - rank(b));
}

/** A row of chips that toggle one (or several) values. */
export function chips(
  opts: { value: string; label: string; color?: string; dim?: boolean }[],
  cur: () => string[],
  pick: (v: string) => void,
): HTMLElement {
  const box = h("div.sp-chips");
  const render = () =>
    box.replaceChildren(
      ...opts.map((o) =>
        h(
          `button.ws-chip.sp-chip${o.dim ? ".dim" : ""}`,
          {
            "aria-pressed": String(cur().includes(o.value)),
            onclick: () => {
              pick(o.value);
              render();
            },
          },
          o.color ? h("span.ws-dot", { style: `background:${o.color}` }) : null,
          h("span", { text: o.label }),
        ),
      ),
    );
  render();
  return box;
}

export function nodeSheet(p: PanelApi, id?: string, at?: Pos, preset?: string) {
  const n = id ? p.model.nodes.get(id) : undefined;
  if (!p.view || (id && !n)) return;
  const s = new Sheet(n ? "Edit node" : "New node", n ? `${n.kind} · ${n.id}` : p.model.title, "sp-sheet");
  let kind = n?.kind ?? (preset && p.model.kinds.has(preset) ? preset : p.model.kinds.has(p.lastKind) ? p.lastKind : (kindList(p)[0]?.name ?? "note"));
  const deskCard = (name: string) => {
    const card = p.model.kinds.get(name)?.card;
    return card !== undefined && isDeskKind(card);
  };
  // by / seen / struck belong to the desk (the canvas writes them); the card editor leaves them out
  const internal: Record<string, true> = { by: true, seen: true, struck: true };
  const labelIn = h("input.field", { type: "text", value: n?.label ?? "", placeholder: "Label", enterkeyhint: "done" }) as HTMLInputElement;
  const idIn = n ? (h("input.field.sp-mono", { type: "text", value: n.id, autocapitalize: "off", spellcheck: "false" }) as HTMLInputElement) : null;
  const values = new Map<string, string | boolean>();
  for (const [k, v] of n?.fields ?? [])
    values.set(k, k === "steps" && Array.isArray(v) ? v.map((x) => valueText(x)).join("\n") : typeof v === "boolean" ? v : valueText(v));
  const fieldsBox = h("div.sp-fields");
  const kinds = kindList(p);
  const renderFields = () => {
    const def = p.model.kinds.get(kind);
    const rows: HTMLElement[] = [];
    const declared = new Set<string>();
    for (const f of def?.fields ?? []) {
      declared.add(f.name);
      if (deskCard(kind) && internal[f.name]) continue;
      // todo steps are written one per line, in the `[ ] text @owner ~YYYY-MM-DD` syntax (owner and date edit here)
      if (deskCard(kind) && f.name === "steps") rows.push(stepsControl(values));
      else rows.push(fieldControl(f, values));
    }
    for (const [k] of values)
      if (!declared.has(k) && !(deskCard(kind) && internal[k])) rows.push(fieldControl({ name: k, type: "text" }, values, `not a field of ${kind}`));
    fieldsBox.replaceChildren(...rows);
  };
  s.body.append(
    h("label.sp-field", null, h("span.sp-flabel", { text: "Label" }), labelIn),
    h("div.sp-flabel", { text: "Kind" }),
    chips(
      kinds.map((k) => ({ value: k.name, label: k.name, color: colorVar(k.color) })),
      () => [kind],
      (v) => {
        kind = v;
        renderFields();
      },
    ),
    fieldsBox,
  );
  if (idIn) s.body.append(h("label.sp-field", null, h("span.sp-flabel", { text: "Id (links refer to it)" }), idIn));
  renderFields();
  const go = h("button.btn.primary.wide", { text: n ? "Save" : "Add" }) as HTMLButtonElement;
  go.addEventListener("click", () => {
    const label = labelIn.value.replace(/\s+/g, " ").trim();
    if (!label) return toast("A node needs a label", "err");
    const def = p.model.kinds.get(kind);
    const types = new Map((def?.fields ?? []).map((f) => [f.name, f.type]));
    // only what changed, so replaying this edit over the PC's newer text keeps the agent's other changes
    const before = new Map(n?.fields ?? []);
    const fields: Record<string, Value | null> = {};
    for (const [k, raw] of values) {
      const v =
        typeof raw === "boolean"
          ? raw
          : k === "steps" && deskCard(kind)
            ? raw
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => printStep(parseStep(line)))
            : textValue(types.get(k) ?? "text", raw);
      if (JSON.stringify(v) !== JSON.stringify(before.get(k) ?? null)) fields[k] = v;
    }
    p.lastKind = kind;
    if (!n) {
      const nid = makeId(p.doc, label);
      const clean = Object.fromEntries(Object.entries(fields).filter((e): e is [string, Value] => e[1] !== null));
      const pos = at ?? p.view!.center();
      p.layout.nodes[nid] = { x: pos.x, y: pos.y };
      p.dirtyPos.add(nid);
      if (p.edit([{ op: "addNode", id: nid, kind, label, fields: clean }], { t: "node", id: nid })) s.close();
      else delete p.layout.nodes[nid];
      return;
    }
    const ops: Op[] = [{ op: "setNode", id: n.id, label: label !== n.label ? label : undefined, kind: kind !== n.kind ? kind : undefined, fields }];
    const newId = idIn!.value.trim();
    if (newId && newId !== n.id) {
      ops.push({ op: "renameNode", id: n.id, to: newId });
      if (p.layout.nodes[n.id]) p.layout.nodes[newId] = p.layout.nodes[n.id];
      p.dirtyPos.add(newId);
    }
    if (p.edit(ops, { t: "node", id: newId || n.id })) s.close();
  });
  s.foot.hidden = false;
  s.foot.append(go);
  if (!n) setTimeout(() => labelIn.focus(), 320);
}

/** Todo steps, one per line, in the `[ ] text @owner ~YYYY-MM-DD` syntax (docs/PROJECT.md "v6: masa kartları"). */
function stepsControl(values: Map<string, string | boolean>): HTMLElement {
  const el = h("textarea.field.sp-area.sp-mono", { rows: 6, placeholder: "[ ] step @owner ~2026-11-30", spellcheck: "false" }) as HTMLTextAreaElement;
  el.value = String(values.get("steps") ?? "");
  el.addEventListener("input", () => values.set("steps", el.value));
  return h("label.sp-field", null, h("span.sp-flabel", { text: "steps · one per line, [x] done, @owner, ~YYYY-MM-DD" }), el);
}

function fieldControl(f: FieldDef, values: Map<string, string | boolean>, note = ""): HTMLElement {
  const cur = values.get(f.name);
  const title = `${f.name}${f.required ? " *" : ""} · ${f.type}${note ? ` · ${note}` : ""}`;
  if (f.type === "bool") {
    const sw = h(`span.switch${cur === true ? ".on" : ""}`);
    return h(
      "button.ms-row.sp-boolrow",
      {
        onclick: () => {
          values.set(f.name, !(values.get(f.name) === true));
          sw.classList.toggle("on", values.get(f.name) === true);
        },
      },
      h("span.ms-main", null, h("span.ms-name", { text: f.name })),
      sw,
    );
  }
  if (f.type === "enum" && f.options) {
    return h(
      "div.sp-field",
      null,
      h("span.sp-flabel", { text: title }),
      chips(
        f.options.map((o) => ({ value: o, label: o })),
        () => [String(values.get(f.name) ?? "")],
        (v) => values.set(f.name, values.get(f.name) === v ? "" : v),
      ),
    );
  }
  const multi = f.type === "md" || f.type === "code";
  const mono = f.type === "code" || f.type === "ref";
  const el = h(`${multi ? "textarea.field.sp-area" : "input.field"}${mono ? ".sp-mono" : ""}`, {
    type: multi ? undefined : f.type === "url" ? "url" : "text",
    inputmode: f.type === "number" ? "decimal" : undefined,
    rows: multi ? 4 : undefined,
    placeholder: f.type === "list" ? "a, b, c" : f.type === "ref" ? "node id" : f.type === "date" ? "2026-11-15" : "",
  }) as HTMLInputElement | HTMLTextAreaElement;
  el.value = typeof cur === "string" ? cur : "";
  el.addEventListener("input", () => values.set(f.name, el.value));
  return h("label.sp-field", null, h("span.sp-flabel", { text: title }), el);
}

export function linkSheet(p: PanelApi, from: string, to: string) {
  const fk = p.model.nodes.get(from)?.kind,
    tk = p.model.nodes.get(to)?.kind;
  const s = new Sheet("New link", `${short(labelOf(p, from), 30)} → ${short(labelOf(p, to), 30)}`, "sp-sheet");
  let kind = "";
  const lks = [...p.model.linkKinds.values()];
  const fits = (n: string) => {
    const lk = p.model.linkKinds.get(n);
    return !lk || ((!lk.from || (!!fk && lk.from.includes(fk))) && (!lk.to || (!!tk && lk.to.includes(tk))));
  };
  lks.sort((a, b) => Number(fits(b.name)) - Number(fits(a.name)));
  const preferred = lks.find((l) => fits(l.name));
  if (preferred) kind = preferred.name;
  const labelIn = h("input.field", { type: "text", placeholder: "Label (optional)", enterkeyhint: "done" }) as HTMLInputElement;
  s.body.append(
    h("div.sp-flabel", { text: "Kind (dimmed ones expect other kinds of nodes)" }),
    chips(
      [{ value: "", label: "plain arrow" }, ...lks.map((l) => ({ value: l.name, label: l.name.replace(/_/g, " "), color: l.color ? colorVar(l.color) : undefined, dim: !fits(l.name) }))],
      () => [kind],
      (v) => (kind = v),
    ),
    h("label.sp-field", null, h("span.sp-flabel", { text: "Label" }), labelIn),
  );
  const go = h("button.btn.primary.wide", {
    text: "Link",
    onclick: () => {
      const label = labelIn.value.trim() || undefined;
      if (p.edit([{ op: "addLink", from, to, kind: kind || undefined, label }], { t: "edge", edge: { t: "edge", line: 0, comments: [], from, to, kind } as EdgeStmt })) {
        s.close();
        p.setLinking(null);
      }
    },
  });
  s.foot.hidden = false;
  s.foot.append(go);
}

export function edgeSheet(p: PanelApi, e: EdgeStmt) {
  const s = new Sheet("Edit link", `${short(labelOf(p, e.from), 30)} → ${short(labelOf(p, e.to), 30)}`, "sp-sheet");
  let kind = e.kind;
  let reverse = false;
  const labelIn = h("input.field", { type: "text", value: e.label ?? "", placeholder: "Label (optional)" }) as HTMLInputElement;
  const sw = h("span.switch");
  s.body.append(
    h("div.sp-flabel", { text: "Kind" }),
    chips(
      [{ value: "", label: "plain arrow" }, ...[...p.model.linkKinds.values()].map((l) => ({ value: l.name, label: l.name.replace(/_/g, " ") }))],
      () => [kind],
      (v) => (kind = v),
    ),
    h("label.sp-field", null, h("span.sp-flabel", { text: "Label" }), labelIn),
    h(
      "button.ms-row.sp-boolrow",
      {
        onclick: () => {
          reverse = !reverse;
          sw.classList.toggle("on", reverse);
        },
      },
      h("span.ms-main", null, h("span.ms-name", { text: "Reverse direction" })),
      sw,
    ),
  );
  const go = h("button.btn.primary.wide", {
    text: "Save",
    onclick: () => {
      const edge = { ...e, kind, from: reverse ? e.to : e.from, to: reverse ? e.from : e.to };
      if (p.edit([{ op: "setLink", from: e.from, to: e.to, kind: e.kind, label: labelIn.value.trim() || null, newKind: kind !== e.kind ? kind : undefined, reverse }], { t: "edge", edge }))
        s.close();
    },
  });
  s.foot.hidden = false;
  s.foot.append(go);
}

export function frameSheet(p: PanelApi, id?: string, preset?: string[]) {
  const f = id ? p.model.frames.get(id) : undefined;
  const s = new Sheet(f ? "Edit frame" : "New frame", "A labelled box around nodes", "sp-sheet");
  const labelIn = h("input.field", { type: "text", value: f?.label ?? "", placeholder: "Label" }) as HTMLInputElement;
  const members = new Set<string>(f?.members ?? preset ?? p.selection().flatMap((x) => (x.t === "node" ? [x.id] : [])));
  const opts = [
    ...[...p.model.frames.values()].filter((x) => x.id !== id).map((x) => ({ value: x.id, label: `▢ ${x.label}` })),
    ...[...p.model.nodes.values()].map((n) => ({ value: n.id, label: n.label })),
  ];
  s.body.append(
    h("label.sp-field", null, h("span.sp-flabel", { text: "Label" }), labelIn),
    h("div.sp-flabel", { text: "Members" }),
    chips(opts, () => [...members], (v) => (members.has(v) ? members.delete(v) : members.add(v))),
  );
  const go = h("button.btn.primary.wide", {
    text: f ? "Save" : "Create",
    onclick: () => {
      const label = labelIn.value.trim();
      if (!label) return toast("A frame needs a label", "err");
      const fid = f?.id ?? makeId(p.doc, label);
      const ok = f
        ? p.edit([{ op: "setFrame", id: f.id, label, members: [...members] }], { t: "frame", id: f.id })
        : p.edit([{ op: "addFrame", id: fid, label, members: [...members] }], { t: "frame", id: fid });
      if (ok) s.close();
    },
  });
  s.foot.hidden = false;
  s.foot.append(go);
  if (!f) setTimeout(() => labelIn.focus(), 320);
}

export function kindsSheet(p: PanelApi) {
  const s = new Sheet("Kinds & links", "What nodes and links can be in this space", "sp-sheet");
  const render = () => {
    const rows: HTMLElement[] = [h("div.ms-sec", { text: "Node kinds" })];
    for (const k of kindList(p)) {
      const used = [...p.model.nodes.values()].filter((n) => n.kind === k.name).length;
      rows.push(
        h(
          "button.ms-row",
          { onclick: () => kindSheet(p, k.name, render) },
          h("span.ws-dot", { style: `background:${colorVar(k.color)}` }),
          h("span.ms-main", null, h("span.ms-name", { text: k.name }), h("span.sp-sub", { text: `${k.shape} · ${k.fields.length} field${k.fields.length === 1 ? "" : "s"} · ${used} used` })),
          h("span.tag", { text: k.pack ?? "this space" }),
        ),
      );
    }
    rows.push(h("button.btn.sm.sp-addrow", { text: "New kind", onclick: () => kindSheet(p, undefined, render) }));
    rows.push(h("div.ms-sec", { text: "Link kinds" }));
    for (const l of p.model.linkKinds.values()) {
      rows.push(
        h(
          "button.ms-row",
          { onclick: () => linkKindSheet(p, l.name, render) },
          h("span.ws-dot", { style: `background:${l.color ? colorVar(l.color) : "var(--fg)"}` }),
          h("span.ms-main", null, h("span.ms-name", { text: l.name.replace(/_/g, " ") }), h("span.sp-sub", { text: linkSummary(l) })),
          h("span.tag", { text: l.pack ?? "this space" }),
        ),
      );
    }
    rows.push(h("button.btn.sm.sp-addrow", { text: "New link kind", onclick: () => linkKindSheet(p, undefined, render) }));
    rows.push(h("div.ms-sec", { text: "Starter packs" }));
    for (const [name, pack] of Object.entries(PACKS)) {
      const on = p.model.packs.includes(name);
      rows.push(
        h(
          "button.ms-row",
          {
            onclick: () => {
              if (p.edit([{ op: "use", pack: name, on: !on }])) render();
            },
          },
          h("span.ms-main", null, h("span.ms-name", { text: name }), h("span.sp-sub", { text: pack.about })),
          h(`span.switch${on ? ".on" : ""}`),
        ),
      );
    }
    s.body.replaceChildren(...rows);
  };
  render();
}

function linkSummary(l: LinkKind): string {
  return `${l.arrow} · ${l.style}${l.acyclic ? " · no cycles" : ""}${l.from ? ` · from ${l.from.join("/")}` : ""}${l.to ? ` · to ${l.to.join("/")}` : ""}`;
}

function kindSheet(p: PanelApi, name: string | undefined, done: () => void) {
  const k = name ? p.model.kinds.get(name) : undefined;
  const s = new Sheet(k ? `Kind ${k.name}` : "New kind", k?.pack ? `from the ${k.pack} pack; saving makes this space's own copy` : "", "sp-sheet");
  const nameIn = h("input.field.sp-mono", { type: "text", value: k?.name ?? "", placeholder: "Name, e.g. Service", autocapitalize: "off", disabled: !!k }) as HTMLInputElement;
  let shape = k?.shape ?? "box";
  let color = k?.color ?? "c1";
  const fields: FieldDef[] = (k?.fields ?? []).map((f) => ({ ...f, options: f.options ? [...f.options] : undefined }));
  const fieldsBox = h("div.sp-fields");
  const renderFields = () => {
    fieldsBox.replaceChildren(
      ...fields.map((f, i) => {
        const nameF = h("input.field.sp-mono.sp-fname", { type: "text", value: f.name, placeholder: "field", autocapitalize: "off" }) as HTMLInputElement;
        nameF.addEventListener("input", () => (f.name = nameF.value.trim()));
        const typeB = h("button.btn.sm.sp-ftype", { text: f.type });
        typeB.addEventListener("click", () =>
          openMenu(
            typeB,
            FIELD_TYPES.map((t) => ({
              label: t,
              act: () => {
                f.type = t;
                renderFields();
              },
            })),
          ),
        );
        const req = h(`button.btn.sm${f.required ? ".primary" : ""}`, {
          text: "required",
          onclick: () => {
            f.required = !f.required;
            renderFields();
          },
        });
        const del = h("button.ib", {
          "aria-label": "Remove field",
          html: icon("close"),
          onclick: () => {
            fields.splice(i, 1);
            renderFields();
          },
        });
        const row = h("div.sp-frow", null, nameF, typeB, req, del);
        if (f.type !== "enum") return row;
        const opt = h("input.field.sp-mono", { type: "text", value: (f.options ?? []).join(", "), placeholder: "options: a, b, c", autocapitalize: "off" }) as HTMLInputElement;
        opt.addEventListener("input", () => (f.options = opt.value.split(",").map((x) => x.trim()).filter(Boolean)));
        return h("div.sp-fgroup", null, row, opt);
      }),
      h("button.btn.sm.sp-addrow", {
        text: "Add field",
        onclick: () => {
          fields.push({ name: "", type: "text" });
          renderFields();
        },
      }),
    );
  };
  s.body.append(
    h("label.sp-field", null, h("span.sp-flabel", { text: "Name" }), nameIn),
    h("div.sp-flabel", { text: "Shape" }),
    chips(
      SHAPES.map((x) => ({ value: x, label: x })),
      () => [shape],
      (v) => (shape = v),
    ),
    h("div.sp-flabel", { text: "Colour" }),
    chips(
      COLORS.map((c) => ({ value: c, label: c, color: colorVar(c) })),
      () => [color],
      (v) => (color = v),
    ),
    h("div.sp-flabel", { text: "Fields" }),
    fieldsBox,
  );
  renderFields();
  const save = h("button.btn.primary.wide", {
    text: "Save kind",
    onclick: () => {
      const kname = k?.name ?? nameIn.value.trim();
      const fs = fields.filter((f) => f.name);
      if (p.edit([{ op: "setKind", name: kname, props: { shape: sym(shape), color: sym(color) }, fields: fs }])) {
        s.close();
        done();
      }
    },
  });
  s.foot.hidden = false;
  s.foot.append(save);
  if (k && !k.pack) {
    const used = [...p.model.nodes.values()].filter((n) => n.kind === k.name).length;
    s.foot.append(
      h("button.btn.wide", {
        text: used ? `Delete kind (${used} node${used === 1 ? " uses" : "s use"} it)` : "Delete kind",
        onclick: async () => {
          if (used && !(await confirmSheet({ title: `Delete kind ${k.name}?`, text: "Nodes of this kind stay, marked with an unknown kind (or the pack's kind of the same name).", ok: "Delete", danger: true }))) return;
          if (p.edit([{ op: "deleteKind", name: k.name }])) {
            s.close();
            done();
          }
        },
      }),
    );
  }
  if (!k) setTimeout(() => nameIn.focus(), 320);
}

function linkKindSheet(p: PanelApi, name: string | undefined, done: () => void) {
  const l = name ? p.model.linkKinds.get(name) : undefined;
  const s = new Sheet(l ? `Link kind ${l.name.replace(/_/g, " ")}` : "New link kind", l?.pack ? `from the ${l.pack} pack; saving makes this space's own copy` : "", "sp-sheet");
  const nameIn = h("input.field.sp-mono", { type: "text", value: l?.name ?? "", placeholder: "Name, e.g. depends_on", autocapitalize: "off", disabled: !!l }) as HTMLInputElement;
  let arrow = l?.arrow ?? "filled";
  let style = l?.style ?? "solid";
  let color = l?.color ?? "";
  let acyclic = l?.acyclic ?? false;
  let route = l?.route ?? "";
  const from = new Set(l?.from ?? []);
  const to = new Set(l?.to ?? []);
  const kindOpts = kindList(p).map((k) => ({ value: k.name, label: k.name, color: colorVar(k.color) }));
  const sw = h(`span.switch${acyclic ? ".on" : ""}`);
  s.body.append(
    h("label.sp-field", null, h("span.sp-flabel", { text: "Name" }), nameIn),
    h("div.sp-flabel", { text: "Arrow" }),
    chips(ARROWS.map((x) => ({ value: x, label: x })), () => [arrow], (v) => (arrow = v)),
    h("div.sp-flabel", { text: "Line" }),
    chips(STYLES.map((x) => ({ value: x, label: x })), () => [style], (v) => (style = v)),
    h("div.sp-flabel", { text: "Drawn as" }),
    chips(
      [{ value: "", label: "space default" }, ...ROUTES.map((x) => ({ value: x, label: x === "orthogonal" ? "elbows" : x }))],
      () => [route],
      (v) => (route = v),
    ),
    h("div.sp-flabel", { text: "Colour" }),
    chips([{ value: "", label: "default" }, ...COLORS.map((c) => ({ value: c, label: c, color: colorVar(c) }))], () => [color], (v) => (color = v)),
    h(
      "button.ms-row.sp-boolrow",
      {
        onclick: () => {
          acyclic = !acyclic;
          sw.classList.toggle("on", acyclic);
        },
      },
      h("span.ms-main", null, h("span.ms-name", { text: "No cycles" }), h("span.sp-sub", { text: "warn when these links go round in a circle (prerequisites, blockers)" })),
      sw,
    ),
    h("div.sp-flabel", { text: "Starts at (none picked: any kind)" }),
    chips(kindOpts, () => [...from], (v) => (from.has(v) ? from.delete(v) : from.add(v))),
    h("div.sp-flabel", { text: "Ends at (none picked: any kind)" }),
    chips(kindOpts, () => [...to], (v) => (to.has(v) ? to.delete(v) : to.add(v))),
  );
  const save = h("button.btn.primary.wide", {
    text: "Save link kind",
    onclick: () => {
      const lname = l?.name ?? nameIn.value.trim();
      const props: Record<string, Value | null> = {
        arrow: sym(arrow),
        style: sym(style),
        color: color ? sym(color) : null,
        acyclic: acyclic ? true : null,
        route: route ? sym(route) : null,
        from: from.size ? [...from].map(sym) : null,
        to: to.size ? [...to].map(sym) : null,
      };
      if (p.edit([{ op: "setLinkKind", name: lname, props }])) {
        s.close();
        done();
      }
    },
  });
  s.foot.hidden = false;
  s.foot.append(save);
  if (l && !l.pack)
    s.foot.append(
      h("button.btn.wide", {
        text: "Delete link kind",
        onclick: () => {
          if (p.edit([{ op: "deleteLinkKind", name: l.name }])) {
            s.close();
            done();
          }
        },
      }),
    );
}

export function checksSheet(p: PanelApi) {
  const all = [...p.errors.map((e) => ({ ...e, msg: `syntax: ${e.msg}` })), ...p.model.diags];
  const s = new Sheet("Checks", all.length ? `${all.length} finding${all.length === 1 ? "" : "s"}` : "Nothing to fix", "sp-sheet");
  if (!all.length) s.body.append(h("p.sheet-text.muted", { text: "No errors or warnings." }));
  for (const d of all) {
    s.body.append(
      h(
        "button.ms-row",
        {
          onclick: () => {
            if (d.ref && p.model.nodes.has(d.ref)) {
              s.close();
              p.setSel([{ t: "node", id: d.ref }]);
              p.view?.reveal(d.ref);
            }
          },
        },
        h(`span.tag${d.severity === "error" ? "" : ".acc"}`, { text: d.severity }),
        h("span.ms-main", null, h("span.ms-name.sp-wrap", { text: d.msg }), h("span.sp-sub", { text: `line ${d.line}` })),
      ),
    );
  }
}

export function sourceSheet(p: PanelApi) {
  const s = new Sheet("Source", tildify(p.path, p.homeDir()), "sp-sheet");
  const text = p.errors.length ? p.serverText : print(p.doc);
  const bad = new Set(p.errors.map((e) => e.line));
  const pre = h("pre.sp-src");
  text.split("\n").forEach((line, i) => pre.append(h(`span.sp-src-l${bad.has(i + 1) ? ".bad" : ""}`, { "data-n": String(i + 1), text: line || " " })));
  for (const e of p.errors) s.body.append(h("div.sheet-warn", { text: `line ${e.line}: ${e.msg}` }));
  s.body.append(pre);
  s.foot.hidden = false;
  s.foot.append(h("button.btn.wide", { text: "Copy", onclick: () => (p.copyText(text), toast("Copied", "ok")) }));
}

export function titleSheet(p: PanelApi) {
  const s = new Sheet("Rename space", "The title inside the file; the file name stays", "small");
  const input = h("input.field", { type: "text", value: p.model.title, enterkeyhint: "done" }) as HTMLInputElement;
  const go = () => {
    const t = input.value.trim();
    if (t && p.edit([{ op: "setTitle", title: t }])) s.close();
  };
  input.addEventListener("keydown", (e) => e.key === "Enter" && go());
  s.body.append(input);
  s.foot.hidden = false;
  s.foot.append(h("button.btn.primary.wide", { text: "Save", onclick: go }));
  setTimeout(() => input.focus(), 320);
}

/** How links are drawn in this space (a link kind can still choose its own). */
export function routingSheet(p: PanelApi) {
  const s = new Sheet("Line style", "How links are drawn in this space; a link kind can choose its own (Kinds & links)", "sp-sheet");
  const names: Record<string, string> = { curved: "Curved", straight: "Straight", orthogonal: "Elbows (right angles)" };
  let cur: string = p.layout.routing ?? "curved";
  s.body.append(
    chips(
      ROUTES.map((r) => ({ value: r, label: names[r] })),
      () => [cur],
      (v) => {
        cur = v;
        p.layout.routing = v === "curved" ? undefined : (v as Layout["routing"]);
        p.routingDirty = true;
        p.view?.redraw();
        p.layoutSoon();
        p.persistSoon();
      },
    ),
    h("p.sheet-text.muted", { text: "Tidy layout (More) routes long links around the boxes in every style." }),
  );
}
