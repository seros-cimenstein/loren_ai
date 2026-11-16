// Motion and attention helpers for the study canvas: where a newly added study node grows from, which existing
// nodes move, how far a link has grown, and where the edge arrows for waiting cards that are off screen sit.
// The renderer draws these; keeping the arithmetic here makes it testable without a browser.
import { edgeKey, type Model, type NodeStmt, type Pos } from "../spacedoc";

/** Nodes that belong to the study pack's vocabulary (a plain note in a study space is not growth). */
export const STUDY_KINDS: Readonly<Record<string, true>> = {
  Subject: true,
  Concept: true,
  Door: true,
  Check: true,
  Wonder: true,
  Far: true,
  Example: true,
  Question: true,
  Source: true,
  Exercise: true,
};

/** How long a new card takes to grow out of its origin. */
export const GROW_MS = 520;
/** How long a node takes to glide to a new placed position. */
export const MOVE_MS = 420;

/** The study relations that say where a card belongs, in the order they win. */
const RELATION_RANK: Record<string, number> = { branches_to: 0, checks: 1, prereq_of: 2, opens: 2, about: 3 };

export function isStudyModel(m: Model): boolean {
  return m.packs.includes("study") || [...m.nodes.values()].some((n) => n.kind === "Subject");
}

export function isStudyNode(n: NodeStmt): boolean {
  return STUDY_KINDS[n.kind] === true;
}

/** The first subject question omp asks before a study space exists (`ask` cards named study_start / study_start_N). */
export function isStartupQuestionId(id: string): boolean {
  return /^study_start(_\d+)?$/.test(id);
}

