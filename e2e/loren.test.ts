// End-to-end scenarios (docs/PROJECT.md "Test ve doğrulama" → Uçtan uca): `loren serve` on a temp $HOME, driven
// through Chromium by Playwright. Every scenario gets its own temp folder, server and browser context, so they are
// independent; waits are on DOM/file state and pushes with bounded polls (a long press is held only until its menu
// or selection shows, never for a fixed time).
//
// The canvas draws on a <canvas>, so it publishes `window.__lorenTest` (installed only for a page served with
// `startServer({test: true})`): `nodeRect`, `cardPartRect`, `linkMid` and `view` answer in page (CSS pixel)
// coordinates. Scenarios never compute card sizes or turn layout positions into screen points themselves.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from "playwright";
import { type Layout, type NodeBox, parse, print, resolve as resolveModel } from "../src/spacedoc";
import { startServer, type ServeApp } from "../src/server/app";
import { buildWeb, webDistStale } from "../web/build";

const ROOT = resolve(import.meta.dir, "..");
const DIST = join(ROOT, "web", "dist");
const FAKE_OMP = join(ROOT, "e2e", "fake-omp.ts");

let browser: Browser;

beforeAll(async () => {
  if (await webDistStale(DIST)) await buildWeb({ outdir: DIST });
  browser = await chromium.launch();
}, 240_000);

afterAll(async () => {
  await browser?.close();
});

interface Lab {
  dir: string;
  home: string;
  server: ServeApp;
  context: BrowserContext;
  page: Page;
  close(): Promise<void>;
}

async function newLab(opts: { touch?: boolean; viewport?: { width: number; height: number }; watchMs?: number } = {}): Promise<Lab> {
  // macOS puts temp dirs under the /var -> /private/var symlink and the server realpaths its home; hand it the
  // canonical path so every `~/...` the page opens resolves under it.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "loren-e2e-")));
  const home = join(dir, "home");
  mkdirSync(home, { recursive: true });
  const server = await startServer({
    home,
    stateDir: join(dir, "state"),
    distDir: DIST,
    buildWeb: false,
    port: 0,
    omp: FAKE_OMP,
    idleMs: 3_600_000,
    watchMs: opts.watchMs ?? 50,
    test: true,
    log: () => {},
  });
  const context = await browser.newContext({
    viewport: opts.viewport ?? { width: 1280, height: 900 },
    hasTouch: opts.touch === true,
    isMobile: opts.touch === true,
  });
  const page = await context.newPage();
  return {
    dir,
    home,
    server,
    context,
    page,
    async close() {
      await context.close();
      await server.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// ---------------------------------------------------------------- fixtures

function writeSpace(home: string, name: string, text: string): string {
  const file = join(home, name);
  writeFileSync(file, print(parse(text).doc));
  return file;
}

function writeLayout(file: string, nodes: Record<string, NodeBox>): void {
  writeFileSync(`${file}.layout`, `${JSON.stringify({ v: 1, nodes })}\n`);
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readLayout(file: string): Layout | null {
  const text = readText(`${file}.layout`);
  if (text === null) return null;
  try {
    return JSON.parse(text) as Layout;
  } catch {
    return null;
  }
}

async function until<T>(what: string, fn: () => T | null | undefined | false | Promise<T | null | undefined | false>, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value !== null && value !== undefined && value !== false) return value;
    if (Date.now() >= end) throw new Error(`timed out after ${ms} ms: ${what}`);
    await Bun.sleep(25);
  }
}

/** The file is what a canonical `loren fmt` would write and contains every needle. */
async function canonical(file: string, ...needles: string[]): Promise<string> {
  return until(
    `${file} canonical${needles.length ? ` with ${needles.map((n) => JSON.stringify(n)).join(", ")}` : ""}`,
    () => {
      const text = readText(file);
      if (text === null) return null;
      if (print(parse(text).doc) !== text) return null;
      return needles.every((n) => text.includes(n)) ? text : null;
    },
  );
}

function nodeIdByLabel(text: string, label: string): string {
  const model = resolveModel(parse(text).doc);
  const node = [...model.nodes.values()].find((n) => n.label === label);
  if (!node) throw new Error(`no node labelled ${label}`);
  return node.id;
}

// ---------------------------------------------------------------- page helpers

async function waitReady(page: Page): Promise<void> {
  await page.waitForSelector("canvas.sp-canvas", { timeout: 20_000 });
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector<HTMLCanvasElement>("canvas.sp-canvas");
      const sub = document.querySelector(".p-sub")?.textContent ?? "";
      return !!canvas && !!window.__lorenTest && /\b(node|lit|error)/i.test(sub);
    },
    null,
    { timeout: 20_000 },
  );
}

async function open(lab: Lab, file: string): Promise<void> {
  await lab.page.goto(lab.server.urlFor(file));
  await waitReady(lab.page);
  // The panel slides in over 260 ms; canvas screen points must be read from its settled position.
  await lab.page.waitForFunction(
    () => {
      const panel = document.querySelector(".panel.sp");
      if (!panel?.classList.contains("open")) return false;
      const transform = getComputedStyle(panel).transform;
      return transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)";
    },
    null,
    { timeout: 10_000 },
  );
  // the load restores or fits the camera after the status line lands: two frames make the drawn parts current
  await settle(lab.page);
  await settle(lab.page);
}

