---
name: training-tech
description: Add or change a training Tech (a single-skill drill in src/training/content), including its encounter binding, situation, recorded or hand-written take, goal evidence, guidance, comparability, named controls and the contract tests.
---

# Training Techs

A Tech teaches one skill inside the real fight. It is a `tech({...})` default export in
`src/training/content/<encounter>/<name>.tech.ts`, found by a glob: no registry, course or
command id. Its take (the `example` inputs) is the only demonstration you write. Watch, Guided,
the ghost, the pointer, the drill's Review and CI all derive from it.

Yama is the only encounter with shipped lessons. Read one before you write one:

- [`shadow-waves.tech.ts`](../../../src/training/content/yama/shadow-waves.tech.ts) and its
  [controls](../../../src/training/content/yama/shadow-waves.controls.ts): one mechanic, two
  variations, judged by outcome. The shortest complete lesson.
- [`flare-pair.tech.ts`](../../../src/training/content/yama/flare-pair.tech.ts): one decision
  sequence that relies on gear numbers, again with only its mechanic live.
- [`melee-step-out.tech.ts`](../../../src/training/content/yama/melee-step-out.tech.ts): an
  opening and a loop.
- [`learnerPath.ts`](../../../src/training/content/yama/learnerPath.ts): the layered path up to
  the whole phase.

