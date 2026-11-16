# Loren Space

Plain-text `.space` diagrams for projects, codebases and study subjects, with node and link kinds you define
yourself. omp reads and grows them through the `loren` CLI and the `loren-space` skill; you see and edit them
live on a canvas in your browser (`loren serve`) and, with [DevDeck+](../devdeck-plus), on your phone.

- Format: [FORMAT.md](FORMAT.md) (also `loren guide`)
- Study mode: [STUDY.md](STUDY.md)
- Specification: [docs/PROJECT.md](docs/PROJECT.md)

## Prerequisites

- Linux or macOS
- [Bun](https://bun.sh)
- omp for the agent side (skill, `/space`, the canvas chat)
- DevDeck+ (optional): the phone canvas

## Install

```sh
git clone <repo> loren_ai && cd loren_ai && ./install.sh
```

`install.sh` installs the dependencies (`bun install`), links `loren` into `~/.local/bin`, the skill into
`~/.omp/agent/skills/loren-space` and the omp extension into `~/.omp/agent/extensions/loren`
(`PI_CODING_AGENT_DIR` moves the omp folder), and makes `~/spaces`. Update with `git pull` (and `./install.sh`
again when dependencies changed); `./install.sh uninstall` removes the links (your spaces stay).

## Use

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

On the canvas, **Open inside** on a node opens its sub-space (its `space` field, made on first use next to the
space at `<stem>/<node id>.space`); the breadcrumb at the top goes back. Each sub-space has its own omp.

**The desk.** omp leaves its work on the canvas as cards next to what they are about: `todo` (a plan whose steps
you tick, with owner `@name` and due date `~YYYY-MM-DD`), `ask` (a question you answer on the card), `finding`,
`decision` (what was chosen and why) and `risk` (low/medium/high). You can put the same cards from the add menu.
Whatever you do with a card (answer, tick, strike out, link, move) is sent to the space's omp as a `Desk: ...`
message; finished cards stay on the desk, drawn faint.

## Develop

```sh
bun test src        # logic
bun run e2e         # browser scenarios (Playwright, Chromium)
bun run e2e:live    # the same with the real omp (needs omp and loren on PATH); before a round counts as done
bunx tsc -p .       # types
```
