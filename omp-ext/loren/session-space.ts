/**
 * The space of one omp session (docs/PROJECT.md "Akışlar 4"): `~/spaces/<project>/<session id>.space`, `<project>`
 * the sanitized basename of the session's folder (the `space_for` rule of DevDeck+ `devdeck.py`). The full session
 * id names the file, so two sessions never share one; a space made by an older copy at `<id[:8]>.space` is used
 * instead when the full name does not exist (it is never renamed). It is made on first `/space` with
 * `space "<project>"`, `root "<cwd with ~>"` and `use software`, inside the shared lock and with an atomic write,
 * so the CLI and `loren serve` never see a half-written file.
 */
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { withSpaceLock } from "../../src/lock";

/** This user's spaces folder; every session space lives under it (fixed by the spec, not DEVDECK_SPACE_DIR). */
export const spacesDir = join(homedir(), "spaces");

/** `cwd` with the home folder as `~`, the way `.space` files name their `root`. */
export function tildePath(p: string): string {
  const home = homedir();
  if (p === home) return "~";
  if (p.startsWith(home + "/")) return "~" + p.slice(home.length);
  return p;
}

/** The project folder of a session: its cwd's basename, cleaned like `devdeck.py space_for` (`home` fallback). */
function projectSlug(cwd: string): string {
  const name = basename(cwd.replace(/\/+$/, "")) || "home";
  return (
    name
      .replace(/[^\p{L}\p{N}_.-]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "home"
  );
}

/**
 * The file that holds a session's space: the full session id when that file exists or nothing exists yet,
 * otherwise the older 8-character file of the same session (kept as it is, not renamed).
 */
export function sessionSpaceFile(folder: string, sessionId: string): string {
  const full = join(folder, `${sessionId}.space`);
  if (existsSync(full)) return full;
  const legacy = join(folder, `${sessionId.slice(0, 8)}.space`);
  return existsSync(legacy) ? legacy : full;
}

/** tmp + rename in the same folder, so a reader sees either the old file or the whole new one. */
function atomicWrite(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, text);
    renameSync(tmp, file);
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* the rename may have consumed it */
    }
    throw e;
  }
}

/**
 * Makes the session's space when it does not exist yet; an existing file is the session's space and is kept
 * (it may already have been grown by omp). The answer says whether this call created it.
 */
export async function ensureSessionSpace(
  cwd: string,
  sessionId: string,
  spaces = spacesDir,
): Promise<{ file: string; project: string; created: boolean }> {
  const project = projectSlug(cwd);
  const folder = join(spaces, project);
  mkdirSync(folder, { recursive: true });
  let file = sessionSpaceFile(folder, sessionId);
  if (existsSync(file)) return { file, project, created: false };
  let created = false;
  await withSpaceLock(file, () => {
    // Another starter may have written one of the two names while this call waited; use it rather than make a
    // second file for the same session.
    file = sessionSpaceFile(folder, sessionId);
    if (existsSync(file)) return;
    const text = `space "${project.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"\nroot "${tildePath(cwd)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')}"\nuse software\n`;
    atomicWrite(file, text);
    created = true;
  });
  return { file, project, created };
}
