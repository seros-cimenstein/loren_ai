// Real-omp scenarios (docs/PROJECT.md "Test ve doğrulama": `bun run e2e:live`, L1–L4). Not part of `bun run e2e`;
// every build round runs it before it counts as done. The server starts the real `omp --mode rpc-ui` from PATH
// (no LOREN_OMP); without `omp` (or `loren`, which omp needs to write the space) the tests are skipped.
// Only structural results in the space file are checked: what the model says varies.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isFinished } from "../src/desk";
import type { ChatEvent, ServerMessage, UiAnswer, UiRequest } from "../src/protocol";
import { parse, resolve, type Model } from "../src/spacedoc";
import { connect, harness, until, type Harness, type TestClient } from "../src/server/testkit";

const LIVE = Bun.which("omp") !== null && Bun.which("loren") !== null;
const live = LIVE ? test : test.skip;
const MINUTES_5 = 5 * 60 * 1000;

let h: Harness;
let c: TestClient;
let file: string;
let root: string;

function model(): Model {
  return resolve(parse(readFileSync(file, "utf8")).doc);
}

/** Answers every approval/question card omp raises, so a real omp never waits for a person. */
function autoApprove(client: TestClient): void {
  client.ws.addEventListener("message", (event) => {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(String(event.data)) as ServerMessage;
    } catch {
      return;
    }
    if (msg.t !== "chat_event" || msg.ev.kind !== "ui_request" || msg.ev.request.readonly) return;
    const answer = answerFor(msg.ev.request);
    client.ws.send(JSON.stringify({ t: "chat_ui_answer", req: `auto-${answer.id}`, path: msg.path, answer }));
  });
}

function answerFor(r: UiRequest): UiAnswer {
  switch (r.method) {
    case "confirm":
      return { id: r.id, confirmed: true };
    case "select":
      return { id: r.id, value: r.options?.[0] ?? "" };
    case "ask":
      return {
        id: r.id,
        answers: (r.questions ?? []).map((q) => ({ id: q.id, selectedOptions: [q.options[q.recommended ?? 0]?.label ?? ""] })),
      };
    default:
      return { id: r.id, value: "ok" };
  }
}

/** A message as the canvas sends it: the space line first, then the request. */
function message(text: string, about?: string): string {
  return [`[Space ${file} · root ${root}]`, ...(about ? [`About: ${about}`] : []), text].join("\n");
}

async function send(text: string): Promise<void> {
  const r = await c.request({ t: "chat_send", path: file, text }, 60_000);
  if (r.t === "error") throw new Error(r.error);
}

beforeEach(async () => {
  if (!LIVE) return;
  h = await harness({ idleMs: 0 });
  root = join(h.home, "shop");
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "README.md"), "# Shop\n\nA tiny web shop: an HTTP API, a cart module and a Postgres database.\n");
  writeFileSync(join(root, "src", "api.ts"), "// HTTP API: GET /cart, POST /cart/items; uses cart.ts and the db\nexport {};\n");
  writeFileSync(join(root, "src", "cart.ts"), "// cart rules: totals, discounts\nexport {};\n");
  file = join(h.home, "shop.space");
  writeFileSync(file, `space "Shop"\nroot "${root}"\nuse software\nnode api: Service "Shop API" { path: "src/api.ts" }\n`);
  c = await connect(h.app);
  autoApprove(c);
  const sub = await c.request({ t: "chat_history", path: file });
  if (sub.t === "error") throw new Error(sub.error);
});

afterEach(async () => {
  if (!LIVE) return;
  await c.close();
  await h.cleanup();
});

live(
  "L1: a question about a node gets a non-empty answer in the drawer",
  async () => {
    const answered = c.waitFor(
      (m) => m.t === "chat_event" && m.ev.kind === "message" && (m.ev as Extract<ChatEvent, { kind: "message" }>).text.trim().length > 0,
      MINUTES_5,
    );
    await send(message("What does this node do? Answer in one sentence; do not change the space.", 'node api "Shop API" [Service]'));
    await answered;
  },
  MINUTES_5 + 30_000,
);

live(
  "L2: expand adds at least one node through loren apply",
  async () => {
    const before = model().nodes.size;
    await send(message("Expand: add the cart module and the database as nodes linked to it. Use loren apply.", 'node api "Shop API" [Service]'));
    await until(() => model().nodes.size > before, MINUTES_5);
    expect(model().nodes.size).toBeGreaterThan(before);
  },
  MINUTES_5 + 30_000,
);

live(
  "L3: asked to plan a job, omp leaves a todo card linked to the node by about",
  async () => {
    await send(
      message("Plan adding a discount code feature to this API. Put your plan on the desk as a todo card about this node.", 'node api "Shop API" [Service]'),
    );
    await until(() => {
      const m = model();
      return [...m.nodes.values()].some(
        (n) =>
          n.kind === "todo" &&
          n.fields.some(([k, v]) => k === "by" && JSON.stringify(v) === JSON.stringify({ sym: "omp" })) &&
          m.edges.some((e) => e.from === n.id && e.kind === "about"),
      );
    }, MINUTES_5);
  },
  MINUTES_5 + 30_000,
);

live(
  "L4: an ask card the user put on the desk gets answered with loren desk answer",
  async () => {
    const text = readFileSync(file, "utf8");
    writeFileSync(file, `${text}node a_db: ask "Database?" { prompt: "Which database does the shop use?"; by: user; seen: false }\na_db -about-> api\n`);
    await send(message('Desk: added ask a_db "Database?" (by user)'));
    await until(() => isFinished(model(), "a_db"), MINUTES_5);
    expect(isFinished(model(), "a_db")).toBe(true);
  },
  MINUTES_5 + 30_000,
);