/** Whether the user asked for no motion (also used by the renderer for the waiting-card pulse). */
export function reducedMotionNow(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export interface StudyOrigin {
  id: string;
  /** The relation the origin came from (`branches_to`, `checks`, ...). */
  kind: string;
}

/**
 * The node a new study card grows out of: a `branches_to` parent first, then the concept a check checks or the
 * check that checks a concept (`checks`), then a prerequisite or the concept that opens a door (`prereq_of`,
 * `opens`), then the owner of an `about` link. `settled` prefers origins that were already on the canvas when two
 * candidates share a relation.
 */
export function studyOrigin(m: Model, id: string, settled: ReadonlySet<string> = new Set<string>()): StudyOrigin | null {
  const node = m.nodes.get(id);
  if (!node) return null;
  let best: { id: string; kind: string; rank: number; settled: boolean } | null = null;
  for (const e of m.edges) {
    if (e.from !== id && e.to !== id) continue;
    const rank = RELATION_RANK[e.kind];
    if (rank === undefined) continue;
    const other = e.from === id ? e.to : e.from;
    if (!other || other === id || !m.nodes.has(other)) continue;
    const candidate = { id: other, kind: e.kind, rank, settled: settled.has(other) };
    if (!best || rank < best.rank || (rank === best.rank && candidate.settled && !best.settled)) best = candidate;
  }
  return best && { id: best.id, kind: best.kind };
}

export interface StudySpawn {
  id: string;
  /** The node it grows out of, or null when it fades in place. */
  origin: string | null;
  /** The relation that supplied the origin, for the link that grows with it. */
  kind: string | null;
}

export interface StudyGrowth {
  spawns: StudySpawn[];
  /** Links that grow in with the new cards, by `edgeKey`. */
  edgeKeys: string[];
}

/**
 * What to grow when the model changes. Nothing on the first load (a canvas that is filling should not animate its
 * whole space), nothing when the whole document was replaced (another space), and afterwards only study cards —
 * plus the startup question, which can exist in a space that is not a study space yet.
 */
export function planStudyGrowth(prev: Model | null, next: Model): StudyGrowth {
  const none: StudyGrowth = { spawns: [], edgeKeys: [] };
  if (!prev) return none;
  const prevIds = new Set(prev.nodes.keys());
  // another space: no node of the old one is here, so this is not growth
  if (prev.nodes.size > 0 && next.nodes.size > 0 && ![...next.nodes.keys()].some((id) => prevIds.has(id))) return none;
  const study = isStudyModel(next);
  // study vocabulary grows in a study space; the startup question grows wherever it is asked
  const added = [...next.nodes.values()].filter((n) => !prevIds.has(n.id) && ((study && isStudyNode(n)) || isStartupQuestionId(n.id)));
  const spawns: StudySpawn[] = added.map((n) => {
    const o = studyOrigin(next, n.id, prevIds);
    return { id: n.id, origin: o?.id ?? null, kind: o?.kind ?? null };
  });
  if (!spawns.length) return none;
  const spawned = new Set(spawns.map((s) => s.id));
  const prevEdges = new Set(prev.edges.map(edgeKey));
  const edgeKeys = next.edges.filter((e) => !prevEdges.has(edgeKey(e)) && (spawned.has(e.from) || spawned.has(e.to))).map(edgeKey);
  return { spawns, edgeKeys };
}

export interface PlannedMove {
  id: string;
  from: Pos;
  to: Pos;
}

/** Nodes that survived a rebuild but have a new placed centre, leaving out the ones the user is dragging. */
export function planMoves(before: ReadonlyMap<string, Pos>, after: ReadonlyMap<string, Pos>, skip: ReadonlySet<string> = new Set<string>()): PlannedMove[] {
  const out: PlannedMove[] = [];
  for (const [id, to] of after) {
    const from = before.get(id);
    if (!from || skip.has(id)) continue;
    if (Math.hypot(to.x - from.x, to.y - from.y) < 0.5) continue;
    out.push({ id, from, to });
  }
  return out;
}

/** 0 before `start`, 1 when done (and at once for a zero duration: reduced motion). Eased out, so it settles. */
export function easedProgress(now: number, start: number, duration: number): number {
  if (duration <= 0) return 1;
  const t = Math.min(1, Math.max(0, (now - start) / duration));
  return 1 - Math.pow(1 - t, 3);
}

export interface GrowthGeometry extends Pos {
  scale: number;
  alpha: number;
}

/** A new card on its way out of `from`: slides to `to`, grows and fades in. */
export function growthGeometry(from: Pos | null, to: Pos, progress: number): GrowthGeometry {
  const e = Math.min(1, Math.max(0, progress));
  const sx = from ? from.x : to.x;
  const sy = from ? from.y : to.y;
  return {
    x: sx + (to.x - sx) * e,
    y: sy + (to.y - sy) * e,
    scale: 0.62 + 0.38 * e,
    alpha: 0.1 + 0.9 * e,
  };
}

/** The first `fraction` of a polyline by length (a link being drawn out of its origin). */
export function partialPath(pts: readonly Pos[], fraction: number): Pos[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) return [pts[0]];
  const f = Math.min(1, Math.max(0, fraction));
  if (f >= 1) return [...pts];
  if (f <= 0) return [pts[0]];
  const lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
  let left = lens.reduce((s, l) => s + l, 0) * f;
  const out: Pos[] = [pts[0]];
  for (let i = 0; i < lens.length; i++) {
    if (lens[i] <= 0) continue;
    if (left >= lens[i]) {
      out.push(pts[i + 1]);
      left -= lens[i];
      continue;
    }
    const t = left / lens[i];
    out.push({ x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t });
    break;
  }
  return out;
}

export type AttentionEdge = "left" | "right" | "top" | "bottom";

export interface AttentionTarget {
  id: string;
  /** Centre of the card on screen, in CSS pixels inside the canvas. */
  x: number;
  y: number;
}

export interface AttentionMarker {
  /** The card (or, in a group, the cards) this marker stands for; the first is the nearest one. */
  ids: string[];
  x: number;
  y: number;
  /** Where the card lies from the marker: the arrow points there. */
  angle: number;
  edge: AttentionEdge;
}

export interface AttentionView {
  w: number;
  h: number;
  /** Pixels at the bottom under the card sheet; markers stay above it. */
  bottomInset?: number;
}

/**
 * Arrow markers on the viewport edges for cards that are off screen. Each marker is placed where the ray from the
 * viewport centre to its card leaves the safe rectangle; markers on the same edge keep `gap` pixels apart and, if
 * they would still crowd, neighbouring cards share one marker (its first id is the nearest card).
 */
