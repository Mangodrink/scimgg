import { stepMarksInput } from '../../hooks/trainingStepMarks';
import { stepMarkDrawing } from '../../render/ghost/stepMarks';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { type JudgeUpdate, TechJudge } from '../judge';
import type { GroundClickAim, OffsetInput, Sample, Section, TakeInput, Tech, Tile } from '../model';
import { PerformanceCache } from '../performance';
import { TrainingSession } from '../session';
import { plainClick, tilesWithinReach } from '../stepMarks';
import { variationName, variationsOf, walkTo, worldContextOf } from '../tech';
import { type FakeFrame, FakeHost } from './fakeHost';
import { engineFor } from './testEngine';

/**
 * A learner who does not stand where the example stood. Guided is played through the session, as the
 * app plays it, by a learner who answers every hold as it asks (a ground click by clicking the tile
 * the scene is handed to mark) and makes one other move of their own: before one of the lesson's
 * ground-click decisions they walk somewhere else. Every ground-click decision met from then on is
 * recorded with what the learner was shown and what the fight then did, and anything that breaks the
 * contract below is a violation.
 *
 * The contract, for a decision whose answer is a ground click, wherever the learner stands on its tell:
 * - held: a marker is drawn, on a tile whose click Guided takes, chosen from the learner's own
 *   position (one of the tiles the aim teaches, else the answering tile nearest the learner), and
 *   none of the checks the aim answers then goes against the learner;
 * - said: nothing is held or marked, and one line says why (nothing answers from there, or the
 *   decision does not arise in this fight);
 * - quiet: nothing is held, marked or said, because making no click (standing still, or carrying on
 *   along the walk under way) already answers it; and then, as the engine plays on with no click,
 *   none of those checks goes against the learner either.
 *
 * What goes against the learner is read from the real judge, never judged a second time here: a
 * `TechJudge` of the same world is fed the run's own samples, as the session's is, and its slips and
 * settled cycle reports say which required check failed and when (a hazard, an outcome failing or
 * never earned, a checkpoint missed), each in the cycle that owned the sample. And an aim's `checks`
 * must name at least one check its section really requires: a name the goal does not have would file
 * a real failure under "other checks", where no decision answers for it.
 */

/**
 * The example performances of every run: a world's example is pre-rolled once, as the app's one
 * cache does, not again for each of the runs that differ only in the learner's own move.
 */
const PERFORMANCES = new PerformanceCache();

/** The names of the checks a section's goal requires (its reminders are advice, never against the learner). */
function requiredChecks(section: Section): string[] {
  const { expect, avoid, checkpoints } = section.goal;
  return [...avoid, ...expect, ...checkpoints].flatMap((check) => (check.reminder === undefined ? [check.name] : []));
}

/** How far the learner stood from where a learner following the holds stands on the same tell. */
export type Away = 'same tile' | 'adjacent' | 'several tiles' | 'far';

export interface DisplacedTell {
  readonly tick: number;
  /** `section:cycle:offset` of the decision. */
  readonly key: string;
  /** The example's prompt for the decision. */
  readonly prompt: string;
  readonly kind: 'held' | 'said' | 'quiet';
  readonly learner: Tile;
  readonly away: Away;
  /** The learner was mid-walk on the tell. */
  readonly moving: boolean;
  /** Held: the hold's instruction. Said: the line. */
  readonly words: string | null;
  /** The tile the scene is handed to mark, if any. */
  readonly marker: Tile | null;
  /** Held: what the learner clicked, and whether the marker is one of the aim's taught tiles. */
  readonly clicked: Tile | null;
  readonly taught: boolean;
  /** Held: the tip shown with the hold, if any. */
  readonly tip: string | null;
  /** The checks the decision's aim answers, and the last tick they are attributed to it. */
  readonly checks: readonly string[];
  readonly until: number | null;
  /** Those checks going against the learner inside that window: `tick name`. */
  readonly failed: string[];
  /**
   * The same, after a later hold's marked click had moved the learner on while this decision's
   * mechanic was still to be read: an aim answers for its click left alone, and judges one mechanic.
   */
  readonly crossed: string[];
  /** The tick of that later click, if there was one inside the window. */
  redirected: number | null;
}

