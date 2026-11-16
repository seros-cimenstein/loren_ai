# Loren Space: draft v0

An infinite canvas for projects and learning. You invent your own diagram vocabulary, and omp works as a co-author that can read, build, explain and quiz from your diagrams.

Status: v1 built (see "Built so far" at the end); the rest is the plan.

---

## 1. ELI5

- **Space**: an endless sheet of paper. You can scroll and zoom forever.
- **Kind**: a stamp you design yourself, for example a "Service" stamp that is a blue box with *owner* and *port* written on it, or a "Concept" stamp that is a yellow circle.
- **Node**: one stamp pressed onto the paper.
- **Link**: a string tied between two stamps. Strings come in types you name yourself: "depends on", "teaches", "is part of".
- **Frame**: a box drawn around some stamps. Zoom into it and it opens up as a whole new sheet of paper.
- **Pack**: a box of stamps and strings you can hand to a friend, such as a "Software pack" or a "Study pack".
- **omp**: a helper sitting next to you. It can read the paper, add stamps, tidy them up, explain them, or cover the labels and quiz you.

UML gives you a fixed set of stamps and strict rules. Here **you make the stamps**, and rules are optional hints rather than errors.

---

## 2. "Like UML, but not UML"

| | UML | Loren Space |
|---|---|---|
| Vocabulary | Fixed (class, actor, component…) | User-defined **kinds** and **link kinds** |
| Strictness | Spec-enforced | Optional **rules** shown as soft warnings |
| Diagram types | Separate (class, sequence, activity…) | One graph with many **lenses** (canvas, outline, table, lanes) |
| Scope | Software | Software, projects, study, anything |
| Storage | Tool-specific / XMI | Plain text file you can diff in git, and the agent can edit it |

### Building blocks

- **Kind**: `name`, `shape` (box, round, circle, diamond, note, custom SVG), `color`, `icon`, and typed `fields` (`text`, `markdown`, `number`, `bool`, `enum`, `list`, `ref`, `code`, `link`/URL).
- **Link kind**: `name`, direction (`->`, `<->`, `--`), line style, arrowheads, label. Can optionally list which kinds it may connect (`from: [Lesson] to: [Lesson]`).
- **Node**: an instance of a kind. The built-in `note` kind is completely freeform.
- **Frame**: a group. It can collapse into a single node and expand into a nested space (semantic zoom).
- **Lens**: another way to view the same data:
  - canvas (default)
  - outline (tree)
  - table (all nodes of one kind with their fields as columns)
  - lanes (a sequence or timeline view)
  - path (a learning path ordered by "prerequisite" links)
- **Rule**: a soft check such as "every `Service` has an `owner`" or "no cycles in `prerequisite`". Breaking a rule shows a warning badge; nothing blocks you.
- **Pack**: a reusable bundle of kinds, link kinds, rules and lenses.

### Starter packs

| Pack | Kinds | Link kinds |
|---|---|---|
| Software (UML-lite) | Service, Module, Entity, Actor, Event, Store | depends on, calls, owns, emits, reads, writes |
| Project | Goal, Task, Milestone, Risk, Decision, Person | blocks, part of, owned by, decided by |
| Study | Concept, Example, Question, Source, Exercise | prerequisite of, explains, example of, contradicts |

---

## 3. File format (source of truth)

Each space is one text file, so you can diff it in git, omp can edit it, and no database is needed. Layout lives in a separate sidecar file, so dragging boxes around doesn't clutter the meaningful diffs.

```
auth.space          # semantic content: kinds, nodes, links
auth.space.layout   # positions, sizes, viewport (machine-written)
```

Sketch of the syntax (to be decided: a custom DSL, KDL, or YAML):

```
use pack "software"

kind Queue { shape: pipe; color: c4; fields { broker: enum(kafka, nats) } }
link publishes { arrow: open; style: dashed }

node api: Service "Auth API" { owner: "sabetay"; port: 8080 }
node db:  Store   "Users DB"
node q:   Queue   "Login events" { broker: nats }

api -calls-> db
api -publishes-> q

frame "Identity" { api db q }
```

Rules for this format:
- IDs are stable and written by humans; labels are free text.
- Unknown fields are kept, never dropped.
- Saving must be lossless: parse then print gives back the same file, comments included.

---

## 4. How omp fits

omp is the brain, the canvas is the body, and the file is the shared memory.

### Integration options

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. omp extension** (recommended first) | The extension registers tools (`space_read`, `space_apply`, `space_layout`, `space_quiz`) and a `/space` command that starts a local web server and opens the canvas in a browser. Browser and extension stay in sync over a WebSocket. | Lives inside the omp you already use; smallest build | Canvas is only up while an omp session runs |
| B. Standalone app embedding omp SDK | A Bun app calls `createAgentSession()` with canvas tools passed as `customTools` | One product with full control | More plumbing (auth, models, sessions) |
| C. App driving `omp --mode rpc` | The canvas app spawns omp and exposes canvas ops through `set_host_tools` | Process isolation, any language | JSONL protocol handling |

The file format is the same for all three, so we can start with A and move to B or C later without losing any work.

### Who writes the file

There must be **one writer**: the extension's server holds the document in memory.
- Browser edits are sent as ops to the server.
- Agent edits arrive as `space_apply` ops, never as raw file edits while the canvas is open.
- The server validates each op, applies it, saves the file and broadcasts the change to the browser.
- When the canvas is closed, the agent can edit the file directly with ordinary tools.

### Agent abilities

| Area | Abilities |
|---|---|
| Build | "Map this repo" (reads the code, creates Service/Module nodes); "turn this PDF/lecture into a concept map" |
| Shape | Invent a kind or pack from a description; auto-layout (ELK) |
| Explain | Explain the selected nodes or frame; summarize a frame into a single node |
| Check | Run the rules and suggest fixes |
| Teach | Quiz mode (hides labels or fields, asks you to fill them in); suggests the next concept along the prerequisite path |
| Export | Mermaid, SVG/PNG, a Markdown outline |

