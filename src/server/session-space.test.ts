// The per-session space file (docs/PROJECT.md "Akışlar 4"): the full session id names it, an older 8-character
// file is reused when the full one is absent (never renamed), and otherwise a new file is made. The same rule
// lives in the DevDeck+ daemon (`devdeck.py space_for`); that half is checked through the Python helper.
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSessionSpace, sessionSpaceFile } from "../../omp-ext/loren/session-space";

const ID = "0f3c9a4e-1b2d-4c5e-8f90-abcdef123456";
const SHORT = ID.slice(0, 8);

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "loren-session-space-"));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("sessionSpaceFile", () => {
  test("a new session is named by its full id", () => {
    const dir = tempDir();
    expect(sessionSpaceFile(dir, ID)).toBe(join(dir, `${ID}.space`));
  });

  test("an older short-named file is used when the full one is absent", () => {
    const dir = tempDir();
    writeFileSync(join(dir, `${SHORT}.space`), 'space "old"\n');
    expect(sessionSpaceFile(dir, ID)).toBe(join(dir, `${SHORT}.space`));
  });

  test("the full-named file wins when both exist", () => {
    const dir = tempDir();
    writeFileSync(join(dir, `${SHORT}.space`), 'space "old"\n');
    writeFileSync(join(dir, `${ID}.space`), 'space "new"\n');
    expect(sessionSpaceFile(dir, ID)).toBe(join(dir, `${ID}.space`));
  });
});

describe("ensureSessionSpace", () => {
  test("makes the full-id file with the project, root and software pack", async () => {
    const dir = tempDir();
    const made = await ensureSessionSpace("/home/someone/proj", ID, dir);
    expect(made.created).toBe(true);
    expect(made.project).toBe("proj");
    expect(made.file).toBe(join(dir, "proj", `${ID}.space`));
    const text = readFileSync(made.file, "utf8");
    expect(text).toContain('space "proj"');
    expect(text).toContain("use software");
    expect(text).toContain("root ");
    const again = await ensureSessionSpace("/home/someone/proj", ID, dir);
    expect(again).toEqual({ file: made.file, project: "proj", created: false });
  });

  test("an older short-named file is kept as it is, not renamed", async () => {
    const dir = tempDir();
    const folder = join(dir, "proj");
    mkdirSync(folder, { recursive: true });
    const legacy = join(folder, `${SHORT}.space`);
    writeFileSync(legacy, 'space "grown by omp"\n');
    const made = await ensureSessionSpace("/home/someone/proj", ID, dir);
    expect(made.file).toBe(legacy);
    expect(made.created).toBe(false);
    expect(readFileSync(legacy, "utf8")).toBe('space "grown by omp"\n');
    expect(existsSync(join(folder, `${ID}.space`))).toBe(false);
  });

  test("two sessions of one project get two files", async () => {
    const dir = tempDir();
    const other = "ffffffff-0000-1111-2222-333333333333";
    const a = await ensureSessionSpace("/home/someone/proj", ID, dir);
    const b = await ensureSessionSpace("/home/someone/proj", other, dir);
    expect(a.file).not.toBe(b.file);
    expect(b.file).toBe(join(dir, "proj", `${other}.space`));
  });
});

// The daemon's half of the rule: `devdeck.py` is optional (a separate checkout), so the check skips without it.
const DEVDECK = join(import.meta.dir, "..", "..", "..", "devdeck-plus", "devdeck.py");
const PYTHON = Bun.which("python3");
const devdeckTest = test.skipIf(!existsSync(DEVDECK) || PYTHON === null);

function pythonPaths(folder: string, sid: string): { session_path: string; after: string; made: string; created: boolean } {
  const script = `
import importlib.util, json, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location("devdeck", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
folder = Path(sys.argv[2])
sid = sys.argv[3]
before = str(m.space_session_path(folder, sid))
path, created = m.space_session_create(folder, sid, 'space "proj"\\nroot "~"\\nuse software\\n')
after = str(m.space_session_path(folder, sid))
print(json.dumps({"session_path": before, "after": after, "made": str(path), "created": created}))
`;
  const proc = Bun.spawnSync([PYTHON ?? "python3", "-c", script, DEVDECK, folder, sid]);
  if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
  return JSON.parse(proc.stdout.toString());
}

describe("devdeck.py space_for naming", () => {
  devdeckTest("a new session is written under its full id", () => {
    const dir = tempDir();
    const r = pythonPaths(dir, ID);
    expect(r.session_path).toBe(join(dir, `${ID}.space`));
    expect(r.made).toBe(join(dir, `${ID}.space`));
    expect(r.created).toBe(true);
    expect(r.after).toBe(join(dir, `${ID}.space`));
  });

  devdeckTest("an older short-named file is reused, not duplicated", () => {
    const dir = tempDir();
    writeFileSync(join(dir, `${SHORT}.space`), 'space "old"\n');
    const r = pythonPaths(dir, ID);
    expect(r.session_path).toBe(join(dir, `${SHORT}.space`));
    expect(r.made).toBe(join(dir, `${SHORT}.space`));
    expect(r.created).toBe(false);
    expect(existsSync(join(dir, `${ID}.space`))).toBe(false);
  });
});