export interface DisplacedRun {
  readonly lesson: string;
  readonly world: string;
  /** The move of the learner's own: toward which tile, how long before which decision. */
  readonly move: string;
  /** Whether the learner got to make it: not when Guided refused it as an answer, or a judged step was still under way. */
  readonly moved: boolean;
  readonly tells: readonly DisplacedTell[];
  /** A check a ground click answers going against the learner outside every decision's window: their own walk met it. */
  readonly unasked: readonly string[];
  /** A required check no ground click answers going against the learner (a prayer, his axe): `tick name`. */
  readonly others: readonly string[];
  readonly violations: readonly string[];
  readonly endTick: number;
}

interface Move {
  readonly label: string;
  readonly to: Tile;
  /** The first tick it may be made on, and the tell it is made before. */
  readonly from: number;
  readonly before: number;
}

const sameTile = (a: Tile, b: Tile) => a[0] === b[0] && a[1] === b[1];
const squared = (a: Tile, b: Tile) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
const chebyshev = (a: Tile, b: Tile) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const text = (tile: Tile) => `[${tile[0]},${tile[1]}]`;

function awayOf(distance: number): Away {
  return distance === 0 ? 'same tile' : distance === 1 ? 'adjacent' : distance <= 4 ? 'several tiles' : 'far';
}

/**
 * What a hold's input would ask for that the tell already shows done: the prayer it turns on is on,
 * its target is the learner's target, the spell it casts is active. Null when it asks for something.
 */
function alreadyDone(input: TakeInput, sample: Sample): string | null {
  if (input.kind !== 'action') return null;
  const { action } = input;
  if (action.type === 'protectionPrayer' && action.prayer !== null && action.prayer === sample.state.activePrayer) {
    return 'that prayer is on';
  }
  if (action.type === 'attackTarget' && action.targetId !== null && action.targetId === sample.state.attackTarget) {
    return 'that is already the target';
  }
  if (action.type === 'castMarkOfDarkness' && sample.state.markOfDarknessActive) return 'Mark of Darkness is active';
  return null;
}

/** Ticks a run goes on past the decision its move is made before: the decisions that follow it are met displaced too. */
const AFTER_TICKS = 30;
/** No lesson's first cycles run longer; a run still going is stopped and says so. */
const RUN_LIMIT = 420;

/**
 * One Guided run of `world` (variation `index` of its lesson) by a learner who answers every hold as
 * asked and makes `move`, if any. `reference` is where a learner with no move of their own stood on
 * each decision's tell, for {@link DisplacedTell.away}.
 */
