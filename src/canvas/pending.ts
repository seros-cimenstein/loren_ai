// Replaying unsaved edits on top of newer text (docs/PROJECT.md Akışlar 3): the canvas keeps its ops until the PC
// answers a write; when the PC's copy moved on (omp ran `loren apply`), it takes the new text and applies the ops
// again. An op that no longer fits (its node is gone, its kind changed) is dropped. Pure: no DOM, no host.
import { type Doc, type Op, applyOp } from "../spacedoc";

/** Applies `ops` to `doc` in order; the ones that fit are kept, the others counted. */
export function replayOps(doc: Doc, ops: readonly Op[]): { kept: Op[]; dropped: number } {
  const kept: Op[] = [];
  let dropped = 0;
  for (const op of ops) {
    try {
      applyOp(doc, op);
      kept.push(op);
    } catch {
      dropped++;
    }
  }
  return { kept, dropped };
}