interface Camera {
  x: number;
  y: number;
  k: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function view(page: Page): Promise<Camera> {
  const cam = await until("the test view", () => page.evaluate(() => window.__lorenTest?.view() ?? null));
  return cam;
}

/** A node's drawn box in page coordinates, from the canvas's own boxes. */
async function nodeRect(page: Page, id: string): Promise<Rect> {
  return until(`the rect of node ${id}`, () => page.evaluate((id) => window.__lorenTest?.nodeRect(id) ?? null, id));
}

/** An answerable card part's drawn box in page coordinates (`option:0`, `reply`, `step:1`). */
async function partRect(page: Page, id: string, part: string): Promise<Rect> {
  return until(`the ${part} rect of ${id}`, () => page.evaluate(({ id, part }) => window.__lorenTest?.cardPartRect(id, part) ?? null, { id, part }));
}

/** The page point half way along a link (where its label is drawn). */
async function linkMid(page: Page, from: string, to: string, kind?: string): Promise<{ x: number; y: number }> {
  return until(`the middle of ${from} → ${to}`, () => page.evaluate(({ from, to, kind }) => window.__lorenTest?.linkMid(from, to, kind) ?? null, { from, to, kind }));
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function canvasBox(page: Page): Promise<Box> {
  const box = await page.locator("canvas.sp-canvas").boundingBox();
  if (!box) throw new Error("canvas has no box");
  return box;
}

/** Two animation frames: the parts the canvas registered in draw() are current. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    return promise;
  });
}

async function clickFit(page: Page): Promise<void> {
  await page.locator('button[aria-label="Fit"]').click();
  await settle(page);
}

async function tapRect(page: Page, r: Rect): Promise<void> {
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
}

/** A click on empty canvas: far from the fitted nodes, above the folded chat bar. */
async function tapEmpty(page: Page): Promise<void> {
  const box = await canvasBox(page);
  await page.mouse.click(box.x + 24, box.y + 24);
}

async function dragPage(page: Page, from: { x: number; y: number }, delta: { x: number; y: number }): Promise<void> {
  const end = { x: from.x + delta.x, y: from.y + delta.y };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
}

/** Presses and holds a mouse button; the caller awaits the long press's observable, then releases. */
async function hold(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
}

function card(page: Page) {
  return page.locator(".co-context");
}

async function command(page: Page, name: string): Promise<void> {
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true });
  if (await button.count()) return void await button.first().click();
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function editBox(page: Page, id: string) {
  await tapRect(page, await nodeRect(page, id));
  await command(page, "Edit");
  const editor = page.locator("form.sp-edit");
  await editor.waitFor({ state: "visible" });
  return editor;
}

async function sheet(page: Page) {
  const s = page.locator(".sheet").last();
  await s.waitFor({ state: "visible", timeout: 10_000 });
  return s;
}

async function openMoreMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Space actions", exact: true }).click();
  await page.getByRole("menuitem").first().waitFor({ state: "visible", timeout: 5000 });
}

async function setupNode(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: "Add", exact: true }).filter({ visible: true }).click();
  const editor = page.locator("form.sp-edit");
  await editor.waitFor({ state: "visible" });
  await editor.locator(".sp-edit-title").fill(label);
  await editor.locator(".sp-edit-save").click();
  await editor.waitFor({ state: "hidden" });
}

async function runCli(args: string[]): Promise<{ code: number; out: string; err: string }> {
  const proc = Bun.spawn(["bun", "bin/loren.ts", ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, out, err };
}

// ---------------------------------------------------------------- 1. edit the space

test(
  "1: blank boxes save inline without invoking an agent and preserve typed material",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "board.space", `space "Board"
use software
node a: Service "Alpha" { owner: "team"; lang: "go"; about: "Existing explanation" }
node b: Service "Beta"
`);
      writeLayout(file, { a: { x: -180, y: 0 }, b: { x: 180, y: 0 } });
      await open(lab, file);
      const page = lab.page;
      expect(await page.locator(".sp-chat").isVisible()).toBe(false);
      expect(await page.locator(".sp-card").isVisible()).toBe(false);

      await setupNode(page, "My idea");
      let text = await canonical(file, '"My idea"');
      const added = nodeIdByLabel(text, "My idea");
      expect(await page.locator(".sheet:visible").count()).toBe(0);
      expect(await page.locator(".menu:visible").count()).toBe(0);
      expect(readText(join(lab.home, ".fake-omp-messages.jsonl"))).toBeNull();
      // keep the new box clear of the a↔b link's midpoint, which later clicks must reach
      const fresh = await nodeRect(page, added);
      await dragPage(page, { x: fresh.x + fresh.w / 2, y: fresh.y + fresh.h / 2 }, { x: 0, y: -200 });
      await clickFit(page);

      let editor = await editBox(page, added);
      await editor.locator(".sp-edit-body").fill("A question I have not sent.");
      await editor.locator(".sp-edit-save").click();
      text = await canonical(file, 'body: "A question I have not sent."');
      expect(readText(join(lab.home, ".fake-omp-messages.jsonl"))).toBeNull();

      editor = await editBox(page, "a");
      await editor.locator(".sp-edit-title").fill("Renamed Alpha");
      await editor.locator(".sp-edit-body").fill("Updated explanation");
      await editor.locator(".sp-edit-save").click();
      text = await canonical(file, '"Renamed Alpha"', '"Updated explanation"');
      let model = resolveModel(parse(text).doc);
      const typed = model.nodes.get("a")!;
      expect(typed.kind).toBe("Service");
      expect(typed.fields.find(([key]) => key === "owner")?.[1]).toBe("team");
      expect(typed.fields.find(([key]) => key === "lang")?.[1]).toBe("go");

      await tapEmpty(page);
      await tapRect(page, await nodeRect(page, "a"));
      await command(page, "Link");
      await tapRect(page, await nodeRect(page, "b"));
      const link = await sheet(page);
      await link.getByRole("button", { name: "Link", exact: true }).click();
      await until("the new link", () => {
        const m = resolveModel(parse(readFileSync(file, "utf8")).doc);
        return m.edges.some((e) => e.from === "a" && e.to === "b");
      });
      const midpoint = await linkMid(page, "a", "b");
      await tapEmpty(page);
      await page.mouse.click(midpoint.x, midpoint.y);
      await settle(page);
      expect(await card(page).locator(".co-context-title").textContent()).toContain("→");
      await command(page, "Delete");
      await until("the deleted link", () => resolveModel(parse(readFileSync(file, "utf8")).doc).edges.length === 0);

      await tapEmpty(page);
      await tapRect(page, await nodeRect(page, added));
      await command(page, "Delete");
      await until("the deleted box", () => !resolveModel(parse(readFileSync(file, "utf8")).doc).nodes.has(added));
      model = resolveModel(parse(await canonical(file)).doc);
      expect(model.nodes.get("a")?.kind).toBe("Service");
      expect(model.nodes.has("b")).toBe(true);
    } finally {
      await lab.close();
    }
  },
  60_000,
);

