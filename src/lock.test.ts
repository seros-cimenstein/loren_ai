import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LockBusy, RETRY_MS, WAIT_MS, lockPathFor, withFileLock, withSpaceLock } from "./lock";

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "loren-lock-"));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("lockPathFor", () => {
  test("names one lock for a space, its layout and its plan", () => {
    expect(lockPathFor("/a/b/x.space")).toBe("/a/b/x.space.lock");
    expect(lockPathFor("/a/b/x.space.layout")).toBe("/a/b/x.space.lock");
    expect(lockPathFor("/a/b/x.plan")).toBe("/a/b/x.space.lock");
    expect(lockPathFor("x.space")).toBe("x.space.lock");
  });
});

describe("withSpaceLock", () => {
  test("runs the callback, returns its value and leaves no lock behind", async () => {
    const dir = tempDir();
    const file = join(dir, "x.space");
    await expect(withSpaceLock(file, () => 7)).resolves.toBe(7);
    expect(existsSync(lockPathFor(file))).toBe(false);
  });

  test("takes a lock whose process is gone", async () => {
    const dir = tempDir();
    const file = join(dir, "x.space");
    const proc = Bun.spawn(["true"]);
    await proc.exited;
    writeFileSync(lockPathFor(file), JSON.stringify({ pid: proc.pid, at: Date.now() }));
    const t0 = Date.now();
    await expect(withSpaceLock(file, () => "mine")).resolves.toBe("mine");
    expect(Date.now() - t0).toBeLessThan(WAIT_MS / 2);
    expect(existsSync(lockPathFor(file))).toBe(false);
  });

  test("takes a lock older than 5 s even when its pid is alive", async () => {
    const dir = tempDir();
    const file = join(dir, "x.space");
    const old = new Date(Date.now() - 60_000);
    writeFileSync(lockPathFor(file), JSON.stringify({ pid: process.pid, at: old.getTime() }));
    utimesSync(lockPathFor(file), old, old);
    const t0 = Date.now();
    await expect(withSpaceLock(file, () => "mine")).resolves.toBe("mine");
    expect(Date.now() - t0).toBeLessThan(WAIT_MS / 2);
  });

  test("a holder whose lock was taken over ends with LockBusy and does not delete the new holder's lock", async () => {
    const dir = tempDir();
    const file = join(dir, "x.space");
    const theirs = JSON.stringify({ pid: process.pid, at: Date.now() + 1 });
    await expect(withSpaceLock(file, () => writeFileSync(lockPathFor(file), theirs))).rejects.toBeInstanceOf(LockBusy);
    expect(readFileSync(lockPathFor(file), "utf8")).toBe(theirs);
  });

  test("a second holder waits, then throws LockBusy", async () => {
    const dir = tempDir();
    const file = join(dir, "x.space");
    const gate = Promise.withResolvers<void>();
    // withSpaceLock takes the lock synchronously, before the callback's promise is awaited.
    const holding = withSpaceLock(file, () => gate.promise);
    expect(existsSync(lockPathFor(file))).toBe(true);
    // A real 2 s wait: the lock retries against the file system on the platform clock, so fake timers would skip
    // the very behaviour under test.
    const t0 = Date.now();
    await expect(withSpaceLock(file, () => 1)).rejects.toBeInstanceOf(LockBusy);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(WAIT_MS - RETRY_MS * 2);
    gate.resolve();
    await holding;
    expect(existsSync(lockPathFor(file))).toBe(false);
  }, 10_000);
});

describe("withFileLock", () => {
  test("a long async holder keeps its lock fresh past the stale threshold", async () => {
    // Short injected timings: the holder refreshes faster than the threshold, so a waiter must not treat it as
    // dead. Without the refresh the file's mtime would be older than staleMs and the waiter would take it over.
    const dir = tempDir();
    const lock = join(dir, "server.lock");
    const timing = { staleMs: 150, refreshMs: 20, retryMs: 5 };
    const holding = withFileLock(
      lock,
      async () => {
        await Bun.sleep(600);
        return "holder";
      },
      timing,
    );
    await Bun.sleep(300);
    const t0 = Date.now();
    await expect(withFileLock(lock, () => "taker", { ...timing, waitMs: 120 })).rejects.toBeInstanceOf(LockBusy);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(110);
    await expect(holding).resolves.toBe("holder");
    expect(existsSync(lock)).toBe(false);
  }, 10_000);

  test("the refreshed lock is released, and the next holder gets it", async () => {
    const dir = tempDir();
    const lock = join(dir, "server.lock");
    const timing = { staleMs: 150, refreshMs: 20, retryMs: 5 };
    await withFileLock(
      lock,
      async () => {
        await Bun.sleep(200);
      },
      timing,
    );
    expect(existsSync(lock)).toBe(false);
    await expect(withFileLock(lock, () => 7, timing)).resolves.toBe(7);
    expect(existsSync(lock)).toBe(false);
  }, 10_000);

  test("a holder that lost the lock reports LockBusy instead of success", async () => {
    const dir = tempDir();
    const lock = join(dir, "server.lock");
    const theirs = JSON.stringify({ pid: process.pid, at: Date.now() + 1 });
    const result = withFileLock(
      lock,
      async () => {
        writeFileSync(lock, theirs); // another writer cleared a stale lock and took over
        await Bun.sleep(60);
        return "mine";
      },
      { refreshMs: 10 },
    );
    await expect(result).rejects.toBeInstanceOf(LockBusy);
    expect(readFileSync(lock, "utf8")).toBe(theirs);
  });
});
