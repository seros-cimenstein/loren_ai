// Builds the browser app into web/dist/ (docs/PROJECT.md "Bağımlılıklar", "Kurulum"): `bun web/build.ts`, or
// `loren serve` on first start when the output is missing or older than the sources. The theme variables are the
// DevDeck+ dark palette (DEVDECK/web/src/app.css :root); the canvas brings its own stylesheet.
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = import.meta.dir;
const defaultOut = join(root, "dist");

export interface BuildOptions {
  outdir?: string;
}

/** True when any of the three output files is missing or older than a source under web/ or src/. */
export async function webDistStale(outdir: string = defaultOut): Promise<boolean> {
  let oldest = Infinity;
  for (const name of ["index.html", "app.js", "app.css"]) {
    try {
      oldest = Math.min(oldest, statSync(join(outdir, name)).mtimeMs);
    } catch {
      return true;
    }
  }
  return newestSource() > oldest;
}

function newestSource(): number {
  let newest = 0;
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      try {
        newest = Math.max(newest, statSync(full).mtimeMs);
      } catch {
        /* vanished */
      }
    }
  };
  walk(root);
  walk(join(root, "..", "src"));
  try {
    newest = Math.max(newest, statSync(join(root, "..", "package.json")).mtimeMs);
  } catch {
    /* no package.json: fine */
  }
  return newest;
}

/** Bundles main.ts to `app.js` and writes `app.css` (theme + canvas.css) and index.html beside it. */
export async function buildWeb(opts: BuildOptions = {}): Promise<void> {
  const out = opts.outdir ?? defaultOut;
  mkdirSync(out, { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(root, "main.ts")],
    outdir: out,
    naming: "app.js",
    target: "browser",
    format: "iife",
    minify: true,
    sourcemap: "none",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("loren: the browser app did not build");
  }
  const theme = await Bun.file(join(root, "app.css")).text();
  const canvas = await Bun.file(join(root, "..", "src", "canvas", "canvas.css")).text();
  await Bun.write(join(out, "app.css"), `${theme}\n${canvas}\n`);
  await Bun.write(join(out, "index.html"), await Bun.file(join(root, "index.html")).text());
  const files = ["index.html", "app.js", "app.css"];
  const size = files.reduce((n, f) => n + (Bun.file(join(out, f)).size || 0), 0);
  console.log(`web build: ${files.join(", ")} (${(size / 1024).toFixed(0)} KiB) -> ${out}`);
}

if (import.meta.main) await buildWeb();