// ---------------------------------------------------------------- 2. drag and resize

test(
  "2: dragging a box and resizing a card write x/y and w/h in .space.layout",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "drag.space", `space "Drag"\n\nnode a: note "Alpha"\nnode b: note "Card"\n`);
      writeLayout(file, { a: { x: -220, y: 0 }, b: { x: 220, y: 0, w: 320, h: 220 } });
      await open(lab, file);
      const page = lab.page;
      const cam = await view(page);

      // drag Alpha by 100 x 60 screen pixels
      const alpha = await nodeRect(page, "a");
      await dragPage(page, { x: alpha.x + alpha.w / 2, y: alpha.y + alpha.h / 2 }, { x: 100, y: 60 });
      const moved = await until("the dragged node's new position", () => {
        const box = readLayout(file)?.nodes?.a;
        return box && Math.abs(box.x - (-220 + 100 / cam.k)) < 4 && Math.abs(box.y - 60 / cam.k) < 4 ? box : null;
      });
      expect(moved.x).toBeGreaterThan(-220);

      // select the card and drag its bottom-right handle by 70 x 50 pixels
      await tapRect(page, await nodeRect(page, "b"));
      await settle(page);
      const before = readLayout(file)!.nodes.b as NodeBox;
      const selected = await nodeRect(page, "b");
      await dragPage(page, { x: selected.x + selected.w, y: selected.y + selected.h }, { x: 70, y: 50 });
      const resized = await until("the resized card", () => {
        const box = readLayout(file)?.nodes?.b;
        if (!box || box.w === undefined || box.h === undefined) return null;
        return box.w > 320 + 4 && box.h > 220 + 4 ? box : null;
      });
      expect(resized.w!).toBeGreaterThan(320);
      expect(resized.h!).toBeGreaterThan(220);
      // the top-left corner stays put: only the bottom-right handle was dragged
      expect(Math.abs(resized.x - resized.w! / 2 - (before.x - before.w! / 2))).toBeLessThan(4);
      expect(Math.abs(resized.y - resized.h! / 2 - (before.y - before.h! / 2))).toBeLessThan(4);
      expect(resized.x).toBeGreaterThan(before.x);
      expect(resized.y).toBeGreaterThan(before.y);
    } finally {
      await lab.close();
    }
  },
  60_000,
);

// ---------------------------------------------------------------- 3. the CLI reaches the canvas

test(
  "3: an external loren apply shows up on the canvas within about a second",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "cli.space", `space "CLI"\n\nnode a: Service "Alpha"\n`);
      writeLayout(file, { a: { x: 0, y: 0 } });
      await open(lab, file);
      const page = lab.page;
      expect(await page.locator(".p-sub").textContent()).toContain("1 node");

      const asked = Date.now();
      const applied = await runCli(["apply", file, JSON.stringify({ op: "addNode", kind: "note", label: "From CLI" })]);
      expect(applied.code).toBe(0);
      await until("the canvas status to count two nodes", async () => {
        const sub = await page.locator(".p-sub").textContent();
        return sub?.includes("2 nodes") ? sub : null;
      });
      // the change arrives by push, not the canvas's 4 s fallback poll
      expect(Date.now() - asked).toBeLessThan(3000);

      const text = readFileSync(file, "utf8");
      const id = nodeIdByLabel(text, "From CLI");
      await clickFit(page);
      await tapRect(page, await nodeRect(page, id));
      await until("the selected CLI node", async () => (await card(page).locator(".co-context-title").textContent()) === "From CLI");
    } finally {
      await lab.close();
    }
  },
  60_000,
);

// ---------------------------------------------------------------- 4. concurrent writers

