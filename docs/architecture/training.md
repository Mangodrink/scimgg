# Training framework

Training teaches one skill at a time inside the real fight. A **lesson** is what a learner picks in
the Training chooser. In code a lesson is a **Tech**: one validated object, made by `tech()`, that
pins a moment of a fight, gives one correct way to play it (the example) and says what counts as
playing it right (the goal). A contributor writes that object once, and the framework derives every
way of teaching it:

| Mode | What happens | Counted as progress |
|---|---|---|
| **Watch** | The example is played on the learner's own character, with a visible mouse pointer. The learner can pause, step, scrub and replay. | Never |
| **Guided** | The learner plays. The fight stops on each decision until the learner answers it with the real control. | Never |
| **Drill** | The learner plays at full speed, and each attempt or cycle is judged. | When played without the ghost or Drill step markers |

**Review**, opened from a Drill miss, replays the learner's own frames of that miss. All four run on
the simulator's ordinary engine and encounter code through one session object, so what a learner
practices is the fight the app plays.

- Why training is shaped this way: [Training guidelines](../design/training-guidelines.md).
- How to add or change a lesson, step by step:
  [the training Tech guide](../../.agents/skills/training-tech/SKILL.md).
- This document: how the framework works, and where each behavior lives in the code.

## What training is, and what it is not

- **It is the real fight.** A session drives the mounted engine through one interface
  (`TrainingHost`). There is no second simulation and no engine snapshot: every attempt, and every
  retry, applies the Tech's situation again from tick zero.
- **It is one description with many presentations.** The example says what to show. The goal says
  what counts. They are judged independently: a learner who solves the situation another way than
  the example has not missed.
