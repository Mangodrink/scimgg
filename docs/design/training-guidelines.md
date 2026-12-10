# Training guidelines

What we have learned about making training that actually helps a player. Read this before adding or
changing a lesson, lesson text, or any training surface.

This file holds principles and the reason for each. It is not a specification:
[`docs/architecture/training.md`](../architecture/training.md) says how training works today, and the
[training Tech guide](../../.agents/skills/training-tech/SKILL.md) says how to add a lesson.

These are defaults, not laws. Each one is right most of the time, and each gives its reason so you can
tell when it is not. When following a guideline would make a lesson worse for the learner it is for,
the learner wins: do what helps them, and say why in the change.

Every guideline below came from a real lesson or from real feedback. Add one only when it has been
learned the same way, and remove one when it stops being true. Do not add rules that are still open
questions.

## What training is for

- **Teach in the real fight where you can.** A lesson that runs the simulator's own encounter
  practices what the learner will actually meet. Isolating part of a fight is fine as long as what
  remains behaves as it does in the whole.
- **Ship a lesson only when it is complete and genuinely helps.** A thin lesson that exists to fill a
  list or show that lessons are possible is worse than none: it spends the learner's trust. An
  encounter with no lessons is fine.
- **Nothing unnecessary.** Every sentence, control and step has to earn its place. If removing it
  loses nothing a learner needs, remove it.
- **Keep it light, and let the learner choose.** A learner can start anywhere and leave at any time.
  Prefer a suggestion ("start here") to a requirement. Be wary of anything that makes a learner prove
  themselves before moving on, or decides for them: mastery levels, streaks, "N in a row", gates,
  locks, a required order, forced defaults. These tend to turn practice into a chore. This is a
  default, not a ban: if one of them would clearly help a learner, it can earn its place, as long as
  it stays optional and easy to ignore.

## Tell the truth