test(
  "4: a canvas edit and a CLI apply at the same time both land in the file",
  async () => {
    // (a) the literal race: both write while the other is in flight
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "race.space", `space "Race"\n\nnode a: Service "Alpha"\n`);
      writeLayout(file, { a: { x: 0, y: 0 } });
      await open(lab, file);
      const page = lab.page;

      const s = await editBox(page, "a");
      await s.locator(".sp-edit-title").fill("Canvas name");

      // start the CLI while the canvas is about to write its own edit
      const cli = runCli(["apply", file, JSON.stringify({ op: "addNode", kind: "note", label: "CLI node" })]);
      await s.getByRole("button", { name: "Save", exact: true }).click();
      const result = await cli;
      expect(result.code).toBe(0);

      const text = await canonical(file, '"Canvas name"', '"CLI node"');
      const model = resolveModel(parse(text).doc);
      expect(model.nodes.get("a")?.label).toBe("Canvas name");
      expect([...model.nodes.values()].some((n) => n.label === "CLI node")).toBe(true);
      await until("the canvas to show both nodes", async () => {
        const sub = await page.locator(".p-sub").textContent();
        return sub?.includes("2 nodes") ? sub : null;
      });
    } finally {
      await lab.close();
    }

    // (b) the stale-rev path, made deterministic: the watch push is held back, so the canvas still holds the old
    // rev when it saves; the server refuses and the canvas re-reads and replays its pending edit on the PC's text.
    const stale = await newLab({ watchMs: 30_000 });
    try {
      const file = writeSpace(stale.home, "stale.space", `space "Stale"\n\nnode a: Service "Alpha"\n`);
      writeLayout(file, { a: { x: 0, y: 0 } });
      await open(stale, file);
      const page = stale.page;

      const s = await editBox(page, "a");
      await s.locator(".sp-edit-title").fill("Replayed name");

      const cli = await runCli(["apply", file, JSON.stringify({ op: "addNode", kind: "note", label: "Late CLI" })]);
      expect(cli.code).toBe(0);
      // the canvas has not seen the push: its rev is stale and its save must rebase on the PC's text
      await s.getByRole("button", { name: "Save", exact: true }).click();

      const text = await canonical(file, '"Replayed name"', '"Late CLI"');
      const model = resolveModel(parse(text).doc);
      expect(model.nodes.get("a")?.label).toBe("Replayed name");
      expect([...model.nodes.values()].some((n) => n.label === "Late CLI")).toBe(true);
      await until("the canvas to show both nodes after the replay", async () => {
        const sub = await page.locator(".p-sub").textContent();
        return sub?.includes("2 nodes") ? sub : null;
      });
    } finally {
      await stale.close();
    }
  },
  90_000,
);

// ---------------------------------------------------------------- 5. sub-spaces

test(
  "5: existing sub-space links open explicitly and deletion returns to the parent",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "auth.space", `space "Auth system"
use software
node a: Service "Auth API" { space: "child.space" }
`);
      const sub = writeSpace(lab.home, "child.space", `space "Auth API"\nuse software\n`);
      writeLayout(file, { a: { x: 0, y: 0 } });
      await open(lab, file);
      const page = lab.page;
      await tapRect(page, await nodeRect(page, "a"));
      await command(page, "Open inside");
      await until("the linked sub-space", async () => (await page.locator(".p-title").textContent()) === "Auth API");
      await openMoreMenu(page);
      await page.getByRole("menuitem", { name: "Back to Auth system", exact: true }).click();
      await until("the parent", async () => (await page.locator(".p-title").textContent()) === "Auth system");
      await tapRect(page, await nodeRect(page, "a"));
      await command(page, "Open inside");
      await until("the sub-space again", async () => (await page.locator(".p-title").textContent()) === "Auth API");
      rmSync(sub);
      await until("the deleted sub-space's parent", async () => (await page.locator(".p-title").textContent()) === "Auth system");
      expect(await page.locator(".toast").textContent()).toContain("This space was deleted");
      expect(resolveModel(parse(await canonical(file)).doc).nodes.get("a")?.kind).toBe("Service");
    } finally {
      await lab.close();
    }
  },
  60_000,
);

// ---------------------------------------------------------------- 6. touch