export function layoutAttentionMarkers(targets: readonly AttentionTarget[], view: AttentionView, opts: { margin?: number; gap?: number; radius?: number } = {}): AttentionMarker[] {
  const margin = opts.margin ?? 18;
  const gap = opts.gap ?? 44;
  const radius = opts.radius ?? 15;
  const x0 = margin;
  const y0 = margin;
  const x1 = view.w - margin;
  const y1 = view.h - (view.bottomInset ?? 0) - margin;
  if (!targets.length || x1 - x0 < 2 * radius || y1 - y0 < 2 * radius) return [];
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const halfW = (x1 - x0) / 2;
  const halfH = (y1 - y0) / 2;

  interface EdgeMarker {
    points: { id: string; x: number; y: number }[];
    edge: AttentionEdge;
    along: number;
    tx: number;
    ty: number;
  }
  const lanes = new Map<AttentionEdge, EdgeMarker[]>();
  for (const edge of ["left", "right", "top", "bottom"] as const) lanes.set(edge, []);
  for (const t of targets) {
    const dx = t.x - cx;
    const dy = t.y - cy;
    const edge: AttentionEdge = Math.abs(dx) * halfH >= Math.abs(dy) * halfW ? (dx >= 0 ? "right" : "left") : dy >= 0 ? "bottom" : "top";
    let x = cx;
    let y = cy;
    if (edge === "left" || edge === "right") {
      x = edge === "right" ? x1 : x0;
      y = dx ? cy + (dy * (x - cx)) / dx : cy;
    } else {
      y = edge === "bottom" ? y1 : y0;
      x = dy ? cx + (dx * (y - cy)) / dy : cx;
    }
    x = Math.min(x1, Math.max(x0, x));
    y = Math.min(y1, Math.max(y0, y));
    lanes.get(edge)!.push({ points: [{ id: t.id, x: t.x, y: t.y }], edge, along: edge === "left" || edge === "right" ? y : x, tx: t.x, ty: t.y });
  }

  const out: AttentionMarker[] = [];
  const range = (edge: AttentionEdge): [number, number] => {
    const span = edge === "left" || edge === "right" ? y1 - y0 : x1 - x0;
    // keep markers clear of the corners, where two edges meet
    const reserve = Math.min(36, span / 3);
    return edge === "left" || edge === "right" ? [y0 + reserve, y1 - reserve] : [x0 + reserve, x1 - reserve];
  };
  for (const [edge, list] of lanes) {
    if (!list.length) continue;
    const [lo, hi] = range(edge);
    const span = Math.max(0, hi - lo);
    list.sort((a, b) => a.along - b.along);
    // too many for one lane: neighbours share a marker rather than pile up
    while (list.length > 1 && (list.length - 1) * gap > span) {
      let merge = 0;
      let best = Infinity;
      for (let i = 0; i + 1 < list.length; i++) {
        const d = list[i + 1].along - list[i].along;
        if (d < best) {
          best = d;
          merge = i;
        }
      }
      const a = list[merge];
      const b = list[merge + 1];
      const n = a.points.length + b.points.length;
      list.splice(merge, 2, {
        points: [...a.points, ...b.points],
        edge,
        along: (a.along * a.points.length + b.along * b.points.length) / n,
        tx: (a.tx * a.points.length + b.tx * b.points.length) / n,
        ty: (a.ty * a.points.length + b.ty * b.points.length) / n,
      });
    }
    const pos = list.map((m) => Math.min(hi, Math.max(lo, m.along)));
    for (let i = 1; i < pos.length; i++) pos[i] = Math.max(pos[i], pos[i - 1] + gap);
    if (pos.length && pos[pos.length - 1] > hi) {
      const shift = pos[pos.length - 1] - hi;
      for (let i = 0; i < pos.length; i++) pos[i] -= shift;
      if (pos[0] < lo) {
        // spread the markers evenly over the lane when the group has no room to keep its order
        const step = pos.length > 1 ? (hi - lo) / (pos.length - 1) : 0;
        for (let i = 0; i < pos.length; i++) pos[i] = lo + i * step;
      }
    }
    list.forEach((m, i) => {
      const x = edge === "left" ? x0 : edge === "right" ? x1 : pos[i];
      const y = edge === "top" ? y0 : edge === "bottom" ? y1 : pos[i];
      const points = [...m.points].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
      out.push({ ids: points.map((p) => p.id), x, y, angle: Math.atan2(m.ty - y, m.tx - x), edge });
    });
  }
  return out;
}
