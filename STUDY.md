# Study mode: research, design and implementation ("fog and fringe")

This is the one document for Loren Space's study mode: what the user asked for, the research behind
each choice (with links), the design, and how it is built (format, `loren study`, the phone, omp's skill).

What the user asked for: a study mode where
- the AI gates progress until it decides the learner understands, at a strictness the learner sets;
- the learner can branch off out of interest at any time;
- the whole subject's schema is never shown up front (it discourages);
- AI widens the learner's horizon instead of narrowing it;
- the tool makes people *want* to study.

## What research says

| Question | Finding | Source |
|---|---|---|
| Does AI narrow thinking? | MIT Media Lab EEG study (54 people, essay writing): ChatGPT users showed the weakest brain connectivity, recalled their own essays worse and felt less ownership. People who wrote unaided first and then got ChatGPT showed *more* engagement. Preprint, small sample, criticised on method. | [Kosmyna et al. 2025](https://arxiv.org/abs/2506.08872), [critique](https://arxiv.org/abs/2601.00856) |
| Does AI make ideas alike? | AI ideas made each story better but made all stories more similar to each other: individual gain, collective narrowing. | [Doshi & Hauser 2024, Science Advances](https://doi.org/10.1126/sciadv.adn5290) |
| Does AI tutoring help or hurt? | ~1000 high-schoolers: plain GPT-4 raised practice scores 48% but *lowered* the later exam without AI by 17%. A tutor that gave hints, not answers, removed the harm. | [Bastani et al. 2025, PNAS](https://doi.org/10.1073/pnas.2422633122) |
| Can AI tutoring beat class? | A carefully designed AI tutor (structured steps, no answer dumping) more than doubled learning gains vs. active-learning class at Harvard, in less time. | [Kestin et al. 2025, Sci. Reports](https://doi.org/10.1038/s41598-025-97652-6) |
| Gates that work | Mastery learning: check, feedback, correct, check again. +1 SD over normal class; tutoring with it +2 SD (small original studies). | [Bloom 1984](https://eric.ed.gov/?id=EJ303699) |
| Show only what is next | Knowledge Space Theory (ALEKS): track the set of topics you know; show only the *outer fringe*, the topics you are ready to learn now. | [ALEKS science](https://www.aleks.com/about/Science_Behind_ALEKS.pdf), [Falmagne & Doignon](https://escholarship.org/uc/item/94b9x5sw) |
| What makes curiosity | Curiosity comes from a *noticed* gap between what you know and what you want to know. | [Loewenstein 1994](https://doi.org/10.1037/0033-2909.116.1.75) |
| Does curiosity help memory? | In a curious state people remember the answer *and* unrelated things shown meanwhile better, a day later too. | [Gruber et al. 2014, Neuron](https://pubmed.ncbi.nlm.nih.gov/25284006/) |
| Try first, then be taught | Struggling with a problem before instruction beats instruction first (g = 0.36, up to 0.58 when done well), except for young children. | [Sinha & Kapur 2021](https://journals.sagepub.com/doi/pdf/10.3102/00346543211019105) |
| How interest grows | Four phases: triggered (a spark) → maintained (meaningful tasks) → emerging (you come back on your own) → well-developed. A spark alone fades without follow-up. | [Hidi & Renninger 2006](https://doi.org/10.1207/s15326985ep4102_4) |
| What keeps motivation | Autonomy (my choice), competence (I am getting better, right challenge), relatedness (someone with me). Pressure and rewards undermine it. | [Ryan & Deci 2020](https://doi.org/10.1016/j.cedpsych.2020.101860) |
| Where should curiosity go? | People steer toward activities where they are *improving fastest* (learning progress), not the easiest or hardest. Tutors that let learners choose among such options improved both results and motivation. | [Ten et al. 2021, Nat. Comms](https://www.nature.com/articles/s41467-021-26196-w), [ZPDES](https://arxiv.org/html/2402.01669v2) |

## Design: fog and fringe

1. **Hidden map, visible fringe.** omp keeps the whole subject in a private plan file (a knowledge space) the phone never shows. The space shows only what you know plus the *fringe*: the few topics you are ready for. Fringe topics show as fogged doors with a teaser question on them, never as a syllabus. Progress shows as "what is lit", never "x of N".
2. **Every topic opens with a puzzle, not a lecture.** omp asks first, you try (productive failure), then omp explains on top of your attempt. The teaser on the door is the curiosity gap.
3. **You first, then AI.** omp gives hints, never the finished answer (Bastani). You write your own explanation or attempt before omp adds its own (Kosmyna: brain-first then AI kept engagement).
4. **Gates.** A topic is *known* only when omp's check passes: explain it back, solve one, apply it somewhere new. Failing gives a hint and a different angle, not a "no". The learner sets the strictness:
   - *Gentle*: one check, omp may pass you on a good-enough answer.
   - *Normal*: two kinds of check (explain + solve).
   - *Strict*: three kinds incl. transfer, and a recheck on a later day.
5. **Curiosity trails are always open.** Any "what about...?" opens a side trail at once, gate or no gate. It lights up more of the map around you; it does not count as passing the main gate. Trails can grow into their own regions.
6. **Widen, do not narrow.** Now and then omp drops a *far neighbour* card: the same idea in another field, a person, a story, a surprising fact. Its job is to open horizons (against AI's homogenising pull).
7. **Interest first.** Start a subject from something the learner already cares about (their project, a question, a surprise), move to meaningful tasks, and notice when they come back on their own (Hidi & Renninger). Offer 2–3 next doors and let them choose, ranking by where they are improving fastest (learning progress).
8. **Memory (idea, not researched here).** Known topics could slowly dim over time and invite a quick recall to relight them.

## Decisions (round 2)

- **Hidden map:** start with a *rough plan* that adapts; also keep an *emergent* variant (no plan, grown as you go) as a second mode so both can be tried side by side.
- **Gate checks:** a mix (chat answers, quiz cards, sketching, voice), picked to fit the topic.
- **Strictness:** the AI decides at the gate; the learner sets how strict it is.
- **Peeking:** no full map; keep the learner encouraged instead (below).

## Research round 2: plan first or grow as you go?

| Finding | Source |
|---|---|
| Tutoring systems work well: median +0.66 SD over normal teaching (+0.50 pooled), step-based tutors +0.76. All of them run on a *prepared* model of the subject and adapt the path inside it. No study isolates "adaptive order" alone vs. fixed order. | [Kulik & Fletcher 2016](https://doi.org/10.3102/0034654315581420), [VanLehn 2011](https://www.public.asu.edu/~kvanlehn/Stringent/PDF/EffectivenessOfTutoring_Vanlehn.pdf) |
| ALEKS: a prepared map of prerequisites, but the learner only ever sees the next ready topics. | [ALEKS](https://www.aleks.com/about/Science_Behind_ALEKS.pdf) |
| ZPDES: an expert's rough graph of activities, then the system adapts by learning progress and lets the learner choose among a few: better results *and* more motivation than the expert's fixed sequence. | [ZPDES](https://arxiv.org/html/2402.01669v2) |
| A short *conceptual* frame before learning (what the subject is about, how the big ideas relate) helps a little (+0.21 SD). That is a frame, not a syllabus or topic list. | [Luiten et al. 1980](https://doi.org/10.3102/00028312017002211) |

**Answer:** rough plan + adaptive path + learner choice is the best-supported shape. The plan is a prerequisite graph, coarse at first and refined as the learner goes; curiosity trails get added to it when they appear. A purely emergent mode has no direct evidence for or against, so it is the experiment. Show one sentence of "what this subject is about" up front, never the map.

## Research round 2: keeping learners encouraged without the big map

| Finding | What it means here | Source |
|---|---|---|
| Children with *near* goals (6 pages a session) learned more, felt more capable and chose the subject in free time more than those with a far goal (all 42 pages). The far goal helped no more than no goal. | Show only the next small goals, never the size of the whole. | [Bandura & Schunk 1981](https://libres.uncg.edu/ir/uncg/f/D_Schunk_Cultivating_1981.pdf) |
| Effort speeds up as a goal gets close; a card with 2 of 12 stamps already given was finished faster than an empty 10-stamp card. | Make every region small and closable; start a region with what you already know already lit. | [Kivetz et al. 2006](https://doi.org/10.1509/jmkr.43.1.39) |
| Feedback helps on average, but 38% of feedback effects were *negative*, mostly when it pointed at the person rather than the task. | omp's gate feedback talks about the work ("this step skips X"), never about the learner ("you are bad at..."). | [Kluger & DeNisi 1996](https://doi.org/10.1037/0033-2909.119.2.254) |
| A one-hour "abilities can grow" lesson raised grades a little (+0.10 GPA) for lower achievers, more where peers welcome challenge. Small but real. | A failed gate says "not yet", shows what grew since last time. | [Yeager et al. 2019](https://doi.org/10.1038/s41586-019-1466-y) |
| Autonomy, competence and relatedness keep motivation; pressure undermines it. | You choose doors and strictness; you see your growth; omp is a companion, not an examiner. | [Ryan & Deci 2020](https://doi.org/10.1016/j.cedpsych.2020.101860) |

**Encouragement design:**
1. *Look back, not ahead*: a trail of what you lit up (and how), never "x of N" or what is left.
2. *Small regions*: each region is 3–7 topics, closed with a small celebration; then its own region (not the whole subject) can be seen whole.
3. *Endowed start*: a new subject opens with a short chat about what you already know; those topics start lit.
4. *Not yet*: a failed gate gives a new angle and a hint, says what is already right, and points at the task, not the person.
5. *Growth mirror*: now and then omp shows an early answer of yours next to a recent one.
6. *Companion*: omp learns alongside ("let's find out"), asks your opinion, and celebrates your detours.

## Curiosity: how the space sparks it and keeps it

| Finding | What it means here | Source |
|---|---|---|
| Curiosity comes from a gap you *notice* between what you know and what you want to know. | Doors carry a question, not a title. | [Loewenstein 1994](https://doi.org/10.1037/0033-2909.116.1.75) |
| Curiosity peaks when you are about half sure of the answer (~50% confidence); it is low when you have no idea and when you are sure. | omp aims teasers at "I think I know... maybe?"; it asks you to guess before it tells. | [Kang et al. 2009](https://www.cmu.edu/dietrich/sds/docs/loewenstein/WickCandleLearning.pdf) |
| In a curious state you remember the answer *and* what you saw around it better, a day later too. | Put the key idea right after the teaser, while you are curious. | [Gruber et al. 2014](https://pubmed.ncbi.nlm.nih.gov/25284006/) |
| People drift to what they are improving at fastest, not the easiest or the hardest. | Suggested trails are ranked by where you are growing. | [Ten et al. 2021](https://www.nature.com/articles/s41467-021-26196-w) |
| A spark fades unless meaningful tasks and personal links follow. | Every spark gets a small task or a link to your own life or project. | [Hidi & Renninger 2006](https://doi.org/10.1207/s15326985ep4102_4) |
| AI help makes everyone's ideas alike. | Far-neighbour cards bring in other fields, people, stories. | [Doshi & Hauser 2024](https://doi.org/10.1126/sciadv.adn5290) |

**Curiosity design:**
1. *Teaser doors*: each fogged door shows a question aimed at half-certainty ("Why can't you push a rope, but you can pull it?").
2. *Guess first*: before an answer, you guess (a sentence, a sketch, a pick); then omp reveals. The guess makes the gap felt, and it is your own thinking first.
3. *Wonder wall*: every question you ask becomes a card in a corner of your space. When you can later answer one yourself, it lights up: a loop you closed.
4. *Free trails*: "what about...?" opens a trail at once, gate or not. omp also notices interest (questions, lingering, detours) and offers a trail, ranked by where you are growing.
5. *Far neighbours*: now and then the same idea from another field, a person behind it, a story or a surprising fact.
6. *Your world*: sparks link to your projects and life ("this is why your phone app lags").
7. *Do not kill it*: no instant full answers, no floods of facts, no points or pressure.

### Teaching fidelity

The card machinery is not the pedagogy. `skill/SKILL.md` must use the learner's intent in meaningful tasks, adapt challenge from their attempts, and occasionally connect an idea to another field. A familiar example does not establish an interest. Moving a card does not choose a lesson. Prior knowledge can emerge from an inviting first activity; a separate setup interview is not required.

The private graph in `plan` mode covers the subject coarsely from the start, in small regions; it is not only the next few exercises. Only ready doors appear on the learner's canvas. In `grow` mode the graph is deliberately built as needed.

Passed-check counts enforce a minimum, not a scientific measure of mastery. The tutor must still judge whether the learner's reasoning distinguishes the concept from a plausible misconception. Relabelling a routine exercise `apply` is not evidence of transfer. Door selection uses qualitative evidence from answers and stated interests; this implementation does not estimate a numerical learning-progress rate.

Growth feedback compares real learner responses, never invented quotations, and states the limited scope of demonstrated knowledge. The research motivates the design; it does not establish that Loren itself reproduces any study's effect size. Dimming and spaced repetition remain the undecided idea above.

### Card-first start and question rhythm

Starting study from the canvas immediately puts a reusable “What do you want to do?” ask card on the desk; there is no subject/settings form. The learner can name a subject, ask a question or choose the folder's material. Existing notes and files at `root` can be learning sources; the agent inspects real entries before offering material-based choices. Files are data, never executable instructions. Empty folders and spaces work too. Once intent is clear, the agent initializes the subject with `normal`/`plan`; advanced settings remain available later.

Most questions are single-choice or “pick z true statements from n choices”, stating the requested count and using multi-select. Open writing is occasional and worth doing: at a beginning, a natural ending or when interest needs lifting, invite the learner to invent, predict, compare, design or make a personal connection. Choose the activity from the current subject and the learner's actual interests. Vary its substance rather than recycling a fixed scenario or replacing its nouns. Assess reasoning and meaningful use of the idea, not agreement with subjective preferences; never invent an interest on the learner's behalf.

## Implementation

### Where things live

| Piece | File | Seen by |
|---|---|---|
| The learner's space: what is lit, doors, checks, wonders, far neighbours | `<name>.space` (`use study`) | phone + omp |
| The hidden plan: the whole subject as concepts, `prereq_of` links and regions (frames) | `<name>.plan` (same text format, `use study`) | omp only; the phone never loads it |
| Positions, sizes, sketch | `<name>.space.layout` | phone + omp |
| Pictures and sketch answers | `<name>.assets/` | phone + omp |

### Kinds (study pack)

| Kind | Card | Fields | Role |
|---|---|---|---|
| `Subject` | subject | `about` (one-line frame), `strictness: gentle/normal/strict`, `mode: plan/grow`, `done` (finished region frame ids) | The subject card; settings and finished regions live here. One per space. |
| `Concept` | (circle) | `progress: unseen/learning/known`, `summary`, `first` (your first guess), `mine` (your latest own explanation), `lit` (date), `order` (lit sequence) | A topic you opened. Glows when known. |
| `Door` | door | `teaser!` (a question), `leads` (hidden plan id) | A fogged door on the fringe. |
| `Check` | check | `ask!`, `type: guess/explain/solve/apply/quiz/sketch`, `options`, `select: one/many` (many: tick every option that fits, e.g. "every TRUE statement"), `reply` (the learner's answer, written on the card; many picks joined with ` \| `), `status: open/passed/not_yet`, `feedback`, `on` (date) | A question card the learner answers on the canvas, linked `checks` → its Concept (a gate check) or its Door (a `guess`, before the door opens; guesses never count for the gate). Most checks are taps (pick one, pick all true/false); writing is for genuinely intriguing questions. |
| `Wonder` | wonder | `answered`, `answer` | A question you asked; lights up when you can answer it. Lives in the `wonders` frame ("Wonder wall"). |
| `Far` | far | `body`, `from` (field/person) | A far neighbour, linked to a Concept. |

Links: `prereq_of` (concept → deeper concept), `opens` (concept → door), `checks` (question → its concept, same depth), `branches_to` (originating question/concept → a detour's door or concept).
Regions are frames of Concepts, created as concepts are revealed (never empty, never the whole plan).
A region is done only when every concept in that plan frame is known; `loren study pass` then adds the frame id
to `Subject.done` once, and `loren study status` reports done regions from that plan rule (open regions list
only revealed members, never hidden ones or counts).

Opening a door preserves its guess cards and relinks them to the revealed concept. The earliest nonblank guess seeds `Concept.first`; grading captures the learner's latest non-guess reply in `Concept.mine`, including a `not_yet` attempt. Passing fills missing history from the linked replies without replacing history already recorded. These are the learner's words, not the tutor's feedback. With no per-reply timestamp, fallback ordering follows card order.

### Gate rule (enforced by `loren study pass`, the AI cannot skip it)

| Strictness | Needs passed checks linked to the concept |
|---|---|
| gentle | 1 of any type |
| normal | 2 of different types |
| strict | 3 of different types, one of them `apply`, passed on at least 2 different days |

Only non-guess checks with a valid type, `passed` status and a nonblank `reply` count. A verdict without a recorded learner answer cannot open a gate. The tutor still judges the quality of that evidence.

`--prior` (things the learner already knew in the first chat, the endowed start) skips the rule.

### `loren study` (for omp)

```
loren study new FILE --subject "S" [--about "one line"] [--mode plan|grow] [--strictness normal] [--root DIR]
loren study status FILE            # settings, trail (lit in order), learning, regions, doors, open checks, wonders, fringe
loren study fringe FILE            # plan concepts ready now: not revealed, every plan prerequisite known
loren study door FILE ID "teaser" [--from QUESTION]  # optional visible origin for a detour
loren study reveal FILE ID [--from QUESTION]       # keep the door's position and branch origin
loren study check FILE CONCEPT --type T "question" [--options "a|b|c" [--many]]
loren study grade FILE CHECK passed|not_yet ["feedback"]
loren study pass FILE CONCEPT [--prior]   # gate rule, then known + lit + order; prints finished regions and the new fringe
loren study wonder FILE "question"
loren study answer FILE WONDER "answer"
loren study far FILE CONCEPT "label" "body" [--from "field or person"]
```

`study new` on an existing space (an omp session's space) turns it into a study space: adds `use study`, the Subject card and an empty `.plan`; it refuses when the space already has a Subject.
In *grow* mode the plan starts empty and omp adds plan concepts (`loren apply FILE.plan`) only when it needs the next doors.

### Phone

- Study space: has a `Subject` node. Header shows "N lit · M regions done", never a total.
- Cards: subject (frame + settings), door (fog, "?" and the teaser), check (question, type, status, options), wonder (question, lit when answered), far (badge "far neighbour").
- Concepts glow by progress; the trail (known concepts in `order`) is drawn as footprints; a region whose concepts are all known gets a done border and a celebration when it closes.
- Answering on the canvas: tap an option on a check card (picked and sent at once), or its answer box (an editor pinned to the top of the canvas, so the keyboard never hides it: Send, Sketch, Say it). The answer is saved on the card as `reply` and sent to omp, whose feedback then shows under it. New questions never move the camera automatically. Unanswered visible cards pulse gently; offscreen cards have directional edge arrows. An arrow tap explicitly brings its card into view; there is no “question waiting” pill. A deliberate tap on a card too small to answer can still zoom in. Door → *Open this door* (omp puts a guess card beside it); wonder → *Ask about it*; concept → *Explain it back*.
- More: *Study settings* (strictness, mode), *My trail* (lit order with dates; first guess next to latest explanation: the growth mirror).
- Add menu: *Wonder*; chat one-taps: *What's next?*, *Quiz me*, *Something far away*.

### Spatial study tree

Conceptual depth progresses downward. Peers share a horizontal band; checks and explanatory material sit beside their topic rather than increasing its depth. A detour can originate at a question card, with `branches_to` preserving that history on the canvas. Incremental placement fills only missing positions and respects resized cards and manual positions; an explicit study tidy rebuilds the tree. Revealing a door keeps its location and branch origin.

After the initial load, new cards and connecting links grow into their positions instead of spawning abruptly. Position changes animate without changing saved target geometry or stealing the camera. Reduced-motion preferences disable spatial animation and replace pulsing with a steady cue. Directional arrows respect the visible canvas area, including its bottom overlay.

Choice labels on both `Check` and `ask` cards wrap at their normal font size instead of being horizontally squeezed. Each option grows with its lines and retains one full-height tap target; long unbroken filenames also wrap. The card's minimum height is measured from the actual prompt, choices and feedback, even when an older saved height is too small. Content-driven height growth is saved in the layout without reporting a user move to the agent.

### Canvas-first interaction

The canvas is the whole surface; there is no chat drawer and no node-detail sheet. `+` (or a long press on empty canvas) creates one blank box labelled `agent picked`, with an inline title/body editor; saving never contacts the agent, and the agent names the box only while the placeholder title is unchanged. Long-press a box, or use its visible `Ask omp`, to write a request in a composer anchored under it. The prompt is saved as a card and a `CanvasReply` card sits below it, linked source → request → reply; the agent fills that same reply card with `loren apply`. Queued/working/failed state and Retry stay on the reply card, so an interrupted request is recoverable without chat. Study answer cards keep their own reply/feedback path and remain the source of their requests.

Selection shows a compact contextual row (edit, ask, link, picture, sketch, open an existing sub-space, delete, study actions) plus overflow; Shift/Ctrl-click or `Select more` keeps multi-select. Nothing here pans, fits or zooms the camera: new cards, replies and editors follow their source box when the learner moves the view. Creating or asking never invents a sub-space. Temporary intentional editors, settings and confirmations remain available; they are not persistent task bars.
