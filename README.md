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

**Canvas-first interaction.** Add creates a blank box immediately, without a card-type menu or property form.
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


## Develop

```sh
bun test src        # logic
bun run e2e         # browser scenarios (Playwright, Chromium)
bun run e2e:live    # the same with the real omp (needs omp and loren on PATH); before a round counts as done
bunx tsc -p .       # types
```
