// Field values as people read and write them in the canvas: the same rules DevDeck+ used, kept dependency-free.
import { isSym, type NodeStmt, type Value } from "../spacedoc";

/** A field value as text: lists joined, symbols by name. */
export function valueText(v: Value): string {
  if (Array.isArray(v)) return v.map(valueText).join(", ");
  if (isSym(v)) return v.sym;
  return String(v);
}

/** One field of a node as text ("" when it has none). */
export function fieldText(n: NodeStmt, name: string): string {
  const v = n.fields.find(([f]) => f === name)?.[1];
  return v === undefined ? "" : valueText(v);
}

/** A check's answer options as text. */
export function optionNames(n: NodeStmt): string[] {
  const v = n.fields.find(([f]) => f === "options")?.[1];
  return Array.isArray(v) ? v.map((x) => valueText(x)) : [];
}
