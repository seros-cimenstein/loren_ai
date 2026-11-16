// Storage of `loren serve`, with the DevDeck+ daemon's semantics (`devdeck.py do_space_get/put/layout/asset/delete`,
// `read_file`): revs are sha1(content)[:12], a space is at most 2 MiB, a layout write merges into the JSON file and
// a write only lands when the caller's `base` still matches the disk. Every read-modify-write runs inside
// `withSpaceLock` (src/lock.ts) with the rev check inside the lock, so the CLI, `loren serve` and the DevDeck+
// daemon can edit the same space without losing each other's work.
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import type { LayoutPatch, ReadReply, SpaceGetReply } from "../canvas/host";
import { withSpaceLock } from "../lock";
import { ROUTES, type Layout, type NodeBox, type Pos, type Stroke } from "../spacedoc";
import { ServerError, assertSpacePath, assertWritable, assetsDirFor, isPlanPath, resolveUnderHome } from "./paths";

export const SPACE_MAX = 2 * 1024 * 1024; // bytes of a .space file or its layout
export const READ_TEXT_CAP = 1 << 20;
export const READ_IMAGE_CAP = 8 << 20;
export const IMAGE_EXT: Record<string, true> = { ".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true, ".svg": true };

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".json": "application/json",
  ".md": "text/markdown",
  ".txt": "text/plain",
};

/** The rev the canvas uses: a short content hash (same as the DevDeck+ daemon's `space_rev`). */
export function spaceRev(data: Uint8Array): string {
  return createHash("sha1").update(data).digest("hex").slice(0, 12);
}

export function spaceLayoutPath(spaceFile: string): string {
  return `${spaceFile}.layout`;
}

export class SpaceStore {
  readonly home: string;

  constructor(home: string) {
    this.home = resolveUnderHome(home, home);
  }

  /** The real path of a `.space` under $HOME; refuses the study plan. */
  resolveSpace(raw: string): string {
    const p = resolveUnderHome(raw, this.home);
    assertSpacePath(p);
    return p;
  }

  async get(raw: string, have?: string, lhave?: string): Promise<SpaceGetReply> {
    const p = this.resolveSpace(raw);
    const data = this.readSpace(p);
    if (data === null) throw new ServerError(`${basename(p)} is gone`, "gone");
    const rawLayout = this.readSpace(spaceLayoutPath(p)) ?? Buffer.alloc(0);
    const rev = spaceRev(data);
    const lrev = spaceRev(rawLayout);
    if (have !== undefined && lhave !== undefined && have === rev && lhave === lrev) {
      return { path: p, rev, lrev, unchanged: true };
    }
    let layout: Partial<Layout> | null = null;
    if (rawLayout.length) {
      try {
        const parsed: unknown = JSON.parse(rawLayout.toString("utf8"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) layout = parsed as Partial<Layout>;
      } catch {
        layout = null;
      }
    }
    return { path: p, rev, lrev, text: data.toString("utf8"), layout };
  }

  /** Replaces the text when the file still has rev `base`; `base: null` creates a new space. */
  async put(raw: string, base: string | null, text: string): Promise<{ path: string; rev: string }> {
    const p = this.resolveSpace(raw);
    assertWritable(p, "space");
    if (typeof text !== "string") throw new ServerError("no text", "bad");
    const data = Buffer.from(text, "utf8");
    if (data.length > SPACE_MAX) throw new ServerError(`a space is at most ${SPACE_MAX / 1024} KiB`, "bad");
    // The lock file lives beside the space, so a new sub-space's folder exists before the lock is taken.
    mkdirSync(dirname(p), { recursive: true });
    await withSpaceLock(p, () => {
      const cur = this.readSpace(p);
      if (base === null && cur !== null) throw new ServerError(`${basename(p)} already exists`, "exists");
      if (base !== null && cur === null) throw new ServerError(`${basename(p)} is gone`, "gone");
      if (base !== null && cur !== null && spaceRev(cur) !== base) {
        throw new ServerError(`${basename(p)} changed on the PC`, "stale");
      }
      this.writeFile(p, data);
    });
    return { path: p, rev: spaceRev(data) };
  }

  /** Merges a layout patch; the space must still exist. */
  async layout(raw: string, patch: LayoutPatch): Promise<{ path: string; lrev: string }> {
    const p = this.resolveSpace(raw);
    const lp = spaceLayoutPath(p);
    assertWritable(lp, "layout");
    const nodes = (patch.nodes ?? {}) as Record<string, unknown>;
    const edges = (patch.edges ?? {}) as Record<string, unknown>;
    const ink = (patch.ink ?? {}) as Record<string, unknown>;
    if (!isObject(nodes) || !isObject(edges) || !isObject(ink) || Object.keys(nodes).length + Object.keys(edges).length + Object.keys(ink).length > 20_000) {
      throw new ServerError("bad layout", "bad");
    }
    const hasRouting = Object.prototype.hasOwnProperty.call(patch, "routing") && patch.routing !== undefined;
    const routing = patch.routing;
    if (hasRouting && routing !== null && !ROUTES.includes(routing as (typeof ROUTES)[number])) {
      throw new ServerError("routing is curved, straight or orthogonal", "bad");
    }
    let out = Buffer.alloc(0);
    await withSpaceLock(p, () => {
      if (this.readSpace(p) === null) throw new ServerError(`${basename(p)} is gone`, "gone");
      let cur: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse((this.readSpace(lp) ?? Buffer.alloc(0)).toString("utf8") || "{}");
        cur = isObject(parsed) && isObject(parsed.nodes) ? (parsed as Record<string, unknown>) : { v: 1, nodes: {} };
      } catch {
        cur = { v: 1, nodes: {} };
      }
      const nodeMap = cur.nodes as Record<string, unknown>;
      for (const [id, value] of Object.entries(nodes)) {
        if (value === null) {
          delete nodeMap[id];
          continue;
        }
        const box = boxOf(value);
        if (box) nodeMap[id] = box;
      }
      mergeInto(cur, "edges", edges, bendsOf);
      mergeInto(cur, "ink", ink, strokeOf);
      if (hasRouting) {
        if (routing === null) delete cur.routing;
        else cur.routing = routing;
      }
      out = Buffer.from(JSON.stringify(cur) + "\n", "utf8");
      if (out.length > SPACE_MAX) throw new ServerError(`a layout is at most ${SPACE_MAX / 1024} KiB`, "bad");
      this.writeFile(lp, out);
    });
    return { path: p, lrev: spaceRev(out) };
  }

