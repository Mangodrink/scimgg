import { isYamaSnapshot } from '../../../core/encounters/snapshot';
import type { ResolvedYamaEncounterConfig } from '../../../encounters/yamaP3/contractConfig';
import { DEFAULT_WAVE_PERIOD, getWaveTiles, isWaveTile } from '../../../encounters/yamaP3/waves';
import { MAX_RUN_DRAIN, type MoveFacts, projectNoInput, STILL } from '../../groundClick';
import type { GroundClickAim, ProjectedMove, Sample, Tile } from '../../model';
import { answeredWithNoInput, plainClick, someTileAnswers, tilesWithinReach } from '../../stepMarks';
import type { CrashAnswer } from './crashAnswers';

/**
 * Which answers to a shadow wave clear it, judged the way the encounter resolves it, for Guided to
 * accept any of them (a step into the wave, a run two tiles through it) rather than only the
 * example's tile. The rule is the encounter's own (`YamaEncounter.resolveHazards`): a wave hits the
 * player on tick I when `isWaveTile` says their tile is a wave tile then, under the fight's own wave
 * config (its snapshot's `waveConfig`), unless a perfect dodge on tick I - 1 spared them
 * (`shadowWaveImmunityTick`). Like a Shadow Crash it is checked before the player's movement on its
 * tick (see `crashAnswers.ts`), so tick I reads the tile a sample of tick I - 1 shows.
 *
 * The wave is the one the example steps into: the next to reach the example's tile (the `start`).
 * The learner's move, from wherever they stand, is read on the path the click actually walks, tick by
 * tick, through every check the decision is judged on: for as long as that wave is anywhere in the
 * arena (`WavePass.ends`, from the fight's own `getWaveTiles`). A wave is two arms that cross on one
 * column and pass a tile off it ticks apart, and a learner may click anywhere, so no shorter look is
 * safe: a click far to the side is past one arm and stands where the other then arrives. Waves
 * already in the arena are judged with it. One that reaches the start tile after it
 * (`WavePass.later`) belongs to the decisions that follow: the step back, asked as this wave
 * arrives, then that wave's own step. So its hits are this click's only while no later click could
 * avoid them, through the tick after this wave's arrival: a learner far down the waves' path meets
 * the next wave before either of those is asked. A long click is still on its way for some of those
 * ticks, and is read where it is then, never where it was clicked to. The step marker shows the
 * landing on the tick the wave reaches the example's tile (`waveMarkTick`), which is earlier. Only a
 * perfect dodge seen on the tell is known to spare the player; one still to come is not, so such a
 * click is judged as if hit.
 */

type WaveConfig = ResolvedYamaEncounterConfig['waves'];

/** A wave reaching the tile a wave step starts from, from that step's tell. */
export interface WavePass {
  readonly tell: number;
  readonly config: WaveConfig;
  /** The tile the example's step starts from. */
  readonly start: Tile;
  /** The tick the wave reaches the start tile. */
  readonly arrives: number;
  /** The tick a perfect dodge on the tell spares the player waves on, else null. */
  readonly spared: number | null;
  /** The last tick any tile of the arena is this wave's: until then it can still hit a player who goes to it. */
  readonly ends: number;
  /**
   * The waves that follow this one (they reach the start tile after it, within half a wave period),
   * by the fight's own index (`WaveTileInfo.waveIndex`): the decisions' that follow this one, from
   * the tick they can act on.
   */
  readonly later: readonly number[];
}

/**
 * The last tick a hit by a wave that follows this one is still this decision's: the step back is
 * asked on the sample of this wave's arrival, and its click moves the learner the tick after, so a
 * hit read before that movement is one no later click avoids.
 */
function laterWaveIsOurs(pass: WavePass): number {
  return pass.arrives + 1;
}

/**
 * Wider than the arena on both axes: the fight confines each arm of a wave to its own band
 * (`waves.ts`), so this only has to contain that.
 */
const FIELD = 127;

/** The fight's own wave config, from a sample's snapshot; null outside the fight. */
export function waveConfigIn(sample: Sample): WaveConfig | null {
  const snapshot = sample.state.encounter;
  return isYamaSnapshot(snapshot) ? snapshot.state.waveConfig : null;
}

/** The next wave to reach `from` after the `tell` sample, as the fight runs its waves; null when none comes within a period. */
export function wavePassIn(tell: Sample, from: Tile): WavePass | null {
  const config = waveConfigIn(tell);
  if (config === null) return null;
  const spared = tell.events.some((event) => event.type === 'yama_perfect_dodge') ? tell.tick + 1 : null;
  return wavePassAfter(config, tell.tick, from, spared);
}