export async function playDisplaced(
  lesson: Tech,
  index: number,
  itemStats: ObjTypeLoader | null,
  move: Move | null,
  reference: ReadonlyMap<string, Tile> | null,
  stopAfter: number | null,
  /** The checks the lesson's ground clicks answer, as the followed run found them: known before this run's first decision. */
  known: readonly string[] = [],
): Promise<DisplacedRun> {
  const world = variationsOf(lesson)[index];
  const host = new FakeHost(engineFor(world, itemStats), PERFORMANCES);
  const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => index });
  const view = () => session.getSnapshot();
  let live: Sample | null = null;
  /** The real judge on this run's samples, as the session's own is: Guided judges as practice. */
  let judged: TechJudge | null = null;
  /** Required checks that went against the learner, as the judge reported them, until `judge` attributes them. */
  const against: { readonly tick: number; readonly name: string; readonly cycle: string; readonly closing: boolean }[] =
    [];
  /** The slips of each open cycle, by `section:cycle`, to tell what its settled report adds to them. */
  const slipped = new Map<string, { readonly tick: number; readonly name: string }[]>();
  const read = (update: JudgeUpdate): void => {
    const { slip } = update;
    if (slip !== null) {
      const cycle = `${slip.sectionId}:${slip.cycle}`;
      against.push({ tick: slip.tick, name: slip.name, cycle, closing: false });
      slipped.set(cycle, [...(slipped.get(cycle) ?? []), { tick: slip.tick, name: slip.name }]);
    }
    for (const closed of update.closed) {
      const cycle = `${closed.sectionId}:${closed.cycle}`;
      const slips = slipped.get(cycle) ?? [];
      slipped.delete(cycle);
      if (closed.report === null) continue;
      // The judge names one slip a sample. A hazard that fired on a sample another check slipped on
      // is in the settled report alone: it is given one of those samples.
      for (const hazard of closed.report.hazards) {
        const own = slips.filter((slip) => slip.name === hazard.name).length;
        const shared = slips.filter((slip) => slip.name !== hazard.name);
        for (let extra = 0; extra < hazard.count - own; extra++) {
          against.push({ tick: shared[extra]?.tick ?? update.tick, name: hazard.name, cycle, closing: false });
        }
      }
      // Evidence the cycle ended without (an outcome never earned) has no slip of its own.
      for (const missed of closed.report.missed) {
        if (!slips.some((slip) => slip.name === missed.name)) {
          against.push({ tick: update.tick, name: missed.name, cycle, closing: true });
        }
      }
    }
  };
  host.subscribe((event) => {
    if (event.type === 'tick') {
      live = event.sample;
      // The session's judge is made on the seek's sample, the tick before the first one played.
      judged ??= new TechJudge(world, event.sample.tick - 1, 'practice');
      if (!judged.done) read(judged.observe(event.sample));
    }
    if (judged !== null && !judged.done && (event.type === 'fight-ended' || event.fightEnded === true)) {
      read(judged.fightEnded(event.type === 'fight-ended' ? event.tick : event.sample.tick));
    }
  });
  await host.settle();
  session.start();

  const tells: DisplacedTell[] = [];
  const violations: string[] = [];
  const unasked: string[] = [];
  const others: string[] = [];
  const settled = new Set<string>();
  /** The section a tell belongs to, for what its goal requires. */
  const sectionOf = (id: string | undefined) => world.sections.find((each) => each.id === id);
  /** An aim answers for checks its section's goal really has: at least one of the names it gives. */
  const namesItsChecks = (tick: number, aim: GroundClickAim): void => {
    const required = requiredChecks(sectionOf(view().cycle?.sectionId) ?? world.sections[0]);
    const named = aim.checks ?? [];
    if (named.some((name) => required.includes(name))) return;
    broke(
      tick,
      `the aim "${aim.instruction}" names none of the checks its section requires (${named.join(', ') || 'none'}; the section requires ${required.join(', ')})`,
    );
  };
  const where = `${lesson.id}, ${variationName(world) ?? 'its world'}, ${move?.label ?? 'no move'}`;
  const broke = (tick: number, what: string): void => {
    violations.push(`${where}, tick ${tick}: ${what}`);
  };
  const examples = new Map<string, readonly OffsetInput[]>(world.sections.map((each) => [each.id, each.example]));
  const position = (): Tile => {
    const [x, y] = host.engine.getState().playerPosition;
    return [x, y];
  };
  /** The step tile the scene would draw on the displayed tick: what the app hands the viewport. */
  const drawn = (): Tile | null => {
    const tick = view().tick;
    const marks = stepMarksInput(view().stepMarks);
    if (tick === null || marks === null) return null;
    const [tile] = stepMarkDrawing(marks, tick, position()).tiles;
    return tile === undefined ? null : [tile.tile[0], tile.tile[1]];
  };
  /** A decision already answered (by a click, or by staying put) whose mechanic is still to be read on `tick`. */
  const openWindow = (tick: number) => tells.some((tell) => tell.kind !== 'said' && (tell.until ?? 0) >= tick);
  let moved = false;
  let before: Tile = position();

  interface Decision {
    readonly key: string;
    readonly prompt: string;
    /** The aim the binding gives it on this tell, for a tell Guided did not hold on; null when it gives none. */
    readonly aim: () => GroundClickAim | null;
  }

  /**
   * The ground-click decision whose tell this tick shows: a walk the example marks here, or else one
   * the binding says the learner's fight asks for though the example marks none (`unmarkedGroundClick`).
   */
  const walkDecision = (): Decision | null => {
    const cycle = view().cycle;
    if (cycle === null || cycle === undefined || live === null) return null;
    const sample = live;
    const tell = {
      sectionId: cycle.sectionId,
      cycle: cycle.number,
      offset: cycle.offset + 1,
      sample,
      variation: worldContextOf(world).variation,
    };
    const here = (examples.get(cycle.sectionId) ?? []).filter((each) => each.beforeOffset === tell.offset);
    const input = here.find((each) => each.decision !== undefined && each.input.kind === 'walk');
    const key = `${cycle.sectionId}:${cycle.number}:${tell.offset}`;
    const aimed = (ask: () => GroundClickAim | { readonly kind: string } | undefined) => (): GroundClickAim | null => {
      try {
        const aim = ask();
        return aim === undefined || 'kind' in aim ? null : aim;
      } catch {
        return null;
      }
    };
    if (input !== undefined) {
      return {
        key,
        prompt: input.decision ?? '',
        aim: aimed(() => world.guidance?.groundClickAim?.({ ...tell, input, resolved: input.input as TakeInput })),
      };
    }
    if (here.some((each) => each.input.kind === 'walk')) return null;
    try {
      const due = world.guidance?.unmarkedGroundClick?.(tell);
      return due === undefined ? null : { key: `${key}:unmarked`, prompt: due.prompt, aim: aimed(() => due.aim) };
    } catch {
      return null;
    }
  };

  const record = (
    decision: Decision,
    tell: Omit<
      DisplacedTell,
      'key' | 'prompt' | 'learner' | 'away' | 'moving' | 'failed' | 'tick' | 'crossed' | 'redirected'
    >,
  ): DisplacedTell => {
    const tick = view().tick ?? 0;
    const learner = position();
    const stood = reference?.get(decision.key);
    const entry: DisplacedTell = {
      tick,
      key: decision.key,
      prompt: decision.prompt,
      learner,
      away: stood === undefined ? 'far' : awayOf(chebyshev(learner, stood)),
      moving: !sameTile(learner, before),
      failed: [],
      crossed: [],
      redirected: null,
      ...tell,
    };
    tells.push(entry);
    return entry;
  };

  /**
   * A click Guided asked for that can move the learner (a ground click, or an attack on something out
   * of range): an earlier decision whose mechanic is still to be read is no longer its own click's.
   */
  const movedOn = (tick: number): void => {
    for (const earlier of tells) {
      if (earlier.kind !== 'said' && earlier.redirected === null && (earlier.until ?? 0) > tick) {
        earlier.redirected = tick;
      }
    }
  };

  /** Answers the hold on screen as it asks; a ground click by the marked tile, or by the learner's own move when that is due. */
  const answer = (): void => {
    for (let guard = 0; guard < 8 && view().phase === 'holding'; guard++) {
      const tick = view().tick ?? 0;
      const [next] = session.getHeldInputs() ?? [];
      if (next === undefined) {
        broke(tick, 'a hold with nothing to answer');
        return;
      }
      if (next.aim === undefined) {
        const done = live === null ? null : alreadyDone(next.input, live);
        if (done !== null)
          broke(tick, `the hold "${view().guided?.hold?.prompt}" asks for what is already so: ${done}`);
        if (next.input.kind === 'walk') {
          broke(
            tick,
            `the hold "${view().guided?.hold?.prompt}" asks for one exact tile, with no aim: it cannot follow the learner`,
          );
        }
        host.learner(next.input);
        if (next.input.kind === 'walk' || (next.input.kind === 'action' && next.input.action.type === 'attackTarget')) {
          movedOn(tick);
        }
        if (view().guided?.hold?.wrong) {
          broke(tick, `the hold's own input was refused: ${view().guided?.hold?.wrong}`);
          return;
        }
        continue;
      }
      const decision = walkDecision();
      const { facts, aimed } = next.aim;
      const marker = drawn();
      // A tip shown with this hold is a rule to follow: followed from here, it must be a click Guided takes.
      const shownTip = view().guided?.hold?.tip ?? null;
      const rule = shownTip === null ? undefined : lesson.tips?.find((tip) => tip.text === shownTip);
      if (rule !== undefined && live !== null) {
        const walks = rule.follow(live).flatMap((input) => (input.kind === 'walk' ? [input] : []));
        const takes = walks.some((walk) => {
          const judged = next.aim?.answer(walk, []);
          return judged !== undefined && 'accepted' in judged && judged.accepted;
        });
        if (!takes) {
          broke(
            tick,
            `the tip "${shownTip}" is shown with the hold "${next.aim.instruction}", but following it from ${text(facts.from)} is not a click Guided takes`,
          );
        }
      }
      const steps = () => view().guided?.hold?.steps.filter((step) => step.done).length ?? 0;
      const done = steps();
      const taken = () => view().phase !== 'holding' || steps() > done;
      let clicked: Tile | null = null;
      // The learner's own move, made as the answer when it is due on a hold: taken only if it answers.
      if (move !== null && !moved && tick >= move.from && tick < move.before) {
        host.learner(walkTo(move.to));
        if (taken()) {
          moved = true;
          clicked = move.to;
        }
      }
      if (marker === null) broke(tick, `held ("${next.aim.instruction}") with no marker drawn`);
      if (clicked === null && marker !== null) {
        host.learner(walkTo(marker));
        if (taken()) clicked = marker;
        else broke(tick, `the marked tile ${text(marker)} was refused: ${view().guided?.hold?.wrong}`);
      }
      const taught = marker !== null && (aimed.marks ?? []).some((tile) => sameTile(tile, marker));
      if (marker !== null && !taught && !sameTile(marker, facts.from)) {
        // Not a tile the aim teaches: then the least move that answers, from where the learner stands.
        const nearer = tilesWithinReach(facts.from).find(
          (tile) => squared(tile, facts.from) < squared(marker, facts.from) && plainClick(facts, aimed, tile)?.reached,
        );
        const stood = decision === null ? undefined : reference?.get(decision.key);
        if (nearer !== undefined && !(stood !== undefined && sameTile(stood, facts.from))) {
          broke(
            tick,
            `the marker is on ${text(marker)}, but ${text(nearer)} answers and is nearer the learner on ${text(facts.from)}`,
          );
        }
      }
      namesItsChecks(tick, aimed);
      if (clicked !== null) movedOn(tick);
      if (decision !== null) {
        record(decision, {
          kind: 'held',
          words: next.aim.instruction,
          marker,
          clicked,
          taught,
          tip: shownTip,
          checks: aimed.checks ?? [],
          until: clicked === null ? null : (aimed.readsThrough ?? tick + 1) + 1,
        });
        settled.add(`${decision.key}@${tick}`);
      }
      if (clicked === null) {
        // Nothing the learner can click was taken: let go of the hold by the example's own click, to go on.
        host.learner(next.input);
        if (view().phase === 'holding') return;
      }
    }
  };

  /** A walk decision's tell that Guided did not hold on: said, or quiet. */
  const unheld = (): void => {
    const decision = walkDecision();
    const tick = view().tick ?? 0;
    if (decision === null || settled.has(`${decision.key}@${tick}`)) return;
    settled.add(`${decision.key}@${tick}`);
    const skipped = view().guided?.skipped ?? null;
    const said = skipped !== null && skipped.tick === tick ? skipped.reason : null;
    const aim = decision.aim();
    const marker = drawn();
    if (aim !== null) namesItsChecks(tick, aim);
    if (marker !== null) broke(tick, `a marker on ${text(marker)} with nothing held`);
    // Quiet is right only if doing nothing then answers: `judge` reads that off the fight as the
    // engine plays it on with no click here, never off the projection that chose to be quiet.
    record(decision, {
      kind: said === null ? 'quiet' : 'said',
      words: said,
      marker,
      clicked: null,
      taught: false,
      tip: null,
      checks: aim?.checks ?? [],
      until: aim === null ? null : (aim.readsThrough ?? tick + 1) + 1,
    });
  };

  /**
   * What the judge reported against the learner since the last tick, each given to the decision that
   * answers for it: the one whose window the sample falls in, or, for evidence a cycle ended without,
   * the cycle's last decision that names it.
   */
  const judge = (): void => {
    const names = new Set([...known, ...tells.flatMap((tell) => tell.checks)]);
    for (const { tick, name, cycle, closing } of against.splice(0)) {
      if (!names.has(name)) {
        others.push(`${tick} ${name}`);
        continue;
      }
      const owner = closing
        ? [...tells]
            .reverse()
            .find((tell) => tell.checks.includes(name) && tell.tick < tick && tell.key.startsWith(`${cycle}:`))
        : tells.find((tell) => tell.checks.includes(name) && tell.tick < tick && (tell.until ?? -1) >= tick);
      if (owner === undefined) {
        unasked.push(`${tick} ${name}`);
        continue;
      }
      if (owner.redirected !== null && tick > owner.redirected) {
        owner.crossed.push(`${tick} ${name}`);
        continue;
      }
      owner.failed.push(`${tick} ${name}`);
      if (owner.kind === 'held') {
        broke(
          tick,
          `'${name}' went against the learner after they clicked ${owner.clicked ? text(owner.clicked) : 'nothing'} on the hold of tick ${owner.tick} ("${owner.words}")`,
        );
      } else if (owner.kind === 'quiet') {
        broke(tick, `'${name}' went against the learner after tick ${owner.tick}, where nothing was held or said`);
      }
    }
  };

  const last = world.sections[world.sections.length - 1];
  const over = (): boolean => {
    const now = view();
    if (now.phase === 'error' || now.guided?.state === 'done' || now.guided?.playedThrough === true) return true;
    if (stopAfter !== null && (now.tick ?? 0) > stopAfter) return true;
    // The first cycle of the last section is enough: its later cycles repeat the same decisions.
    return stopAfter === null && now.cycle?.sectionId === last.id && now.cycle.number > 1;
  };
  let ran = 0;
  for (; ran < RUN_LIMIT && !over(); ran++) {
    if (view().phase === 'holding') break;
    const tick = view().tick ?? 0;
    if (move !== null && !moved && tick >= move.from && tick < move.before && !openWindow(tick + 1)) {
      host.learner(walkTo(move.to));
      moved = true;
    }
    before = position();
    if (!host.tick()) break;
    if (view().phase === 'holding') answer();
    // A decision on this tell that was not held for (another input of the tell may have been).
    unheld();
    judge();
  }
  if (view().phase === 'holding')
    broke(view().tick ?? 0, `the hold "${view().guided?.hold?.prompt}" was never answered`);
  if (view().phase === 'error') broke(view().tick ?? 0, `the lesson stopped with an error: ${view().error?.detail}`);
  const endTick = view().tick ?? 0;
  session.exit();
  return {
    lesson: lesson.id,
    world: variationName(world) ?? 'its world',
    move: move?.label ?? 'no move',
    moved: move === null || moved,
    tells,
    unasked,
    others,
    violations,
    endTick,
  };
}

