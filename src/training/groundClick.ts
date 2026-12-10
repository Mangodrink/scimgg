import type { ArenaConfig } from '../core/arena/ArenaConfig';
import { getArenaAllowUnboundedFallback, getArenaConfig } from '../core/constants';
import { isValidArenaCoordinate } from '../core/coordinates';
import { walkBfsPath } from '../core/movement';
import { findPath } from '../core/pathfinder';
import { calculateRunEnergyDrain } from '../core/timers';
import type { Coordinate } from '../types/simulation';
import type { ProjectedMove, ProjectedStep, Sample, TakeInput, Tile } from './model';

/**
 * The facts a ground click's projection needs, read off the tell sample during its tick callback (the
 * sample itself is not kept), with the arena the mounted engine had installed then.
 */
export interface MoveFacts {
  readonly tick: number;
  readonly from: Tile;
  /** The run setting, queued run-orb clicks included (`SimulationState.isRunEnabled`). */
  readonly runEnabled: boolean;
  readonly energy: number;
  readonly walkHeld: boolean;
  /** What moves the player after the tell if they make no input ({@link Onward}). */
  readonly onward: Onward;
  readonly arena: ArenaConfig;
  readonly unbounded: boolean;
}

/**
 * What the player does on the ticks after a tell with no further input. Doing nothing is not a click
 * on the tile they stand on: a ground click still in force carries them on.
 * - `still`: nothing moves them (no click in force, they have arrived, or they attack from where they stand);
 * - `walking`: the click in force walks them on toward `to`, at the pace they moved at on the tell's tick;
 * - `unknown`: something moves them that the tell does not determine (they are following a target, or
 *   a walk in force did not move them on the tell's tick), so nothing can be said of where they will be.
 */
export type Onward =
  | { readonly kind: 'still' }
  | { readonly kind: 'walking'; readonly to: Tile; readonly running: boolean }
  | { readonly kind: 'unknown'; readonly why: string };

/** Standing: for facts about a tile the player would stand on, not read off a sample. */
export const STILL: Onward = Object.freeze({ kind: 'still' });

function onwardOf(sample: Sample): Onward {
  const { state } = sample;
  const [x, y] = state.playerPosition;
  if (state.attackTarget !== null) {
    // Moving with a target: closing on it, for as long and as far as it takes. In reach, they stand.
    return state.playerIsMoving ? { kind: 'unknown', why: 'You are following your target.' } : STILL;
  }
  const to = sample.walkTarget;
  if (to === null || (to[0] === x && to[1] === y)) return STILL;
  if (sample.walkHeld || !state.playerIsMoving) return { kind: 'unknown', why: 'Your walk is held up.' };
  return { kind: 'walking', to: [to[0], to[1]], running: state.playerIsRunning };
}

export function moveFactsOf(sample: Sample): MoveFacts {
  const { state } = sample;
  return {
    tick: sample.tick,
    from: [state.playerPosition[0], state.playerPosition[1]],
    runEnabled: state.isRunEnabled,
    energy: state.runEnergy.energy,
    walkHeld: sample.walkHeld,
    onward: onwardOf(sample),
    arena: getArenaConfig(),
    unbounded: getArenaAllowUnboundedFallback(),
  };
}

/** Why a projection cannot be made; the learner is told, and nothing is guessed. */
export interface UnknownMove {
  readonly unknown: string;
}

/**
 * The most a running tick can drain: the heaviest weight the formula counts, at Agility 0, no stamina
 * (`calculateRunEnergyDrain`). Energy is only known on the tell; after it, this keeps the run's
 * energy a lower bound, so run is never projected past where it could have run out.
 */
export const MAX_RUN_DRAIN = calculateRunEnergyDrain(64, 0);

/** Further than any arena path; a projection still moving here is a pathfinder fault, not a guess. */
const MAX_TICKS = 256;

/**
 * Inputs staged before the click on the same tick that do not change where it takes the player: the
 * prayers, the special attack bar and gear (whose weight only changes run energy, which the bound
 * already covers). A run-orb click flips the run setting and is projected. Anything else is unknown.
 */
const MOVEMENT_NEUTRAL: ReadonlySet<string> = new Set([
  'protectionPrayer',
  'offensivePrayer',
  'independentPrayer',
  'quickPrayerToggle',
  'specialAttackToggle',
  'equipFromInventory',
  'equipAmmoFromInventory',
  'unequip',
  'unequipAmmo',
  'unequipQuiverAmmo',
]);

/** Whether `input`, made on the same tick before a ground click, leaves its projection known. */
export function knownBeforeGroundClick(input: TakeInput): boolean {
  return input.kind === 'action' && (input.action.type === 'runToggle' || MOVEMENT_NEUTRAL.has(input.action.type));
}

/**
 * Whether `input`, made on the same tick before a ground click, changes nothing about where the
 * click takes the player. Not a run-orb click: its projection is known, but it is another one.
 */
export function neutralBeforeGroundClick(input: TakeInput): boolean {
  return input.kind === 'action' && MOVEMENT_NEUTRAL.has(input.action.type);
}

