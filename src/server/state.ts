// `loren serve`'s own state (docs/PROJECT.md "Veri" → "sunucu durumu"): `$XDG_STATE_HOME/loren/server.json`
// holds {pid, port, token} of the running server (mode 0600), `agents.json` maps a space file to the omp
// session that works on it, and `server.lock` serializes concurrent starts (docs/PROJECT.md "Kurulum").
// Space content is never kept here.
import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { ServerInfo } from "../protocol";

export interface AgentRecord {
  sessionId: string;
  sessionFile: string;
}

/** The user's home folder, from the environment (tests inject their own). */
export function homeDir(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.HOME?.trim();
  return resolve(fromEnv || homedir());
}

/** `$XDG_STATE_HOME/loren` (default `~/.local/state/loren`), the same on Linux and macOS. */
export function stateDirFor(home: string, env: NodeJS.ProcessEnv = process.env): string {
  const xdg = env.XDG_STATE_HOME?.trim();
  const base = xdg ? (isAbsolute(xdg) ? xdg : join(home, xdg)) : join(home, ".local", "state");
  return join(base, "loren");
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

export class StateFiles {
  readonly dir: string;
  readonly serverJson: string;
  readonly agentsJson: string;
  /** The startup lock: one `loren serve` at a time per user (docs/PROJECT.md "Kurulum", `server.lock`). */
  readonly serverLock: string;

  constructor(
    readonly home: string,
    env: NodeJS.ProcessEnv = process.env,
    dir?: string,
  ) {
    this.dir = dir ?? stateDirFor(home, env);
    this.serverJson = join(this.dir, "server.json");
    this.agentsJson = join(this.dir, "agents.json");
    this.serverLock = join(this.dir, "server.lock");
  }

  readServerInfo(): ServerInfo | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.serverJson, "utf8"));
    } catch {
      return null;
    }
    if (typeof parsed !== "object" || parsed === null) return null;
    const { pid, port, token } = parsed as Record<string, unknown>;
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return null;
    if (typeof port !== "number" || !Number.isInteger(port) || port <= 0 || port > 65_535) return null;
    if (typeof token !== "string" || !token) return null;
    return { pid, port, token };
  }

  /** Writes `server.json` atomically with mode 0600. */
  writeServerInfo(info: ServerInfo): void {
    this.writePrivate(this.serverJson, JSON.stringify(info) + "\n");
  }

  /** Removes `server.json` only when it still describes `pid` (a newer server keeps its own). */
  removeServerInfo(pid: number): void {
    const cur = this.readServerInfo();
    if (cur && cur.pid !== pid) return;
    try {
      unlinkSync(this.serverJson);
    } catch {
      /* already gone */
    }
  }

  /**
   * The server this user already runs, when its pid is alive and `/health` answers with its token;
   * a dead pid's file is removed as stale.
   */
  async findLiveServer(): Promise<ServerInfo | null> {
    const info = this.readServerInfo();
    if (!info) return null;
    if (!alive(info.pid)) {
      this.removeServerInfo(info.pid);
      return null;
    }
    return (await this.probe(info)) ? info : null;
  }

  /** Whether the given server answers on 127.0.0.1 with its token. */
  async probe(info: ServerInfo): Promise<boolean> {
    try {
      const res = await fetch(`http://127.0.0.1:${info.port}/health?t=${encodeURIComponent(info.token)}`, {
        signal: AbortSignal.timeout(800),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { pid?: unknown };
      return body.pid === info.pid;
    } catch {
      return false;
    }
  }

  readAgents(): Record<string, AgentRecord> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.agentsJson, "utf8"));
    } catch {
      return {};
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, AgentRecord> = {};
    for (const [path, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "object" || value === null) continue;
      const { sessionId, sessionFile } = value as Record<string, unknown>;
      if (typeof sessionId === "string" && sessionId) out[path] = { sessionId, sessionFile: typeof sessionFile === "string" ? sessionFile : "" };
    }
    return out;
  }

  writeAgents(agents: Record<string, AgentRecord>): void {
    this.writePrivate(this.agentsJson, JSON.stringify(agents, null, 2) + "\n");
  }

  private writePrivate(file: string, text: string): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, text, { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
  }
}
