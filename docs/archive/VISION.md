# Loren Space: what it should feel like (exploration)

Status: a conversation draft. It tries to put into words something that is not said yet. Nothing here is decided.

## The itch

Today a space is **a schema**: typed boxes, typed arrows, a layout algorithm. That is what UML and Mermaid already do. It is useful, but it is *a picture of a structure*, and it is not what you have in mind.

What "a schema" lacks, in one line each:

| A schema is... | What it is missing |
|---|---|
| Boxes with labels | **Stuff**: notes, code, images, PDFs, sketches, answers, the actual material |
| Meaning only through arrows | **Place**: near/far, clusters, regions, "over here is the messy part" |
| One flat level | **Depth**: zoom out to the big picture, zoom into a box and find a whole world |
| A frozen drawing | **Life**: things that are running, failing, done, changing *now* |
| Something you look at | **A place you work and think in**, together with omp |
| A result | **A story**: how it grew, why, in what order to learn it |

## Ten directions, ELI5 first

Each one is a different answer to "more than a diagram". They mix. Pick the ones that make you say *yes, that*.

### 1. A desk, not a diagram (spatial canvas)
**ELI5:** an endless table where you throw everything: sticky notes, screenshots, code snippets, a PDF page, a sketch. Arrows are optional; *where* things sit says what belongs together.
**Feels like:** Heptabase, Kinopio, Muse, a big whiteboard.
**omp's part:** drops what it finds (a function, an error, a doc paragraph) as cards near what they relate to.