test(
  "6: touch pans, pinches and long-presses to a blank box",
  async () => {
    const lab = await newLab({ touch: true, viewport: { width: 390, height: 844 } });
    try {
      const file = writeSpace(lab.home, "touch.space", `space "Touch"\n\nnode a: Service "Alpha"\n`);
      writeLayout(file, { a: { x: 0, y: 0 } });
      await open(lab, file);
      const page = lab.page;
      const cdp = await lab.context.newCDPSession(page);
      const box = await canvasBox(page);
      const cx = Math.round(box.x + box.width / 2);
      const cy = Math.round(box.y + box.height * 0.45);
      // a finger on empty canvas (the fitted node sits in the middle)
      const from = { x: Math.round(box.x + 40), y: Math.round(box.y + box.height * 0.5) };

      // one finger pans
      const before = await view(page);
      await touch(cdp, "touchStart", [{ x: from.x, y: from.y, id: 1 }]);
      await touch(cdp, "touchMove", [{ x: from.x + 80, y: from.y + 60, id: 1 }]);
      await touch(cdp, "touchEnd", []);
      const panned = await until("the pan to move the camera", async () => {
        const cam = await view(page);
        return Math.abs(cam.x - (before.x + 80)) < 6 && Math.abs(cam.y - (before.y + 60)) < 6 ? cam : null;
      });
      expect(panned.x).toBeGreaterThan(before.x);

      // two fingers pinch out
      const beforePinch = await view(page);
      await touch(cdp, "touchStart", [
        { x: cx - 40, y: cy, id: 1 },
        { x: cx + 40, y: cy, id: 2 },
      ]);
      await touch(cdp, "touchMove", [
        { x: cx - 100, y: cy, id: 1 },
        { x: cx + 100, y: cy, id: 2 },
      ]);
      await touch(cdp, "touchEnd", []);
      const zoomed = await until("the pinch to zoom in", async () => {
        const cam = await view(page);
        return cam.k > beforePinch.k * 1.6 ? cam : null;
      });
      expect(zoomed.k).toBeGreaterThan(beforePinch.k);

      // An empty-space long press creates a blank box without a menu or creation sheet.
      await clickFit(page);
      const nowBox = await canvasBox(page);
      const spot = { x: nowBox.x + 25, y: nowBox.y + nowBox.height * 0.6 };
      await touch(cdp, "touchStart", [{ x: spot.x, y: spot.y, id: 3 }]);
      await page.locator("form.sp-edit").waitFor({ state: "visible", timeout: 5000 });
      await touch(cdp, "touchEnd", []);
      await canonical(file, '"agent picked"');
      expect(await page.locator(".menu:visible, .sheet:visible").count()).toBe(0);
      await page.locator(".sp-edit-cancel").click();
    } finally {
      await lab.close();
    }
  },
  60_000,
);

async function touch(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number; id: number }[]): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: p.id, radiusX: 5, radiusY: 5, force: 1 })),
  });
}

// ---------------------------------------------------------------- 7. study mode

test(
  "7: tapping a check's option writes the reply into the space",
  async () => {
    const lab = await newLab();
    try {
      const file = join(lab.home, "algebra.space");
      expect((await runCli(["study", "new", file, "--subject", "Algebra"])).code).toBe(0);
      expect((await runCli(["apply", file, JSON.stringify({ op: "addNode", id: "vectors", kind: "Concept", label: "Vectors" })])).code).toBe(0);
      const checked = await runCli(["study", "check", file, "vectors", "Pick one", "--options", "a|b|c"]);
      expect(checked.code).toBe(0);

      const text = readFileSync(file, "utf8");
      const model = resolveModel(parse(text).doc);
      const check = [...model.nodes.values()].find((n) => n.kind === "Check");
      if (!check) throw new Error("no check node in the study space");
      const nodes: Record<string, NodeBox> = {};
      for (const node of model.nodes.values()) {
        nodes[node.id] = node.id === check.id ? { x: 260, y: 0, w: 320, h: 240 } : { x: -220, y: node.id === "vectors" ? 40 : -120 };
      }
      writeLayout(file, nodes);

      await open(lab, file);
      const page = lab.page;
      expect(await page.locator(".p-sub").textContent()).toContain("lit");

      // the first option's centre, from the part the canvas itself drew
      await tapRect(page, await partRect(page, check.id, "option:0"));
      const after = await canonical(file, 'reply: "a"');
      const reply = resolveModel(parse(after).doc).nodes.get(check.id)?.fields.find(([k]) => k === "reply")?.[1];
      expect(reply).toBe("a");
    } finally {
      await lab.close();
    }
  },
  90_000,
);

test(
  "7b: canvas choices submit multiple selections without losing earlier picks",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "many.space", `space "Movement"
use study
node subject: Subject "Movement" { strictness: normal; mode: plan }
node vectors: Concept "Vectors" { progress: learning }
node choices: Check "Choose movements" { ask: "Pick every movement to the right"; type: quiz; select: many; options: ["(1, 0)", "(2, 1)", "(-1, 0)"]; status: open }
choices -checks-> vectors
`);
      writeLayout(file, {
        subject: { x: -220, y: -140 },
        vectors: { x: -220, y: 80 },
        choices: { x: 260, y: 0, w: 320, h: 300 },
      });
      await open(lab, file);
      const page = lab.page;
      for (const index of [0, 1, 2, 2]) await tapRect(page, await partRect(page, "choices", `option:${index}`));
      await tapRect(page, await partRect(page, "choices", "send"));
      await canonical(file, 'reply: "(1, 0) | (2, 1)"');
      const reply = resolveModel(parse(readFileSync(file, "utf8")).doc).nodes.get("choices")?.fields.find(([k]) => k === "reply")?.[1];
      expect(reply).toBe("(1, 0) | (2, 1)");
    } finally {
      await lab.close();
    }
  },
  90_000,
);

