import { isYamaSnapshot } from '../../../core/encounters/snapshot';
import {
  FIREBALL_EXPLOSION_OFFSET,
  FIREBALL_IMPACT_OFFSET,
  type FireballAngle,
} from '../../../encounters/yamaP3/constants';
import {
  getExplosionTiles,
  getFireballImpactTiles,
  getFireballPerfectDodgeTiles,
  isFireballPerfectDodgePosition,
} from '../../../encounters/yamaP3/fireball';
import { type MoveFacts, projectGroundClick } from '../../groundClick';
import type { Sample, Tile } from '../../model';
import { tilesWithinReach } from '../../stepMarks';

/**
 * Which answers to a Shadow Crash set clear it, judged the way the encounter resolves it, for Guided
 * to accept any of them rather than only the example's tile. Everything here reads the encounter's
 * own rules: the danger tiles (`getFireballImpactTiles`, `getExplosionTiles`), when each is checked
 * (`FIREBALL_IMPACT_OFFSET`, `FIREBALL_EXPLOSION_OFFSET`) and the perfect tiles
 * (`isFireballPerfectDodgePosition`).
 *
 * When: a set is checked in `resolveFireballHazards`, which the engine runs before the player's
 * movement on its tick (`SimulationEngine.tick`, `prePlayerMoveCtx`). So the impact on tick I reads
 * the tile the player stood on after tick I-1's movement, and the explosion on tick E the tile after
 * tick E-1's: the tile a sample of that earlier tick shows.
 */

/** A Shadow Crash set as the encounter holds it: its id, middle fireball, line and the tick it was aimed. */
export interface CrashSet {
  readonly id: number;
  readonly center: Tile;
  readonly angle: FireballAngle;
  readonly aimedTick: number;
}

/** The snapshot carries a set's line as a string; these are the ones the encounter deals. */
function isLine(angle: string | null): angle is FireballAngle {
  return angle !== null && Object.hasOwn(CRASH_LINES, angle);
}

/** Every set active on `sample`, from the encounter's own snapshot (`fireballStates`). */
export function crashSetsIn(sample: Sample): CrashSet[] {
  const snapshot = sample.state.encounter;
  if (!isYamaSnapshot(snapshot)) return [];
  return snapshot.visuals.fireballStates.flatMap((set) =>
    set.phaseIndex === null || set.centerPosition === null || !isLine(set.angle)
      ? []
      : [
          {
            id: set.phaseIndex,
            center: [set.centerPosition[0], set.centerPosition[1]] as Tile,
            angle: set.angle,
            aimedTick: sample.tick - set.ticksIntoPhase,
          },
        ],
  );
}

/** The set aimed on `sample` (its `fireball_spawned`), or null: the tell a crash step is held on. */
export function crashSetAimedIn(sample: Sample): CrashSet | null {
  return crashSetsIn(sample).find((set) => set.aimedTick === sample.tick) ?? null;
}

/** The ticks a set resolves on: its impact and its explosion, by the fight's own offsets from its aim. */
export function crashTicks(set: CrashSet): { readonly impact: number; readonly explosion: number } {
  return {
    impact: set.aimedTick + FIREBALL_IMPACT_OFFSET,
    explosion: set.aimedTick + FIREBALL_EXPLOSION_OFFSET,
  };
}

function onTile(tiles: readonly (readonly number[])[], tile: Tile): boolean {
  return tiles.some((each) => each[0] === tile[0] && each[1] === tile[1]);
}

/**
 * What the set does to a player whose tile, as each tick's sample shows it, is `at(tick)`: hit at
 * the impact, caught by the explosion, and whether the tile read at the explosion is a perfect tile.
 * `at` is asked only for the two ticks before the impact and the explosion.
 */
export function crashFacts(
  set: CrashSet,
  at: (tick: number) => Tile,
): { readonly impact: boolean; readonly explosion: boolean; readonly perfectTile: boolean } {
  const { impact, explosion } = crashTicks(set);
  const center: [number, number] = [set.center[0], set.center[1]];
  const atImpact = at(impact - 1);
  const atExplosion = at(explosion - 1);
  return {
    impact: onTile(getFireballImpactTiles(center, set.angle), atImpact),
    explosion: onTile(getExplosionTiles(center, set.angle), atExplosion),
    perfectTile: isFireballPerfectDodgePosition([atExplosion[0], atExplosion[1]], center, set.angle),
  };
}

/**
 * Whether a set already on its way still catches a player who moves as `at` says after the tell on
 * `tell`: by its impact or its explosion, counting only the checks a click made on that tell can
 * still change (those that read a later tick). For another mechanic's aim, asked while a set is
 * falling, so the click it takes does not walk the learner into the fireballs.
 */
export function crashStillCatches(set: CrashSet, tell: number, at: (tick: number) => Tile): boolean {
  const { impact, explosion } = crashTicks(set);
  const center: [number, number] = [set.center[0], set.center[1]];
  return (
    (impact - 1 > tell && onTile(getFireballImpactTiles(center, set.angle), at(impact - 1))) ||
    (explosion - 1 > tell && onTile(getExplosionTiles(center, set.angle), at(explosion - 1)))
  );
}

/** A line in the player's words: its name, and the two ways straight across it. */
export const CRASH_LINES: Record<FireballAngle, { readonly name: string; readonly across: string }> = {
  vertical: { name: 'Fireballs north–south', across: 'east or west' },
  horizontal: { name: 'Fireballs east–west', across: 'north or south' },
  diagonal: { name: 'Fireballs diagonal', across: 'north-east or south-west' },
  'diagonal-alt': { name: 'Fireballs diagonal', across: 'north-west or south-east' },
};

