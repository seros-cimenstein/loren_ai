// A space's conversation on disk (docs/PROJECT.md "Riskler" → "Sohbet geçmişi"): one
// `$XDG_STATE_HOME/loren/chats/<sha1(path)[:16]>.jsonl` file per space, one `ChatEvent` per line. Streamed
// `delta`s are not written (the finished `message` replaces them), the file is capped at the same count as the
// in-memory log, and a card that was still waiting when the server stopped is dropped on load: the omp that asked
// it is gone. Only the conversation lives here, never the space's content.
import { appendFileSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { ChatEvent } from "../protocol";

const KIND: Record<string, true> = {
  user: true,
  delta: true,
  message: true,
  tool: true,
  state: true,
  ui_request: true,
  ui_done: true,
  notice: true,
};

function isEvent(value: unknown): value is ChatEvent {
  if (typeof value !== "object" || value === null || !("kind" in value)) return false;
  return typeof value.kind === "string" && KIND[value.kind] === true;
}

export class ChatLog {
  readonly dir: string;

  constructor(
    stateDir: string,
    private readonly cap: number,
  ) {
    this.dir = join(stateDir, "chats");
  }

  /** The conversation file of a space; keyed by its absolute path, so a rename starts a new history. */
  file(path: string): string {
    return join(this.dir, createHash("sha1").update(path).digest("hex").slice(0, 16) + ".jsonl");
  }

  /** The saved conversation, oldest first: unreadable lines skipped, unanswered cards dropped, capped. */
  load(path: string): ChatEvent[] {
    let text: string;
    try {
      text = readFileSync(this.file(path), "utf8");
    } catch {
      return [];
    }
    const events: ChatEvent[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed: unknown = JSON.parse(line);
        if (isEvent(parsed)) events.push(parsed);
      } catch {
        /* one torn line at the end of a hard stop must not lose the rest */
      }
    }
    const answered = new Set<string>();
    for (const ev of events) if (ev.kind === "ui_done") answered.add(ev.id);
    const kept = events.filter((ev) => ev.kind !== "ui_request" || answered.has(ev.request.id));
    return kept.slice(-this.cap);
  }

  /** Adds one event; `delta`s stay in memory. */
  append(path: string, ev: ChatEvent): void {
    if (ev.kind === "delta") return;
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      appendFileSync(this.file(path), JSON.stringify(ev) + "\n", { mode: 0o600 });
    } catch {
      /* the conversation works in memory; the next restart simply loses the tail */
    }
  }

  /** Replaces the file with `events` (a trim or a fresh conversation); no events removes it. */
  write(path: string, events: ChatEvent[]): void {
    const file = this.file(path);
    if (!events.length) {
      try {
        unlinkSync(file);
      } catch {
        /* nothing saved yet */
      }
      return;
    }
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      writeFileSync(tmp, events.map((ev) => JSON.stringify(ev) + "\n").join(""), { mode: 0o600 });
      renameSync(tmp, file);
    } catch {
      try {
        unlinkSync(tmp);
      } catch {
        /* never written */
      }
    }
  }
}