test(
  "7c: study starts with one reusable question card, with or without folder material",
  async () => {
    const lab = await newLab();
    try {
      for (const withFolder of [false, true]) {
        const file = writeSpace(lab.home, withFolder ? "folder-study.space" : "empty-study.space",
          `space "Study"\n${withFolder ? `root ${JSON.stringify(lab.home)}\nnode material: note "My notes" { body: "Motion examples" }\n` : ""}`);
        await open(lab, file);
        const cameraBefore = await view(lab.page);
        await openMoreMenu(lab.page);
        await lab.page.getByRole("menuitem", { name: "Study a subject here...", exact: true }).last().click();
        let text = await canonical(file, '"What do you want to do?"');
        let m = resolveModel(parse(text).doc);
        const startup = [...m.nodes.values()].find((n) => n.kind === "ask")!;
        expect(await lab.page.locator(".sheet").count()).toBe(0);
        expect([...m.nodes.values()].some((n) => n.kind === "Subject")).toBe(false);
        if (withFolder) expect(m.nodes.get("material")?.label).toBe("My notes");
        expect(await view(lab.page)).toEqual(cameraBefore);

        // Reopening does not replace the learner's material or pile up startup questions.
        await openMoreMenu(lab.page);
        await lab.page.getByRole("menuitem", { name: "Study a subject here...", exact: true }).last().click();
        await settle(lab.page);
        m = resolveModel(parse(readFileSync(file, "utf8")).doc);
        expect([...m.nodes.values()].filter((n) => n.kind === "ask").map((n) => n.id)).toEqual([startup.id]);
        // Navigation is the learner's choice; a newly placed question must not move their camera.
        await clickFit(lab.page);
        if (withFolder) {
          await tapRect(lab.page, await partRect(lab.page, startup.id, "option:0"));
          text = await canonical(file, 'reply: "Learn from this folder"', "answered: true");
        } else {
          await tapRect(lab.page, await partRect(lab.page, startup.id, "reply"));
          await lab.page.locator(".sp-composer-ta").fill("I want to understand vectors");
          await lab.page.locator(".sp-composer-send").click();
          text = await canonical(file, 'reply: "I want to understand vectors"', "answered: true");
        }
        const answered = resolveModel(parse(text).doc).nodes.get(startup.id)!;
        expect(answered.fields.find(([k]) => k === "answered")?.[1]).toBe(true);
      }
    } finally {
      await lab.close();
    }
  },
  90_000,
);

test(
  "7d: a new offscreen question leaves the camera alone and offers a directional arrow",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "attention.space", `space "Attention"
use study
node subject: Subject "Study" { strictness: normal; mode: plan }
node vectors: Concept "Vectors" { progress: learning }
`);
      writeLayout(file, { subject: { x: -220, y: -120 }, vectors: { x: 0, y: 40 } });
      await open(lab, file);
      const page = lab.page;
      const b = await canvasBox(page);
      for (let i = 0; i < 3; i++) {
        await dragPage(page, { x: b.x + b.width - 80, y: b.y + 60 }, { x: -700, y: 0 });
      }
      const before = await view(page);
      const result = await runCli(["study", "check", file, "vectors", "--type", "quiz", "Which move goes right?", "--options", "(1, 0)|(-1, 0)"]);
      expect(result.code).toBe(0);
      const m = resolveModel(parse(readFileSync(file, "utf8")).doc);
      const question = [...m.nodes.values()].find((n) => n.kind === "Check")!;
      const marker = await until("the offscreen question's directional arrow", () =>
        page.evaluate((id) => window.__lorenTest?.attentionMarkerRect(id) ?? null, question.id));
      expect(await view(page)).toEqual(before);
      expect(await page.locator(".sp-qpill").count()).toBe(0);
      expect(marker.x).toBeGreaterThanOrEqual(b.x);
      expect(marker.x + marker.w).toBeLessThanOrEqual(b.x + b.width);
      expect(marker.y).toBeGreaterThanOrEqual(b.y);
      expect(marker.y + marker.h).toBeLessThanOrEqual(b.y + b.height);

      // Only the learner's arrow tap may bring the card into view.
      await tapRect(page, marker);
      await until("an explicit camera move", async () => {
        const now = await view(page);
        return now.x !== before.x || now.y !== before.y ? now : null;
      });
      await tapRect(page, await partRect(page, question.id, "option:0"));
      await canonical(file, 'reply: "(1, 0)"');
      await page.waitForFunction((id) => !window.__lorenTest?.attentionMarkerRect(id), question.id);
    } finally {
      await lab.close();
    }
  },
  90_000,
);

test(
  "7e: long choices wrap on a phone and every line remains tappable",
  async () => {
    const lab = await newLab({ touch: true, viewport: { width: 390, height: 844 } });
    const options = [
      "AI accountability: if AI writes the code, who must explain it? — ai_policy.md",
      "WebSockets: why might a connected client receive no broadcast? — bridgetest.ts",
      "Probability: why can a positive test still be misleading?",
      "AReallyLongUnbrokenFilenameThatMustWrapWithoutBeingSqueezedIntoOneLine.ts",
    ];
    try {
      for (const kind of ["ask", "Check"]) {
        const field = kind === "ask" ? "prompt" : "ask";
        const file = writeSpace(lab.home, `${kind}-long.space`, `space "Readable choices"
use study
node choices: ${kind} "Choose a starting puzzle" {
  ${field}: "Which would you like to explore? These choices should stay readable at normal text size."
  options: ${JSON.stringify(options)}
  ${kind === "Check" ? "type: quiz; status: open" : "by: omp"}
}
`);
        // Even an old, manually shortened card must grow rather than squeeze or hide its choices.
        writeLayout(file, { choices: { x: 0, y: 0, w: 250, h: 80 } });
        await open(lab, file);
        const page = lab.page;
        const camera = await view(page);
        const cardRect = await nodeRect(page, "choices");
        const rows: Rect[] = [];
        for (let i = 0; i < options.length; i++) rows.push(await partRect(page, "choices", `option:${i}`));
        for (let i = 0; i < rows.length; i++) {
          expect(rows[i].h / camera.k).toBeGreaterThan(30);
          expect(rows[i].x).toBeGreaterThanOrEqual(cardRect.x);
          expect(rows[i].y + rows[i].h).toBeLessThanOrEqual(cardRect.y + cardRect.h);
          if (i) expect(rows[i].y).toBeGreaterThan(rows[i - 1].y + rows[i - 1].h);
        }
        await until("the measured card height persisted", () => {
          const h = readLayout(file)?.nodes.choices?.h;
          return h && h > 80 ? h : null;
        });
        // Tap the bottom line, away from the radio circle and the option's first line.
        await page.mouse.click(rows[2].x + rows[2].w / 2, rows[2].y + rows[2].h - 5);
        await canonical(file, `reply: ${JSON.stringify(options[2])}`);
      }
    } finally {
      await lab.close();
    }
  },
  90_000,
);