export type CrashAnswer = { readonly accepted: true } | { readonly accepted: false; readonly reason: string };

/** Held while the fight is frozen: what any clearing answer does, with either side open. */
export function crashInstruction(set: CrashSet): string {
  return `${CRASH_LINES[set.angle].name}: step to either side.`;
}

/**
 * Ordinary avoidance: any answer the encounter does not punish, on whichever side and however far.
 * The perfect tiles are not singled out; the two-tile dodge clears a set as well.
 */
export function crashAnswer(set: CrashSet, at: (tick: number) => Tile): CrashAnswer {
  const facts = crashFacts(set, at);
  const { across } = CRASH_LINES[set.angle];
  if (facts.impact) {
    return {
      accepted: false,
      reason: `You would still be on the line of fireballs when they land. Step to the side, ${across}.`,
    };
  }
  if (facts.explosion) {
    return {
      accepted: false,
      reason: `The explosion spreads along the line and would catch you there. Step to the side, ${across}.`,
    };
  }
  return { accepted: true };
}

/**
 * Whether Mark of Darkness is still up when the set explodes: the encounter reads it then, before
 * that tick's timers run, so it needs a tick left after the one before the explosion.
 */
export function markUpAtExplosion(set: CrashSet, tell: Sample): boolean {
  const left = tell.state.markOfDarknessTicksRemaining - (crashTicks(set).explosion - 1 - tell.tick);
  return left > 0;
}

/** Held for a perfect dodge: the two tiles that give one. */
export function perfectInstruction(set: CrashSet): string {
  return `One tile ${CRASH_LINES[set.angle].across} of the center fireball.`;
}

/**
 * A perfect dodge: clear of the set and on one of the two tiles straight across its middle as it
 * explodes (`resolveFireballHazards`, which also needs Mark of Darkness up then: see `crashAim`).
 */
export function perfectAnswer(set: CrashSet, at: (tick: number) => Tile): CrashAnswer {
  const ordinary = crashAnswer(set, at);
  if (!ordinary.accepted) return ordinary;
  return crashFacts(set, at).perfectTile
    ? { accepted: true }
    : {
        accepted: false,
        reason: 'Not a perfect dodge. Only the tile exactly one step to the side of the center fireball counts.',
      };
}

/** The last tick whose position either rule reads: the one before the explosion. */
export function lastRead(set: CrashSet): number {
  return crashTicks(set).explosion - 1;
}

/** What a crash step's hold asks: its instruction and the rule a click must pass. */
export interface CrashHold {
  readonly instruction: string;
  readonly answer: (at: (tick: number) => Tile) => CrashAnswer;
  /** The rule is the perfect dodge's: only the two perfect tiles answer. */
  readonly perfect: boolean;
  /** One tile to either side of the set's center fireball: the step the lessons teach, and the perfect tiles. */
  readonly sides: readonly Tile[];
}

/** The tell of a crash step, as Guided's hold reads it: where the player can move from, and how. */
export interface CrashTell {
  readonly set: CrashSet;
  readonly facts: MoveFacts;
  readonly markUp: boolean;
}

/**
 * Whether a click on one of `tiles` from the tell `facts` describe, with or without Ctrl, projected as
 * Guided projects it through `readsThrough`, passes `answer`: Guided must never hold where no click is taken.
 */
function someClickAnswers(
  facts: MoveFacts,
  readsThrough: number,
  tiles: readonly Tile[],
  answer: (at: (tick: number) => Tile) => CrashAnswer,
): boolean {
  return tiles.some((to) =>
    [false, true].some((ctrl) => {
      const move = projectGroundClick(facts, ctrl ? { to, ctrl } : { to }, [], readsThrough);
      return !('unknown' in move) && answer(move.at).accepted;
    }),
  );
}

/**
 * The hold for a crash step on its tell, or why there is none. Guided must never hold where no click
 * is taken, so the rule is checked against clicks the learner could make: some tile within reach for
 * ordinary avoidance (none, as in a corner against the line: not held), one of the two perfect tiles
 * for a perfect dodge. Without Mark of Darkness up at the explosion no tile gives a perfect dodge,
 * and a wall can stand on both perfect tiles; either way any clearing click is taken instead and the
 * instruction says why, while the perfect-dodge outcome still judges the fight.
 */
export function crashAim(tell: CrashTell, rule: 'ordinary' | 'perfect'): CrashHold | { readonly reason: string } {
  const { set } = tell;
  const sides = getFireballPerfectDodgeTiles([set.center[0], set.center[1]], set.angle).map(([x, y]): Tile => [x, y]);
  const ordinary: CrashHold = {
    instruction: crashInstruction(set),
    answer: (at) => crashAnswer(set, at),
    perfect: false,
    sides,
  };
  // A held walk is the framework's to decline, with its own reason; nothing can be projected here.
  if (tell.facts.walkHeld) return ordinary;
  if (!someClickAnswers(tell.facts, lastRead(set), tilesWithinReach(tell.facts.from), ordinary.answer)) {
    return { reason: 'No tile you can reach in time clears these fireballs.' };
  }
  if (rule === 'ordinary') return ordinary;
  if (!tell.markUp) return { ...ordinary, instruction: 'No Mark of Darkness: step to either side.' };
  const perfect: CrashHold = {
    instruction: perfectInstruction(set),
    answer: (at) => perfectAnswer(set, at),
    perfect: true,
    sides,
  };
  return someClickAnswers(tell.facts, lastRead(set), sides, perfect.answer)
    ? perfect
    : { ...ordinary, instruction: 'No perfect tile reachable: step to either side.' };
}