---

## 5. Education layer

- A **progress** state on each node: unseen, learning, known. Nodes are coloured by it.
- **Path lens**: a topological order over `prerequisite of` links, showing what to learn next.
- **Flashcards**: built from node fields (front = label, back = a chosen field), reviewed with spaced repetition.
- **Quiz mode**: the agent masks parts of the graph and you rebuild them; it grades the result.
- **Sources**: a `Source` node links to a PDF or URL, and the agent cites it.

---

## 6. Tech stack (proposed)

| Layer | Choice | Why |
|---|---|---|
| Runtime | Bun + TypeScript | Same as omp; needed for an extension |
| Canvas | React + **xyflow (React Flow)** | MIT license, custom node components, ports, edges |
| Freehand ink | perfect-freehand (later) | Sketching on top of nodes |
| Layout | ELK.js | Layered and orthogonal auto-layout |
| Parser | Hand-written or Chevrotain | Lossless round-trip |
| Sync | WebSocket, op log | Single writer, undo/redo |

Alternative: tldraw is a better fit for freeform drawing but needs a license for commercial use. Check the license before choosing it.

---

## 7. Phases

| # | Milestone | Done when |
|---|---|---|
| 0 | Format, parser and validator CLI | `loren check auth.space` passes and round-trips the file losslessly |
| 1 | Read-only viewer | Browser renders the file and reloads live when it changes |
| 2 | Editor | Create, drag, connect and edit fields; changes save back to the file |
| 3 | Kind editor | Design a kind (shape, colour, fields) in the UI |
| 4 | omp extension | `/space` opens the canvas; the agent adds nodes and they appear live |
| 5 | Packs and rules | Software, Project and Study packs with soft lint |
| 6 | Lenses | Outline, table and path views |
| 7 | Education | Progress, flashcards, quiz mode |
| 8 | Nesting and export | Frames as sub-spaces; Mermaid/SVG/Markdown export |

---

## 8. Risks

- **Scope creep**: it's easy to start rebuilding Figma or Miro. Mitigation: graph first, freehand drawing later.
- **Two writers**: the user and the agent edit at the same moment. Mitigation: a single-writer server and an op log.
- **Layout churn in git**: Mitigation: keep layout in the sidecar file.
- **DSL lock-in**: Mitigation: a lossless parser plus JSON export.
- **Agent edits that break the file**: Mitigation: `space_apply` validates before writing; invalid ops are rejected with the reason.

---

## 9. Open questions

1. Is it just you, or will others use it too? Real-time collaboration changes the architecture.
2. File syntax: a custom DSL, KDL, or YAML?
3. Which comes first: the software/project side or the study side?
4. Freehand drawing in v1, or only structured nodes and links?
5. Should the canvas live only inside omp (`/space`), or also run on its own?
6. Should spaces live inside each project repo, or in one central "brain" folder?

---

## Built so far (v1 + v2)

| Piece | Where | State |
|---|---|---|
| Format, parser/printer, packs, checks, ops, auto-layout, Mermaid export | `src/spacedoc.ts` (+ `bun test`) | done |
| `loren` CLI: check, fmt, new, show, apply, mermaid, packs, guide | `bin/loren.ts`, linked to `~/.local/bin/loren` by `install.sh` | done |
| omp skill `loren-space` | `skill/SKILL.md`, linked into `~/.omp/agent/skills` | done |
| Phone canvas editor (kinds, links, frames, packs, checks, progress, Ask omp) | DevDeck+ → overflow menu → Space | done |
| Daemon storage (`space_list/get/put/layout/delete`, rev checks) | `devdeck-plus/devdeck.py` | done |
| v2: `root` project folder; a dedicated omp terminal per space (`space_agent`); a collapsible chat drawer on the canvas; questions about the whole space or a multi-selection of nodes, links and frames (long-press); one-tap Explain/Expand/Work on it/Check against code; live push of PC edits (`space_watch` → `space_changed`, ~0.5 s) with glowing new nodes; "map the project now" on new spaces; a skill that maps codebases and builds in small steps | loren_ai + DevDeck+ | done |
| v3: open a space from any omp terminal (`/space` in omp on the PC, `/space` and the session menu on the phone) with that omp as its agent; the space chat is DevDeck's full chat window; resizable chat; crossing-minimising tidy layout (layered, bend points for long links, `loren tidy`); line styles curved/straight/elbows per space and per link kind | loren_ai + DevDeck+ | done |
| v4: one space per omp session, made on first use under `~/spaces/<project>/` with the session's folder as `root`; Space, the session menu, `/space` on the phone and `/space` in omp open it directly with that omp as its agent; the list of spaces and the New space sheet are gone | loren_ai + DevDeck+ | done |
| Lenses (outline, table, path), flashcards/spaced repetition, quiz grading, nested sub-spaces, freehand ink, PC browser view, real-time collaboration | — | next |

Decisions taken for v1 (open questions 1–6): single user; the file syntax is a small custom DSL; both modes are served by packs (no separate mode); there is no freehand drawing yet; spaces live in `~/spaces` (any `.space` file under home also opens); the canvas lives in DevDeck+ and omp edits through the CLI and skill. The canvas is a dependency-free 2D canvas inside DevDeck+'s web UI rather than React with xyflow (section 6), which matches how that app is built.

Decisions taken for v2: each space has its own omp terminal (reused, resumed if omp exited, switchable from the chat bar); project spaces live in `~/spaces/<project>/` and point at the code with `root`; the PC browser view comes later.
