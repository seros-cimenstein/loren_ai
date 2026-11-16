# The `.space` format

A space is one text file (`name.space`) holding the meaning of a diagram: kinds, nodes, links and frames.
Where the boxes sit is kept apart in `name.space.layout` (JSON written by the canvas), so moving a box never changes the `.space` file.

## Statements (one per line, `;` also separates)

```
space "Auth system"                      # title
root "~/projects/auth"                   # the project folder this space describes (optional)
use software, study                      # starter packs: software, project, study

kind Queue {                             # your own node kind
  shape: store                           # box round circle diamond hex note store pill
  color: c4                              # c1..c6 muted accent success warning error
  fields {
    broker: enum(kafka, nats)!           # ! = required (a warning when missing)
    retention: number
  }
}
link publishes { arrow: open; style: dashed; to: [Queue] }
                                         # arrow: filled open none diamond
                                         # style: solid dashed dotted
                                         # from/to: allowed kinds (warning otherwise)
                                         # acyclic: true (warning on a cycle); color: like kinds
                                         # route: curved straight orthogonal (how these links are drawn)

node api: Service "Auth API" { owner: "sabetay"; lang: "go" }
node q: Queue "Login events" { broker: nats }
node idea "Rate limit per user?"         # no kind = note

api -publishes-> q                       # typed link
api --> idea "maybe"                     # plain link with a label

frame identity "Identity" { api q }      # group; members may be frames
```

- Ids: a letter or `_`, then letters, digits, `_`. Keywords (`space root use kind link node frame true false`) cannot be ids.
- Values: `"text"`, `"""multi-line text"""`, numbers, `true`/`false`, bare words (enum values, node refs), lists `[a, "b", 3]`.
- Field types: `text md number bool enum(a, b) list ref url code date`.
- `#` starts a comment. Comments above or after a statement stay with it when the file is reformatted; comments inside `{ }` are not kept.
- A file's own `kind`/`link` with a pack's name replaces the pack's one.

## Cards

A kind with a `card:` value (`note`, `image`, `code`, `link`, and the desk cards below) draws its nodes as cards
that show their material, not just a label. These built-in kinds are always available:

| kind | card | fields | shows |
|---|---|---|---|
| `note` | note | `body: md` | the label as a title, the body's text below |
| `image` | image | `src: text!`, `caption: text` | the picture at `src` (a path relative to the space file, `~/...` or absolute; no web URLs) |
| `code` | code | `body: code`, `lang`, `path`, `lines` | `body`, or lines `lines` (`"10-40"`) of the file at `path` (relative to the space file, `~/...` or absolute) |
| `weblink` | link | `url: url!`, `title: text` | the title and the site; *Open* on the phone opens it |

```
node why: note "Why a queue?" { body: """Logins spike at 9:00; the queue **smooths** them."""  }
node handler: code "Login handler" { path: "~/projects/auth/api/login.go"; lines: "40-75"; lang: "go" }
node shot: image "Login screen" { src: "auth.assets/login.jpg"; caption: "after the redesign" }
node rfc: weblink "OAuth spec" { url: "https://datatracker.ietf.org/doc/html/rfc6749" }
```

Pictures taken on the phone go next to the space, in `<name>.assets/`.

## Sub-spaces ("open inside")

Any node, whatever its kind, may carry the built-in `space` field: the `.space` file to open inside it. The
value is a path like a card's `src`/`path` — relative to the node's own `.space` file, `~/...` or absolute — and
may name any space, in this project or another one (the way to an atlas). It is text; a kind does not have to
declare it.

```
node api: Service "Auth API" { space: "auth/api.space" }
```

A node with a sub-space shows a badge on the canvas; *Open inside* enters it and the breadcrumb at the top leads
back. The first time a sub-space is made it goes next to the parent file, in a folder named after it, after the
node id: `<parent stem>/<node id>.space` (`auth.space` + `api` → `auth/api.space`, deeper
`auth/api/handler.space`), titled with the node's label and with the parent's `root` and packs. The file is only
checked on disk outside this format: `loren check` warns `space: file not found` with the node's line when the
path does not resolve, and the canvas shows a broken badge; a missing file never blocks the space itself. This is
not the study mode's `Door` (a fogged topic) — "door" is not used for sub-spaces.

## Layout, sizes, sketch and line style

