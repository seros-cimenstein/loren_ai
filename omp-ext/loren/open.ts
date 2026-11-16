/**
 * The two screens a `/space` opens: this PC's browser (the `loren serve` canvas) and, when DevDeck+ is installed,
 * the phone through its daemon's control socket (docs/PROJECT.md "Akışlar 4"). Neither is required: a browser
 * that will not open is reported, and a missing DevDeck+ daemon is simply quiet.
 */
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ServerInfo } from "../../src/protocol";

const CTL_TIMEOUT_MS = 5000;

/** The URL that opens `file` in the running server's canvas, carrying the access token as the page load does. */
export function browserUrl(info: ServerInfo, file: string): string {
  return `http://127.0.0.1:${info.port}/?space=${encodeURIComponent(file)}&t=${encodeURIComponent(info.token)}`;
}

/** Starts the platform's URL opener detached; false when it could not be started at all. */
export function openBrowser(url: string): boolean {
  const cmd = process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  try {
    const proc = Bun.spawn({ cmd, detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    proc.unref();
    return true;
  } catch {
    return false;
  }
}

/** The DevDeck+ daemon's control socket: `$DEVDECK_CTL`, else `$XDG_STATE_HOME/devdeck-plus/ctl.sock`. */
function ctlPath(): string {
  return process.env.DEVDECK_CTL || join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "devdeck-plus", "ctl.sock");
}

/** One request to the DevDeck+ daemon's control socket (one JSON line each way, the protocol `ddctl` uses). */
function ctl(req: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { promise, resolve, reject } = Promise.withResolvers<Record<string, unknown>>();
  const sock = createConnection(ctlPath());
  let buf = "";
  const timer = setTimeout(() => {
    sock.destroy();
    reject(new Error("the DevDeck+ daemon did not answer"));
  }, CTL_TIMEOUT_MS);
  timer.unref();
  sock.on("connect", () => sock.write(JSON.stringify(req) + "\n"));
  sock.on("data", (d) => {
    buf += d.toString();
    const nl = buf.indexOf("\n");
    if (nl < 0) return;
    clearTimeout(timer);
    sock.end();
    try {
      const reply = JSON.parse(buf.slice(0, nl)) as Record<string, unknown> & { ok?: boolean; error?: unknown };
      if (reply.ok) resolve(reply);
      else reject(new Error(String(reply.error || "failed")));
    } catch {
      reject(new Error("bad reply from the DevDeck+ daemon"));
    }
  });
  sock.on("error", (err: NodeJS.ErrnoException) => {
    clearTimeout(timer);
    reject(new Error(err.code === "ENOENT" || err.code === "ECONNREFUSED" ? "the DevDeck+ daemon is not running" : err.message));
  });
  return promise;
}

/**
 * Asks the DevDeck+ daemon to open the space on every connected phone (`target`: this tmux pane, when the session
 * runs in one, so the daemon records that terminal as the space's omp). A missing or failed daemon is not an error.
 */
export async function openOnPhone(file: string): Promise<{ sent: boolean; phones: number }> {
  if (!existsSync(ctlPath())) return { sent: false, phones: 0 };
  const target = process.env.TMUX_PANE;
  try {
    const reply = await ctl({ cmd: "space_open", path: file, ...(target ? { target } : {}) });
    return { sent: true, phones: Number(reply.phones) || 0 };
  } catch {
    return { sent: false, phones: 0 };
  }
}