/** Where a learner goes instead, from where they would have stood, and how long before the decision. */
const MOVES: readonly { readonly name: string; readonly by: Tile; readonly lead: 'in time' | 'mid-walk' }[] = [
  { name: 'one tile east', by: [1, 0], lead: 'in time' },
  { name: 'one tile north', by: [0, 1], lead: 'in time' },
  { name: 'one tile south-west', by: [-1, -1], lead: 'in time' },
  { name: 'three tiles east', by: [3, 0], lead: 'in time' },
  { name: 'three tiles north-west', by: [-2, 3], lead: 'in time' },
  { name: 'four tiles south', by: [0, -4], lead: 'in time' },
  { name: 'three tiles west', by: [-3, 0], lead: 'mid-walk' },
  { name: 'nine tiles east', by: [9, 0], lead: 'in time' },
  { name: 'far north-west', by: [-7, 6], lead: 'in time' },
  { name: 'far south', by: [0, -11], lead: 'in time' },
  { name: 'far east', by: [12, 2], lead: 'mid-walk' },
  { name: 'far north', by: [-1, 10], lead: 'mid-walk' },
];

/** A lesson with no more ground-click decisions than this takes every move before each of them. */
const SHORT_LESSON = 8;
const MOVES_IN_TURN = 3;
/** Coprime with the number of moves: a decision's three moves are spread over near, several tiles off and far. */
const MOVE_STRIDE = 5;

