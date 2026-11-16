import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, print, resolve } from "./spacedoc";
import { defaultSubspaceRef, resolveSpaceRef, subspaceText } from "./subspace";

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "loren-space-"));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const warningMsgs = (src: string) => resolve(parse(src).doc).diags.filter((d) => d.severity === "warning").map((d) => d.msg);

describe("the built-in space field", () => {
  test("resolves on any kind without an undeclared-field warning", () => {
    const src = `use software
kind Screen { shape: pill }
node api: Service "API" { space: "auth/api.space" }
node ui: Screen "UI" { space: "auth/ui.space" }
node note_one "Why?" { space: "auth/why.space" }
`;
    expect(warningMsgs(src)).toEqual([]);
  });

  test("warns when the value is not text", () => {
    const src = `use software
node api: Service "API" { space: 42 }
`;
    expect(warningMsgs(src)).toContain("Service 'api': space should be text");
  });

  test("other undeclared fields still warn", () => {
    const src = `use software
node api: Service "API" { owner: "me"; tenant: "x" }
`;
    expect(warningMsgs(src)).toContain("Service 'api': field 'tenant' is not declared on kind Service");
    expect(warningMsgs(src).some((m) => m.includes("'owner'"))).toBe(false);
  });
});

describe("defaultSubspaceRef", () => {
  test("puts the file next to the parent, in a folder named after it", () => {
    expect(defaultSubspaceRef("auth.space", "api")).toBe("auth/api.space");
    expect(defaultSubspaceRef("/home/x/spaces/auth.space", "api")).toBe("auth/api.space");
  });

  test("nests one level deeper each time", () => {
    expect(defaultSubspaceRef("auth/api.space", "handler")).toBe("api/handler.space");
    expect(resolveSpaceRef("/home/x/auth/api.space", defaultSubspaceRef("auth/api.space", "handler"), "/home/x")).toBe(
      "/home/x/auth/api/handler.space",
    );
  });
});

describe("resolveSpaceRef", () => {
  const parent = "/home/x/spaces/auth.space";
  test("relative to the space file", () => {
    expect(resolveSpaceRef(parent, "auth/api.space", "/home/x")).toBe("/home/x/spaces/auth/api.space");
    expect(resolveSpaceRef(parent, "../other/y.space", "/home/x")).toBe("/home/x/other/y.space");
    expect(resolveSpaceRef(parent, "./z.space", "/home/x")).toBe("/home/x/spaces/z.space");
  });

  test("~ and absolute paths", () => {
    expect(resolveSpaceRef(parent, "~/spaces/atlas/room.space", "/home/x")).toBe("/home/x/spaces/atlas/room.space");
    expect(resolveSpaceRef(parent, "/tmp/atlas.space", "/home/x")).toBe("/tmp/atlas.space");
  });
});

describe("subspaceText", () => {
  test("is titled with the node's label and inherits the parent's root and packs", () => {
    const parent = resolve(parse(`space "Auth"\nroot "~/proj"\nuse software\n\nnode api: Service "API"\n`).doc);
    const text = subspaceText("Auth API", parent);
    expect(text).toBe('space "Auth API"\nroot "~/proj"\nuse software\n');
    expect(print(parse(text).doc)).toBe(text);
  });

  test("has only the title when the parent has no root or packs", () => {
    const parent = resolve(parse(`space "Bare"\n\nnode a: note "A"\n`).doc);
    expect(subspaceText("Child", parent).trim()).toBe('space "Child"');
  });
});

describe("the CLI on a missing space", () => {
  const repo = join(import.meta.dir, "..");
  const op = JSON.stringify({ op: "addNode", kind: "note", label: "X" });
  const run = (file: string) => Bun.spawnSync(["bun", "bin/loren.ts", "apply", file, op], { cwd: repo });

  test("apply exits 2 with 'no such file' and leaves no lock beside it", () => {
    const dir = tempDir();
    const file = join(dir, "nope.space");
    const out = run(file);
    expect(out.exitCode).toBe(2);
    const err = out.stderr.toString();
    expect(err).toContain(`${file}: no such file`);
    expect(err).not.toContain("    at ");
    expect(existsSync(`${file}.lock`)).toBe(false);
  });

  test("apply in a missing folder exits 2 without a stack trace and creates nothing", () => {
    const dir = tempDir();
    const file = join(dir, "missing", "nope.space");
    const out = run(file);
    expect(out.exitCode).toBe(2);
    const err = out.stderr.toString();
    expect(err).toContain(`${file}: no such file`);
    expect(err).not.toContain("    at ");
    expect(existsSync(join(dir, "missing"))).toBe(false);
    expect(existsSync(`${file}.lock`)).toBe(false);
  });

  test("study new prints the subject", () => {
    const dir = tempDir();
    const file = join(dir, "algebra.space");
    const out = Bun.spawnSync(["bun", "bin/loren.ts", "study", "new", file, "--subject", "Algebra"], { cwd: repo });
    expect(out.exitCode).toBe(0);
    expect(out.stdout.toString()).toContain("subject 'Algebra'");
  });
});

describe("loren check", () => {
  const repo = join(import.meta.dir, "..");
  const run = (file: string) => Bun.spawnSync(["bun", "bin/loren.ts", "check", file], { cwd: repo });

  test("warns for a space that points at a missing file, without failing", () => {
    const dir = tempDir();
    mkdirSync(join(dir, "auth"));
    writeFileSync(join(dir, "auth", "there.space"), 'space "There"\n');
    const file = join(dir, "x.space");
    writeFileSync(
      file,
      `use software
node api: Service "API" { space: "auth/api.space" }
node ok: Service "OK" { space: "auth/there.space" }
`,
    );
    const out = run(file);
    expect(out.exitCode).toBe(0);
    const text = out.stdout.toString();
    expect(text).toContain("space: file not found: auth/api.space");
    expect(text).not.toContain("file not found: auth/there.space");
    expect(text).toContain(`${file}:2: warning:`);
  });

  test("says nothing about a space when every space file exists", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "y.space"), 'space "Y"\n');
    const file = join(dir, "x.space");
    writeFileSync(file, `use software\nnode api: Service "API" { space: "y.space" }\n`);
    const out = run(file);
    expect(out.exitCode).toBe(0);
    expect(out.stdout.toString()).not.toContain("file not found");
  });
});