  /** Stores a picture beside the space; `src` is the reference to put in the card (relative to the file). */
  async asset(raw: string, name: string, data: string): Promise<{ path: string; src: string }> {
    const p = this.resolveSpace(raw);
    if (typeof name !== "string" || typeof data !== "string") throw new ServerError("an asset needs a name and data", "bad");
    const rawExt = extname(basename(name)).toLowerCase();
    if (!IMAGE_EXT[rawExt]) throw new ServerError(`not a picture: ${name}`, "bad");
    let stem = basename(name, extname(name))
      .replace(/[^\w.-]+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 60);
    if (!stem) stem = "picture";
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0) throw new ServerError("bad picture data", "bad");
    const bytes = Buffer.from(data, "base64");
    if (bytes.length > READ_IMAGE_CAP) throw new ServerError(`a picture is at most ${READ_IMAGE_CAP >> 20} MB`, "bad");
    const folder = assetsDirFor(p);
    let dest = join(folder, `${stem}${rawExt}`);
    assertWritable(dest, "asset", p);
    await withSpaceLock(p, () => {
      if (this.readSpace(p) === null) throw new ServerError(`${basename(p)} is gone`, "gone");
      let n = 2;
      while (true) {
        try {
          statSync(dest);
          dest = join(folder, `${stem}-${n}${rawExt}`);
          n++;
        } catch {
          break;
        }
      }
      assertWritable(dest, "asset", p);
      mkdirSync(folder, { recursive: true });
      this.writeFile(dest, bytes);
    });
    return { path: p, src: `${basename(folder)}/${basename(dest)}` };
  }

  /** Deletes a space and its layout when the file still has rev `base`. */
  async remove(raw: string, base: string): Promise<{ path: string }> {
    const p = this.resolveSpace(raw);
    await withSpaceLock(p, () => {
      const cur = this.readSpace(p);
      if (cur === null) throw new ServerError(`${basename(p)} is gone`, "gone");
      if (spaceRev(cur) !== base) throw new ServerError(`${basename(p)} changed on the PC`, "stale");
      unlinkSync(p);
      try {
        unlinkSync(spaceLayoutPath(p));
      } catch {
        /* no layout: fine */
      }
    });
    return { path: p };
  }

  /** A card's file: text, a picture as base64, or a binary notice. */
  async read(raw: string): Promise<ReadReply> {
    const p = resolveUnderHome(raw, this.home);
    if (isPlanPath(p)) throw new ServerError("the study plan is private", "forbidden");
    let st;
    try {
      st = statSync(p);
    } catch {
      throw new ServerError("no such file", "gone");
    }
    if (st.isDirectory()) throw new ServerError("is a directory", "bad");
    if (!st.isFile()) throw new ServerError("not a regular file", "bad");
    const ext = extname(p).toLowerCase();
    const mime = MIME[ext];
    if (IMAGE_EXT[ext] && st.size <= READ_IMAGE_CAP) {
      return { path: p, size: st.size, mime, kind: "image", data: readFileSync(p).toString("base64") };
    }
    // Only the first READ_TEXT_CAP bytes are read: a huge code card must not be loaded whole.
    const data = Buffer.alloc(Math.min(st.size, READ_TEXT_CAP));
    const fd = openSync(p, "r");
    try {
      if (data.length) readSync(fd, data, 0, data.length, 0);
    } finally {
      closeSync(fd);
    }
    const head = data.subarray(0, 8192);
    if (head.includes(0)) return { path: p, size: st.size, mime, kind: "binary", truncated: st.size > data.length };
    return {
      path: p,
      size: st.size,
      mime: mime ?? "text/plain",
      kind: "text",
      text: data.toString("utf8"),
      truncated: st.size > data.length,
    };
  }

  /** Whether a file exists (a sub-space link's target); directories are not spaces. */
  async exists(raw: string): Promise<boolean> {
    const p = resolveUnderHome(raw, this.home);
    if (isPlanPath(p)) throw new ServerError("the study plan is private", "forbidden");
    try {
      return statSync(p).isFile();
    } catch {
      return false;
    }
  }

  /** The bytes of a file up to SPACE_MAX, or null when it is gone. */
  private readSpace(p: string): Buffer | null {
    try {
      const st = statSync(p);
      if (st.size > SPACE_MAX) throw new ServerError(`${basename(p)} is larger than ${SPACE_MAX / 1024} KiB`, "bad");
      return readFileSync(p);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      if (e instanceof ServerError) throw e;
      throw new ServerError(`cannot read ${basename(p)}: ${(e as Error).message}`, "");
    }
  }

  /** Temp file + rename, like the CLI's `atomicWrite`; readers never see half a space. */
  private writeFile(p: string, data: Uint8Array): void {
    const dir = dirname(p);
    const tmp = join(dir, `.${basename(p)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(tmp, data, { mode: 0o644 });
      renameSync(tmp, p);
    } catch (e) {
      try {
        unlinkSync(tmp);
      } catch {
        /* never created */
      }
      throw new ServerError(`cannot write ${basename(p)}: ${(e as Error).message}`, "");
    }
  }
}

// ---------------------------------------------------------------- layout validation (the daemon's rules)

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNum(v: unknown, limit = 1e7): v is number {
  return typeof v === "number" && Number.isFinite(v) && Math.abs(v) < limit;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function posOf(v: unknown): Pos | null {
  if (!isObject(v) || !isNum(v.x) || !isNum(v.y)) return null;
  return { x: round1(v.x), y: round1(v.y) };
}

function boxOf(v: unknown): NodeBox | null {
  const pos = posOf(v);
  if (!pos || !isObject(v)) return pos;
  const out: NodeBox = { ...pos };
  for (const c of ["w", "h"] as const) {
    const n = v[c];
    if (isNum(n, 20_000) && n >= 24) out[c] = round1(n);
  }
  return out;
}

function bendsOf(v: unknown): Pos[] | null {
  if (!Array.isArray(v) || v.length > 64 || v.length === 0) return null;
  const pts = v.map(posOf);
  return pts.every((p): p is Pos => p !== null) ? pts : null;
}

function strokeOf(v: unknown): Stroke | null {
  if (!isObject(v)) return null;
  const { pts, color, w } = v;
  if (!Array.isArray(pts) || pts.length < 4 || pts.length > 8000 || pts.length % 2 !== 0) return null;
  if (!pts.every((x) => isNum(x))) return null;
  if (typeof color !== "string" || !/^[\w-]{1,24}$/.test(color)) return null;
  if (!isNum(w, 100) || w <= 0) return null;
  return { pts: pts.map(round1), color, w: round1(w) };
}

/** Null and a value that does not convert both drop an entry, exactly as the daemon's `merge` does. */
function mergeInto(
  cur: Record<string, unknown>,
  key: string,
  changes: Record<string, unknown>,
  conv: (v: unknown) => unknown,
): void {
  if (!Object.keys(changes).length) return;
  const target = isObject(cur[key]) ? (cur[key] as Record<string, unknown>) : {};
  let touched = false;
  for (const [k, value] of Object.entries(changes)) {
    const out = value === null ? null : conv(value);
    if (out) target[k] = out;
    else delete target[k];
    touched = true;
  }
  if (Object.keys(target).length) cur[key] = target;
  else if (touched || key in cur) delete cur[key];
}