/** The next wave to reach `start` after tick `tell`, under `config`; null when none comes within a period. */
function wavePassAfter(config: WaveConfig, tell: number, start: Tile, spared: number | null): WavePass | null {
  const [x, y] = start;
  for (let arrives = tell + 1; arrives <= tell + config.periodTicks; arrives++) {
    if (!isWaveTile(x, y, arrives, config)) continue;
    return { tell, config, start: [x, y], arrives, spared, ...waveLife(config, start, arrives) };
  }
  return null;
}

/**
 * The life of the wave that reaches `start` on `arrives`, from the fight's own tiles for it
 * (`getWaveTiles`; `config` absent, the base phase's waves): the last tick any tile of the arena is
 * its own, and the waves that follow it (they reach `start` after it, within half a period: a wave
 * further behind than that is ahead of it in the next cycle). A wave is over for a player only at
 * that last tick: until its arms have left the arena, a player who goes to one is hit by it. A wave
 * that follows it is met sooner by a player who goes toward the waves, inside this one's life.
 */
export function waveLife(
  config: WaveConfig | undefined,
  start: Tile,
  arrives: number,
): { readonly ends: number; readonly later: readonly number[] } {
  const [x, y] = start;
  const wavesOn = (tick: number) => getWaveTiles(tick, x, x, y, y, config).map((tile) => tile.waveIndex);
  const own = wavesOn(arrives);
  const period = config?.periodTicks ?? DEFAULT_WAVE_PERIOD;
  let ends = arrives;
  for (let tick = arrives + 1; tick <= arrives + period; tick++) {
    // Over on the first tick the arena has none of its tiles.
    if (!getWaveTiles(tick, 0, FIELD, 0, FIELD, config).some((tile) => own.includes(tile.waveIndex))) break;
    ends = tick;
  }
  const later = new Set<number>();
  for (let tick = arrives + 1; tick <= arrives + Math.floor(period / 2); tick++) {
    for (const index of wavesOn(tick)) if (!own.includes(index)) later.add(index);
  }
  return { ends, later: [...later] };
}

/**
 * The last tick whose wave check the decision is judged on: the last on which the wave is anywhere
 * in the arena (see the module note).
 */
export function waveLastCheck(pass: WavePass): number {
  return pass.ends;
}

/** The last tick whose sample the move is read on: the one before the last check, which reads it. */
export function waveLastRead(pass: WavePass): number {
  return waveLastCheck(pass) - 1;
}

/** The tick the step marker shows the landing on: the wave's arrival at the start tile. */
export function waveMarkTick(pass: WavePass): number {
  return pass.arrives;
}

/** A player's move from the tell: each tick's tile (as its sample shows it) through the last read. */
export interface WaveMove {
  /** Where the player stands on the tell. */
  readonly from: Tile;
  readonly at: (tick: number) => Tile;
}

/** Whether a wave hits the player moving as `move` does, with no further click; see the module note. */
export function waveHits(pass: WavePass, move: WaveMove): boolean {
  const lastCheck = waveLastCheck(pass);
  for (let tick = pass.tell + 1; tick <= lastCheck; tick++) {
    if (tick === pass.spared) continue;
    // Checked before the player moves on its tick: the tile the tick before left them on.
    const [x, y] = move.at(tick - 1);
    // This wave or one already in the arena; a later wave only while no later decision could answer it.
    const ours = (index: number) => !pass.later.includes(index) || tick <= laterWaveIsOurs(pass);
    if (getWaveTiles(tick, x, x, y, y, pass.config).some((tile) => ours(tile.waveIndex))) return true;
  }
  return false;
}

/** The goal's checks a wave step answers, by name (`binding.ts`: the layered hazard, the waves lesson's outcome). */
export const WAVE_CHECKS = ['shadow wave hit', 'shadow wave skip'] as const;

/** Held while the fight is frozen: what any clearing answer does. */
export const WAVE_INSTRUCTION = 'Wave: step into it, or run through.';

/** Any click no wave hits: a step onto the wave's tile as it passes, or a run through it. */
export function waveAnswer(pass: WavePass, move: WaveMove): CrashAnswer {
  return waveHits(pass, move)
    ? { accepted: false, reason: 'The wave would hit you there. Step toward it and it passes under you.' }
    : { accepted: true };
}

/** What a wave step's hold asks: its instruction and the rule a projected click must pass. */
export interface WaveHold {
  readonly instruction: string;
  readonly answer: (move: ProjectedMove) => CrashAnswer;
}

/** A projected click as the wave rule reads it. */
export function waveMoveOf(move: ProjectedMove): WaveMove {
  return { from: move.from, at: move.at };
}