// ---------------------------------------------------------------- 8. source-local requests

test(
  "8: requests persist below their source and external answers update the same reply",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "requests.space", `space "Requests"\nnode a: note "Keep my title" { body: "A fair red coin and fair blue coin." }\n`);
      writeLayout(file, { a: { x: 0, y: -180, w: 280, h: 180 } });
      await open(lab, file);
      const page = lab.page;
      await tapRect(page, await nodeRect(page, "a"));
      await command(page, "Ask omp");
      await page.locator(".sp-composer-ta").fill("Compare exactly one head with two heads.");
      const before = await view(page);
      await page.locator(".sp-composer-send").click();
      let replyId = "";
      await until("the saved response box", () => {
        const m = resolveModel(parse(readFileSync(file, "utf8")).doc);
        replyId = [...m.nodes.values()].find((n) => n.kind === "CanvasReply")?.id ?? "";
        return replyId;
      });
      const log = join(lab.home, ".fake-omp-messages.jsonl");
      await until("the explicit request reaches the agent", () => readText(log)?.includes("Compare exactly one head with two heads."));
      const m = resolveModel(parse(await canonical(file)).doc);
      const reply = m.nodes.get(replyId)!;
      const promptId = m.edges.find((edge) => edge.to === replyId)?.from;
      expect(promptId).toBeTruthy();
      expect(m.edges.some((edge) => edge.from === "a" && edge.to === promptId)).toBe(true);
      const layout = readLayout(file)!;
      expect(layout.nodes[promptId!].y).toBeGreaterThan(layout.nodes.a.y);
      expect(layout.nodes[replyId].y).toBeGreaterThan(layout.nodes[promptId!].y);
      expect(reply.fields.find(([key]) => key === "status")?.[1]).not.toEqual({ sym: "done" });
      expect(await view(page)).toEqual(before);

      // Exercise the same external writer used by the real agent; the fake transport does not produce answers.
      const result = await runCli(["apply", file, JSON.stringify({
        op: "setNode", id: replyId, label: "Count pairs",
        fields: { body: "HT and TH are distinct outcomes; each is as likely as HH.", status: { sym: "done" }, error: null },
      })]);
      expect(result.code).toBe(0);
      await clickFit(page);
      await tapRect(page, await nodeRect(page, replyId));
      await until("the response update reaches the canvas", async () => (await card(page).locator(".co-context-title").textContent()) === "Count pairs");
      expect(await page.locator(".sp-chat").isVisible()).toBe(false);
      expect(resolveModel(parse(await canonical(file)).doc).nodes.get("a")?.label).toBe("Keep my title");
    } finally {
      await lab.close();
    }
  },
  90_000,
);

// ---------------------------------------------------------------- 9. the desk

test(
  "9: omp's desk cards sit next to their node; ticking and answering reach it",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "desk.space", `space "Desk"\nuse software\n\nnode db: Store "Postgres"\n`);
      writeLayout(file, { db: { x: 0, y: 0 } });

      const todo = await runCli(["desk", "put", file, "todo", "Migrate", "--on", "db", "--steps", "[ ] move schema @omp|[ ] write script @sabetay"]);
      expect(todo.code).toBe(0);
      const todoId = todo.out.trim();
      const ask = await runCli(["desk", "put", file, "ask", "Which database?", "--on", "db", "--options", "Postgres|SQLite"]);
      expect(ask.code).toBe(0);
      const askId = ask.out.trim();
      expect(todoId.startsWith("t_")).toBe(true);
      expect(askId.startsWith("a_")).toBe(true);

      await open(lab, file);
      const page = lab.page;
      const db = await nodeRect(page, "db");
      const todoRect = await nodeRect(page, todoId);
      const askRect = await nodeRect(page, askId);
      // autoPlace put both cards beside the node they are about
      for (const r of [todoRect, askRect]) {
        const d = Math.hypot(r.x + r.w / 2 - (db.x + db.w / 2), r.y + r.h / 2 - (db.y + db.h / 2));
        expect(d).toBeLessThan(600);
      }

      // the user ticks the first step, then answers the ask card by picking an option
      await tapRect(page, await partRect(page, todoId, "step:0"));
      await tapRect(page, await partRect(page, askId, "option:0"));

      const text = await canonical(file, "[x] move schema @omp", "answered: true", "seen: false");
      expect(text).toContain("[ ] write script @sabetay");
      const model = resolveModel(parse(text).doc);
      expect(model.nodes.get(askId)?.fields.find(([k]) => k === "reply")?.[1]).toBe("Postgres");

      // omp heard both moves in one burst, through the space's own agent
      const log = join(lab.home, ".fake-omp-messages.jsonl");
      const heard = await until("the fake omp to hear the Desk: message", () => {
        const all = readText(log);
        return all && all.includes("Desk:") && all.includes(`ticked step 1 of todo ${todoId}`) && all.includes(`answered ask ${askId}`) ? all : null;
      }, 20_000);
      expect(heard).toContain("[Space ~/desk.space]");

      // the answered ask is a finished card: faint and smaller in place (a tap opens it full size)
      await until("the finished ask to shrink", async () => {
        const now = await nodeRect(page, askId);
        return now.w < askRect.w * 0.9 ? now : null;
      });
      // the todo still has an open step, so it keeps its size
      expect((await nodeRect(page, todoId)).w).toBeCloseTo(todoRect.w, 0);
    } finally {
      await lab.close();
    }
  },
  90_000,
);

