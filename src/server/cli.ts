// `loren serve [--port N] [--open FILE]` (docs/PROJECT.md "Kurulum"): one server per user. The startup lock
// (`server.lock`) makes concurrent starts one at a time: a second start finds the first one's server, prints its
// URL and exits; otherwise a port is bound (7357, else the next free port), server.json is written, and the URL
// with its token is printed, optionally opening the browser on a space.
import { resolve } from "node:path";
import { DEFAULT_PORT } from "../protocol";
import { startServerOnce, type ServeStart } from "./app";
import { expandHome, resolveUnderHome, assertSpacePath } from "./paths";
import { homeDir, StateFiles } from "./state";

const USAGE = `usage:
  loren serve [--port N] [--open [FILE]]   local canvas server (127.0.0.1 only)
    --port N   first port tried (default ${DEFAULT_PORT}); the next free one when it is taken
    --open     also open the browser; with FILE, open that .space`;

interface ServeArgs {
  port: number;
  open: boolean;
  openFile: string | null;
  help: boolean;
}

function parseArgs(args: string[]): ServeArgs {
  const out: ServeArgs = { port: DEFAULT_PORT, open: false, openFile: null, help: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--open") {
      out.open = true;
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("-")) {
        out.openFile = next;
        i++;
      }
    } else if (a.startsWith("--open=")) {
      out.open = true;
      out.openFile = a.slice("--open=".length) || null;
    } else if (a === "--port") {
      const next = args[++i];
      if (next === undefined) throw new Error("--port needs a number");
      out.port = portNumber(next);
    } else if (a.startsWith("--port=")) {
      out.port = portNumber(a.slice("--port=".length));
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return out;
}

function portNumber(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 65_535) throw new Error(`bad port: ${raw}`);
  return n;
}

/** The URL the browser opens: the token is carried once in the query, then becomes the HttpOnly cookie. */
function url(port: number, token: string, space?: string | null): string {
  const base = `http://127.0.0.1:${port}/`;
  return space ? `${base}?space=${encodeURIComponent(space)}&t=${encodeURIComponent(token)}` : `${base}?t=${encodeURIComponent(token)}`;
}

/** Opens `url` with the platform's opener (Linux xdg-open, macOS open); a missing opener only warns. */
function openBrowser(target: string): void {
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  try {
    const proc = Bun.spawn([command, target], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
    proc.unref();
  } catch (e) {
    console.warn(`loren serve: cannot open the browser (${command}): ${(e as Error).message}`);
  }
}

/** `loren serve`: runs until Ctrl+C / SIGTERM, then removes server.json. */
export async function serveCommand(args: string[]): Promise<void> {
  let opts: ServeArgs;
  try {
    opts = parseArgs(args);
  } catch (e) {
    console.error(`loren serve: ${(e as Error).message}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  const home = homeDir();
  let openPath: string | null = null;
  if (opts.openFile) {
    try {
      const raw = opts.openFile.startsWith("~") ? expandHome(opts.openFile, home) : resolve(process.cwd(), opts.openFile);
      openPath = resolveUnderHome(raw, home);
      assertSpacePath(openPath);
    } catch (e) {
      console.error(`loren serve: ${(e as Error).message}`);
      process.exitCode = 1;
      return;
    }
  }

  const state = new StateFiles(home);
  let start: ServeStart;
  try {
    start = await startServerOnce({ home, state, port: opts.port });
  } catch (e) {
    console.error(`loren serve: ${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  if (start.kind === "running") {
    console.log(`loren serve: already running at http://127.0.0.1:${start.info.port}/`);
    const target = url(start.info.port, start.info.token, openPath);
    console.log(`  ${target}`);
    if (opts.open) openBrowser(target);
    return;
  }
  const app = start.app;
  const target = url(app.port, app.token, openPath);
  console.log(`loren serve: ${target}`);
  console.log(`  canvas at http://127.0.0.1:${app.port}/ · stop with Ctrl+C`);
  if (opts.open) openBrowser(target);

  const { promise: stopped, resolve: stop } = Promise.withResolvers<void>();
  const onSignal = () => {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    stop();
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  await stopped;
  await app.stop();
  console.log("loren serve: stopped");
}
