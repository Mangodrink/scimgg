import { controls } from '../../../controls';
import type { Tile } from '../../../model';
import { beforeOffset, walkTo } from '../../../tech';
import gazeCover from './gaze-cover.tech';

/**
 * The gaze shows on tick 26 and Duke checks for cover on tick 30, from where the player stood
 * before moving: a step must land by tick 29 (docs/encounters/duke-capture-analysis.md#damage-and-cover-samples).
 */
const stepBefore = (tick: number, tile: Tile) => ({ 'take-cover': [beforeOffset(tick - 26, walkTo(tile))] });
const caught = {
  sectionId: 'take-cover',
  evidence: 'Freezing Gaze cover check',
  kind: 'outcome',
  cycle: 1,
  tick: 30,
} as const;

export default controls(gazeCover, [
  { name: 'west pillar, stepped before tick 28', take: stepBefore(28, [27, 51]), passes: true },
  { name: 'west pillar, stepped before tick 29', take: stepBefore(29, [27, 51]), passes: true },
  // Directly behind the west pillar's middle tile, as in P1:t717.
  { name: 'middle of the west pillar', take: stepBefore(27, [26, 51]), passes: true },
  { name: 'idle', take: {}, failsOn: caught },
  // Arrives on the check tick, which counts from the tile left (A10 and the regular rear-pillar step).
  { name: 'west pillar, stepped before tick 30', take: stepBefore(30, [27, 51]), failsOn: caught },
  // Two tiles behind the pillar is in the open, as in the regular kill's failed check.
  { name: 'a row too far back', take: stepBefore(27, [27, 50]), failsOn: caught },
  // Cover, but seven tiles away: even running, it is reached on the check tick.
  { name: 'east pillar from the west end of the lane', take: stepBefore(27, [35, 51]), failsOn: caught },
]);