// ---------------------------------------------------------------- 10. canvas-only workflows

function canvasCommand(page: Page, name: string | RegExp) {
  return page.getByRole("button", { name, exact: typeof name === "string" })
    .or(page.getByRole("menuitem", { name, exact: typeof name === "string" }));
}

test(
  "10: study doors, written answers and next-step requests stay on the canvas by default",
  async () => {
    const lab = await newLab({ touch: true, viewport: { width: 390, height: 844 } });
    try {
      const file = writeSpace(lab.home, "immersive-study.space", `space "Study"
use study
node subject: Subject "Study" { strictness: normal; mode: plan }
node vectors: Concept "Vectors" { progress: known }
node door_next: Door "?" { teaser: "What changes next?"; leads: "next" }
node check_one: Check "Your reasoning" { ask: "What would you try?"; type: explain; status: open }
vectors -opens-> door_next
check_one -checks-> vectors
`);
      writeLayout(file, {
        subject: { x: -240, y: -160 }, vectors: { x: 0, y: 0 },
        door_next: { x: 0, y: 200 }, check_one: { x: 360, y: 0, w: 250, h: 200 },
      });
      await open(lab, file);
      const page = lab.page;
      expect(await page.locator(".sp-chat").isVisible()).toBe(false);

      await tapRect(page, await nodeRect(page, "door_next"));
      expect(await canvasCommand(page, "Open this door").locator(".co-label").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await canvasCommand(page, "Open this door").click();
      const log = join(lab.home, ".fake-omp-messages.jsonl");
      await until("the door request to reach omp without opening chat", () => {
        const text = readText(log);
        return text?.includes("Open door door_next") ? text : null;
      }, 20_000);
      expect(await page.locator(".sp-card").isVisible()).toBe(false);
      expect(await page.locator(".sp-chat").isVisible()).toBe(false);
      expect(await page.locator(".ch-composer").count()).toBe(0);

      await canvasCommand(page, "Space actions").click();
      await canvasCommand(page, "Fit all").click();
      await tapRect(page, await nodeRect(page, "check_one"));
      await tapRect(page, await partRect(page, "check_one", "reply"));
      const input = page.locator("textarea:visible");
      await input.fill("I would compare a counterexample.");
      await canvasCommand(page, "Send").click();
      await canonical(file, 'reply: "I would compare a counterexample."');
      expect(await page.locator(".sp-chat").isVisible()).toBe(false);

      await canvasCommand(page, "Space actions").click();
      await canvasCommand(page, "What's next?").click();
      await until("the next-step action to reach omp", () => {
        const text = readText(log);
        return text?.includes("What's next?") ? text : null;
      }, 20_000);
      expect(await page.locator(".sp-chat").isVisible()).toBe(false);
    } finally {
      await lab.close();
    }
  },
  90_000,
);

test(
  "11: long-press asks inline, cancellation sends nothing and reload stays canvas-first",
  async () => {
    const lab = await newLab();
    try {
      const file = writeSpace(lab.home, "inline.space", `space "Inline"\nuse software\nnode alpha: Service "Alpha"\n`);
      writeLayout(file, { alpha: { x: 0, y: -120 } });
      await open(lab, file);
      const page = lab.page;
      const rect = await nodeRect(page, "alpha");
      await hold(page, { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
      const editor = page.locator("form.sp-composer");
      await editor.waitFor({ state: "visible" });
      await page.mouse.up();
      await editor.locator(".sp-composer-ta").fill("An unsent question.");
      expect(await page.locator(".sp-card:visible, .sp-chat:visible, .sheet:visible").count()).toBe(0);
      await editor.locator(".sp-composer-ta").press("Escape");
      expect(await editor.count()).toBe(0);
      expect(readText(join(lab.home, ".fake-omp-messages.jsonl"))).toBeNull();
      expect(resolveModel(parse(await canonical(file)).doc).nodes.size).toBe(1);
      await page.reload();
      await waitReady(page);
      expect(await page.locator(".sp-chat").isVisible()).toBe(false);
      expect(await page.getByRole("button", { name: "Add", exact: true }).filter({ visible: true }).count()).toBe(1);
      expect(await page.getByRole("button", { name: "Exit canvas-only mode", exact: true }).count()).toBe(0);
    } finally {
      await lab.close();
    }
  },
  90_000,
);
