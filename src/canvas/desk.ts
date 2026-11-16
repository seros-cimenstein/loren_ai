// Desk messages: what the user did to a desk card, said to the space's omp as a chat message (docs/PROJECT.md
// "Akışlar" 9 "omp nasıl öğrenir"). Pure logic, no DOM: the canvas records an event per change, DeskMailbox gathers
// events that arrive within two seconds into one message, and deskMessage renders the message omp reads.
import { type DeskKind, isDeskKind } from "../desk";
import type { Layout, Model } from "../spacedoc";
import { tildify } from "./paths";

/** One thing the user did to a desk card, in the few words omp reads. */
export type DeskEvent =
  | { t: "answer"; kind: "ask"; id: string; reply: string }
  | { t: "step"; kind: "todo"; id: string; index: number; done: boolean }
  | { t: "strike"; kind: DeskKind; id: string; struck: boolean }
  | { t: "add"; kind: DeskKind; id: string; label: string; by: string }
  | { t: "link"; kind: DeskKind; id: string; node: string; unlink?: boolean }
  | { t: "move"; kind: DeskKind; id: string; next?: string }
  | { t: "delete"; kind: DeskKind; id: string }
  | { t: "edit"; kind: DeskKind; id: string };

/** Where the message goes: the space file, its root and the home folder `~` shortens to. */
export interface DeskWhere {
  path: string;
  root?: string;
  home: string;
}

const quote = (s: string): string => JSON.stringify(s.replace(/\s+/g, " ").trim());

/** The first line of a desk message, built like the chat's own `[Space ...]` decoration. */
export function deskHeader(w: DeskWhere): string {
  return `[Space ${tildify(w.path, w.home)}${w.root ? ` · root ${w.root}` : ""}]`;
}

/** One event as the `Desk: ...` line omp reads. */
export function deskLine(ev: DeskEvent): string {
  switch (ev.t) {
    case "answer":
      return `Desk: answered ask ${ev.id} ${quote(ev.reply)}`;
    case "step":
      return `Desk: ${ev.done ? "ticked" : "unticked"} step ${ev.index} of todo ${ev.id}`;
    case "strike":
      return `Desk: ${ev.struck ? "struck" : "unstruck"} ${ev.kind} ${ev.id}`;
    case "add":
      return `Desk: added ${ev.kind} ${ev.id} ${quote(ev.label)} (by ${ev.by})`;
    case "link":
      return `Desk: ${ev.unlink ? "unlinked" : "linked"} ${ev.kind} ${ev.id} -> ${ev.node}`;
    case "move":
      return `Desk: moved ${ev.kind} ${ev.id}${ev.next ? ` next to ${ev.next}` : ""}`;
    case "delete":
      return `Desk: deleted ${ev.kind} ${ev.id}`;
    case "edit":
      return `Desk: edited ${ev.kind} ${ev.id}`;
  }
}

/** The whole message: the space line, then one line per event. */
export function deskMessage(w: DeskWhere, events: DeskEvent[]): string {
  return [deskHeader(w), ...events.map(deskLine)].join("\n");
}

/** What a timer returns here: Bun's Timeout or a browser's number. */
export type DeskTimer = ReturnType<typeof setTimeout> | number;

/** Timer functions the mailbox uses; tests pass fakes and flush by hand. */
export interface DeskTimers {
  set?: (fn: () => void, ms: number) => DeskTimer;
  clear?: (h: DeskTimer) => void;
}

/**
 * Gathers desk events into one message per burst (docs/PROJECT.md "Akışlar" 9, *ajan kararı*: within 2 s). The
 * header is taken from the first event, so a burst never crosses into another space's agent.
 */
export class DeskMailbox {
  private events: DeskEvent[] = [];
  private where: DeskWhere | null = null;
  private timer: DeskTimer | null = null;

  constructor(
    private readonly send: (text: string) => void,
    private readonly wait = 2000,
    private readonly timers: DeskTimers = {},
  ) {}

  /** How many events wait for the next message. */
  get pending(): number {
    return this.events.length;
  }

  add(ev: DeskEvent, where: DeskWhere): void {
    if (this.where && this.where.path !== where.path) this.flush();
    if (!this.where) this.where = where;
    this.events.push(ev);
    if (!this.timer) this.timer = (this.timers.set ?? setTimeout)(() => this.flush(), this.wait);
  }

  /** Sends what has gathered so far now (also called when the canvas closes). */
  flush(): void {
    if (this.timer) {
      (this.timers.clear ?? clearTimeout)(this.timer);
      this.timer = null;
    }
    if (!this.events.length || !this.where) return;
    const text = deskMessage(this.where, this.events);
    this.events = [];
    this.where = null;
    this.send(text);
  }
}

/** The desk kind of a node (its kind's `card:`), or null for anything else. */
export function deskKindOf(m: Model, id: string): DeskKind | null {
  const n = m.nodes.get(id);
  if (!n) return null;
  const card = m.kinds.get(n.kind)?.card;
  return card !== undefined && isDeskKind(card) ? card : null;
}

/** How far a moved card still counts as "next to" a node, in space units. */
export const NEXT_TO_PX = 260;

/**
 * The node a moved card sits next to: the nearest ordinary node within `NEXT_TO_PX`, or none (the message then
 * says only that it moved; guessing a neighbour would mislead omp). docs/PROJECT.md "Akışlar" 9.
 */
export function nearestNode(m: Model, layout: Layout, id: string, max = NEXT_TO_PX): string | undefined {
  const me = layout.nodes[id];
  if (!me) return undefined;
  let best: { id: string; d: number } | undefined;
  for (const n of m.nodes.values()) {
    if (n.id === id || deskKindOf(m, n.id)) continue;
    const p = layout.nodes[n.id];
    if (!p) continue;
    const d = Math.hypot(p.x - me.x, p.y - me.y);
    if (d <= max && (!best || d < best.d)) best = { id: n.id, d };
  }
  return best?.id;
}

/** A finding's `source` opened correctly: a web address in the browser, a file (with optional lines) in the viewer. */
export interface SourceRef {
  url?: string;
  path?: string;
  lines?: string;
}

export function parseSource(source: string): SourceRef | null {
  const s = source.trim();
  if (!s) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return { url: s };
  const m = /^(.*?):(\d+(?:-\d+)?)$/.exec(s);
  if (m && m[1]) return { path: m[1], lines: m[2] };
  return { path: s };
}