/**
 * Every displaced run of one world: the run with no move of the learner's own, then one for each of
 * {@link MOVES} before each ground-click decision it met.
 */
export async function displacedRuns(
  lesson: Tech,
  index: number,
  itemStats: ObjTypeLoader | null,
): Promise<DisplacedRun[]> {
  const followed = await playDisplaced(lesson, index, itemStats, null, null, null);
  const reference = new Map(followed.tells.map((tell) => [tell.key, tell.learner]));
  const known = [...new Set(followed.tells.flatMap((tell) => tell.checks))];
  const first = followed.tells[0]?.tick ?? 0;
  const runs: DisplacedRun[] = [
    { ...followed, tells: followed.tells.map((tell) => ({ ...tell, away: 'same tile' as const })) },
  ];
  // Only the decisions Guided held for are ones a learner can be made to miss the tile of.
  const targets = followed.tells.filter((tell) => tell.kind === 'held');
  // A short lesson takes every move before every decision; a long one takes them in turn, so that
  // each decision is met from three places and each move is made before several decisions.
  const each = targets.length <= SHORT_LESSON ? MOVES.length : MOVES_IN_TURN;
  for (const [at, target] of targets.entries()) {
    for (let turn = 0; turn < each; turn++) {
      const { name, by, lead } = MOVES[(at * each + turn * MOVE_STRIDE) % MOVES.length];
      const to: Tile = [target.learner[0] + by[0], target.learner[1] + by[1]];
      // Walking covers a tile a tick: early enough to have arrived, or two ticks before, still on the way.
      const ticks = lead === 'mid-walk' ? 2 : chebyshev(to, target.learner) + 2;
      const move: Move = {
        label: `${name} of where they would stand (${text(to)}), ${lead === 'mid-walk' ? 'two ticks' : 'in time'} before "${target.prompt}" on tick ${target.tick}`,
        to,
        from: Math.max(Math.min(first, target.tick) - 40, target.tick - ticks),
        before: target.tick,
      };
      runs.push(await playDisplaced(lesson, index, itemStats, move, reference, target.tick + AFTER_TICKS, known));
    }
  }
  return runs;
}