`name.space.layout` holds positions (`nodes`: centre `x`, `y`, and `w`, `h` when a box or card was resized),
bend points for long links (`edges`, written by a tidy), the sketch layer (`ink`: freehand strokes, id ->
`{pts: [x0, y0, x1, y1, ...], color, w}` in space coordinates, drawn over everything), and
`routing`, the space's default line style: `curved` (default), `straight` or `orthogonal` (right-angled elbows).
A link kind's `route` wins over `routing`. `loren tidy FILE` (or *Tidy layout* on the phone) lays everything
out again in layers so that links cross as little as possible, keeping resized boxes' sizes; moving a box drops
the bend points of its links. The sketch is not moved by a tidy.

## Packs

| pack | kinds | links |
|---|---|---|
| software | Service Module Entity Actor Event Store | calls depends_on owns emits reads writes |
| project | Goal Task Milestone Risk Decision Person | blocks part_of owned_by decided_by |
| study | Concept Example Question Source Exercise | prereq_of explains example_of contradicts cites |

`note`, `image`, `code` and `weblink` (see Cards) and the five desk cards (see Desk cards) are always available. Study kinds carry `progress: enum(unseen, learning, known)`, which the canvas shows as a coloured dot.

## Desk cards (omp at the table)

Five cards are always available, in every space and without a pack: what omp leaves on the table while it works
(`loren desk`, `docs/PROJECT.md` "Akışlar" 9).

| kind | card | fields | shows |
|---|---|---|---|
| `todo` | todo | `steps: list`, `body: md` | the title and the steps, each with a tick box; a step's owner and date on the right, a late unticked step in red |
| `ask` | ask | `prompt: md!`, `options: list`, `select: enum(one, many)`, `reply: md`, `answered: bool` | the question, its options, the reply below |
| `finding` | finding | `body: md`, `source: text` (`path:lines`, `~/...` or a web address) | title, explanation, source |
| `decision` | decision | `chosen: md!`, `why: md` | title, the chosen thing, "Why:" below |
| `risk` | risk | `body: md`, `level: enum(low, medium, high)` | title, explanation; the colour follows `level` (low muted, medium warning, high error) |

All five also carry `by: enum(omp, user)` (who put the card), `struck: bool` (crossed out) and `seen: bool` (omp
has read the last change: the canvas writes `false` on every change the user makes, `loren desk status` writes
`true`). A step is a `steps` entry in the syntax `"[ ] text @owner ~YYYY-MM-DD"` (`[x]` when done; owner and date
optional), e.g. `steps: ["[x] Export the schema @omp", "[ ] Write the script @omp ~2026-12-01"]`.

The built-in `about` link joins a card to the node(s) it is about: dotted, no arrow (`r_lock -about-> db`), and
`autoPlace` puts the card next to them. A card about no node sits in the "Desk" frame (`desk`), made the first
time.

A card is *finished* when it is struck, when an `ask` is answered (`answered: true`), or when every step of a
`todo` is ticked (at least one step). Finished cards stay in place, drawn faint and smaller.

```
loren desk put FILE todo|ask|finding|decision|risk "label" [--on NODE,...] [--body "..."] [--steps "a|b|c"] [--why "..."] [--options "a|b|c"] [--many] [--level low|medium|high] [--source "path:lines"]
loren desk step FILE CARD N done|open    # 1-based
loren desk answer FILE CARD "text"       # ask: reply + answered
loren desk strike FILE CARD [--undo]
loren desk status FILE                   # open and unseen cards, with what they hold now; then seen
```

`put` creates the card with `by: omp` and `seen: true`, links every `--on` node with `about`, puts it in "Desk"
when there is no `--on`, and prints its id. `--body` is a `decision`'s `chosen` and an `ask`'s `prompt`; the
label is used when no body is given. Every write is canonical and places new nodes exactly like `loren apply`.

## Study mode

A study space (`use study`, one `Subject` node) is the learner's map: it holds only revealed `Concept`s,
fogged `Door`s, `Check`s, `Wonder`s and `Far` neighbours. The whole subject lives in a hidden plan file
next to it — `x.space` has `x.plan`, same format — which the phone never loads. The design, research and
the full loop are in [STUDY.md](STUDY.md); this is the short version.