/** A wave step's aim, from wherever the learner stands on the tell: read to its last check, marked on the wave's arrival. */
export function waveStepAim(pass: WavePass): GroundClickAim {
  const hold = waveAim(pass);
  return {
    instruction: hold.instruction,
    readsThrough: waveLastRead(pass),
    marksAt: waveMarkTick(pass),
    checks: WAVE_CHECKS,
    answeredBy: hold.answer,
  };
}

/**
 * The hold for a wave step on its tell. Whether a click within reach answers it from where the
 * learner stands, or standing still already does, is the framework's to ask (`applicableBeat`).
 */
export function waveAim(pass: WavePass): WaveHold {
  return { instruction: WAVE_INSTRUCTION, answer: (move) => waveAnswer(pass, waveMoveOf(move)) };
}

/**
 * How far ahead a wave's own tell looks for the wave: as far as the lesson looks for one coming at
 * the tile the waves are met from (the step back's lead, and the two ticks a click needs).
 */
const OWN_TELL_LEAD = 8;

/** Whether a plain click on some tile within reach (or, for a learner on the move, the tile they are on) answers `aim`. */
function somePlainClick(facts: MoveFacts, aim: GroundClickAim): boolean {
  const tiles =
    facts.onward.kind === 'still' ? tilesWithinReach(facts.from) : [facts.from, ...tilesWithinReach(facts.from)];
  return tiles.some((tile) => plainClick(facts, aim, tile) !== null);
}

/**
 * A wave's tell of the learner's own. The lesson asks for the step into a wave on the example's
 * clock, two ticks before the wave reaches the tile the example stands on; a learner anywhere else in
 * its path is reached at another time, often sooner. So on every tell the learner's own way is read:
 * where they will be with no further input (`projectNoInput`: standing, or on along the walk they are
 * on), and the first wave to hit them there within `OWN_TELL_LEAD` ticks. That wave's aim (the same
 * rule and life as the lesson's own step, `waveStepAim`) is asked of them on the last tell a plain
 * click still passes it. A click comes too late on the tick before the hit (the hit reads the tile
 * the tick before left them on), so the tells that can still act run to two ticks before it; each
 * later one is tried as the learner will stand on it, since a wave moves two tiles a tick and a step
 * that works on one tell need not on the next. While a later tell still has a passing click this one
 * waits. Where none has one and none passes now either, the framework says so on the last of them,
 * before the wave lands.
 *
 * `asks(tick)` says whether a tell on `tick` can ask about waves at all: not where the example makes
 * a ground click of its own for another mechanic, since a tell asks one thing. Null when no wave is
 * coming at them, when the tell does not determine where they go, or while it is not yet the moment.
 * A learner who has answered it is past the wave, and the lesson's own tell then finds them clear.
 */
export function ownWaveAim(
  tell: Sample,
  facts: MoveFacts,
  asks: (tick: number) => boolean,
  /** The aim a wave is asked with: the lesson's own for a wave step (`waveStepAim`, or a stricter one of the lesson's). */
  aimOf: (pass: WavePass) => GroundClickAim = waveStepAim,
): GroundClickAim | null {
  const config = waveConfigIn(tell);
  if (config === null) return null;
  const path = projectNoInput(facts, tell.tick + OWN_TELL_LEAD);
  if ('unknown' in path) return null;
  const spared = tell.events.some((event) => event.type === 'yama_perfect_dodge') ? tell.tick + 1 : null;
  let hit: { readonly tick: number; readonly tile: Tile } | null = null;
  for (let tick = tell.tick + 1; tick <= tell.tick + OWN_TELL_LEAD && hit === null; tick++) {
    if (tick === spared) continue;
    // Checked before the player moves on its tick: the tile the tick before left them on.
    const [x, y] = path.at(tick - 1);
    if (isWaveTile(x, y, tick, config)) hit = { tick, tile: [x, y] };
  }
  // No wave reaches them; or one does on the next tick, which no click made now changes.
  if (hit === null || hit.tick - tell.tick < 2) return null;
  // The wave that hits them there, judged from this tell.
  const arriving = wavePassAfter(config, hit.tick - 1, hit.tile, spared);
  if (arriving === null) return null;
  const pass: WavePass = { ...arriving, tell: tell.tick };
  const aim = aimOf(pass);
  /** Whether a click will still pass the wave on the tell of `tick`, from where they will be then. */
  const passesOn = (tick: number): boolean => {
    const moving = facts.onward.kind === 'walking' && path.ticks.some((step) => step.tick > tick);
    // With the least energy running there could leave them.
    const then: MoveFacts = {
      ...facts,
      tick,
      from: path.at(tick),
      energy: Math.max(0, facts.energy - MAX_RUN_DRAIN * (tick - tell.tick)),
      walkHeld: false,
      onward: moving ? facts.onward : STILL,
    };
    return somePlainClick(then, aimOf({ ...pass, tell: tick }));
  };
  const later: number[] = [];
  for (let tick = hit.tick - 2; tick > tell.tick; tick--) if (asks(tick)) later.push(tick);
  // The last tell that can ask at all: held if a click passes the wave, said, once, if none does.
  if (later.length === 0) return aim;
  // A later tell still has a click that passes it: this one waits for the last such. The latest is
  // tried first (it is the one that usually has one), and the rest only if a click passes now, since
  // with none now there is nothing to ask before the last tell either way.
  const [latest, ...earlier] = later;
  if (passesOn(latest) || !somePlainClick(facts, aim) || earlier.some(passesOn)) return null;
  return aim;
}

