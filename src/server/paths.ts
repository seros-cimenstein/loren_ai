// Path rules of `loren serve` (docs/PROJECT.md "Riskler"): every file it reads or writes is under $HOME after
// resolving `~`, `..` and symbolic links. `.plan` paths are never served, and writes only touch a space, its
// layout or a `<stem>.assets/` folder beside it. The DevDeck+ daemon (`devdeck.py user_path`) resolves the same
// way, so the canvas sees identical paths on both.
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

/** A failed server request; `code` travels to the browser as the protocol's error code. */
export class ServerError extends Error {
  constructor(
    message: string,
    readonly code = "",
  ) {
    super(message);
  }
}

/** Expands `~`, resolves a relative path against `home` and normalizes `..` (without touching the file system). */
export function expandHome(raw: string, home: string): string {
  const s = raw.trim();
  if (s === "~") return home;
  if (s.startsWith("~/")) return home + s.slice(1);
  return isAbsolute(s) ? resolve(s) : resolve(join(home, s));
}

/**
 * The real path of `raw`, which must lie inside the real `home`. A path that does not exist yet is resolved
 * through its nearest existing ancestor, so creating a new space cannot escape $HOME through a symlinked folder.
 */
export function resolveUnderHome(raw: string, home: string): string {
  if (typeof raw !== "string" || !raw.trim()) throw new ServerError("no path", "bad");
  if (raw.includes("\0")) throw new ServerError("bad path", "bad");
  const homeReal = safeRealpath(home) ?? resolve(home);
  const target = expandHome(raw, homeReal);
  const rest: string[] = [];
  let probe = target;
  while (!existsSync(probe)) {
    const up = dirname(probe);
    if (up === probe) break;
    rest.unshift(basename(probe));
    probe = up;
  }
  const real = safeRealpath(probe) ?? probe;
  const out = rest.length ? join(real, ...rest) : real;
  if (out !== homeReal && !out.startsWith(homeReal + sep)) throw new ServerError("outside your home directory", "forbidden");
  return out;
}

function safeRealpath(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

/** The study plan is secret (docs/PROJECT.md "Veri"): it is never read, written, listed or watched. */
export function isPlanPath(path: string): boolean {
  return /\.plan$/i.test(path) || /\.plan\./i.test(basename(path));
}

/** Refuses `.plan` anywhere it could be named, and anything that is not a `.space` file. */
export function assertSpacePath(path: string): void {
  if (isPlanPath(path)) throw new ServerError("the study plan is private", "forbidden");
  if (!/\.space$/i.test(path)) throw new ServerError("not a .space file", "bad");
}

/** Refuses writes outside a space, its layout or its asset folder (the daemon's `space_write` targets). */
export function assertWritable(path: string, kind: "space" | "layout" | "asset", spaceFile?: string): void {
  if (isPlanPath(path)) throw new ServerError("the study plan is private", "forbidden");
  if (kind === "space") {
    if (!/\.space$/i.test(path)) throw new ServerError("not a .space file", "bad");
    return;
  }
  if (kind === "layout") {
    if (!/\.space\.layout$/i.test(path)) throw new ServerError("not a .space.layout file", "bad");
    return;
  }
  if (!spaceFile) throw new ServerError("bad asset path", "bad");
  const folder = assetsDirFor(spaceFile);
  if (dirname(path) !== folder) throw new ServerError("outside the space's assets", "forbidden");
}

/** `<stem>.assets/` next to a space file: where its pictures live. */
export function assetsDirFor(spaceFile: string): string {
  const stem = basename(spaceFile).replace(/\.space$/i, "");
  return join(dirname(spaceFile), `${stem}.assets`);
}
