import type { OffsetInput, Take, Tile, Variation } from '../../model';
import { tech } from '../../tech';
import { phase3 } from './binding';

/**
 * Meleeing Yama in phase 3 the way the OSRS Wiki's Yama/Strategies (§ Melee Yama P3 Methods) gives
 * it: the player "steps out of melee range every time Yama attacks". Autos only, no Shadow Crash,
 * waves or flares: the step against his beat is the skill.
 *
 * Next to him he swings his axe on every beat, every seventh tick, whatever the beat would otherwise
 * have been (`yama.ts` `postTick`). To a learner who has stepped out he casts instead. In the game,
 * and in the simulator by default, the beats he spends on Shadow Crash bring no cast (three in the
 * first cycle, two in each after), and with Shadow Crash off they would bring nothing at all. This
 * drill turns on the practice option that gives those beats a standard attack too
 * (`attackOnShadowCrashBeats`, the maintainer's ruling for this scenario), so every step out is
 * answered by an attack to pray against, seven ticks apart. The cycle's text says the real fight
 * differs.
 *
 * Touching the middle of Yama's north side, and one tile further north, out of his reach. He swings
 * at a player whose tile, after that tick's movement, is within a tile of his footprint
 * (`isPlayerInMeleeRange` in `yama.ts`).
 */
export const INSIDE: Tile = [31, 33];
export const OUTSIDE: Tile = [31, 34];
/** Each section starts three ticks before a beat, so a beat's step and the swing it prevents fall in one cycle. */
const LEAD = 3;

const OPENING_START = phase3.phaseStartTick - LEAD;
const LOOP_START = phase3.firstLoopTick - LEAD;

/** The fights the learner meets: Yama's first cast is either style (facts spec §1). */
const WORLDS = [
  { opener: 'range', name: 'Yama opens with shadow' },
  { opener: 'magic', name: 'Yama opens with fire' },
] as const;

const byOffset = (inputs: readonly OffsetInput[]) =>
  inputs
    .map((input, index) => ({ input, index }))
    .sort((a, b) => a.input.beforeOffset - b.input.beforeOffset || a.index - b.index)
    .map(({ input }) => input);

/**
 * His first attack starts as the learner steps in, so that click and the prayer for it are a tick
 * apart: the example's figure says one line for both, as it does for a step out and the step back in.
 */
const OPENING_PAIR_LINE = 'Step in, then pray.';
function openingPair(inputs: readonly OffsetInput[]): OffsetInput[] {
  const first = Math.min(...inputs.map((input) => input.beforeOffset));
  return inputs.map((input) =>
    input.decision !== undefined && input.beforeOffset <= first + 1 ? { ...input, say: OPENING_PAIR_LINE } : input,
  );
}

const opening = phase3.stepOuts({
  section: 'opening',
  startTick: OPENING_START,
  ticks: phase3.openingTicks,
  inside: INSIDE,
  outside: OUTSIDE,
  startsOutside: true,
});
const loop = phase3.stepOuts({
  section: 'loop',
  startTick: LOOP_START,
  ticks: phase3.loopTicks,
  inside: INSIDE,
  outside: OUTSIDE,
});

function example(opener: 'range' | 'magic'): Take {
  return {
    opening: openingPair(
      byOffset([
        ...opening.inputs,
        ...phase3.prayerSwitches({ startTick: OPENING_START, ticks: phase3.openingTicks, opener, everyBeat: true }),
      ]),
    ),
    loop: byOffset([
      ...loop.inputs,
      ...phase3.prayerSwitches({ startTick: LOOP_START, ticks: phase3.loopTicks, opener, everyBeat: true }),
    ]),
  };
}

const situation = (opener: 'range' | 'magic') =>
  // Open-ended practice: Yama on his whole pool, so the loops run on instead of ending on the kill.
  phase3.situation({
    loadout: 'melee',
    layers: {},
    start: OUTSIDE,
    opener,
    fireballSeed: 277,
    bossHp: phase3.fullPoolHp,
    // The owner's practice scenario: an attack on every beat, so every step out is answered.
    attackOnShadowCrashBeats: true,
  });

const shadowFirst = example('range');
const variations: Variation[] = WORLDS.map((world, index) =>
  index === 0
    ? { name: world.name }
    : { name: world.name, situation: situation(world.opener), example: example(world.opener) },
);

export default tech({
  id: 'yama-melee-step-out',
  title: 'Step out before he attacks',
  goalVersion: 4,
  purpose: 'method',
  topic: 'Melee',
  about: 'Melee Yama without taking his axe: step out of melee range before he attacks, then step back in to hit.',
  evidence: [
    'src/npcs/yama/yama.ts',
    'src/npcs/yama/timing.ts',
    'docs/encounters/yama-facts-spec.md#1-shared-sigil-baseline',
    'docs/encounters/yama-facts-spec.md#melee-swings',
    'src/data/playerPresets.ts',
  ],
  situation: situation('range'),
  places: [INSIDE, OUTSIDE],
  tips: [phase3.tips.melee, phase3.tips.prayers],
  guidance: phase3.guidance(WORLDS.map(() => [...opening.steps, ...loop.steps])),
  comparability: phase3.castOrder(
    WORLDS.map((world) => world.opener),
    { everyBeat: true },
  ),
  sections: [
    {
      id: 'opening',
      name: 'Opening',
      start: phase3.phaseStart(LEAD),
      example: shadowFirst.opening,
      summary:
        'Next to Yama, he swings his axe every seven ticks, and it hits through prayer. He picks the axe a tick before you see it, so stepping out as he swings is too late. Step out two ticks before each swing, then click him to step back in and hit.',
      goal: phase3.meleeGoal(phase3.openingTicks),
    },
    {
      id: 'loop',
      name: 'Cycle',
      count: 2,
      endsWhen: phase3.practiceEnds(),
      start: phase3.loopStart(LEAD),
      example: shadowFirst.loop,
      summary:
        'Out of range he uses magic or ranged instead, and the right prayer blocks nearly all of it: switch prayer each time. Here he attacks on every turn. In the real fight some of those turns are Shadow Crash.',
      goal: phase3.meleeGoal(phase3.loopTicks),
    },
  ],
  variations,
});
