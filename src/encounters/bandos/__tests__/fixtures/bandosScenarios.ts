/**
 * Scripted General Graardor runs: the inputs of the altar-door lap, the two induced mistakes and
 * the recoveries, keyed by the tick the engine applies them on relative to T0 (the tick Graardor
 * appears). An input applied on T was clicked during T - 1.
 *
 * Sources (docs/encounters/bandos-facts-spec.md):
 * - the lap's shot ticks (T1, then every four ticks to T25) and its six tiles: capture K12's seven
 *   clean kills, the footage of a second player (LHCBA `QK9wqXsBjCY`, T0 at 11:53.0) and the OSRS
 *   Wiki's General Graardor/Strategies, Altar-door, with its tile-marker module;
 * - the recovery (altar click as the boss's attack starts, first shot from the first A tile four
 *   ticks after it): the Wiki's recovery text. The same footage near 9:45 shows the pattern and has
 *   not been stepped to the tick;
 * - everything else, including each run's outcome, is the simulator's own and is what the tests pin.
 *
 * These inputs are the simulator's own script. K12's kills, with the clicks as captured, are
 * replayed separately (`captureReplay.test.ts`). The southbound floor clicks keep the player on the
 * marked row (open question 2): a door click from D (54, 51) routes off it.
 */
import { attack, clickObject, eat, pray, type TraceInput, type TraceScenario, walk } from '../../trace';

type Inputs = Record<number, readonly TraceInput[]>;

/** One lap's inputs, starting from the Shoot-Altar shot on `start`. Row-preserving southbound. */
function lap(start: number): Inputs {
  return {
    [start]: [attack()], // Shoot-Altar (54, 42)
    [start + 1]: [clickObject('altar')],
    [start + 4]: [attack()], // A (54, 48)
    [start + 5]: [clickObject('altar')],
    [start + 8]: [attack()], // A (54, 54)
    [start + 9]: [clickObject('altar')],
    [start + 12]: [attack()], // Shoot-Door (54, 57)
    [start + 13]: [clickObject('door')],
    [start + 16]: [attack()], // D (54, 51)
    [start + 17]: [walk(54, 45)],
    [start + 20]: [attack()], // D (54, 45)
    [start + 21]: [walk(54, 42)],
  };
}

function without(inputs: Inputs, ...ticks: number[]): Inputs {
  return Object.fromEntries(Object.entries(inputs).filter(([tick]) => !ticks.includes(Number(tick))));
}

/** Protect from Missiles before the boss appears, as the Wiki's middle row says. */
const MISSILES: Inputs = { [-2]: [pray('missiles')] };
const SEED = 20261211;

/** The reference lap, T0 to the first shot of lap two on T25, and on through lap two. */
export const CLEAN_LAP: TraceScenario = {
  name: 'clean-lap',
  seed: SEED,
  inputs: { ...MISSILES, ...lap(1), ...lap(25), 49: [attack()] },
  lastTick: 49,
};

/**
 * The Wiki's wording taken literally: a door click from every southbound tile. The engine's route
 * to the door leaves the row at (54, 48).
 */
export const DOOR_CLICKS_SOUTHBOUND: TraceScenario = {
  name: 'door-clicks-southbound',
  seed: SEED,
  inputs: { ...MISSILES, ...lap(1), 18: [clickObject('door')], 22: [clickObject('door')], 25: [attack()] },
  lastTick: 25,
};

/** Case A: the Shoot-Door shot on T13 is skipped; every other input is the clean lap's. */
export const SKIPPED_TURNAROUND_SHOT: TraceScenario = {
  name: 'case-a-skipped-shoot-door-shot',
  seed: SEED,
  inputs: { ...MISSILES, ...without(lap(1), 13), ...lap(25) },
  lastTick: 49,
};

/**
 * Case B: at the first crossing the player clicks the floor tile the altar click would have led to,
 * (54, 57), instead of the altar. Every other input is the clean lap's.
 */
export const FLOOR_CLICK_AT_CROSSING: TraceScenario = {
  name: 'case-b-floor-click-at-first-crossing',
  seed: SEED,
  inputs: { ...MISSILES, ...lap(1), 2: [walk(54, 57)], ...lap(25) },
  lastTick: 49,
};

/**
 * Case B, by food: the altar click is made as in the clean lap, and the player eats on the next
 * tick while crossing under him. The Wiki's method says healing is not possible during the red-X
 * click; in the simulator eating calls the object interaction off and the walk goes on (policy 3).
 */
export const EATING_AT_CROSSING: TraceScenario = {
  name: 'case-b-eating-at-first-crossing',
  seed: SEED,
  inputs: { ...MISSILES, ...lap(1), 3: [eat()], ...lap(25) },
  lastTick: 49,
};

/**
 * A recovery: the player stands on Shoot-Altar under Protect from Melee without shooting, takes
 * Graardor's first attack, and clicks the altar `clickDelay` ticks after it starts (0: on seeing the
 * attack start, so the click is applied on the next tick). The first shot is from the first A tile
 * four ticks after the attack when the click is prompt; after it the inputs are the clean lap's
 * from its A (54, 48) shot.
 *
 * The player has not shot him, so the altar click does not hold Graardor (capture K12; open
 * question 13): he steps off the player in a seeded direction as the player runs north through him.
 */
export function recovery(style: 'melee' | 'slam', clickDelay: number, attackTick: number): TraceScenario {
  const click = attackTick + 1 + clickDelay;
  const firstShot = click + 3;
  const rest = Object.fromEntries(
    Object.entries(lap(firstShot - 4))
      .map(([tick, inputs]) => [Number(tick), inputs] as const)
      .filter(([tick]) => tick > firstShot),
  );
  return {
    name: `recovery-${style}${clickDelay === 0 ? '' : `-click-delayed-${clickDelay}`}`,
    seed: SEED,
    // Pin his first attacks' styles so the seed cannot choose them.
    options: { graardorStyles: [style, 'melee', 'melee', 'melee'] },
    inputs: {
      [-2]: [pray('melee')],
      [click]: [clickObject('altar')],
      [firstShot]: [attack()],
      ...rest,
      ...lap(firstShot + 20),
    },
    lastTick: firstShot + 32,
  };
}
