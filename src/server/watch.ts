// Live changes (docs/PROJECT.md "Akışlar 2"): the open space's `.space` and `.space.layout` are stat-polled every
// 500 ms; a change pushes `space_changed` to the connections watching that space. Stat polling, not file watchers:
// the same on Linux and macOS, and it cannot miss an atomic rename.
import { statSync } from "node:fs";
import { spaceLayoutPath } from "./store";

export interface WatchPeer {
  send(message: unknown): void;
}

interface Entry {
  sig: string;
  subs: Map<WatchPeer, string>;
}

const WATCH_MS = 500;

export class SpaceWatcher {
  private readonly entries = new Map<string, Entry>();
  private timer: Timer | null = null;

  constructor(
    private readonly notify: (peer: WatchPeer, requested: string, resolved: string) => void,
    readonly intervalMs = WATCH_MS,
  ) {}

  /** Subscribes `peer` to one space (replacing its previous subscription). `requested` is echoed back. */
  watch(resolved: string, requested: string, peer: WatchPeer): void {
    // Keep the baseline: the canvas re-sends space_watch on every poll, not only after a reconnect, and a fresh
    // signature here would swallow a change made since the last tick.
    const entry = this.entries.get(resolved) ?? { sig: signature(resolved), subs: new Map() };
    this.unwatch(peer);
    entry.subs.set(peer, requested);
    this.entries.set(resolved, entry);
    this.start();
  }

  unwatch(peer: WatchPeer): void {
    for (const [path, entry] of this.entries) {
      entry.subs.delete(peer);
      if (!entry.subs.size) this.entries.delete(path);
    }
    if (!this.entries.size) this.stop();
  }

  stop(): void {
    clearInterval(this.timer ?? undefined);
    this.timer = null;
    this.entries.clear();
  }

  /** One poll: pushes every space whose stat signature moved. */
  tick(): void {
    for (const [path, entry] of this.entries) {
      const sig = signature(path);
      if (sig === entry.sig) continue;
      entry.sig = sig;
      for (const [peer, requested] of entry.subs) {
        try {
          this.notify(peer, requested, path);
        } catch {
          /* a closed socket is dropped by its own close handler */
        }
      }
    }
  }

  private start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.tick(), this.intervalMs);
    this.timer.unref?.();
  }
}

/** Changes when either file's mtime or size changes; `-` when it does not exist. */
function signature(spaceFile: string): string {
  const one = (file: string): string => {
    try {
      const st = statSync(file);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return "-";
    }
  };
  return `${one(spaceFile)}|${one(spaceLayoutPath(spaceFile))}`;
}