- **Nothing is a gate.** There is no mastery, streak, prerequisite or required order of modes. Any
  lesson and any mode can be entered at any time, and a path says what builds on what without
  locking anything ([What training is for](../design/training-guidelines.md#what-training-is-for)).
- **It is not a tour or a replay.** The spotlight tours of the app live in `src/tutorial/` and are
  a separate system; starting training ends a tour or Tutorial Mode, and the reverse. A training
  run produces no exportable recording ([What is stored](#what-is-stored-and-when-results-reset)).
- **A Tech is code, not data.** Its signals, checks and guidance are TypeScript functions over the
  encounter's own facts, and its demonstration is always its scripted example: a Tech cannot supply
  a player of its own.

### Vocabulary

| Term | Meaning |
|---|---|
| **Lesson** | What the learner chooses and sees. One lesson is one Tech. |
| **Tech** | The object in code (`Tech` in `model.ts`), made and validated by `tech()`. |
| **Binding** | One encounter's file of typed helpers that Techs are built from: its situations, signals, goals, guidance and tips. The only training code that imports an encounter. |
| **Situation** | The exact tick-zero setup (the **baseline**), an optional prefix of inputs, and the tick teaching begins on. |
| **Section** | A named part of a Tech with a start signal, an example and a goal. It plays once, a counted number of times, or until a signal. |
| **Cycle** | One play of a section, from the sample its start signal was seen on. |
| **Take** | Ordered player inputs for each section, relative to the cycle's start. The Tech's own take is its **example**. |
| **Decision** | An example input marked with a prompt. Its **tell** is the committed sample that shows it, one tick before the input must land. Unmarked inputs are supporting. |
| **Goal** | What counts in one cycle: outcomes to earn, hazards to avoid, and optional method checkpoints. |
| **Performance** | What the engine produces from a take: per-tick frames of the player, the inputs as timed intents, and the decisions. |
| **World** | One variation of a lesson: an alternative the fight itself would deal. |

### Layout and dependency direction

```
src/training/                                   generic framework
src/training/content/<encounter>/binding.ts     that encounter's binding
src/training/content/<encounter>/*.tech.ts      one Tech per file, default export
src/training/content/<encounter>/*.controls.ts  that Tech's named controls (tests only)
```

The app seam, the presenters and the tests are in the [file map](#file-map).

- The generic framework never imports `src/encounters/` and names no encounter. Encounters never
  import `src/training/`. Only `content/<encounter>/` imports an encounter.
  `__tests__/dependencies.test.ts` checks all three.
- Techs are discovered by one glob over `content/**/*.tech.ts` (`TECHS` in `catalog.ts`). Adding a
  lesson is adding its files: there is no registry and no test that lists lessons
  ([Keeping lessons cheap to add](../design/training-guidelines.md#keeping-lessons-cheap-to-add)).
- `src/render/` never imports training: the app adapts training's output to render-owned inputs.
- `session.ts` does not import the catalog: whoever starts a lesson hands the session what it needs.

## A lesson at a glance

[`shadow-waves.tech.ts`](../../src/training/content/yama/shadow-waves.tech.ts) is the shortest
complete shipped lesson. Read it beside this table; each row names the part of this document that
explains the field.

| In the file | What it is | Explained in |
|---|---|---|
| `id`, `title`, `goalVersion` | Identity, the learner's name for it, and the version stored progress is kept under | [What is stored](#what-is-stored-and-when-results-reset) |
| `purpose`, `topic`, `about` | Where the chooser lists it and the one line it shows | [Purpose, topics, paths and practice offers](#purpose-topics-paths-and-practice-offers) |
| `evidence` | Repository paths of the committed facts the lesson relies on | [Certification](#certification) |
| `situation: phase3.situation({...})` | The pinned fight: loadout, mechanics, seeds, start tile and `throughTick` | [Situation and baseline](#situation-and-baseline) |
| `places`, `cuePlaces` | Static tiles drawn while Marked tiles is on | [Presenters](#presenters) |
| `sections[0].start`, `until` | The signal a cycle starts on (`phase3.wavesNear`), and the signal that ends the section, with a bound | [Sections, anchors and entry](#sections-anchors-and-entry) |
| `sections[0].example` | The take: steps into each wave, with decisions marked | [The example take and decisions](#the-example-take-and-decisions) |
| `sections[0].goal` | One outcome: every wave of the group passed without a hit | [Goal and evidence](#goal-and-evidence) |
| `guidance: phase3.guidance(...)` | What Guided accepts from wherever the learner stands | [Guidance](#guidance) |
| `tips` | A certified rule of thumb, shown with a hold and with a miss | [Tips](#tips) |
| `variations` | Two worlds: one wave, or two close together | [Variations](#variations) |

Beside it are [`shadow-waves.controls.ts`](../../src/training/content/yama/shadow-waves.controls.ts),
the takes that must fail or pass, and
[`displaced/yama-shadow-waves.test.ts`](../../src/training/__tests__/displaced/yama-shadow-waves.test.ts),
which plays it as a learner who stands somewhere else. No registry lists the lesson: the catalog
finds the file.

## The model

Every type is in [`src/training/model.ts`](../../src/training/model.ts), with a comment on each
field. This section says what each concept is for and which code owns it.

### Time convention

One rule, used in files, tests, error messages and tools:

- A committed sample `T` (`Sample`) holds the state and ordered events **after** advancing tick `T`.
- An input marked `beforeTick: T + 1` is applied, in authored order, **before** advancing `T + 1`.
- A signal observed in sample `T` cannot change tick `T`.

Section-relative inputs use `beforeOffset(n, ...)`: before advancing the `n`th tick after the
cycle's start sample. Offsets start at 1, because the start sample is already committed when its
signal is seen. A decision at offset `n` has its tell on the sample at offset `n - 1`.

A sample's state carries both `playerPreviousPosition` and `playerPosition`, because some mechanics
read the player before the tick's movement: an impact on tick `I` reads the tile that sample
`I - 1` shows.

### Situation and baseline

**What.** A `Situation` is the encounter kind, the encounter's constructor `options`, a `Baseline`,
a `prefix` of inputs by absolute tick, and `throughTick`, the last tick of the quiet seek. The
baseline pins everything a take relies on: mechanics options, the encounter's whole seed payload,
the combat seed, stats, inventory, equipment, supplies, attack styles, prepot, the start tile,
opening commands and, optionally, the boss's starting HP.

**Why.** A lesson must play the same on every attempt, in the pre-roll and in certification, so one
routine sets it up everywhere, and a retry is that routine again.

**Where.** `TrainingDriver.applySituation` in `driver.ts`. It refuses an engine of another
encounter kind or built with other constructor options, resets the run from a configuration in
which every input is the baseline's, reapplies the loadout (an engine reset alone keeps the
outgoing inventory and supplies and opens with nothing equipped), and queues the opening commands.
It then checks tick zero: the combat seed, and the encounter's whole effective seed payload against
the baseline's, so a seed the baseline left out is caught. Last it advances to `throughTick`,
applying the prefix, and returns a `SeekBoundary`: the last sample and any ground click still being
walked. The driver publishes nothing while it runs. Completion ownership is a fixed policy
(`TRAINING_COMPLETION_OWNERSHIP`), so a defeat in training starts no victory sequence.

### Sections, anchors and entry

**What.** A Tech is an optional `entry` and a flat list of `Section`s. A section's `start` is an
`Opportunity`: a `Signal` the binding declares, matched against one committed sample, with a bound
on how long the section waits for it. The sample that matches is the cycle's anchor: every offset
and checkpoint window in the cycle counts from it. A section plays once by default, `count` times,
or `until` a signal with a tick bound and an explicit result for running out. One decision sequence
is one section played once; a rhythm is one repeated section; an opening and a loop are two.

**Why.** Anchoring on what the fight does, not on a tick number, keeps the example and the judge in
step with a learner who is early or late.

**Rules the judge applies** (`TechJudge` in `judge.ts`):

- The next occurrence of a section's start settles the open cycle before a new one opens, even
  after the last counted cycle, so no cycle is judged on the next one's evidence.
- Each deadline has one owner (a start's `within`, an `until`'s, the entry's) and expires on its
  last eligible sample.
- **Practice is open-ended** when the last section repeats a counted cycle (`practicesOpenEnded`:
  `count` above 1 and no `until`). In live play the judge then keeps opening and judging cycles
  past `count` for as long as starts keep coming, through failed cycles too, and each closed cycle
  is one judged unit. For any other Tech the unit is the whole attempt. The demonstration, the
  pre-roll and certification always play the authored count (`JudgeMode`).
- Such a section may name the encounter fact that ends its practice (`endsWhen`, for example the
  boss defeated). The sample that carries it is judged first; an open undecided cycle then closes
  as interrupted, with no verdict and no count. In a bounded attempt the fact ends the attempt as
  the fight's end does.
- The last section's `until` and `endsWhen` may carry a one-line `ending` ([Endings](#endings)).

A cycle of a section with a learner-facing `name` is called by that name, with its number when the
section repeats (`cycleName` in `sessionView.ts`).

**Entry.** An `Entry` describes a rhythm the learner must find before the sections start: a
candidate cycle starts on `acquire` and is locked once the `corroborate` checkpoint is met, within
`withinCycles` candidates and `withinTicks` ticks. The judge reports `EntryState`, and in
open-ended practice a failed cycle returns the learner to finding the rhythm. No shipped lesson
uses an entry ([Known limits](#known-limits)).

### The example take and decisions

**What.** A `Take` is the ordered inputs for each section, relative to the cycle's start. An input
is a ground click or one of the player's own actions (`TAKE_ACTION_TYPES`); debug, reset and
encounter commands are not takeable, since a take must be something the player could do. An input
wrapped in `decision(prompt, ...)` is a decision. A repeated section has one example, played in
every cycle of it.

**Why.** The example is the only demonstration a contributor writes. Watch, the ghost, the pointer,
Guided's holds and certification are all derived from it, so they cannot disagree.

**Where.**

- **Playing a take.** A `Performer` is a function from the committed sample and the cycle position
  to the inputs for the next advance. A Tech's demonstration is always
  `scriptedPerformer(exampleTake(tech))`. `runAttempt` in `driver.ts` plays any performer against
  the judge to a bounded end; tests and tip certification use it to play other takes.
- **The pre-roll.** `performTake` in `performance.ts` plays the take quietly on the learner's own
  engine, captures one `ActorFrame` per tick, then applies the situation again, also when the play
  throws. `PerformanceCache` keeps one performance per frozen Tech and key, and refuses an example
  that fails its own goal, so a broken example never reaches a learner. Event ids are not rewound
  by a pre-roll: compare events by payload and order.
- **NPCs a cycle produces.** An NPC with a fresh id each cycle is clicked by what the cycle
  produced (`clickSpawned`, `SpawnedTarget`), by a `SpawnKind` the binding declares. Each consumer
  resolves it against its own run (`resolveInput`). Where the learner's cycle has not produced it,
  Guided says so and does not hold.
- **Clickable on the tell.** A scripted click bypasses the game's click picker, so certification
  requires every decision's target to be clickable on its tell sample (`unclickableTarget`). In
  the learner's own fight Guided declines a hold whose target cannot be clicked, and says so.
- **The example beside the learner.** The session exposes a read-only `ExampleTrack` (`track.ts`)
  outside the tick-rate view, for consumers that sample every animation frame. Its alignment
  starts at the seek boundary and re-anchors at each cycle start onto the example's same cycle. A
  binding may declare when the example stops matching the learner's world (`Comparability`); the
  track is then not comparable, with a one-line reason, and nothing of it is drawn until a cycle
  start the binding accepts. Comparability never decides a Guided hold.

A Tech may also list `places`, the method's static tiles, and mark some as `cuePlaces`: tiles a
hazard is on at the moment to act. They are never timed hints.

### Goal and evidence

**What.** A `Goal` has outcomes to earn (`expect`), hazards to avoid (`avoid`), ordered method
checkpoints, a window (`within`) and the reason given when the window ends unmet.

- An **outcome** or **hazard** reads something the engine resolved: a hit's `prayedCorrectly`, a
  received hit, an encounter's own resolution fact.
- A **checkpoint** is a method fact (`CheckpointFact`: a tile, a move straight from one tile onto
  another, an active prayer, an attack started) inside an inclusive window of offsets. A move
  matches only on the sample the actor arrives, so waiting on the tile early is not the move.

**Why.** A lesson that teaches getting through a mechanic judges the result, so any move that
works passes; a lesson that teaches a named method judges its steps
([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)). If a goal needs a
fact the encounter does not expose, the encounter adds a neutral resolution fact where it decides
it; training never re-implements hit geometry.

**Where.** `TechJudge.observe` in `judge.ts` runs once per committed tick and returns a
`JudgeUpdate`, so a live session learns of a miss when it happens. The judge sees only samples
after the seek.

**Reminders.** A check may be declared a `Reminder` with one line of advice. It is observed like
any check but never fails a cycle, holds Guided or opens Review. Its advice is said when its
condition begins and again only after the condition has stopped and begun again. A goal keeps at
least one required check (`tech()` refuses one that has none).

**Reports and measures.** Each decided cycle carries a `CycleReport`: every required hazard with
how often it fired and why, every outcome or checkpoint missed, each reminder with its count, and
whether the cycle was cut short. A goal may declare `measures`: named whole-number counts per
cycle, shown in the report and never judged.

#### Judging rules (reference)

- A cycle lasts its goal's `within` ticks and keeps the first verdict reached in it. It is still
  observed to the end of its window for its report.
- A failure beats a pass on the same tick.
- A goal with required hazards can pass only when its window ends. A goal without them passes as
  soon as its evidence is complete.
- Of several failures on one sample, the one reported is the first in the judge's order: hazards,
  then outcomes, then checkpoints.
- Checkpoints are met in order. One whose window closes unmet is a miss, and the order moves on.
- An event is consumed by at most one checkpoint. A state fact (a tile, a prayer) satisfies at most
  one checkpoint per sample.
- A cycle still undecided when an `until` signal, a stop or the fight's end closes it is
  interrupted, not missed.
- An attempt in which no cycle was judged is not a pass (`FailureKind` `nothing-judged`).

### Guidance

**What.** `Tech.guidance` is the binding's say on what a decision asks of this learner, judged on
the tell sample of the learner's own fight. Without it Guided holds for every marked input and
accepts exactly the example's input.

**Why.** A prompt must ask for what this learner's fight needs, not for what the example did
([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)).

**Whether an input applies** (`Guidance.applies` returns a `BeatApplicability`):

| Answer | Meaning | Guided |
|---|---|---|
| `applies` or undefined | The learner has to make it | Holds for it |
| `satisfied` | Its purpose is already met as the learner stands | No hold; says the reason |
| `not-applicable` | It does not arise in the learner's fight | No hold; says the reason |
| `instead` | It arises, but the answer is another input | Holds for that input, under its prompt |
| `later` | Its moment has not come in the learner's fight | Asks again on each following tell of the cycle |

A Drill's prompt follows the same answers. Watch, the ghost and the pointer keep the example's own
input and tick.

**Ground clicks judged by what they accomplish** (`Guidance.groundClickAim` returns a
`GroundClickAim`). A dodge usually has more than one right tile, so a binding may give a marked
ground click an aim: the hold's `instruction` and `answeredBy(move)`, which accepts or refuses a
candidate click by where it takes the player. The framework projects the click the way the game
moves the player (`projectGroundClick` in `groundClick.ts`) and hands the binding the tile the
player is read on at each tick. The binding asks its encounter's own hazard rules and lists no
tiles. The contract is narrow on purpose: this click, left to take effect with no corrective
click, answers the mechanic visible on this tell. A projection that cannot be known is refused as
unknown, never guessed (`UnknownMove`). On the tell, exactly one of three things happens:

- **Held and marked.** A plain click on some tile within `GROUND_CLICK_REACH` answers from where
  the learner stands. Guided holds, marks one such tile, and takes any click that answers.
- **Said.** Nothing within reach answers (`NOTHING_ANSWERS`), or only a click with Ctrl held does
  (`ONLY_WITH_CTRL`). Guided does not hold and says so in one line.
- **Quiet.** Making no input already answers: standing still, or carrying on along the walk under
  way (`projectNoInput`, from `Sample.walkTarget`). Guided neither holds nor says anything.

An aim is asked only for a beat whose one marked input is a ground click. Any other beat stays
exact.

**A ground click the example makes no input for** (`Guidance.unmarkedGroundClick`). One move of
the example can answer two mechanics, so it marks no decision for the second. A learner standing
elsewhere still needs one. The binding returns the aim the learner's fight shows on a tell where
the example makes no ground click, and the framework asks it like any other aim.

#### The step marker (reference)

The hold and its marker are one decision, made once on the tell by `stepMark` in `stepMarks.ts`:
Guided holds for an aimed ground click exactly when it returns a tile, and the view draws that
tile. The marker is always a tile whose plain click the aim takes from where the learner stands.
On the example's own tile it is the example's landing, where a plain click on it answers
(`exampleStep`). Anywhere else `stepFrom` tries, in order: one of the tiles the aim teaches
(`GroundClickAim.marks`) if its click answers and stands the learner on it in time; else the
answering tile nearest the learner that they reach in time; else the nearest tile whose click
answers while they are still on their way. The example's tiles only break a tie between tiles
equally good for the learner.

#### One hold, one tick (reference)

An aimed ground click is projected with nothing else moving the learner. An input that could
change where the click goes (a click on a target, a spell, another ground click, the run orb) is
therefore never held for together with it: `heldTogether` in `guided.ts` holds the ground click
with whatever changes nothing about its path (a prayer, gear) and sets the other input aside to be
asked again on the next tell.

Clicks on NPCs of one spawn kind, with the same action and modifier, are one set that Guided takes
in either order (`respond` in `guided.ts`). A lesson whose point is the order judges it in its
goal.

### Tips

**What.** A `Tip` is a rule of thumb for one mechanic: one short line (`tipTextProblem`) and the
rule as something to do, `follow(sample)`. It names the checks and the decisions it belongs to. A
binding defines a tip once for its mechanic, and each lesson with that mechanic lists it in `tips`.

**Why.** Advice a learner will repeat must be true, so a tip is executable and certified
([Tell the truth](../design/training-guidelines.md#tell-the-truth)).

**Where and when it shows.** It is shown, never required: with Guided's hold on a decision it
belongs to (`HoldView.tip`), and with a miss of a check it belongs to (`SlipView.tip`,
`ResultReceipt.tip`). It is not shown where it is not true:

- A miss whose cause the tip does not answer declines it (`MissReason.untipped`).
- On a ground-click hold the framework follows the tip's own rule on the tell and shows the tip
  only when what the rule says to do, from where the learner stands, is a click the hold takes
  (`withTip` in `guided.ts`). An aim can also decline it (`GroundClickAim.untipped`).

### Variations

**What.** A Tech may declare two or more `variations`: named worlds of the same lesson. A
variation may replace the situation and the example of any section; what it does not name it
inherits. Sections, starts, goals, summaries, guidance and comparability belong to the lesson and
are shared. `variationsOf(tech)` returns every world as a Tech of its own.

**Why.** Where the fight deals one of several forms the player must read, a drill that always
plays out the same way trains memory of the drill
([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)).

**How each mode treats them.**

- Drill and Guided pick a world for every attempt, a retry included, independently of earlier
  picks. The pick comes from the platform's crypto source (`randomVariation` in `session.ts`),
  never the engine's randomness; tests inject it (`pickVariation`). Nothing names the world before
  the fight shows it: ahead of a decision's tell the prompt is shown only when every world would
  show the same one.
- Watch shows the next world in turn on each viewing and names it. Review replays the world that
  was played.
- Each world is validated, pre-rolled and certified on its own. Progress is kept per lesson.

A variation cannot change the encounter's constructor options, because the app plays every world
on the engine already mounted; `tech()` refuses one that does.

### Purpose, topics, paths and practice offers

Four optional fields place a Tech in the chooser. None of them locks or completes anything.

| Field | Meaning |
|---|---|
| `purpose` | What the player wants from it, one of `TECH_PURPOSES`: `learn` (a path that builds the real fight one mechanic at a time), `fight` (the real thing to its end), `drill` (one mechanic, short and repeatable), `method` (a named way of playing the fight) |
| `topic` | One short label for the mechanic or style it is about |
| `about` | One line: what the learner can do after it |
| `buildsOn` | The id of a Tech of the same encounter that this one adds to |

A binding lists its topics in the fight's teaching order, with one line each
(`Situation.trainingMenu.topics`); `topicOrder` in `sessionView.ts` gives that order to a chooser.
A lesson with purpose `fight` is the one kind that does not start again by itself
([Endings](#endings)).

**Practice offers.** A required check may name the lesson that practices its mechanic alone
(`practicedIn`). A miss's receipt then lists that lesson (`ResultReceipt.practice`, titled by
`practiceOffers`), unless the learner is already in it. The offers are read from what the miss
settled with (`practiceRefsFor`): the verdict's own check, then every required check each settled
cycle report has against it. An offer is never required, counted or stored.

The catalog test checks that every `buildsOn` and `practicedIn` names a Tech of the same encounter.

## How a session runs

### Lifecycle and ownership

`TrainingSession` (`session.ts`) is one learner's time with one Tech. It touches the outside world
only through `TrainingHost` (`host.ts`), which the app implements over the mounted engine and tests
fake over a headless one. The user interface renders one immutable `TrainingSessionView`
(`sessionView.ts`), read through `subscribe` and `getSnapshot` and published at most once per
committed tick, plus once per learner action or finished preparation. Its `phase`
(`TrainingPhase`) says what the session is doing.

- **Preparing.** Entering a mode holds the fight clock, obtains the example's performance
  (`host.performance`, the pre-roll) and then applies the situation (`host.prepare`). Both are
  quiet, and preparations run one after another.
- **Generations.** Every attempt, mode switch and exit takes a new generation. Ticks, timers and
  deferred work from an older one are ignored. Every retry and re-arm goes through `host.defer`,
  so none runs inside tick handling.
- **Covered.** While a covering modal holds the fight, the host holds training still: timers pause
  with their remaining delay, deferred work and setups wait, and no ticks arrive.
- **Errors.** A setup failure or an internal error is the `error` phase with a plain message. It
  is never a miss.
- **Switching.** Modes switch at any time in any order. Restarting, switching or leaving is never
  a miss. Before a live open-ended run is dropped, the cycles it had already decided are counted
  once (`closeRun`); an undecided cycle scores nothing.

### What each mode does on a tick

The host delivers one `HostEvent` per committed tick. `TrainingSession.observe` gives the sample
to the run's judge and hands the `JudgeUpdate` to the mode's own handler.

- **Watch** (`onWatchUpdate`). Learner input is blocked and the clock runs by itself (`ClockPace`
  `self`). On each tick the session feeds the example's next inputs to the engine as the player's
  own (`host.feed`), captures the displayed frame, and stops when the judge is done. Pause, step,
  scrub and replay move one playhead over the captured frames (`TransportView`). A **preview** is
  Watch looping beside the chooser: played to its end, held for `PREVIEW_HOLD_MS`, played again.
- **Guided** (`onGuidedUpdate`). The clock follows the player's own auto-advance setting
  (`ClockPace` `player`). On each tick the session resolves the tell
  ([below](#resolving-a-tell)). When it holds, it stops the clock, suspends fight audio and
  installs a `LearnerInputGate` that decides each gameplay intent: pass it, drop it, or accept it
  and stage it for the next tick (`respond` in `guided.ts`). Installing the gate drops any input
  still in flight. A wrong answer changes nothing in the fight and gets a short explanation. When
  the answer is complete the clock is released. A miss or a reminder is said as a note and guiding
  continues ([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)).
  Opening panels and moving the camera are never gated.
- **Drill** (`onSoloUpdate`; the mode is `solo` in code). Input is allowed and the clock follows
  the player's setting. The session shows the prompt the learner's own fight asks for, publishes
  each slip as it is observed (`TrainingSessionView.slip`, and `missed` for what the Drill is
  saying of it), captures frames for Review, and settles units: a closed cycle in open-ended
  practice, otherwise the whole attempt. A miss never pauses the fight.
- **Review** (`review`). Opens only when the learner asks. It scrubs the learner's own captured
  frames of the miss, at most `REVIEW_FRAME_LIMIT` of them, with the example aligned on the
  reviewed cycle. Only the most recent miss keeps frames.

### Resolving a tell

What a tell asks is decided once, by one headless function: `resolveTell` in `guided.ts`. It takes
the example's beat at this offset in the learner's fight, the cycle's inputs still waiting from
earlier tells, what the binding's guidance says applies, each ground click's aim with its marker
and tip, and whether what would be held can be clicked at all. It returns a `Tell`: what is held,
the prompt, what was skipped and why, and what waits on.

Guided installs the result. A Drill shows its prompt and marker. A control advances it tell by
tell to the one it asks about (`guidedAnswerOf` in `controls.ts`). Watch plays the authored
performance and takes only its markers. Because all of them read the same answer, none can
disagree: where Guided declines a hold, no prompt for it is shown in a Drill either.

### Judging and results

- **Assisted.** The ghost and Drill step markers change what a drill is. A unit played with either
  on is assisted: it is shown, marked as assisted, and not stored as progress (`countUnit`). A
  unit's assisted status freezes once its result can no longer change (`JudgeUpdate.final`).
- **Receipts.** Each settled unit files a frozen `ResultReceipt` in a session-owned list of at most
  `RECEIPT_LIMIT`: its outcome (clean, miss or interrupted), a miss's reason and tip, up to
  `RECEIPT_SLIPS` distinct slips, its cycle reports, the ending that stopped it, and any practice
  offers. A Guided run files only the ending that stopped it.
- **Re-arming.** A lesson that repeats starts again by itself. Open-ended practice goes on from
  cycle to cycle. A one-shot Drill shows its verdict and sets the situation up again after
  `rearmDelayMs`: `REARM_DELAY_MS`, or longer after a miss whose words take longer to read. The
  view carries the wait (`verdictWaitMs`). A restart never waits.
- **Guided's end.** A Guided run played through is set up again and waits on the ready state
  (`GuidedView.playedThrough`). One that ended before its authored end is set up again and guided
  from its first decision, with a note saying why.

### Timing and reading rules

Nothing the framework says while the fight runs changes faster than it can be read
([Reading](../design/training-guidelines.md#reading)).

- `readingTicks` in `reading.ts` gives how long a line on the rail stays: a time per word, an
  allowance to notice it, and a minimum (`MIN_READ_TICKS`).
- `Spoken` in `spoken.ts` is one channel of such lines, one at a time. A line said while another
  is still being read waits its turn and then has its own full time. It is dropped if its turn has
  not come within `NOTE_WAIT_TICKS`. The session has two channels: the note between decisions
  (`NoteView`) and a Drill's miss. A note is never shown during a hold.
- A line over a figure's head has a shorter time, its words' alone (`spokenTicks`), since the
  learner is already looking there. The fight is never slowed for one: `spokenLines` in
  `pointer.ts` says a decision's line only if it can stay up for that time from its tell. When two
  lines would overlap, a decision new in this lesson is said before one inherited from the lesson
  it builds on, and between equals the earlier one. Two decisions too close for two lines can
  share one (`OffsetInput.say`).

### Endings

- **`until.ending` and `endsWhen.ending`** are shown when their signal ends the run
  (`TrainingSessionView.ending`) and are filed on a receipt.
- **A whole fight** (`purpose: 'fight'`) does not start again by itself. When it ends, in a Drill
  or in Guided, it rests on its ending with the clock held and input blocked until the learner
  restarts (`awaitsRestart`, `holdAtEnd`).
- **An early end** (a start that never came, the fight's end, nothing judged) is reported as
  `JudgeResult.endedEarly`. A miss is never an early end by itself.
- **Leaving** (`exit`) goes through `host.leave`, which restores the player's own setup and starts
  a clean normal run ([The hook and the host seam](#the-hook-and-the-host-seam)).

### What is stored, and when results reset

| What | Where | Lifetime |
|---|---|---|
| Progress: attempts and clean passes per Tech, under its `goalVersion` | `progress.ts`, key `TRAINING_PROGRESS_KEY` | Persisted. Written once per unassisted judged unit in a Drill. An entry saved under another goal version reads as absent, so bumping `goalVersion` starts the lesson from zero. |
| Help toggles (`HelpToggles`) | `help.ts`, key `TRAINING_HELP_KEY` | Persisted. Changed only by the learner. |
| Receipts, recent results, the reviewable miss, the last verdict | The session object | Gone when the session ends: on exit, or when another lesson starts. |
| The fight's recording | Not kept | A training run is recorded under the `training` run purpose (`RunPurpose` in `src/hooks/useReplay.ts`): no exportable replay, and only a bounded display history (`TRAINING_DISPLAY_FRAMES`). |

Progress counts are facts shown to the learner. No streak, best or record is kept. Watch, its
preview, Guided and Review count nothing and write no progress.

A change to an encounter made for a lesson (a new resolution fact, for example) follows
[Replay compatibility](../agent-reference.md#replay-compatibility) like any other encounter change.

## Training in the app

### The hook and the host seam

`useTraining` (`src/hooks/useTraining.ts`) owns at most one session. `AppTrainingHost`
(`src/hooks/trainingHost.ts`) implements `TrainingHost` over `TrainingRunSeam`, the one seam
`useSimulationWiring` lends training.

- **Starting.** `startTech(id, mode)` first ends any tutorial or tour. If the lesson's encounter
  is not the settled scene, the hook enters it the ordinary way and starts once it has settled.
  It then claims the run (`seam.claim`, which captures the player's own setup to restore later)
  and constructs the session, handing it the Tech the lesson builds on.
- **While training holds the run.** Boss HP controls and encounter commands are refused, restart
  controls go to the session, and changes made in the drill (attack style, autocast) are not saved
  as the player's. The Loadout launcher is withheld, since the run's gear is the lesson's.
- **Input.** Blocked or gated learner input is decided at gameplay intent ingress, before input
  lag and previews (`LearnerInputPolicy`).
- **Display.** Watch and Review show a captured display frame in place of the live fight
  (`presentedFrame`).
- **Leaving.** `seam.leave` restores the player's setup on the engine training claimed and starts
  a clean normal run. Loading any other scene ends the session and only drops the hold
  (`seam.release`), since the new scene is built from the player's own setup.

### Finding a lesson

The chooser is `TutorialPickerModal` (`src/components/TutorialPickerModal.tsx`). It lists the
simulator's tours and one row per trained base encounter. `trainingFights` in
`src/components/trainingCourses.ts` groups the discovered Techs by base encounter kind, in the
encounter registry's order, and is the one owner of which fight a Tech belongs to. Lesson rows
read current progress when a fight's page opens (`listTechs`).

- A fight's page is built by `trainingIndex`: the `learn` path in `buildsOn` order, the whole
  fight, and the other lessons grouped by topic in the binding's order. It suggests the first
  step of the path not yet attempted, then the whole fight. Any lesson can be chosen.
- Choosing a lesson starts Watch. Guided and Drill are then on the rail.
- Past a threshold of fights, or of lessons on one fight, the chooser adds search and an index
  (`library` in `TutorialPickerModal`).
- Where the layout leaves room (`TRAINING_PANEL_WIDTH_PX`, `TRAINING_DOCK_MIN_SCENE_PX`), a fight's
  page can dock beside the scene. Selecting a row there runs that lesson's preview in the real
  game view.
- Browsing starts nothing and stores nothing.

How the chooser fits the app's modals is in [Modal family](modal-family.md).

### Presenters

Each presenter reads the session's view or its example track and draws. None of them reaches
input, picking, audio, the camera or a recording.

| Presenter | Shows | Fed by | Drawn by |
|---|---|---|---|
| **Rail** | The lesson's title, mode switch, prompt, rhythm of the current cycle, notes and misses | `TrainingSessionView` through `stripModel.ts` | `components/TrainingStrip.tsx`, `CycleBar.tsx`, `Transport.tsx` |
| **Results** | One settled receipt: reason, tip, report, practice offers | `ResultReceipt` | `components/Results.tsx` |
| **Marked tiles** | The Tech's static `places`; cue places in another color | `lessonPlaceMarkers` in `useTraining.ts` | The player's tile-marker renderer |
| **Step markers** | One marked tile with an arrow over it, at a ground-click decision | `TrainingSessionView.stepMarks` through `src/hooks/trainingStepMarks.ts` | `src/render/ghost/stepMarks.ts`, `stepArrow.ts` |
| **Pointer** | The demonstration's visible mouse, in Watch and the preview | `pointerCues` in `pointer.ts`, resolved on screen by `src/hooks/trainingPointer.ts` | `components/TrainingPointer.tsx`, `pointerModel.ts` |
| **Ghost** | The example as a translucent second player beside the learner | `ExampleTrack` through `src/hooks/trainingGhost.ts` | `src/render/ghost/GhostActor.ts` |
| **Overhead lines** | A decision's line over the example's figure; a state label over the learner | `spokenLines` through `src/hooks/trainingSpeech.ts` | The overhead speech overlay |

- **The rail** is placed in a free slot at an edge of the scene, measured from the interface's own
  painted boxes (`cueSlot.ts`, `useCueDock.ts`), so it stays out of the play area and off open
  panels ([On screen](../design/training-guidelines.md#on-screen)). It carries the way back to
  lesson choice, restart, exit, the Watch, Guided and Drill switch, Results, and the help toggles
  that apply to the current mode (`helpOrder`).
- **Step markers** show on every tell of the run in Watch, a preview, a Drill and Review, and only
  on the held tell while Guided holds. A mark shows from its tell tick through its read tick
  (`stepMarkShown`). Review adds an outline on the tile the learner stood on at the read tick. In
  a Drill they are a separate toggle (`drillStepMarkers`) that makes the unit assisted.
- **The pointer** names a semantic target for each input (`PointerTarget`), resolved to a point on
  screen every frame. It illustrates and never clicks.
- **The ghost** is one presentation-only actor slot (`GhostActorInput`), described from the
  renderer's side in [Rendering](rendering.md). It is drawn when its toggle is on in a Drill, in
  Guided or in Review, and never in Watch, where the learner's own character is the demonstrator.
  It hides while the example is not comparable.
- **Overhead lines.** The ghost says each decision's line; in Watch and its preview the
  demonstrator says the same lines. The learner's own character says one thing,
  `GUIDED_PAUSE_SPEECH`, while Guided holds. None of it is a chat entry.
- **Motion.** The rhythm bar's glide, the pointer and the step arrow animate whatever the system's
  reduced-motion setting says, because they carry the lesson's timing
  ([On screen](../design/training-guidelines.md#on-screen)).

### Tutorial Mode and a lesson

Train, on the encounter picker or an encounter's setup card, enters **Tutorial Mode**
(`startTutorialMode` in `src/App.tsx`). It is offered for an encounter that has lessons
(`hasTrainingForEncounter`). Tutorial Mode is free practice, not a session: it loads the encounter
in a tutorial setup that is never saved, holds the run paused with Infinite Health, and opens the
chooser on that encounter's lessons. Nothing is judged and no Tech is running.

Starting a lesson from there ends Tutorial Mode first and then claims the run, so the session
finds the ordinary setup to capture. The setup itself is described in
[Encounter configurer](encounter-configurer.md).

### Development-only tools

These exist only in development builds (`import.meta.env.DEV`).

- **Recording a take.** With `?trainingAuthoring=1` the rail offers a Recorder page
  (`components/TrainingAuthoring.tsx`), and the console handle `__trainingAuthoring` drives the
  same recorder. `TakeRecorder` in `authoring.ts` keeps each input as it reaches the engine;
  `authorTake` extracts the first cycle of each section, reports any later cycle that differs, and
  certifies the take through the same driver and judge as any example. The guide has the steps.
- **Render-only previews in the app.** `?stepMarksDebug=dx,dy`, `?trainingCueDebug` and
  `?guidedHoldDebug` (`src/App.tsx`) present a marker, a lesson's cue tiles or a hold's overhead
  line in the real scene without advancing a fight.
- **The UI harness.** `trainingStrip`, `trainingCatalog`, `trainingPointer` and `stepMarks`
  preview the rail, chooser, pointer and step markers in named states
  ([UI harness](../testing/ui-harness.md)).

## Certification

`src/training/__tests__/` runs every discovered Tech, and the framework's own fixture Techs, on
the real engine through the same driver and judge the app uses.

| Suite | What it proves | What it does not |
|---|---|---|
| **Catalog** (`catalog.test.ts`, `validateCatalog`) | Every Tech file is a valid `tech()` export with a unique id, a registered encounter kind, evidence paths and headings that exist, valid `buildsOn` and `practicedIn`, and every world's attempt bounded by `MAX_TECH_TICKS` | That the evidence supports the claim: that is review |
| **Contract** (`contract.test.ts`), for each world | The example passes its own goal within its bound, reads no `Math.random` and is never reminded of anything; each decision's target is clickable on its tell; the run is the same tick for tick from a dirty engine as from a plain one | That the simulator matches the game |
| **Controls** (`*.controls.ts`, run by the contract) | Each named take gets the verdict it declares, and at least one fails, so the goal judges something. A `guidedAnswer` control pins what Guided does with one click on one tell | Cases no control names |
| **Tips** (the contract, per tip) | The lesson played with the tip's decisions answered by the rule alone (`tipPerformer`) comes out clean, in every world | That the wording says no more than the rule |
| **Displaced learner** (`displacedContract.ts`) | For a learner walked off to other tiles before each ground-click decision, exactly one of held and marked, said, or quiet happens, and the checks the aim names do not then go against them | Every tile a learner could stand on (it plays a spread of them), or checks the aim does not name |
| **Copy** (`copy.test.ts`) | American spelling, only characters the game fonts have, and miss reasons of at most thirty words, for every shipped Tech and every string the training code can say | Whether the words are the right ones |

**Item stats.** An engine without the game's item stats fights with every equipment bonus at zero.
The contract therefore runs twice: once without them, always, and once on the pinned cache that
`npm run setup` fetches, when it is present. A Tech whose take depends on gear numbers declares
`reliesOnItemStats` in its baseline and is certified only on the cache. A Tech that does not
declare it must pass both runs.

**What public CI runs.** `.github/workflows/ci.yml` runs `npm test` without `npm run setup`, so
tests that need the cache skip there. In public CI a Tech that declares `reliesOnItemStats` is
therefore not certified at all, and every other Tech is certified without item stats only. The run
on the cache is a local one; `SCIM_REQUIRE_SETUP=1` turns a missing cache into a failure.

**The displaced-learner contract** is played through the session and read from what the scene is
handed to draw; what goes against the learner is read from the real judge (`displaced.ts`). Each
lesson that asks for a ground click has one file under `__tests__/displaced/`.
`displacedLearner.test.ts` fails when one is missing or when such a lesson has no aim, and
`displacedCertificate.test.ts` checks the contract itself on lessons that are wrong on purpose.

**Fixtures.** The framework's own test Techs live in `__tests__/fixtures/`, outside the catalog,
and are certified by the same contract. They include a second encounter and the lobby, so the
generic driver, judge and baseline are certified on more than one fight.

**The transcript driver** is an audit aid, not a certificate:
`npx vitest run --config scripts/training-transcripts.vitest.config.ts` plays every shipped
lesson in each mode in the test host and writes, tick by tick, what the learner is shown, with a
summary, to the folder it prints. It is kept out of `npm test`
([Checking a lesson](../design/training-guidelines.md#checking-a-lesson)).

Every validation error has one shape (`trainingMessage` in `tech.ts`): the Tech, where, what was
expected and what to inspect. A passing take shows what the simulator does under one seed. It is
not evidence of a game rule: lessons cite committed facts, and the
[evidence standard](../../CONTRIBUTING.md#the-evidence-standard) applies.

## Extending

The step-by-step path, with examples, is
[the training Tech guide](../../.agents/skills/training-tech/SKILL.md). This section says only
what each kind of change touches.

- **A lesson for an encounter that has a binding** is two files: `<name>.tech.ts` and
  `<name>.controls.ts`. A lesson that asks for a ground click adds a third, its file under
  `__tests__/displaced/`. A file named `<name>.draft.ts` is outside the catalog and the contract.
- **A binding for an encounter that has none** is `content/<encounter>/binding.ts`, exporting
  typed helpers in the encounter's own terms: situations built from encounter defaults, signals
  and opportunities, goals that read the encounter's resolution facts, and, where lessons need
  them, guidance, comparability, spawn kinds and tips. The Yama binding and the fixture bindings
  under `__tests__/fixtures/` are the worked examples.

**What the framework expects of an encounter.**

- It is a registered encounter kind whose run can be reset from a run configuration, with every
  seed it rolls in its seed payload, so a baseline can pin them all.
- It emits events, or exposes state, for the facts lessons judge. Where a fact is missing, the
  encounter adds a neutral resolution fact at the branch that decides it, with its own tests.
- It never imports `src/training/`, and its behavior is never changed to make a lesson pass.

## Known limits

- **One mechanic per aim.** An aim judges its click against one mechanic, left alone. Where two
  mechanics overlap in the learner's fight, a click asked for one can walk them into the other,
  and nothing weighs them together.
- **A tell of the learner's own is asked only inside an open cycle.** The Yama binding asks a wave
  that reaches a displaced learner early on the learner's own clock (`ownWaveAim` in
  `content/yama/waveAnswers.ts`). A wave that arrives before the cycle opens cannot be asked, and
  it is not asked on a tell where the example makes a ground click of its own, since a tell asks
  one thing. Where no single plain click within reach passes both arms of a wave, Guided says so
  before the wave lands and does not hold.
- **A marker is a plain click.** A marker says "click here" and nothing about a key. Where only a
  Ctrl-click answers, Guided says so and does not hold. A run-orb click is set aside from an aimed
  hold, and the marker is resolved again if the learner clicks the orb during the hold.
- **Entry has no shipped consumer.** `Entry`, and finding the rhythm again after a miss, are
  implemented and covered only by the framework's own tests.
- **Launch is by encounter kind.** A lesson starts on the engine the app has mounted for its
  encounter kind. A situation whose constructor options differ from that engine's is refused, and
  a variation cannot change them.
- **The rhythm bar shows the picked world.** It draws its decision cells from the picked world's
  example (`CycleView.beats`), so where worlds mark decisions on different offsets the bar can
  show which world was picked before the fight does.
- **Yama is the only encounter with shipped lessons.**

## File map

`src/training/`

| File | Holds |
|---|---|
| `model.ts` | Every type of the Tech model |
| `tech.ts` | `tech()` validation, the author helpers (`beforeOffset`, `decision`, `walkTo`, `protect`, `clickSpawned`, checkpoint helpers), variations |
| `catalog.ts` | Discovery by glob, `validateCatalog`, `MAX_TECH_TICKS` |
| `driver.ts` | `TrainingDriver` (baseline and seek), performers, `runAttempt`, input resolution |
| `judge.ts` | `TechJudge`, cycle reports, open-ended practice |
| `performance.ts` | The pre-roll, `ActorFrame`, `PerformanceCache` |
| `session.ts` | `TrainingSession`: the modes, timers, receipts |
| `sessionView.ts` | `TrainingSessionView` and everything a presenter reads; chooser listings |
| `host.ts` | `TrainingHost`, the learner input policy, host events |
| `guided.ts` | `resolveTell`, `applicableBeat`, `respond`: what a tell asks and how an answer is taken |
| `groundClick.ts` | Projecting a ground click, or no input, as the game moves the player |
| `stepMarks.ts` | Choosing the step marker's tile |
| `track.ts`, `pointer.ts` | `ExampleTrack` and its alignment; pointer cues and which overhead lines are said |
| `reading.ts`, `spoken.ts`, `tips.ts` | The reading rule, the one-at-a-time line channel, tip lookup and text limits |
| `progress.ts`, `help.ts` | Stored progress and help toggles |
| `controls.ts` | Named controls and Guided-answer checks (tests only) |
| `authoring.ts` | Recording a take by playing (development builds) |
| `sample.ts`, `canonicalJson.ts` | Retaining a sample; stable JSON for keys and comparisons |
| `components/` | `TrainingStrip` (the rail), `Results`, `CycleBar`, `Transport`, `TrainingPointer`, `TrainingAuthoring`, and their models (`stripModel.ts`, `pointerModel.ts`, `cueSlot.ts`, `useCueDock.ts`) |
| `content/yama/` | The Yama binding (`binding.ts`), ten lessons with their controls, the learner path and burst drill factories (`learnerPath.ts`, `burstDrill.ts`), and the wave and Shadow Crash aims (`waveAnswers.ts`, `crashAnswers.ts`) |

Outside `src/training/`

| File | Holds |
|---|---|
| `src/hooks/useTraining.ts` | The one session, starting and ending, the presenters' inputs |
| `src/hooks/trainingHost.ts` | `AppTrainingHost` and `TrainingRunSeam` |
| `src/hooks/trainingGhost.ts`, `trainingPointer.ts`, `trainingSpeech.ts`, `trainingStepMarks.ts` | Adapters from the session to each presenter |
| `src/hooks/useSimulationWiring.ts` | The seam's implementation over the live loop |
| `src/render/ghost/` | The ghost actor, its sampling and annotations, the step markers and arrow |
| `src/components/TutorialPickerModal.tsx`, `trainingCourses.ts` | The chooser and the fights it lists |

Tests worth knowing, under `src/training/__tests__/`

| File | Holds |
|---|---|
| `catalog.test.ts`, `contract.test.ts`, `copy.test.ts`, `dependencies.test.ts` | The suites every lesson passes |
| `displaced.ts`, `displacedContract.ts`, `displaced/`, `displacedLearner.test.ts`, `displacedCertificate.test.ts` | The displaced-learner contract |
| `fixtures/`, `sessionFixtures.ts` | The framework's own test Techs and bindings |
| `testEngine.ts`, `fakeHost.ts` | A real engine for a Tech, and a headless host |
| `session.test.ts`, `guided.test.ts`, `judge.test.ts`, `driver.test.ts` | The framework's own behavior |
| `transcripts/` | The transcript driver |

Encounter-specific proofs sit with the content, in `src/training/content/yama/__tests__/`.