/** Whether the arena installed now is not the one `facts` were read under (collision reinstalled since the tell). */
export function arenaChangedSince(facts: MoveFacts): boolean {
  const arena = getArenaConfig();
  return (
    arena.bounds !== facts.arena.bounds ||
    arena.walkableTiles !== facts.arena.walkableTiles ||
    arena.collisionMap !== facts.arena.collisionMap ||
    getArenaAllowUnboundedFallback() !== facts.unbounded
  );
}

/**
 * Where a ground click to `click.to`, made on the tell `facts` describe after `before` on the same
 * tick, takes the player, tick by tick, as the engine moves them (`SimulationEngine` player band,
 * `playerMoveAutopath`): the ground path re-found from the current tile each tick, one step walking
 * or two running, run only while energy lasts. The click's Ctrl flips the run setting, unless a
 * run-orb click is staged on the same tick: draining it clears the Ctrl override the click set, so
 * the toggled setting alone decides. No further click is assumed. With `readsThrough`, it is
 * projected only through that tick (the last one the caller reads). Unknown when the player cannot
 * move on the next tick, when an input before it could change the walk, when run energy could run
 * out within the projected ticks, or when the arena is no longer the tell's.
 */
export function projectGroundClick(
  facts: MoveFacts,
  click: { readonly to: Tile; readonly ctrl?: boolean },
  before: readonly TakeInput[] = [],
  readsThrough?: number,
): ProjectedMove | UnknownMove {
  if (facts.walkHeld) return { unknown: 'You cannot move on this tick.' };
  if (arenaChangedSince(facts)) return { unknown: 'The arena changed since the tell.' };
  let runEnabled = facts.runEnabled;
  let toggled = false;
  for (const input of before) {
    if (!knownBeforeGroundClick(input)) return { unknown: 'An input before the click could change where it goes.' };
    if (input.kind === 'action' && input.action.type === 'runToggle') {
      runEnabled = !runEnabled;
      toggled = true;
    }
  }
  const running = click.ctrl === true && !toggled ? !runEnabled : runEnabled;
  return projectWalk(facts, click.to, running, readsThrough);
}

/**
 * Where the player is, tick by tick, if they make no input after the tell `facts` describe
 * ({@link Onward}): where they stand, or on along the walk in force as the engine carries it,
 * re-found from the current tile each tick like a click's own. Unknown when the tell does not
 * determine it. This, never a click on the tile they stand on, is what "doing nothing" answers with.
 */
export function projectNoInput(facts: MoveFacts, readsThrough?: number): ProjectedMove | UnknownMove {
  const { onward } = facts;
  if (onward.kind === 'unknown') return { unknown: onward.why };
  if (arenaChangedSince(facts)) return { unknown: 'The arena changed since the tell.' };
  if (onward.kind === 'still') return projectWalk(facts, facts.from, false, readsThrough);
  return projectWalk(facts, onward.to, onward.running, readsThrough);
}

/** The walk toward `target` from the tell, `running` or not while energy lasts, through `readsThrough`. */
function projectWalk(
  facts: MoveFacts,
  target: Tile,
  running: boolean,
  readsThrough: number | undefined,
): ProjectedMove | UnknownMove {
  const last = Math.min(readsThrough ?? Number.POSITIVE_INFINITY, facts.tick + MAX_TICKS);
  const to: Coordinate = [target[0], target[1]];
  const ticks: ProjectedStep[] = [];
  let position: Coordinate = [facts.from[0], facts.from[1]];
  // Exact on the tell's next tick; a lower bound after it.
  let energy = facts.energy;
  let arrived = false;
  for (let tick = facts.tick + 1; tick <= last; tick++) {
    const path = findPath(position, to);
    if (path.length === 0) {
      arrived = true;
      break;
    }
    // A last single step is the same walking or running.
    const first = tick === facts.tick + 1;
    if (running && !first && energy <= 0 && path.length > 1) {
      return { unknown: 'Your run energy could run out on the way.' };
    }
    const moved = walkBfsPath(position, path, running && energy > 0);
    // The engine keeps the player where they were when the step would leave the arena.
    const [x, y] = moved.position;
    if (!isValidArenaCoordinate(moved.position) || (x === position[0] && y === position[1])) {
      arrived = true;
      break;
    }
    if (moved.stepTiles.length > 1) energy -= MAX_RUN_DRAIN;
    position = [x, y];
    ticks.push({ tick, position: [x, y], steps: moved.stepTiles.map(([sx, sy]) => [sx, sy] as const) });
  }
  // Standing on the clicked tile when the reading stops: nothing further moves the player.
  if (position[0] === to[0] && position[1] === to[1]) arrived = true;
  if (!arrived && readsThrough === undefined) return { unknown: 'The path did not end.' };
  const from = facts.from;
  return {
    tellTick: facts.tick,
    from,
    to: [target[0], target[1]],
    ticks,
    at: (tick) => {
      if (!arrived && tick > last) {
        throw new Error(`read the player's tile on tick ${tick}, past the aim's readsThrough (${last})`);
      }
      let shown = from;
      for (const step of ticks) {
        if (step.tick > tick) break;
        shown = step.position;
      }
      return shown;
    },
  };
}
