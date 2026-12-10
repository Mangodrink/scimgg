import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take } from '../../model';
import { beforeOffset, variationsOf, walkTo } from '../../tech';
import { HOME } from './learnerPath';
import shadowWaves from './shadow-waves.tech';

/**
 * The first wave reaches the middle tile four ticks after the cycle starts, so the example's step
 * into it lands before offset 3. In the pair the second wave comes seven ticks later: the step back
 * lands before offset 5 and the second step in before offset 10.
 */
const LONE = 'One wave';
const PAIR = 'Two waves close together';
const lone = exampleTake(shadowWaves).waves;
const pair = exampleTake(variationsOf(shadowWaves)[1]).waves;
const [x, y] = HOME;

/** `take` with its input before `offset` replaced (null leaves it out). */
function at(take: readonly OffsetInput[], offset: number, change: OffsetInput | null): Take {
  return {
    waves: take.flatMap((input) => (input.beforeOffset === offset ? (change === null ? [] : [change]) : [input])),
  };
}

const hit = { sectionId: 'waves', evidence: 'shadow wave skip', kind: 'outcome', cycle: 1 } as const;

export default controls(shadowWaves, [
  { name: 'idle', variation: LONE, take: {}, failsOn: { ...hit, tick: 43 } },
  {
    name: 'steps away from the wave',
    variation: LONE,
    take: at(lone, 3, beforeOffset(3, walkTo([x, y + 1]))),
    failsOn: hit,
  },
  {
    name: 'steps into it a tick early',
    variation: LONE,
    take: at(lone, 3, beforeOffset(2, walkTo([x, y - 1]))),
    failsOn: hit,
  },
  {
    name: 'steps into it a tick late',
    variation: LONE,
    take: at(lone, 3, beforeOffset(4, walkTo([x, y - 1]))),
    failsOn: hit,
  },
  {
    name: 'runs two tiles through',
    variation: LONE,
    take: at(lone, 3, beforeOffset(3, walkTo([x, y - 2]))),
    passes: true,
  },
  {
    name: 'walks two tiles through, with Ctrl',
    variation: LONE,
    take: at(lone, 3, beforeOffset(3, { kind: 'walk', to: [x, y - 2], ctrl: true })),
    passes: true,
  },
  {
    // Past the wave where its arms cross, then off to the side, where one arm is still to come: the
    // wave is not over once it has gone by the middle tile, and a hit after that is still a miss.
    name: 'steps into the wave, then to the side where its other arm arrives',
    variation: LONE,
    take: { waves: [beforeOffset(3, walkTo([x, y - 1])), beforeOffset(4, walkTo([x + 2, y + 1]))] },
    failsOn: { ...hit, tick: 44 },
  },
  { name: 'idle before the pair', variation: PAIR, take: {}, failsOn: { ...hit, tick: 113 } },
  {
    // Left one tile into the waves' path, the second wave is on that tile a tick sooner: hit as it comes.
    name: 'does not step back between two waves',
    variation: PAIR,
    take: at(pair, 5, null),
    failsOn: hit,
  },
  {
    name: 'Guided takes a run two tiles through',
    variation: LONE,
    take: { waves: lone },
    guidedAnswer: { sectionId: 'waves', offset: 3, click: walkTo([x, y - 2]), expect: 'accepted' },
  },
  {
    name: 'Guided refuses a step away from the wave',
    variation: LONE,
    take: { waves: lone },
    guidedAnswer: {
      sectionId: 'waves',
      offset: 3,
      click: walkTo([x, y + 1]),
      expect: { refused: 'The wave would hit you there. Step toward it and it passes under you.' },
    },
  },
]);