/** Held while the fight is frozen, on the step back after a wave that another follows closely. */
export const RETURN_INSTRUCTION = 'Back to your tile: another wave follows.';
/** The same, for a learner who is off that tile with a wave close, whatever took them off it. */
export const RETURN_BEFORE_WAVE_INSTRUCTION = 'Back to your tile: a wave is coming.';

/**
 * The step back after a wave, where another wave follows in the same loop: on its tell, a click
 * answers it when it leaves the learner, by the tick before the next wave step's tell (`next.tell`),
 * stopped on a tile from which that wave can be answered, with no wave catching them on the way.
 * "Can be answered" is the next wave step's own hold, asked as Guided will ask it then
 * (`waveAim` for the wave reaching `next.start`, the example's tile): standing there is already clear
 * of it, or some click within reach is (`answeredWithNoInput`, `someTileAnswers`). Everything it reads is
 * known on this tell: the fight's wave config, the arena, and run energy at its lowest by then (the
 * most running could drain); the run setting is not assumed, as both modifiers are tried. Only a
 * perfect dodge still to come could spare the learner more, so the rule errs toward refusing.
 *
 * The tile the example returns to always answers in the lesson's own fight; another tile that answers
 * as well is taken, so the learner is never sent to one tile where several work.
 */
export function returnAim(
  tell: Sample,
  facts: MoveFacts,
  next: { readonly tell: number; readonly start: Tile },
  instruction: string = RETURN_INSTRUCTION,
): GroundClickAim | null {
  const config = waveConfigIn(tell);
  if (config === null) return null;
  const pass = wavePassAfter(config, next.tell, next.start, null);
  // A wave step's tell is two ticks before its wave reaches the example's tile: with no wave then,
  // the step this one prepares for does not arise in this fight.
  if (pass === null || pass.arrives !== next.tell + 2) return null;
  const settled = next.tell - 1;
  const energy = Math.max(0, facts.energy - MAX_RUN_DRAIN * (next.tell - facts.tick));
  const workable = new Map<string, boolean>();
  const answerable = (tile: Tile): boolean => {
    const key = `${tile[0]},${tile[1]}`;
    let known = workable.get(key);
    if (known === undefined) {
      // Reached on the tick after the next tell, from the tile the tell shows: no click lands in time.
      const reachedAtOnce = isWaveTile(tile[0], tile[1], next.tell + 1, config);
      // Standing there on the next tell: the step back has ended by then.
      const there: MoveFacts = { ...facts, tick: next.tell, from: tile, energy, walkHeld: false, onward: STILL };
      // The next wave step's own aim, as Guided will ask it of a learner standing there.
      const nextAim = waveStepAim(pass);
      known = !reachedAtOnce && (answeredWithNoInput(there, nextAim) || someTileAnswers(there, nextAim));
      workable.set(key, known);
    }
    return known;
  };
  const spared = tell.events.some((event) => event.type === 'yama_perfect_dodge') ? tell.tick + 1 : null;
  return {
    instruction,
    readsThrough: settled,
    // A wave on the way back is this click's to avoid; the next wave is the next step's.
    checks: WAVE_CHECKS,
    // The tile the next wave is answered from in the lesson: where the text sends the learner.
    marks: [next.start],
    answeredBy: (move) => {
      for (let tick = move.tellTick + 1; tick <= next.tell; tick++) {
        if (tick === spared) continue;
        const [x, y] = move.at(tick - 1);
        if (isWaveTile(x, y, tick, config))
          return { accepted: false, reason: 'A wave would catch you on the way there.' };
      }
      const stopped = move.ticks.length === 0 || move.ticks[move.ticks.length - 1].tick < settled;
      const landed = move.at(settled);
      if (!stopped && (landed[0] !== move.to[0] || landed[1] !== move.to[1])) {
        return { accepted: false, reason: 'You would still be walking when the next wave comes.' };
      }
      return answerable(landed)
        ? { accepted: true }
        : { accepted: false, reason: 'From there the next wave reaches you before you can step into it.' };
    },
  };
}