```
loren study new FILE --subject "S" [--about "one line"] [--mode plan|grow] [--strictness gentle|normal|strict]
loren study status FILE            # settings, trail, learning, regions, doors, open checks, wonders, fringe
loren study fringe FILE            # plan concepts ready now: not revealed, plan prerequisites all known
loren study door FILE ID "teaser" [--from QUESTION]  # branch from a visible question when supplied
loren study reveal FILE ID [--from QUESTION]       # preserve the door's position and branch origin
loren study check FILE CONCEPT [--type explain|solve|apply|quiz|sketch] "question" [--options "a|b|c"]
loren study grade FILE CHECK passed|not_yet ["feedback"]
loren study pass FILE CONCEPT [--prior]   # the gate; then known + lit + order, prints finished regions and the new fringe
loren study wonder FILE "question"        # Wonder on the "Wonder wall" frame
loren study answer FILE WONDER "answer"
loren study far FILE CONCEPT "label" "body" [--from "field or person"]
```

- `study new` on an existing space turns it into a study space and creates the empty plan; it refuses when a
  `Subject` is already there. Plan concepts are made with `loren apply x.plan '{...}'` (`Concept` nodes,
  `prereq_of` links, small frames as regions).
- Links: `prereq_of` (concept -> concept, in both files), `opens` (concept -> door), `checks` (check -> concept).
- The gate (`pass`) counts passed `checks` linked to the concept: gentle 1, normal 2 of different types,
  strict 3 of different types incl. `apply` on two different days. `--prior` (known before the first chat)
  skips it. Gate values are not negotiable from chat.
- A region (frame) is done only when every concept in its plan frame is known; its id is then recorded once
  in the Subject's `done` list, and `status` reports done regions from that rule.
- Every write stays canonical and places new nodes in `FILE.space.layout`, exactly like `loren apply`.

## Checks

Errors (the canvas opens the file read-only until they are fixed): syntax, an id used twice, an unknown kind, link kind, pack or edge end, a frame containing itself.
Warnings (shown, never blocking): missing required fields, a value of the wrong type, fields the kind does not declare (the built-in `space` is allowed on every kind), `from`/`to` mismatches, cycles in `acyclic` links.

## The file lock

`loren` (including `loren study` and `loren desk`), `loren serve` and the DevDeck+ daemon can write one space at the same time, so
every read-modify-write of `NAME.space`, `NAME.space.layout` or `NAME.plan` happens while holding
`NAME.space.lock`: a file created with `O_CREAT|O_EXCL` that holds the writer's pid; one older than 5 s or whose
process is gone is taken over, and a busy space is retried every 50 ms for at most 2 s before the command reports
`space is busy` and exits 1. Writes stay atomic (tmp file + rename), so a reader never sees half a space, and the
canvas's `base` rev check runs inside the lock.

## Editing from an agent

Prefer `loren apply FILE 'OP'` over hand edits: it validates, keeps the file canonical and places new nodes in the layout.
OP is a JSON object or array of them:

```
{"op":"addNode","kind":"Service","label":"Billing","fields":{"owner":"me"}}   # id from the label unless "id" is given
{"op":"setNode","id":"api","label":"Auth API v2","fields":{"lang":"rust","old":null}}
{"op":"renameNode","id":"api","to":"auth_api"}
{"op":"deleteNode","id":"idea"}
{"op":"addLink","from":"api","to":"q","kind":"publishes","label":"on login"}
{"op":"setLink","from":"api","to":"q","kind":"publishes","label":null,"newKind":"emits","reverse":false}
{"op":"deleteLink","from":"api","to":"q","kind":"publishes"}
{"op":"addFrame","label":"Identity","members":["api","q"]}
{"op":"setFrame","id":"identity","members":["api"]}
{"op":"deleteFrame","id":"identity"}
{"op":"setKind","name":"Queue","props":{"shape":{"sym":"store"},"color":{"sym":"c4"}},"fields":[{"name":"broker","type":"enum","options":["kafka","nats"],"required":true}]}
{"op":"setLinkKind","name":"publishes","props":{"arrow":{"sym":"open"},"to":[{"sym":"Queue"}]}}
{"op":"deleteKind","name":"Queue"}  {"op":"deleteLinkKind","name":"publishes"}
{"op":"setTitle","title":"Auth"}  {"op":"setRoot","path":"~/projects/auth"}  {"op":"use","pack":"study","on":true}
```

In JSON, a bare word (enum value, shape, colour, node ref) is `{"sym":"word"}`; plain strings are quoted text.
Hand edits are fine too; run `loren check FILE` afterwards.