- **A lesson teaches what the simulator does.** Every mechanical claim a learner acts on follows the
  [evidence standard](../../CONTRIBUTING.md#the-evidence-standard).
- **Prove an exact rule before you write it.** A rule that states a timing, a distance or a tile
  (when to click, how far, which tile) needs a test against the engine that tries it across the cases
  the fight produces. A rule that reads well can be wrong by a tick: one early lesson told learners
  to move a tick too late, and nobody had checked it. Advice about judgment ("go by what you see, not
  by counting") cannot be proven this way; word it as advice, not as a rule.
- **Say only what the test proves, with its limits.** If the rule holds only from one tile, the
  sentence says where to stand.
- **A demonstration passes its own goal** on the same engine the app plays.
- **Name what only a person can check.** How something looks in a live fight cannot be settled from
  code. List it for someone to look at rather than asserting it.

## Words

- **Use the words players use.** Name mechanics as the game and the OSRS Wiki name them (Shadow
  Crash, void flares, skipping a shadow wave, melee range), and name a method as the community does,
  not as the code does. A learner knows nothing about the implementation.
- **A title makes sense on its own to the learner the lesson is for.** Lists show titles without
  their descriptions. A lesson that introduces a fight is for someone who has never seen it, so its
  title cannot lean on the fight's own terms. An advanced lesson can assume the fight and should use
  the name players already know the method by: a lesson on a 4:1 Olm cycle is called that.
- **Words from the implementation never reach the learner.** If a term exists only in our code or
  our docs, it does not belong in a lesson, a prompt or a result.
- **One name per thing,** and the same name the control carries. If the button says Exit, the text
  says Exit.
- **Short, plain sentences in American English.** Game names (prayers, spells, items, stats) are
  spelled as the game spells them. Do not use the ellipsis character: the game fonts draw it wrongly.

## Reading

- **Show the least a learner needs at that moment.** When a menu opens, a newcomer should find it
  obvious what to read first and what to press. The rest can be titles, with detail on request. A
  list where every row carries a sentence reads as a wall of text, however well it is organized.
- **Text stays long enough to be read.** A line that cannot stay up for the time it takes to read is
  usually better not shown. A new line generally waits its turn rather than replacing one that is
  still being read, unless it matters more right now: why the learner just missed outranks a piece
  of advice.
- **Keep the fight at its real speed.** OSRS runs on ticks, and timing learned at another speed is
  likely to be wrong at the real one. To give a learner time, prefer pausing at a decision, with the
  fight moving at its real rate in between, over slowing everything down.

## Coaching and judging

- **Coaching agrees with judging.** A prompt asks for what this learner's fight needs now, not for
  what the example did at this point. If the fight has drifted from the example, the prompt follows
  the fight.
- **Judge what the lesson teaches.** When a lesson teaches getting through a mechanic, judge the
  outcome, not the route: any move that achieves it passes, and the marker shows one good answer from
  wherever the learner is standing. When a lesson teaches a named method, where the exact tiles or
  ticks are the point, the method's steps are what is judged, and the lesson says so up front.
- **Following the guidance must be enough.** A learner who does exactly what Guided asks, and nothing
  else, performs the skill the lesson is named for and passes. If a click the skill needs is never
  asked for, the lesson does not teach the skill.
- **Guided never stops guiding.** A mistake becomes a note and the lesson carries on. A step that
  cannot apply is skipped with a reason.
- **Fail only on what the lesson is about.** Things worth doing but not essential to the skill are
  reminders: advice that does not fail a run. Advice is said when it becomes relevant, not repeated
  until it is noise.
- **A miss says why, in words, when it happens,** and stays long enough to read.
- **Practice every real form of a mechanic.** When the fight produces a mechanic in several forms,
  the learner should meet each of them, and only forms the fight really produces. Variety helps a
  skill stick, but someone still learning the basic move may need the same case again: do not take
  that away from them.

## Different levels

- **One lesson serves different levels through how much help it gives,** from watching, to playing
  with pauses, to playing at full speed. Prefer that to asking the learner to pick a difficulty.
- **A fight serves different levels through how much is going on at once:** one mechanic alone,
  mechanics layered, the whole fight. A learner who struggles with the layered version needs
  somewhere to practice the one mechanic alone.
- **Advanced lessons are for players who already know the fight.** A named method or an efficient
  cycle can assume the basics, use the community's vocabulary, and skip what a first lesson explains.
  Say who a lesson is for through where it sits and what it is called, not by locking it.

## On screen

- **Training panels stay out of the way.** While the fight runs they do not cover the center of the
  play area and do not sit over or under an open panel. Cues that belong in the world (a marked tile,
  a line over the character) go where the learner is looking, and must not hide what they need to
  see.
- **Clicks in the game never dismiss or rearrange training.** That includes right-clicks.
- **It is always obvious how to exit, change mode and change lesson.**
- **Graphics in the world look as if they belong in OSRS.** Judge them in the real scene, at the
  learner's camera, never in a test page or a sketch.
- **Motion that carries the instruction keeps animating,** whatever the system's reduced-motion
  setting: a pointer that does not travel or a step arrow that does not move no longer shows what to
  do, and many players have that setting off for unrelated reasons. Keep such motion small and
  purposeful, and do not add motion that only decorates.
- **Training is part of the app's family.** It follows the Frame Rule and palette in
  [`DESIGN.md`](../../DESIGN.md).
- **Design for the content that exists.** Add search, indexes and other navigation aids when the
  content needs them, shown with stand-in content at that size, and not before.

## Keeping lessons cheap to add

- **Adding a lesson means adding its files.** Tests check policy, not an inventory of lessons, so a
  new lesson never breaks a list somewhere else.
- **Generic training code never names a boss.** What is specific to a fight lives with that fight's
  content.

## Checking a lesson

- **Read it as a learner.** `npx vitest run --config scripts/training-transcripts.vitest.config.ts`
  plays every lesson in every mode and writes, tick by tick, what the learner is shown, to the folder
  it prints. Read the transcript for a lesson you changed: look for a decision with nothing shown, a line replaced before
  it could be read, a prompt that names no control or place, advice that repeats, and a run where
  following the guidance still earns a miss.
- **Get fresh eyes.** Whoever built a surface stops seeing it. A review by someone who did not build
  it finds what the builder cannot.
- **Check every layout** the app supports, and look at the real fight before calling it done.
