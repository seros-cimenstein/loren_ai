// The shared space lock (docs/PROJECT.md "Riskler"): `loren` (CLI and `loren study`), `loren serve` and the
// DevDeck+ daemon hold `NAME.space.lock` for the whole read-modify-write of `NAME.space`, `NAME.space.layout`
// or `NAME.plan`. The lock is a file made with O_CREAT|O_EXCL holding `{pid, at}`; one older than STALE_MS or
// whose pid is gone is stale and removed. Busy: retried every RETRY_MS for at most WAIT_MS, then LockBusy.
// A lock is only ever removed when it still holds the content its remover saw (renamed aside, compared, put back
// otherwise), so a waiter clearing a stale lock and a holder releasing late never delete someone else's fresh lock.
// While the holder's work runs it rewrites `at` (and with it the file's mtime) every REFRESH_MS, so the 5 s
// staleness only ever falls on a process that died or froze; the rewrite happens only when the file still holds
// the content the holder wrote (otherwise the holder lost the lock and ends with LockBusy).
import { closeSync, linkSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";

export const STALE_MS = 5000;
export const RETRY_MS = 50;
export const WAIT_MS = 2000;
export const REFRESH_MS = 1000;

/** Timing knobs of one wait; tests shorten them (the defaults are the spec's values). */
export interface LockOptions {
  staleMs?: number;
  retryMs?: number;
  waitMs?: number;
  /** How often the holder rewrites `at`; 0 turns the refresh off. */
  refreshMs?: number;
  /** What the lock protects, for the busy message ("space" by default). */
  label?: string;
  /** The path the busy message names; the lock file by default (the space file for `withSpaceLock`). */
  busyFile?: string;
}

export class LockBusy extends Error {
  constructor(file: string, label = "space") {
    super(`${file}: ${label} is busy`);
  }
}

/** The lock file of a space, its layout or its study plan: `x.space`, `x.space.layout`, `x.plan` → `x.space.lock`. */
export function lockPathFor(file: string): string {
  const stem = file.replace(/\.space\.layout$/, "").replace(/\.(space|plan)$/, "");
  return `${stem}.space.lock`;
}

function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Removes `lock` when it still holds `content`; true when the lock is gone (removed, or already absent). */
function removeIf(lock: string, content: string): boolean {
  const aside = `${lock}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  try {
    renameSync(lock, aside);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT";
  }
  let now = "";
  try {
    now = readFileSync(aside, "utf8");
  } catch {
    /* read as different */
  }
  const ours = now === content;
  if (!ours) {
    try {
      linkSync(aside, lock); // someone else's lock: put it back (EEXIST: a newer one is already there)
    } catch {
      /* see above */
    }
  }
  unlinkSync(aside);
  return ours;
}

/** Removes the lock when it is stale; true when it did (or the lock is already gone). */
function clearStale(lock: string, staleMs: number): boolean {
  let content: string;
  let age: number;
  try {
    // Content first, mtime second: a holder refreshing in between leaves a fresh mtime with older content, which
    // this check then reads as fresh (a stale removal whose content changed is put back by removeIf anyway).
    content = readFileSync(lock, "utf8");
    age = Date.now() - statSync(lock).mtimeMs;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT";
  }
  let pid = 0;
  try {
    pid = Number(JSON.parse(content).pid);
  } catch {
    /* half-written or foreign: judged by age alone */
  }
  if (age <= staleMs && (!pid || alive(pid))) return false;
  return removeIf(lock, content);
}

/** Takes the lock once; its content when taken, else null. */
function tryLock(lock: string): string | null {
  const content = JSON.stringify({ pid: process.pid, at: Date.now() });
  try {
    const fd = openSync(lock, "wx", 0o644);
    try {
      writeSync(fd, content);
    } finally {
      closeSync(fd);
    }
    return content;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return null;
  }
}

/**
 * Runs `fn` while holding `lock` (any lock file, e.g. `server.lock`); throws LockBusy after `waitMs` of waiting
 * or when the lock was taken over while `fn` ran. The holder refreshes `at` every `refreshMs`; a synchronous
 * callback blocks the event loop, so its timer cannot fire and a callback that runs longer than `staleMs` may be
 * taken for dead by another writer (its late release never deletes that writer's lock).
 */
export async function withFileLock<T>(lock: string, fn: () => T | Promise<T>, opts: LockOptions = {}): Promise<T> {
  const staleMs = opts.staleMs ?? STALE_MS;
  const retryMs = opts.retryMs ?? RETRY_MS;
  const waitMs = opts.waitMs ?? WAIT_MS;
  const refreshMs = opts.refreshMs ?? REFRESH_MS;
  const until = Date.now() + waitMs;
  const subject = opts.busyFile ?? lock;
  let held: string | null;
  while (!(held = tryLock(lock))) {
    if (clearStale(lock, staleMs)) continue;
    if (Date.now() >= until) throw new LockBusy(subject, opts.label);
    await Bun.sleep(retryMs);
  }
  if (held === null) throw new LockBusy(subject, opts.label); // the loop only exits with the lock
  let content = held;
  let lost = false;
  let timer: Timer | null = null;
  const stopRefresh = (): void => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };
  const refresh = (): void => {
    if (lost) return;
    let now: string;
    try {
      now = readFileSync(lock, "utf8");
    } catch {
      lost = true;
      stopRefresh();
      return;
    }
    if (now !== content) {
      lost = true;
      stopRefresh();
      return;
    }
    const next = JSON.stringify({ pid: process.pid, at: Date.now() });
    try {
      writeFileSync(lock, next);
      content = next;
    } catch {
      /* the lock file went away or is unwritable; the next tick or the release sees it */
    }
  };
  if (refreshMs > 0) {
    timer = setInterval(refresh, refreshMs);
    timer.unref();
  }
  try {
    const result = await fn();
    stopRefresh();
    // The tick may not have run since the lock was taken over; the release decides on fresh content.
    if (!lost) {
      try {
        if (readFileSync(lock, "utf8") !== content) lost = true;
      } catch {
        lost = true;
      }
    }
    if (!lost) removeIf(lock, content);
    if (lost) throw new LockBusy(subject, opts.label);
    return result;
  } catch (e) {
    stopRefresh();
    if (!lost) removeIf(lock, content);
    throw e;
  }
}

/** Runs `fn` while holding the space lock of `file`; throws LockBusy after WAIT_MS of waiting. */
export async function withSpaceLock<T>(file: string, fn: () => T | Promise<T>, opts: LockOptions = {}): Promise<T> {
  return withFileLock(lockPathFor(file), fn, { ...opts, busyFile: file });
}