/** Whether some world of the lesson has a decision that is a ground click: the lessons this contract is about. */
export function asksForGroundClick(lesson: Tech): boolean {
  return variationsOf(lesson).some((world) =>
    world.sections.some((section) =>
      section.example.some((input) => input.decision !== undefined && input.input.kind === 'walk'),
    ),
  );
}

/** One lesson's displaced runs in numbers: the decisions met off the tile, by what Guided did, and what then happened. */
export function displacedNumbers(lessonId: string, runs: readonly DisplacedRun[]): string[] {
  const tells = runs.flatMap((run) => run.tells).filter((tell) => tell.away !== 'same tile');
  const count = (pick: (tell: DisplacedTell) => boolean) => tells.filter(pick).length;
  const sum = (pick: (run: DisplacedRun) => number) => runs.reduce((total, run) => total + pick(run), 0);
  const tally = (items: readonly string[]) => {
    const totals = new Map<string, number>();
    for (const item of items) totals.set(item, (totals.get(item) ?? 0) + 1);
    return [...totals].sort((a, b) => b[1] - a[1]);
  };
  return [
    `${lessonId}: ${runs.length} runs; ${tells.length} decisions met off the tile` +
      ` (adjacent ${count((tell) => tell.away === 'adjacent')}, several tiles ${count((tell) => tell.away === 'several tiles')}, far ${count((tell) => tell.away === 'far')}; mid-walk ${count((tell) => tell.moving)})` +
      `: held and marked ${count((tell) => tell.kind === 'held')} (a taught tile ${count((tell) => tell.taught)}; with its tip ${count((tell) => tell.tip !== null)}), said ${count((tell) => tell.kind === 'said')} (hit afterwards ${count((tell) => tell.kind === 'said' && tell.failed.length > 0)}), quiet ${count((tell) => tell.kind === 'quiet')}` +
      `; hit after a later asked click moved them on ${sum((run) => run.tells.reduce((total, tell) => total + tell.crossed.length, 0))}` +
      `; hit by their own walk ${sum((run) => run.unasked.length)}; other checks ${sum((run) => run.others.length)}; violations ${sum((run) => run.violations.length)}`,
    ...tally(tells.flatMap((tell) => (tell.kind === 'said' ? [tell.words ?? ''] : []))).map(
      ([words, total]) => `    said x${total}: ${words}`,
    ),
    ...tally(runs.flatMap((run) => run.others.map((each) => each.replace(/^\d+ /, '')))).map(
      ([name, total]) => `    other check x${total}: ${name}`,
    ),
  ];
}

