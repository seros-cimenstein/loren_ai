/**
 * Finding (or starting) the `loren serve` this omp talks to (docs/PROJECT.md "Kurulum", src/protocol.ts
 * `ServerInfo`). The server keeps `$XDG_STATE_HOME/loren/server.json` with its port, pid and token. When no live
 * one is recorded, `/space` starts `bun <LOREN>/bin/loren.ts serve` detached and waits up to 5 s for that file.
 * Starting is serialized by the same `server.lock` the CLI takes: the extension checks and launches under it, the
 * launched process takes it next and finds (or starts) the one server, so two `/space` calls never make two.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { LockBusy, withFileLock } from "../../src/lock";
import type { ServerInfo } from "../../src/protocol";

const START_TIMEOUT_MS = 5000;
const POLL_MS = 120;

/** `$XDG_STATE_HOME/loren` (default `~/.local/state/loren`), the server's state folder. */
export const stateDir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "loren");

/** The running server's address, or undefined when no server file has been written yet. */
export function readServerInfo(): ServerInfo | undefined {
  try {
    const raw = JSON.parse(readFileSync(join(stateDir, "server.json"), "utf8")) as Partial<ServerInfo>;
    if (typeof raw.pid !== "number" || typeof raw.port !== "number" || typeof raw.token !== "string") return undefined;
    return { pid: raw.pid, port: raw.port, token: raw.token };
  } catch {
    return undefined;
  }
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

/** This extension's repo root (LOREN). The extension folder is symlinked into ~/.omp/agent/extensions/loren. */
export function lorenRoot(): string {
  return resolve(realpathSync(import.meta.dir), "../..");
}

function startServer(root: string): void {
  const entry = join(root, "bin", "loren.ts");
  if (!existsSync(entry)) throw new Error(`loren is not installed at ${root} (no bin/loren.ts)`);
  const proc = Bun.spawn({
    cmd: [Bun.which("bun") ?? "bun", entry, "serve"],
    cwd: root,
    env: process.env,
    detached: true,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  proc.unref();
}

/** Whether the recorded server's pid lives and it answers `/health` with that pid (a reused pid does not). */
async function answers(info: ServerInfo): Promise<boolean> {
  if (!alive(info.pid)) return false;
  try {
    const res = await fetch(`http://127.0.0.1:${info.port}/health?t=${encodeURIComponent(info.token)}`, { signal: AbortSignal.timeout(800) });
    const body: unknown = res.ok ? await res.json() : null;
    return !!body && typeof body === "object" && "pid" in body && body.pid === info.pid;
  } catch {
    return false;
  }
}

/** The live server's address, starting one when none is recorded or the recorded one does not answer. */
export async function ensureServer(): Promise<ServerInfo> {
  const current = readServerInfo();
  if (current && (await answers(current))) return current;
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  try {
    await withFileLock(
      join(stateDir, "server.lock"),
      async () => {
        const fresh = readServerInfo();
        if (fresh && (await answers(fresh))) return; // another /space started it while we waited
        startServer(lorenRoot());
      },
      { label: "loren serve" },
    );
  } catch (e) {
    // The CLI (or another extension) is starting it; wait for server.json below instead of starting a second.
    if (!(e instanceof LockBusy)) throw e;
  }
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await Bun.sleep(POLL_MS);
    const info = readServerInfo();
    if (info && (await answers(info))) return info;
  }
  throw new Error("the loren server did not come up (try `loren serve` in a terminal)");
}