Use them for shape, not as facts about another encounter.
[`docs/architecture/training.md`](../../../docs/architecture/training.md) says how the framework
works (the model, the judge's rules, the modes, certification); this guide is the how-to.
Read [`docs/design/training-guidelines.md`](../../../docs/design/training-guidelines.md) first: the principles every lesson is held to, with their reasons.

## The working path

Adding a lesson to an encounter that has a binding is two files: `<name>.tech.ts` and
`<name>.controls.ts`. Nothing else lists it; no test inventory names it. Work through these in
order. Each step links to its detail below.

1. **Pin a situation.** Ask the binding for the tick-zero setup and the tick teaching begins
   (`phase3.situation({ ..., throughTick })`). The seek to `throughTick` is quiet; `prefix`
   inputs set the scene during it, by absolute tick. Seeds are pinned by the binding, so the
   fight plays the same every time.
2. **Name the tell.** Each section starts on an opportunity the binding reads from the fight
   (`phase3.wavesNear(HOME, 4)`, `phase3.flaresAppear()`): a sample the learner can see. Offsets
   in the take count from that sample. One section played once is one decision sequence; `count`
   repeats a rhythm; several sections make an opening and a loop
   ([cycles](#one-example-plays-every-cycle), [how practice ends](#how-open-ended-practice-ends)).
3. **Judge the outcome.** Take the goal from the binding (`phase3.wavesGoal(...)`), which reads
   what the fight resolved: a hit, a kill, a prayed attack. Judge the result, not the route, so
   any move that works passes ([goals](#goals-evidence-versus-method-checkpoints)). What would
   hurt the learner is required; what is merely worth doing is a reminder.
4. **Write or record one example.** `beforeOffset(1, ...)` lands before the next tick advances.
   [Record it](#recording-a-take) in the development app with `?trainingAuthoring=1`, or
   [write it by hand](#writing-a-take-by-hand). Give the plainest case first: Watch opens on it.
5. **Mark the decisions.** Wrap each input the learner decides on in `decision('Prompt.', ...)`.
   The prompt is Guided's hold text, the pointer's label and the line over the demonstrator's
   head from the tell until the input lands, so keep it to a few words. Unmarked inputs are
   supporting: never held for. For a ground click, give the binding an aim so Guided takes any
   click that achieves it ([guidance](#guidance-and-comparability)).
6. **Add a failing control, and where it matters a passing alternative.** In
   `<name>.controls.ts`: idle fails; a late or wrong input fails on the check you expect; another
   valid way (two tiles instead of one, the other target first) passes. A required check is
   proved by a `failsOn`, a reminder by a `passes` with `reminds` ([controls](#controls)).
7. **Certify.** `npx vitest run src/training`. The catalog test checks the file, its evidence
   and its bounds; the contract tests play the example and every control on the real engine
   ([errors](#contract-tests-and-their-errors)).
8. **If the take relies on gear numbers** (a kill, a flare that must die to one cast), declare
   `reliesOnItemStats: true` and verify it locally after `npm run setup`. Such a Tech is
   certified only on the pinned cache, and public CI runs without it: there its checks are
   skipped, so your local run is the only evidence. Say in the pull request that you ran it.

Lesson text follows the guidelines' [Words](../../../docs/design/training-guidelines.md#words):
the game's and the wiki's names for things, a title that makes sense on its own, American English.
Two things the tests enforce: a check's name is learner text (Results shows "Missed" before an
outcome's name), and only characters the game fonts have, so a straight apostrophe and no ellipsis
(`copy.test.ts`). Keep prompts and notes short: a line is on screen about three ticks for every ten
words, and a line that cannot stay up that long is not said. A miss's reason says what happened in at
most thirty words (`copy.test.ts`); the advice belongs to the check's tip, which is shown with it.

A rule of thumb the lesson teaches can be a **tip**: one line of at most thirteen words with the
rule as something to do (`Tip`, `follow(sample)`), defined once in the binding for its mechanic and
listed in `tips` by each lesson that has the mechanic. It must be executable, because it is
certified and shown only where it is true
([Tips](../../../docs/architecture/training.md#tips)). If the check can also miss for a cause the
tip does not answer, return that reason as `{ reason, untipped: true }` and the tip stays away from
it. See `phase3.tips` in [`binding.ts`](../../../src/training/content/yama/binding.ts).

Bump `goalVersion` whenever the goal changes what counts; stored progress is keyed by it. A
change to wording, markers or what Guided holds for is not a goal change. Each lesson's own file
states its `goalVersion` (the catalog test checks it): a factory that builds several lessons
(`learnerTech`, `burstTech`) takes it as an input, so a change to one lesson's goal never resets
its siblings' results or leaves its own counting.

Not on this path, because no shipped lesson uses it: an `entry` (a rhythm the learner must find
before the sections start, and find again after a miss). The design reference covers it
([Sections, anchors and entry](../../../docs/architecture/training.md#sections-anchors-and-entry));
ask before building a lesson on it.

## Evidence

- A passing take shows what the simulator does under one seed. It is not evidence of an OSRS
  rule. Every claim the Tech teaches (a timing, a tile, which prayer) cites committed facts in
  `evidence`, as repository paths with optional `#heading` anchors. The catalog test checks
  that each file and heading exists. The
  [evidence standard](../../../CONTRIBUTING.md#the-evidence-standard) applies, including
  research and approval before non-trivial mechanic work.
- To rely on the OSRS Wiki or another permitted source, add what it says, quoted and cited, to
  the encounter's facts doc under `docs/encounters/`, and cite that section. The Tech never
  cites a URL. Yama's melee Tech cites
  `docs/encounters/yama-facts-spec.md#melee-swings`, which quotes and cites Yama/Strategies.
- A rule of thumb the text states ("when the wave is four tiles away") needs its own proof on
  the engine: an engine test that plays it in every case the lesson meets and just outside it,
  cited in `evidence`
  ([`waveRule.test.ts`](../../../src/training/content/yama/__tests__/waveRule.test.ts)).
- Never change encounter behavior to make a Tech pass. If a goal needs a fact the encounter
  does not expose, the encounter adds a neutral resolution fact where it decides it, with its
  own tests and no training import.

---

Everything below is reference for the steps above.

## Sections, summaries and names

- When the last section's `until` signal ends the Tech, its optional `ending` is one line that
  tells the learner why the fight stopped, whatever the verdict
  (`ending: 'Yama is dead: the phase is over.'`); without it a pass says only "Clean.". A
  repeating last section practiced open-ended ends the same way with `endsWhen`
  ([below](#how-open-ended-practice-ends)).
- A one-off section whose goal window must fit its longest variation can end sooner with
  `until`: the waves lesson ends a few ticks after its last wave, hit or not.
- Give each section one `summary` line in the player's terms. In a Tech of several sections,
  give each a short `name` ("Opening", "Cycle"): the strip then names a cycle by it, alone for a
  section that plays once ("Opening missed.") and with its number for one that repeats
  ("Cycle 5"). Without a name it also says "Cycle 5".

## One example plays every cycle

A repeated section has **one** example, and it is played, certified and coached in every cycle
of it: the second loop gets the same inputs at the same offsets as the first. Write it so it is
right in every cycle, and check what the encounter does per cycle before you rely on it:

- **Something rolled per attempt** (which style opens, which way a burst starts) is a
  [variation](#variations): each world has its own example. Variations are per attempt, not
  per cycle.
- **Something that follows the learner** (a hazard aimed at their own tile) makes the example a
  different fight once the learner stands elsewhere. Say when with
  [comparability](#guidance-and-comparability); the goal still judges the learner's own fight.
- **NPCs with fresh ids each cycle** (Yama's void flares are `vf-0`, `vf-1`, ... in spawn order)
  cannot be clicked by id. Click them by what the cycle produced:
  [`clickSpawned`](#writing-a-take-by-hand).
- **A section that repeats until a kill** plays its one example in every loop up to the kill,
  so every one of those loops must deal what the example was written for. Pick the seeds for
  which that holds, and have the binding check it rather than trust it. The Yama learner path
  is the worked example: its worlds share fireball seeds searched for ones that deal the same
  Shadow Crash lines for `SAME_LINES_LOOPS` loops (`WORLDS` in `learnerPath.ts`), and
  `phase3.route` throws when a loop of the section would deal other lines.
- **Something that differs from cycle to cycle in a way none of these covers** cannot be one
  example. Split the section, or teach it as separate sections or Techs.

The recorder reports any later cycle played differently from the first by input, which is a
quick way to find out.

## How open-ended practice ends

A last section that repeats (`count` above 1, no `until`) is practiced open-ended: Solo and
Guided keep opening and judging its cycles for as long as its start keeps coming. When an
encounter fact ends the fight for good (the boss is defeated), declare it on that section:

```ts
endsWhen: { signal: phase3.yamaDefeated(), ending: 'Yama is dead: the phase is over.' },
```

What the judge and the session then do is in
[Sections, anchors and entry](../../../docs/architecture/training.md#sections-anchors-and-entry)
and [Endings](../../../docs/architecture/training.md#endings). For an author it comes to this: the
end is never a failure by itself, a miss already decided stands, and the cycle still open closes
with no verdict and no count.

Without `endsWhen`, training owns completion, so the boss's death does not end the fight: the
judge waits out the cycle and then a start that cannot come. Do not paper over that by making
outcomes pass once the boss is dead. "Nothing more is required" means the cycle is
interrupted, not passed. Keep open-ended sections open-ended; do not turn them into `until`
sections to get an ending.

## Groups, topics and paths

Four optional fields place a Tech in the picker, by what the player wants to do rather than who
they are. None of them locks, gates or completes anything.

How the chooser lists and suggests lessons from them is in
[Finding a lesson](../../../docs/architecture/training.md#finding-a-lesson).

- **`purpose`**: the Tech's section. The sections come in this order:
  - `'learn'`, the learning path: builds the real fight one mechanic at a time;
  - `'fight'`, the full fight: the real thing, to its end;
  - `'drill'`, drills: one mechanic, short and repeatable, with only that mechanic live (below);
  - `'method'`, methods: a named way of playing the fight (a melee method, a cycle).

  A Tech without a purpose is listed with the drills.

  A drill's situation turns off the boss's own attacks and every other hazard (Yama's
  `phase3.situation({ layers: { fireballs: true }, yamaAttacks: false, ... })`), and its example and
  goal ask for nothing those would need: no prayer switch, no `unprotected attack`. Certify that
  the mechanic runs the same that way as in the full fight, on the same ticks and tiles and as in
  the layered lesson that adds it
  ([`oneMechanic.test.ts`](../../../src/training/content/yama/__tests__/oneMechanic.test.ts)). If it
  does not (a hazard his attacks move), the lesson belongs on the layered path instead. Bump
  `goalVersion` when a change like this alters what counts: results stored under the old version
  then load as nothing.
- **`topic`**: one short label for the mechanic or style the Tech is about ("Shadow Crash",
  "Void flares", "Melee"), shown as a tag on a drill or method. Not blank, no newline.
- **`about`**: one line saying what the learner can do after it, shown when the player turns on
  the picker's descriptions. Every catalog Tech has one. Not blank, no newline.
- **`buildsOn`**: the id of another Tech of the same encounter that this one adds to. Within a
  section a path stays together, each Tech right after the one it builds on; the learning path's
  steps are numbered. It may point into another section (a drill can build on a step of the
  learning path), where it orders nothing. The catalog test refuses an unknown id, another
  encounter's Tech and a cycle.

```ts
purpose: 'drill',
topic: 'Void flares',
about: 'Kill both void flares of a pair in one cast each with Mark of Darkness, and be straight back on Yama.',
```

```ts
buildsOn: 'yama-mage-prayers',
```

## Variations

A lesson can have several worlds: the fight deals one of a few openings, and the learner must
read which. Each world is a **variation**: a name and only what differs from the Tech, which is
its `situation` (other seeds, mechanic options or prefix) and its `example` for any span it
names (`entry` or a section id, keyed as a take). Section ids, starts, goals, summaries,
guidance and comparability are the lesson's and shared. The first variation is usually the
Tech itself, with only a name. From
[`src/training/__tests__/sessionFixtures.ts`](../../../src/training/__tests__/sessionFixtures.ts):

```ts
export const twoWays = lobbyTech({
  id: 'two-ways',
  sections: [
    {
      id: 'go',
      start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
      example: [decision('Step north.', beforeOffset(1, walkTo(AWAY)))],
      summary: 'Step off the tile you start on.',
      goal: { expect: [offTheStart], avoid: [], checkpoints: [], within: 4, timeout: 'You did not step off.' },
    },
  ],
  variations: [
    { name: 'From the spot' },
    {
      name: 'From the other tile',
      situation: { ...holdTheSpot.situation, baseline: { ...holdTheSpot.situation.baseline, start: AWAY } },
      example: { go: [decision('Step south.', beforeOffset(1, walkTo(SPOT)))] },
    },
  ],
});
```

A Tech with variations has at least two, each with a unique one-line name, the lesson's
encounter and its constructor `options` (the app plays every world on the one engine it built
for the lesson; seeds, mechanics and opening commands may differ), a valid seek, and examples
only for the lesson's spans that fit their windows.
`tech()` checks all of it and names the variation. A Tech without `variations` needs nothing.

How each mode picks and shows a world is in
[Variations](../../../docs/architecture/training.md#variations). In tests, `TrainingSession`'s
`pickVariation` option replaces the pick.

`techVariation(tech, index)` returns one world as a Tech (with `variation` set to its index),
and `variationsOf(tech)` all of them; both give the same objects each time, so each world's
example is pre-rolled and cached once. The catalog bounds every world by `MAX_TECH_TICKS`, and
the contract tests certify each world's example, determinism and dirty-engine run separately.

## Recording a take

In a development build (`npm run dev`), a session can record the take while you play it:

1. Start the Tech from the Training picker. A new Tech may have `example: []` while you author
   it. Its drill then cannot set up, because the example fails its own goal, but recording
   does not need the example.
2. In the browser console, run `__trainingAuthoring.record()`. The situation is prepared as a
   drill's, and the fight runs at your own pace. Play it correctly once. Verdicts show as a
   learner's would; nothing is counted or stored. The old example coaches nothing meanwhile:
   no ghost, footprints or pointer, whatever the help toggles say.
3. The recording ends with the attempt (the authored cycles), or on
   `__trainingAuthoring.stop()`. Then `__trainingAuthoring.result().take` holds `snippet` and
   `report`; `copy(__trainingAuthoring.result().take.snippet)` copies the snippet.
   `__trainingAuthoring.discard()` drops it.

The framework's fixture wave lane (`src/training/__tests__/fixtures/yama/wave-lane.tech.ts`, a
test Tech the app never lists) played as authored records as:

```ts
// The take recorded for yama-wave-lane. Mark each decision: decision('prompt', beforeOffset(...)).
// section 'cross-and-return'
example: [
  beforeOffset(1, walkTo([30, 38])),
  beforeOffset(14, walkTo([30, 36])),
  beforeOffset(20, walkTo([30, 34])),
  beforeOffset(38, walkTo([30, 40])),
],
```

Paste each `example` into its section, then mark the decisions yourself: they are never
inferred.

For a Tech with variations, record one world at a time: `__trainingAuthoring.record(1)`
records the second variation (`result().variations` lists the names in order; `record()` is
the first). The strip names the world while recording, the take is certified in that world, and
the snippet is that variation's `example` object:

```ts
// The take recorded for two-ways, variation 'From the other tile'. Paste it as that variation's example, then mark each decision: decision('prompt', beforeOffset(...)).
example: {
  go: [
    beforeOffset(1, walkTo([31, 25])),
  ],
},
```

- Each input is kept at the tick it reached the engine, after your input lag, not when you
  clicked. A Ctrl-click keeps its modifier (`ctrl: true`), and Guided then asks for Ctrl too.
  A Take on a ground item is kept as `pickupGroundItem` and played back as the live click is:
  a walk to the pile, then the pickup.
- Every input you made is kept, including ones that did not matter. Remove nothing unless you
  check the take again.
- One cycle of each section becomes the take, the first. Later cycles are compared with it,
  and any difference is reported by input rather than chosen between.
- An input a take cannot hold gives no take at all, and the report names its tick and type.
  These are an interface click (any action that is not one of the player's own inputs) and an
  input made while no cycle was open (before the first start, or between cycles).
- Before it is offered, the take is played quietly through the same driver and judge as any
  example. The report says whether it passes the goal, and whether its player frames match
  what you played (the first differing tick and field if not). Paste it only when the report
  says `usable`. A take that fails its goal is shown for diagnosis only.

Recording is absent from production builds: the authoring module and the console handle load
only behind `import.meta.env.DEV`.

## Writing a take by hand

The author helpers are in [`src/training/tech.ts`](../../../src/training/tech.ts):
`beforeOffset`, `beforeTick`, `decision`, `walkTo`, `protect` and `clickSpawned`. Any other
player input is written as its action, with `ctrl: true` on a Ctrl-click:

```ts
const runToggle: TakeInput = { kind: 'action', action: { type: 'runToggle' } };
```

```ts
example: [decision('Step across.', beforeOffset(1, { kind: 'walk', to: AWAY, ctrl: true }))],
```

Both are from `src/training/__tests__/guided.test.ts`: a run-orb click, and a walk clicked
with Ctrl held.
`TAKE_ACTION_TYPES` in [`model.ts`](../../../src/training/model.ts) lists the player's own
actions. Debug, reset and encounter commands are refused, and so is `ctrl` on anything but a
walk or a click on an NPC.

**A walk and an NPC click at the same offset do not both happen.** Inputs at one offset are
applied in order, as clicks are live: a click on an NPC replaces the walk, and a walk drops the
attack target. Walk, then click, and the player attacks from where they stand; click, then
walk, and they walk. To step and then attack, put the click at a later offset.

**NPCs a cycle produces.** Clicking an NPC by its id only works when the id is the same every
cycle. For NPCs a fight mints fresh ids for, the binding declares a **spawn kind** in encounter
terms, and the take names "the first void flare this cycle produced":

```ts
// The flare pair, with the binding's kind:
spawns: { voidflare: phase3.voidFlares() },
// ...and its example's clicks (`phase3.flareClicks`):
decision('Flare: attack it.', beforeOffset(spawned + FLARE_CLICKS.first, clickSpawned('voidflare', 0))),
decision('Other flare: attack it.', beforeOffset(spawned + FLARE_CLICKS.second, clickSpawned('voidflare', 1))),
```

`clickSpawned(kind, index)` is the `index`th (0-based) NPC of `kind` produced from the cycle's
start sample on (that sample included). It attacks unless you give another NPC click as its
third argument, such as `{ type: 'manualCast', spellName: 'Ice Barrage' }`. Flares
spawned before the cycle started are not counted: index them from the cycle they belong to.
`tech()` refuses a kind the Tech does not declare and a negative index.

- Every place the take is played resolves it against that run's own cycle: certification, the
  pre-roll, Watch, the ghost and the pointer (which Watch shows on the example's own world).
  If the cycle has not produced it, the example fails by name, for example
  `click-markers / click, cycle 1, offset 1: expected marker 3 of this cycle (spawn kind 'marker', index 2), but the cycle has produced 2 so far.`
- **A decision clicks what the player can click on its tell sample**, the sample Guided holds
  on: the NPC is there, alive and targetable by the engine's own rule (`isNpcTargetable`, which
  the game's picker uses). A scripted click bypasses the picker, so check the NPC's first
  targetable tick: Yama's void flares appear some ticks before they can be clicked. The contract
  tests check every world's example, for example
  `yama-flare-pair / pair, cycle 1, offset 3: expected the decision's target to be clickable on its tell sample (tick 63), but that void flare cannot be clicked yet.`
  In the learner's own fight, where their NPC may already be dead or gone, Guided declines that
  hold and says why in one line (it ends "but that void flare is already dead, so Guided does not
  hold it."), and holds the next decision as usual.
- **Guided** holds for the learner's own NPC of that cycle, and takes clicks on one kind with the
  same action and Ctrl in either order
  ([One hold, one tick](../../../docs/architecture/training.md#one-hold-one-tick-reference)): the
  flare pair's learner may take the second flare first. Guided cannot hold a learner to an order
  within such a set, so a lesson whose point is the order judges it in its goal. A click by fixed
  id, or with another action, keeps its place.
- **The recorder** keeps a click on an NPC of a declared kind, produced in the current cycle, as
  `clickSpawned(...)`; any other NPC click keeps its literal id.

The binding's kind reads one sample and lists the ids it spawned, in order. Yama's flares are
announced with `voidflare_spawned`; an event's fields are `unknown` to the binding, so it checks
the id's type before taking it (`phase3.voidFlares` in `binding.ts`):

```ts
voidFlares(): SpawnKind {
  return {
    name: 'void flare',
    spawnedIn: (sample) =>
      sample.events.flatMap((event) =>
        event.type === 'voidflare_spawned' && typeof event.flareId === 'string' ? [event.flareId] : [],
      ),
  };
},
```

## Goals: evidence versus method checkpoints

Judge by the name of the lesson.

- **Outcomes** (`expect`) and **hazards** (`avoid`) read what the engine resolved, never a
  click count or rolled damage. The learner path's `unprotected attack` hazard reads each hit's
  own `prayedCorrectly`.
- **A check shared by several lessons may name the lesson that practices it alone**:
  `practicedIn: '<tech id>'` on the hazard or outcome, where the binding defines it. A miss on it
  in any other lesson then carries that lesson as an offer in its result
  (`ResultReceipt.practice`); nothing is required or gated by it. The catalog test checks the id
  names a Tech of the same encounter. A lesson's own checks need none.
- **A goal establishes that the named skill happened**, not only that nothing went wrong.
  Hazards alone pass a learner who avoided the problem some other way: a prayer lesson passed
  standing beside the boss on Protect from Melee, and a melee lesson by casting from range. Add
  an outcome (or checkpoint) for the skill itself, then add the way around it as a failing
  control. The learner path's prayer lesson (`castsPrayedAgainst` in `content/yama/binding.ts`)
  passes once Yama has landed both a fire and a shadow attack on their protection prayers in the
  cycle (each hit's own `prayedCorrectly`), and fails only at the end of a completed cycle without
  both. It deliberately does not fail early on a swing: a positive outcome that can also fail
  early is scored inconsistently once it is satisfied. A swing that lands unprotected is the `unprotectedAttack` hazard's. The melee lesson's
  outcome (`meleeAttackOnYama`) is a melee attack the learner started on Yama in the cycle.
- **An outcome is not looked at again once it is met.** So never award it while what it stands for
  can still go wrong: an outcome that says "the mechanic did not hit you" passes only when that
  instance of the mechanic can no longer hit anyone, read from the fight's own data for it, and
  fails on a hit until then. Yama's wave skip (`wavesPassed`) is earned when the group's last wave
  has left the arena, not when it has gone by the learner, who could still walk into its other arm.
  Add the run that would have slipped through as a failing control (step in, then walk to where the
  mechanic still is). When a section also ends on a signal (`until`), make the signal the same
  moment or later and give its bound the ticks between the seek and the cycle's start, so the
  section ends on the signal, after the outcome is earned; assert that on the example.
- **Method checkpoints** (`onTile`, `movedTo`, `prayerActive`, `attackStarted`, each in a window
  of offsets) are for a lesson that names its method. The framework's fixture wave lane
  (`src/training/__tests__/fixtures/yama/binding.ts`) requires the route, so each crossing is a
  `movedTo` onto its marker, timed to its wave, alongside the hit hazard:

```ts
const crossings = lane.markers.map((marker, k): Checkpoint => {
  const from = k === 0 ? lane.home : lane.markers[k - 1];
  const wave = waves[k].index;
  const onto = `the ${ordinal(k)} marker`;
  return {
    ...movedTo(
      from,
      marker,
      [litAt(marker, wave), litAt(from, wave)],
      `You did not cross the ${ordinal(k)} wave onto ${onto}. Wait on ${placeName(from)} and step onto ${onto} as that wave passes.`,
    ),
    name: `crossing ${k + 1} onto ${tileName(marker)}`,
  };
});
```

Write each miss reason in the player's terms (the tell, the wave, "the second marker"); exact
ticks and tiles stay in the verdict's fields. The judge's rules (first verdict stands, hazards
hold a pass until the window ends, a failure beats a pass on the same tick) are in
[Goal and evidence](../../../docs/architecture/training.md#goal-and-evidence).

A settled cycle's report lists its hazards, and each outcome or checkpoint it missed, by the names
you gave them, so name them in the player's terms too.

A goal may also count things for the report with **`measures`**: named whole numbers per sample,
summed over the cycle. They are never judged. Do not give one a target or call any value best.
From `src/training/__tests__/session.test.ts`:

```ts
const onTheSpot: Measure = {
  name: 'ticks on the spot',
  observe: ({ state }) => (state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? 1 : 0),
};
```

Give it in the goal as `measures: [onTheSpot]`. Measure names are one line and unique within the
goal; a value that is not a whole number of at least 0 stops the drill with an error naming the
measure.

## Guidance and comparability

Both are optional, both are binding code, and neither changes what the goal judges.

- **`guidance`** decides, on the tell sample, what a marked input asks of this learner. Without
  it Guided holds for every one, as the example made it. `applies` returns nothing (the input
  applies as it is), `satisfied`, `not-applicable`, `instead` or `later`; what Guided does with
  each is in [Guidance](../../../docs/architecture/training.md#guidance). Never infer `satisfied`
  from a state equality alone: standing early on the tile a step goes to is not taking the step.

  The shipped rule is `phase3.guidance` in
  [`binding.ts`](../../../src/training/content/yama/binding.ts): a prayer switch reads the attack
  Yama actually started on the tell (`prayerApplies`: satisfied when that attack's protection is
  already up, `instead` when he started the other style, not applicable when he swung); the click
  on the second flare waits until the learner's cast at the first has left (`flareClickWaits`); a
  click on Yama or on a flare is satisfied when it is already the target, and Mark of Darkness
  when it is already active. A hold never asks for what the tell shows done: the contract test
  fails on one. Read it there rather than from a copy here.

  A beat Guided declines wholly (every marked input satisfied or not applicable) shows no "Now:"
  prompt, and the reason you give is the only word for that tell, so write it in the learner's
  terms. A beat declined in part holds for the rest, and its prompt is theirs.

  A beat's context has `input` (as the example has it) and `resolved` (the same input in the
  learner's fight, with a `clickSpawned` target naming the learner's own NPC). Read `resolved`
  to compare with the state. For a prayer decision, read the attack actually committed on the
  tell sample (the cast the learner sees start), not the example's plan: in the learner's fight
  it may be the other style.
- **`comparability`** says when the example stops matching the learner's world, for the ghost
  and the pointer: an encounter that aims at the player (a hazard on their own tile) shows the
  example a different fight once the learner stands elsewhere. `diverged(sample, world)` gives a
  one-line reason, and `realigns` picks the cycle start that brings it back. It never decides a
  Guided hold. Yama's Shadow Crash is the worked example: it is aimed at the player's own tile,
  so `phase3.aimedCrashes` in
  [`src/training/content/yama/binding.ts`](../../../src/training/content/yama/binding.ts)
  reports a divergence as soon as a set is aimed anywhere but where the example's was, and
  realigns at a loop start with the learner back home. An encounter whose patterns ignore the
  learner needs none.
- Both are shared by every [variation](#variations). Each call says which world is playing:
  `variation` (`{ name, index }`, or null for a Tech without variations) on a beat's context,
  on `realigns`' start, and as `diverged`'s second argument. Read it there; do not infer the
  world from the encounter's state.

### Ground clicks judged by what they accomplish

A dodge usually has more than one right tile: either side of a line, any tile out of a blast.
Without help Guided takes only the example's tile. `guidance.groundClickAim` lets a binding say
what a ground click must accomplish against the mechanic its tell shows, and Guided then takes
any click that does. It states the purpose; it never lists tiles.

- **When it is asked**: on the tell, after `applies` let the input apply, and only for a beat
  whose one marked input is a ground click, with no other ground click in the beat. Any other
  beat (a flare pair, a prayer and a step together) stays exact.
- **What it returns**: undefined keeps the example's click, exactly. `{ kind: 'not-applicable',
  reason }` when the tell is not there or the aim cannot be judged from here: Guided does not
  hold, as for any skip. Otherwise a `GroundClickAim`: the hold's `instruction` (up to nine
  words, shown in place of the example's prompt while it holds; Watch and the ghost keep the
  prompt), `answeredBy(move)`, which accepts or refuses with a reason in the learner's terms, and
  `checks`, the names of the goal's checks the click answers (the hazard it avoids, the outcome it
  earns). The contract test plays the marked tile from many places and requires that none of
  those checks then goes against the learner, so name them; an aim that names none fails it.
- **The marker is the learner's**: the framework chooses it from where the learner stands
  ([The step marker](../../../docs/architecture/training.md#the-step-marker-reference)). If the
  lesson teaches particular tiles against the mechanic (one tile to the side of this line, the
  tile the waves are met from), return them as `marks`, read from the tell's sample like the rest
  of the aim. Never put the example's own tiles there.
- **The tip is shown only where it is true**: the framework decides that from the tip's own rule
  ([Tips](../../../docs/architecture/training.md#tips)), and you write nothing for it. Return
  `untipped: true` only where the tip's wording asks for more than its rule checks (Yama's "one
  tile to the side" is not true for a learner whose side tile is a run away).
- **What it judges**: `move` is the click projected the way the game moves the player
  (`projectGroundClick` in `src/training/groundClick.ts`): the ground path re-found each tick
  from the learner's actual tile over the arena's collision, one step walking or two running
  (the run setting, flipped by the click's Ctrl, while run energy surely lasts; a run-orb click
  staged with it clears the Ctrl, as the game does, so the toggled setting alone decides).
  `move.at(tick)` is the tile a committed sample of that tick shows. A mechanic that reads the
  player before its own tick's movement (an impact on tick I) reads `at(I - 1)`.
- **The contract**: this ground click, left to take effect with no further corrective click,
  answers the mechanic visible on this tell. The projection never adds the example's supporting
  clicks, and where it cannot be known Guided says so rather than guess
  ([Guidance](../../../docs/architecture/training.md#guidance)).
- **Doing nothing is not a click**: Guided is quiet on a decision only when making no input
  answers your aim, and a learner already walking carries on. The framework projects that walk
  for you (`projectNoInput`, from `Sample.walkTarget`) and never declares the aim answered where
  it cannot (the learner is following a target). So `answeredBy` must be right for a move that
  starts mid-walk and for a click on the learner's own tile, which stops them: do not assume the
  learner stands still on the tell.
- **One rule for every click**: the example's own click is judged like any other, because after
  an earlier alternative answer its coordinate may be wrong from where the learner stands. Each
  later hold is resolved from its own tell, wherever the learner is. The click's Ctrl must still
  be the example's, and a click on an NPC is never a ground click.
- **Read what the aim needs on the tell**, inside the call: the sample is valid only then.
- **Read only as far as the mechanic**: set `readsThrough` to the last tick `answeredBy` reads
  (the hit's `I - 1`, or `I` for a check on the sample of tick I). The click is then projected only
  through that tick. A long click is judged on what the mechanic reads, and run energy is
  questioned only inside that interval. Reading `move.at` past it throws, unless the click has
  already arrived, and Guided lets go of the hold. Without it, the projection runs to the end of
  the path, and a long click on low energy is refused as unknown. Read every tick on the path the
  click walks (`move.at(tick)`), never on the tile clicked: a long click is still on its way
  while a hazard goes on being checked. When the last check comes after the step has landed, name
  the earlier tick the marker shows the landing on with `marksAt` (Yama's wave step reads to its
  last check and marks the wave's arrival, `waveStepAim`).
- **Read as far as the mechanic can still hit**: the marker is looked for within reach, but the
  learner may click anywhere, and the aim answers for that click too. `readsThrough` must cover
  every tick on which the mechanic this decision is about can still hit a learner who went
  wherever the click took them, taken from the fight's own data for that instance of the mechanic
  (Yama's wave is read until that wave has left the arena, `waveLife`), never a few ticks past the
  example's tile. Stop at that instance: a later one is the next decision's. Check it against the
  engine with clicks across the arena, observing the fight to the mechanic's real end by a route
  that does not go through your own window (`waveAnswers.test.ts`).
- **Never leave a hold unanswerable.** On the tell, check that some click the aim would accept
  exists from where the learner stands: try the few candidate tiles the mechanic allows (its safe
  tiles or sides) with `projectGroundClick(moveFactsOf(sample), { to }, [], readsThrough)` and
  `answeredBy`. If none does (both safe tiles unwalkable, the player boxed in), return
  `{ kind: 'not-applicable', reason }` in the learner's terms: Guided does not hold, and the cycle
  is theirs. The framework does not search the arena for you. It lets go of a hold on its own
  only when the arena's collision is reinstalled under it or `answeredBy` throws, and then the
  cycle is lost to Guidance with that reason.

The framework's fixture, [`line-dodge.tech.ts`](../../../src/training/__tests__/fixtures/lobby/line-dodge.tech.ts),
is a line through the player's tile that hits three ticks after the tell:

```ts
const lineGuidance: Guidance = {
  groundClickAim: ({ sample }) => {
    // Read now: the sample is only the call's.
    const line = lineOf(sample);
    const hitTick = sample.tick + HITS_AFTER;
    return {
      instruction: 'North-south line: get clear to either side.',
      // The hit reads the tile its own tick's sample shows: nothing after it matters.
      readsThrough: hitTick,
      answeredBy: (move) =>
        move.at(hitTick)[0] === line
          ? { accepted: false, reason: 'That keeps you on the line: step to either side.' }
          : { accepted: true },
    };
  },
};
```

Pin the answers in the controls file with `guidedAnswer`, as a Solo verdict is pinned (see
[Controls](#controls)): a click to either side accepted, one along the line refused.

**A marker is a plain click.** Guided marks only a tile whose plain click answers. If your
example's own click answers only with Ctrl held, or by running on past the tile it is on when the
marker is shown, its landing is not marked. Author the example so that a plain click on where it
lands is an answer.

**One hold, one tick.** A decision you put off with `later` can come due on the tell of a ground
click. Guided then holds for the ground click alone and asks your `applies` about the other input
again on the next tell
([One hold, one tick](../../../docs/architecture/training.md#one-hold-one-tick-reference)). Make
`applies` right for that later tell too.

A shipped lesson's ground click always has an aim: an exact tile cannot follow a learner who
stands elsewhere, and the contract test (`displacedLearner.test.ts`) fails on one. A lesson that
teaches one route still says so through its aim: it takes only the route's tile and names it in
`marks`.

**A mechanic the example needs no input for.** One move of the example can answer two mechanics
(Yama's step into a wave also takes the example off the first set of the Shadow Crash aimed a tick
later), and a learner standing elsewhere still has to answer the second. Give the binding
`guidance.unmarkedGroundClick(tell)`: on a tell where the example makes no ground click, return
`{ prompt, aim }` for the mechanic the learner's own fight shows there, or undefined. The
framework asks it like any other aim. Keep it cheap and specific: it is asked on every such tell.
Yama's covers each Shadow Crash set aimed at the learner and the step back to the tile the waves
are met from (`phase3.guidance`).

Run `npx vitest run src/training/__tests__/displaced` after writing or changing an aim. It plays
each lesson with the learner walked off before each ground-click decision and prints, per lesson,
how many were held and marked, said, or quiet, and anything that broke. A new lesson that asks
for a ground click needs its own three-line file there,
`src/training/__tests__/displaced/<lesson id>.test.ts` (copy a sibling): the lessons run side by
side in the worker pool, and `displacedLearner.test.ts` fails until the file exists. An aim's
`checks` must name at least one check the section's goal requires, spelled as the goal spells
it: the contract fails an aim that names none.

**A mechanic that reaches the learner on their own clock.** The example's tells are timed for
the example's tile. If the mechanic reaches a learner standing elsewhere sooner than that (a
shadow wave down its path), the example's tell comes too late for them. Ask it of them from
`unmarkedGroundClick`: read where they will be with no further input
(`projectNoInput(moveFactsOf(sample), ...)`), find when the mechanic reaches them there, and
return the aim on the last tell a plain click still passes it (Yama's `ownWaveAim`). Keep that
aim clear of any other mechanic already on its way, and of anything else the lesson's goal asks
of the click, so the marked tile earns what the lesson judges.

## Writing a binding for an encounter that has none

A binding is one file, `src/training/content/<encounter>/binding.ts`, exporting one object of
typed helpers (Yama's is `phase3`). It is the only place that imports `src/encounters/`; the
generic framework never names a boss (`dependencies.test.ts` checks both).

- **Situations** build a `Baseline` from encounter defaults: narrowed mechanics, the
  encounter's whole seed payload, combat seed, stats, loadout and start tile. Never use the
  player's toggles. The driver refuses a partly seeded baseline and names the missing seeds.
  Take the encounter's choices from its own exported constants rather than repeating them.
  The Duke fixture's situations (`src/training/__tests__/fixtures/duke/binding.ts`) start from a
  phase, typed from the encounter's list:

```ts
/** The start phases that open with Duke awake; `opening` needs him fed first. */
type AwakePhase = Exclude<(typeof DUKE_START_PHASES)[number]['value'], 'opening'>;
```

- **Opportunities** start sections. Match one sample per occurrence (an event, not a standing
  condition), and bound the wait with `within`. Its `name` is a noun phrase: the rail reads
  "Waiting for the void flares" and, for a start that never came, "The void flares did not come by tick 87.":

```ts
flaresAppear(): Opportunity {
  return {
    name: 'the void flares',
    within: LOOP_TICKS,
    matches: (sample) => sample.events.some((event) => event.type === 'voidflare_spawned'),
  };
},
```

- **Goals** read the encounter's resolution facts (events and snapshot fields), computed by the
  encounter itself. Training never re-implements hit geometry or timing rules; where the binding
  derives a timing (the learner path's route through waves and Shadow Crash lines), it does so
  from the encounter's own functions.
  The Duke fixture's gaze goal passes or fails on the cue the encounter emits where it decides the
  cover check, and reads the tiles only to explain a miss:

```ts
observe: (sample, cycle) => {
  if (hasCue(sample, 'gazeAvoided')) return { passed: true };
  if (!hasCue(sample, 'gazeFailed')) return null;
  const after = sample.tick - cycle.start.tick;
  // Duke checked the tile the player stood on before this tick's step, which the sample
  // keeps as their previous tile: stepping into cover on the check tick is a tick late.
  const [fromX, fromY] = sample.state.playerPreviousPosition;
  const [x, y] = sample.state.playerPosition;
  const steppedIntoCover = (fromX !== x || fromY !== y) && isCover([x, y]);
  return {
    passed: false,
    reason: steppedIntoCover
      ? `You reached cover one tick too late: Duke looked ${after} ticks after his eyes opened. Step behind a pillar as soon as his eyes open.`
      : `Duke's Freezing Gaze caught you in the open, ${after} ticks after his eyes opened. Step onto the tile right behind a pillar as soon as his eyes open.`,
  };
},
```

- **Where the player stood**: a sample's state has both `playerPreviousPosition`, the tile
  the player stood on before the tick's step, and `playerPosition`, the tile after it. An
  encounter that checks a tile before movement, as Duke's gaze does, judged the previous one,
  so a player shown arriving in cover on the check tick was still caught.
- **Places** name the static tiles of a method; a Tech's `places` lists them for the
  marked-tiles toggle. A tile pack in
  [`src/data/tilePackPresets.ts`](../../../src/data/tilePackPresets.ts) can be the source: read
  its markers in the content, and pin them in a test, so a pack that is gone or changed fails by
  name rather than shipping no places. Cite the pack's own source in `evidence`, as it cites its
  own. The learner path's mage tiles (`learnerPath.ts`, pinned in `learnerPath.test.ts`):

```ts
const MAGE_PACK = getPresetById('yama_p3_mage_contract');
export const MAGE_TILES: readonly Tile[] = (MAGE_PACK?.markers ?? [])
  .filter((marker, _, markers) => marker.color === markers[0].color)
  .map((marker): Tile => [marker.x, marker.y]);
```

- **The boss's HP** at the start: `bossHp` in the baseline sets it at tick zero through the
  engine's own boss-HP control, after the loadout and before the opening commands, clamped to the
  boss's max HP; an HP the engine would not set is refused by name. It is part of the pinned
  situation (applied on every attempt, pre-roll and CI run, and in the performance's cache key)
  and is not recorded into anything replayable. Use it for open-ended practice that should not
  end on the kill (`bossHp: YAMA_FULL_FIGHT_HP` from the encounter's own constants); a Tech
  that teaches the kill keeps the encounter's own HP.

## Controls

Each Tech has `<name>.controls.ts` beside it, read only by CI. These are named takes with the
verdict each must get, at least one of them failing. Passing controls protect valid variations
from being judged wrong. The perfect dodge's:

```ts
import { controls } from '../../controls';
import { walkTo } from '../../tech';
import { burstControls, VERTICAL } from './burstDrill';
import perfectDodge from './perfect-dodge.tech';

/** Written for the first line running north–south; a perfect dodge is decided on each line's explosion (tick 60 for the first). */
const { firstStep } = burstControls(perfectDodge);

export default controls(perfectDodge, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'burst', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 59 },
  },
  {
    name: 'dodges two tiles across the first line',
    variation: VERTICAL,
    take: firstStep({ input: walkTo([32, 36]) }),
    failsOn: { sectionId: 'burst', evidence: 'perfect dodge, first Shadow Crash', kind: 'outcome', cycle: 1, tick: 60 },
  },
  {
    name: 'first step a tick later, still before it lands',
    variation: VERTICAL,
    take: firstStep({ delay: 1 }),
    passes: true,
  },
]);
```

Use idle, a deliberately late input, and a safe but wrong method (the perfect dodge's step two
tiles across the line, which dodges but is not perfect). For a Tech with variations, a control runs on every
world and must get its verdict on each, unless it names one with `variation: '<name>'`; a take
that answers one world is usually wrong in the other, so name it. Recording a variation or a mistake is a quick way
to get a control's take; its report's goal line says what it fails on.

Pick the step a control changes by what it is and where it falls, never by the words of its
prompt: a wording edit must not break a behavioral control. Yama's controls read the lesson's
authored route (`phase3.routeOf(world)`: each step with its section, offset, tiles and the
mechanic it answers), and start from `exampleTake(tech)` rather than rebuilding the take.

A control can also pin **Guided's answer** to one click on one decision's tell, with
`guidedAnswer` in place of a verdict: the take is played up to that tell, and Guided's own
resolution of each tell on the way (`resolveTell`, the binding's `guidance` included) answers
the click there. So a decision the binding put off is answered on the tell it comes due on, a
ground click only the learner's fight asks for is answered where it is asked, and a tell that
holds for nothing says why. The line dodge's:

```ts
  {
    name: 'Guided refuses a step along the line',
    take: exampleTake(lineDodge),
    guidedAnswer: { sectionId: 'first', offset: 1, click: walkTo([31, 27]), expect: { refused: /on the line/ } },
  },
```

`offset` is the decision's `beforeOffset`, `cycle` defaults to the first, and `expect` is
`'accepted'` or `{ refused }` with a string the explanation contains or a pattern it matches.
Like any control it runs on every world unless it names one.

## Drafting a Tech without the app picking it up

Name a Tech that is not ready `content/<encounter>/<name>.draft.ts`, and its controls
`<name>.controls.draft.ts`. The catalog finds only `*.tech.ts` and the contract tests only
`*.controls.ts`, so neither the app, the dev server's picker nor CI sees a draft
(`catalog.test.ts` checks both globs). Work on it test first, with a focused test beside it
that imports the draft and plays it on the real engine, the way the contract tests do:

```ts
import { expect, it } from 'vitest';
import { performTake } from '../../../performance';
import { engineFor } from '../../../__tests__/testEngine';
import draft from '../mage-crash.draft';

it('passes its own goal', () => {
  expect(performTake(engineFor(draft), draft).verdict).toMatchObject({ passed: true });
});
```

Run it with `npx vitest run <that file>`. When it passes, rename the files to `.tech.ts` and
`.controls.ts`; the contract tests then certify it with everything else. A focused test is part
of `npm test` like any other, so do not leave one failing.

## Contract tests and their errors

```bash
npx vitest run src/training
```

- **`catalog.test.ts`**: every discovered Tech file is a valid `tech()` export at
  `content/<encounter>/<name>.tech.ts` (lower-case, hyphenated) with a unique id. It also checks
  registered encounter kinds, evidence paths and anchors, and that every attempt ends by
  `MAX_TECH_TICKS`.
- **`contract.test.ts`**, for every Tech on the real engine (and the framework's own test Techs
  in `src/training/__tests__/fixtures/`), and for each of its variations:
  - The example passes its own goal within its bound, reading no `Math.random`. A random read
    means the situation does not pin every seed. Each decision that clicks an NPC clicks one the
    player could click on its tell sample.
  - The run is the same tick for tick from a dirty engine as from a plain one. A difference
    means the baseline leaves something to the previous run.
  - The Tech has a controls file with a failing control, and each control gets its verdict.
- **`dependencies.test.ts`**: only `content/<encounter>/` imports an encounter.

**Item stats.** `contract.test.ts` certifies twice: without the game's item stats, always, and on
them when the pinned cache that `npm run setup` fetches is present. Why, and what public CI runs,
is in [Certification](../../../docs/architecture/training.md#certification). Without the cache
the second run is skipped, with a `[skip] .setup-cache/openrs2-2772-disk.zip is missing` line;
`SCIM_REQUIRE_SETUP=1` makes that a failure instead. Run it locally after `npm run setup`.

A take that relies on gear numbers (a kill, a flare that must die to one cast) says so in its
baseline, beside the rest of what it relies on: `situation.baseline.reliesOnItemStats: true`.
Yama's `phase3.situation` takes it as an option, as the flare pair does
(`reliesOnItemStats: true`). It is then certified only on the game's item stats, so where the
pinned cache is missing it is not certified at all: keep the declaration to takes that need it. In
a focused test, build its engine as `engineFor(tech, await loadItemStats())` (both in
`src/training/__tests__/testEngine.ts`). A take that does not declare it must pass both runs. When
one fails without item stats but gets its verdict on them, the failure says so and names
`situation.baseline.reliesOnItemStats`, so an undeclared gear dependence shows up on your machine
rather than in the app. Declare it in each variation whose `situation` replaces the Tech's.

Errors name the Tech, where, what was expected and what to inspect, for example:

```text
yama-prayer-switch / switch, offset 8: expected the input inside the cycle's 7 ticks. Inspect sections[0].example[0].
```

A verdict assertion prints the section, cycle, tick, evidence kind and name, and the miss
reason, for example
`switch cycle 1, tick 22: outcome 'Yama's ranged hit': Yama's ranged attack landed without ...`.
Fix the take or the goal. Never fix the encounter to suit the Tech.

Use a browser only to see Watch, Guided or the ghost on screen, within the browser reach limit
in [`AGENTS.md`](../../../AGENTS.md#testing-and-browser-limits). Recording itself needs the
running app.