/** One lesson's displaced runs as a transcript: for each run, every ground-click decision the learner met and what they were shown. */
export function displacedMarkdown(title: string, lessonId: string, runs: readonly DisplacedRun[]): string {
  const out = [
    `# ${title} (\`${lessonId}\`): a learner who does not stand where the example stood`,
    '',
    'Guided, played through the session. The learner answers every hold as it asks (a ground click by the tile the scene is handed to mark) and makes one move of their own, named in each heading. Each row is a ground-click decision they then met: where they stood, what was shown, what they clicked and what a check the click answers then did.',
    '',
    ...displacedNumbers(lessonId, runs).map((line) => `- ${line.trim()}`),
    '',
  ];
  for (const run of runs) {
    out.push(
      `## ${run.world}: ${run.move}${run.moved ? '' : ' (not made: Guided refused it as an answer, or a judged step was under way)'}`,
      '',
    );
    out.push('| Tick | Decision | Learner | Guided | Marker | Clicked | Then |', '|---|---|---|---|---|---|---|');
    for (const tell of run.tells) {
      const then = [
        ...tell.failed.map((each) => `**${each}**`),
        ...tell.crossed.map((each) => `${each} (after a later asked click moved them on)`),
      ];
      out.push(
        `| ${tell.tick} | ${tell.prompt} | ${text(tell.learner)} ${tell.away}${tell.moving ? ', mid-walk' : ''} | ${tell.kind === 'held' ? `held: ${tell.words}${tell.tip === null ? '' : ` [tip: ${tell.tip}]`}` : tell.kind === 'said' ? `said: ${tell.words}` : 'quiet'} | ${tell.marker === null ? '' : `${text(tell.marker)}${tell.taught ? ' (taught)' : ''}`} | ${tell.clicked === null ? '' : text(tell.clicked)} | ${then.length === 0 ? '' : then.join('; ')} |`,
      );
    }
    if (run.unasked.length > 0) out.push('', `Met by their own walk, outside any decision: ${run.unasked.join('; ')}.`);
    if (run.others.length > 0) out.push('', `Other required checks: ${run.others.join('; ')}.`);
    if (run.violations.length > 0) out.push('', ...run.violations.map((each) => `**Contract broken:** ${each}`));
    out.push('');
  }
  return `${out.join('\n')}\n`;
}