### 2. Infinite zoom (semantic zoom, spaces inside spaces)
**ELI5:** Google Maps for ideas. Far away you see continents (the project's big parts); zoom in and a box opens into its own space (modules → files → functions → lines, or a topic → subtopics → examples).
**Feels like:** Prezi, zoomable UIs, a fractal.
**omp's part:** builds the inner levels when you zoom into something it has not drawn yet.

### 3. A living map (the project, live)
**ELI5:** the diagram is connected to the real thing. A service box glows red when its tests fail, a task fills up as it gets done, a file box shows "changed 2 min ago", the box omp is working on right now pulses.
**Feels like:** a mission-control screen, a digital twin.
**omp's part:** the map *is* the view of what omp and the project are doing.

### 4. A thinking surface you share with omp
**ELI5:** instead of a chat log scrolling away, the conversation leaves things on the table: omp's plan as cards, open questions as pins, decisions as stamps, its findings placed next to what they are about. You move, cross out, and connect them; it reads that back.
**Feels like:** pair-thinking at a whiteboard.
**omp's part:** a second hand on the same table, not a separate chat.

### 5. A story that plays (walkthroughs and history)
**ELI5:** press play and the space explains itself: it zooms to part A, highlights it, says why, moves on to B. Or scrub a timeline and watch the project grow from day 1.
**Feels like:** a guided tour, an explainer video built from your own map.
**omp's part:** writes the tour; you can ask "walk me through the auth flow".

### 6. Explorables (learning by poking)
**ELI5:** a node is not only text: it is a little interactive thing. Drag a vector and watch the span change; change an input and see which parts of the system it touches.
**Feels like:** Bret Victor's explorable explanations, 3Blue1Brown you can touch.
**omp's part:** builds the small interactive widget for a concept you are learning.

### 7. Many lenses, one world
**ELI5:** the same things seen as a map, a timeline, a board of columns, a table, an outline, a learning path. Switching lenses does not copy anything; it is the same world from another angle.
**Feels like:** Notion databases with views, but spatial.

### 8. Drawn, not generated (expressive visuals)
**ELI5:** it looks like something a person drew: hand-drawn strokes, icons, pictures, colour zones, big and small text, your own handwriting next to omp's tidy boxes.
**Feels like:** Excalidraw, a notebook page, a sketchnote.

### 9. A memory palace (places you return to)
**ELI5:** each project or subject is a room you walk back into. Things stay where you left them, so you *remember by place*: "the parser stuff is up-left, near the red note".
**Feels like:** a physical workshop, a study corner.

### 10. Missions on the map (doing, not only describing)
**ELI5:** you draw what you want (a new box "rate limiter" linked to "API"), and that drawing *is* the task: omp builds it in the code and the box turns from dashed (planned) to solid (done).
**Feels like:** planning by drawing; the map is the plan.

## Questions that would pin it down

1. When you imagine opening it, what is the **first thing you see**? A map? Your desk? What omp is doing?
2. Is the main feeling **understanding** (see a whole thing clearly), **thinking** (work through a problem), **doing** (drive the work), or **learning** (master a subject)?
3. What goes on it besides boxes: **notes, code, images, PDFs, handwriting, live status**?
4. Should omp be **a drawer of maps**, **a co-worker at the table**, or **a guide who tours you**?
5. Is there a moment you remember where you thought "I wish I could see this like..."? That moment is the best spec.

## What exists that each direction can grow from

| Direction | Starting point in today's code |
|---|---|
| Desk (1) | `note` kind, free placement, frames as regions |
| Zoom (2) | frames; a node could point to another `.space` |
| Living map (3) | `space_changed` push, the space's own omp terminal |
| Shared surface (4) | the chat drawer, selection-aware messages |
| Story (5) | layout + selection + camera moves (`reveal`, `fit`) |
| Lenses (7) | one model (`spacedoc.ts`), many renderers possible |
| Missions (10) | `status` fields, "Work on this in the code" |

---

## Your answers (round 1)

- All ten directions resonate. The main feeling is all four at once: understanding, thinking, doing, learning. omp should be all three roles: map-maker, co-worker, guide.
- **8 → 10:** a hand-drawn sketch can be turned into a mission when you want (draw it loosely, then say "build this").
- **9:** the memory palace is the Obsidian-like graph Ompsidian already draws (`../ompsidian`; DevDeck+ Workspace uses it).

"All of it" is the real answer, so the job is a shape that holds all ten without becoming a pile of features.

## The shape that holds it all: a world you think in

**One sentence:** Loren is an **atlas of rooms**. Each room is a **desk** where you, omp and the real project share one surface, at **any depth** and **any moment in time**.

ELI5, one level at a time:

1. **The atlas** (9): the Ompsidian-style graph of everything: projects, subjects, sessions. Each dot is a room. You fly over it and land in one.
2. **The room** (1, 8): an endless desk. On it lies *stuff*, not only boxes: notes, code, images, PDF pages, your handwriting, omp's tidy cards. Place means something.
3. **Depth** (2): any card can be a door. Zoom into it and you are in a smaller room inside (the parser inside the project, the theorem inside the chapter).
4. **Life** (3, 6): some cards are windows onto real things: tests, git changes, what omp is doing right now, a little interactive model you can poke.
5. **omp at the desk** (4): its plans, questions, findings and decisions land on the desk as cards. As a map-maker it draws, as a co-worker it moves and comments, as a guide it walks you through.
6. **Intent becomes action** (8 → 10): a sketch or a dashed card is a wish. Say "build this" and it becomes a mission; it turns solid when done.
7. **Time** (5): every room remembers how it changed. Scrub it back, or press play for a guided tour.
8. **Lenses** (7): the same room as a map, a timeline, a board, a table, an outline or a learning path.

What stays the same everywhere: **one world, one file format, one omp per room**. Each direction is a way of being in that world, not a separate feature.

### What changes from today

| Today | In the world |
|---|---|
| A space = one diagram | A space = one room; rooms link into an atlas |
| Nodes are typed boxes | Cards of any material; typed boxes are one kind of card |
| Arrows carry meaning | Place, nesting, zones and arrows all carry meaning |
| Layout by algorithm | Your placement first; tidy is a tool, not the default |
| Chat beside the diagram | omp's work appears on the desk |
| A static file | A file with history (git-like timeline of the room) |

### A build order that unlocks the most, earliest

| # | Step | Directions it opens |
|---|---|---|
| 1 | **Cards with material**: note, image, code, link as cards; free size; a sketch layer (finger ink). **Built** (PDF pages not yet) | 1, 8 |
| 2 | **Doors**: a card opens a sub-room (its own `.space`); zoom in/out with a breadcrumb | 2 |
| 3 | **omp on the desk**: plan/question/finding/decision cards from omp, placed near what they are about | 4 |
| 4 | **Sketch → mission**: select a sketch or dashed card, "build this"; dashed → solid with status | 8 → 10 |
| 5 | **Live cards**: tests, git status, "omp is working here" pulse | 3 |
| 6 | **Atlas**: Ompsidian's graph as the way in; each project/subject node opens its room | 9 |
| 7 | **Time**: room history and tours | 5 |
| 8 | **Lenses**, then **explorables** | 7, 6 |

Study mode ("fog and fringe": a hidden plan, teaser doors, gates at your own strictness, curiosity trails,
wonders and far neighbours, a trail of what you lit) is designed and researched in `STUDY.md`; it grows
directions 2, 5, 6 and 9 for learning.
