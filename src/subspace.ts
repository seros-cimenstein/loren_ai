// Sub-spaces (docs/PROJECT.md "Veri": "alt alan bağı"): any node may carry a built-in `space` field naming
// another `.space` file, relative to the node's own file, `~/...` or absolute. "Open inside" makes a missing one
// at `<parent dir>/<parent stem>/<node id>.space` with the node's label as title and the parent's root and packs.
// Pure string work: no file system, so the browser canvas, the CLI and the server share it.
import { type Doc, type Model, SPACE_FIELD, applyOp, print } from "./spacedoc";

export { SPACE_FIELD };

/** The `space` value "Open inside" writes for a node without one: `<parent stem>/<node id>.space`. */
export function defaultSubspaceRef(parentFile: string, nodeId: string): string {
  return `${parentFile.slice(parentFile.lastIndexOf("/") + 1).replace(/\.space$/, "")}/${nodeId}.space`;
}

/** The file a `space` value points at, seen from `parentFile` (an absolute path); `home` expands `~`. */
export function resolveSpaceRef(parentFile: string, ref: string, home: string): string {
  if (ref.startsWith("~/") || ref === "~") return home + ref.slice(1);
  if (ref.startsWith("/")) return ref;
  const parts = `${parentFile.slice(0, Math.max(0, parentFile.lastIndexOf("/")))}/${ref}`.split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return "/" + out.join("/");
}

/** The text of a new sub-space: titled with the node's label, with the parent's root and packs. */
export function subspaceText(label: string, parent: Model): string {
  const doc: Doc = { stmts: [], tail: [] };
  applyOp(doc, { op: "setTitle", title: label });
  if (parent.root) applyOp(doc, { op: "setRoot", path: parent.root });
  for (const p of parent.packs) applyOp(doc, { op: "use", pack: p, on: true });
  return print(doc);
}
