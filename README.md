<div align="center">

<img src="docs/logo.svg" width="84" alt="Loren Space map logo">

# Loren Space

**Map a project or study topic on a live canvas, backed by plain text.**

Define your own node and link kinds in a `.space` file. Edit the map in your browser, or on your phone with DevDeck+. omp can read and grow the same map through the `loren` CLI and the `loren-space` skill.

![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white) ![Bun](https://img.shields.io/badge/runtime-Bun-f9f1e1?logo=bun&logoColor=black) ![Canvas](https://img.shields.io/badge/browser-Canvas%202D-36816c)

<img src="docs/screenshots/bookmark-space.png" width="820" alt="Loren’s browser canvas showing a bookmark app map with custom nodes, labeled links, a checklist and a note">

<sub>Actual Loren browser canvas with an example bookmark app map. The cards and checklist are example data.</sub>

</div>

---

## What you get

- **Maps you can read in a text editor.** Keep nodes, links and their kinds in `.space`; box positions live separately in `.space.layout`. See the [format guide](FORMAT.md) or run `loren guide`.
- **A shared canvas.** Edit on the web, from the CLI or with omp and see the map change live. Use DevDeck+ for the optional phone canvas; the local companion checkout is `../devdeck-plus`.
- **A desk and a study space.** Keep tasks, questions and notes beside your map. In [study mode](STUDY.md), answer and review questions on the canvas.

## How it works

```mermaid
flowchart LR
  you(("You<br/>map or study"))
  canvas(("Canvas<br/>browser or phone<br/>shows the space"))
  you -->|"add a box"| canvas
  space(("Space file<br/>plain text<br/>stores the graph"))
  canvas -->|"save edits"| space
  space -.->|"live changes"| canvas
  agent(("omp<br/>Loren CLI<br/>works on boxes"))
  canvas -->|"ask about box"| agent
  agent -->|"write response"| space
```

## Quick start

### Prerequisites

- Linux or macOS
- [Bun](https://bun.sh)
- omp for the agent side (skill, `/space`, the canvas chat)
- DevDeck+ (optional): the phone canvas

### Install

```sh
git clone https://github.com/seros-cimenstein/loren_ai.git
cd loren_ai
./install.sh
```

`install.sh` installs the dependencies (`bun install`), links `loren` into `~/.local/bin`, the skill into
`~/.omp/agent/skills/loren-space` and the omp extension into `~/.omp/agent/extensions/loren`
(`PI_CODING_AGENT_DIR` moves the omp folder), and makes `~/spaces`. Update with `git pull` (and `./install.sh`
again when dependencies changed); `./install.sh uninstall` removes the links (your spaces stay).

### Open a space

```sh
loren new ~/spaces/bookmarks.space --title "Bookmarks" --pack software
loren serve --open ~/spaces/bookmarks.space
```

Use the URL printed by the server if the browser does not open. To work with an active omp session instead, run `/space` inside that session.

## Commands and local settings

- `/space` in omp: opens this session's space (`~/spaces/<project>/<session id>.space`, made on first use; an
  older space named after the first 8 characters of the id is still found) in the browser, with this omp session
  as its agent; with DevDeck+ running, the phone opens it too. When omp asks for a tool approval in that session,
  the browser shows a card without buttons ("Waiting for approval in the terminal"): omp's extension API cannot
  answer an approval, so you answer it in the terminal and the card goes away.
- `loren serve [--port N] [--open FILE]`: the browser canvas on `http://127.0.0.1:7357` (next free port when
  taken). One server per user, even when two start at once; it listens on this computer only and needs the token
  in the URL it prints. Chat with no `/space` session bound starts `omp --mode rpc-ui` in the space's `root`; the
  chat history is kept in `~/.local/state/loren/chats/` and comes back after a restart.
- `loren desk put|step|answer|strike|status ...`: the desk cards (below).
- `loren new|show|apply|check|tidy|mermaid|study ...`: see `loren guide`.

## Working on the canvas

**Add a box.** Add creates a blank box immediately, without a card-type menu or property form.
Write or paste into its inline editor; save does not contact the agent. A title is optional: leave **agent picked**
for the agent to name the box after reviewing its content, or supply a title to keep.

Long-press a box, or use its visible **Ask** action, to write a contextual request directly beneath it. Sending
keeps the prompt and a connected response box on the same canvas. Queued, working and failed requests stay local;
failed requests offer retry. The agent writes its answer into the response box, rather than a hidden chat transcript.
Follow-up questions use the same interaction. New responses do not pan or zoom the canvas.

Study questions keep their tappable choices, written answers and feedback on the canvas. Selection actions remain
compact; there is no persistent chat drawer or node-detail sheet in this flow. Existing node kinds and study
evidence are preserved internally. An existing sub-space link can still be opened explicitly; asking about a box
does not create or enter a sub-space.

**The desk.** Existing `todo`, `ask`, `finding`, `decision` and `risk` cards still work, including tickable steps,
answers and source links. `loren desk put` remains available to agents and CLI users; learners need not choose a
card kind before adding material. Space actions retain navigation, drawing, study settings and advanced tools.

## Project layout

| Path | What it does |
|---|---|
| [`bin/loren.ts`](bin/loren.ts) | CLI for creating, editing, checking and serving spaces |
| [`src/spacedoc.ts`](src/spacedoc.ts) | `.space` parser, writer and graph operations |
| [`src/canvas/`](src/canvas/) | Shared canvas for the browser and DevDeck+ |
| [`src/server/`](src/server/) and [`web/`](web/) | Local server and browser app |
| [`omp-ext/loren/`](omp-ext/loren/) and [`skill/`](skill/) | `/space` and the agent workflow |

Design and implementation: [docs/PROJECT.md](docs/PROJECT.md).

## Development checks

```sh
bun test src        # logic
bun run e2e         # browser scenarios (Playwright, Chromium)
bun run e2e:live    # the same with the real omp (needs omp and loren on PATH); before a round counts as done
bunx tsc -p .       # types
```
