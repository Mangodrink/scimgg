import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take } from '../../model';
import { clickSpawned } from '../../tech';
import { phase3 } from './binding';
import { crashStepControls } from './crashStepControls';
import mageFlares from './mage-flares.tech';
import { returnStepControls, waveStepControls } from './waveStepControls';

/**
 * Written for the world Yama opens with shadow; the opening starts on tick 4, the pair appears on 61
 * (offset 57) and its fuse runs out on 86. The example's first flare click lands before 65.
 */
const SHADOW = 'Yama opens with shadow';
const own: Take = exampleTake(mageFlares);
const isMark = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'castMarkOfDarkness';
const flareIndex = (input: OffsetInput) => (input.input.kind === 'spawned' ? input.input.target.index : null);

function each(change: (input: OffsetInput) => OffsetInput | null): Take {
  return Object.fromEntries(
    Object.entries(own).map(([section, inputs]) => [
      section,
      inputs.flatMap((input) => {
        const changed = change(input);
        return changed === null ? [] : [changed];
      }),
    ]),
  );
}

const exploded = { sectionId: 'opening', evidence: 'void flare exploded', kind: 'hazard', cycle: 1, tick: 86 } as const;
// The first cast lands on its flare on 68 and leaves it alive.
const twoCasts = {
  sectionId: 'opening',
  evidence: 'a flare took two casts',
  kind: 'hazard',
  cycle: 1,
  tick: 68,
} as const;

/** The opening without Mark at its start and its pair's clicks, then `inputs` (by offset) for the pair. */
function pairTakenAs(inputs: readonly OffsetInput[]): Take {
  const pairSpan = (input: OffsetInput) => input.beforeOffset >= 60 && input.beforeOffset <= 68 && !isPrayer(input);
  return {
    ...own,
    opening: [...own.opening.filter((input) => !isMark(input) && !pairSpan(input)), ...inputs].sort(
      (a, b) => a.beforeOffset - b.beforeOffset,
    ),
  };
}
const isPrayer = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'protectionPrayer';
const flare = (index: number) => clickSpawned('voidflare', index);

export default controls(mageFlares, [
  { name: 'idle', take: {}, failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1 } },
  {
    name: 'no Mark of Darkness',
    variation: SHADOW,
    take: each((input) => (isMark(input) ? null : input)),
    failsOn: twoCasts,
  },
  {
    // Cast at the first flare without Mark (on 66), Mark, cast at it again (71), the second (76).
    name: 'Mark only after the first cast at a flare: that flare takes two',
    variation: SHADOW,
    take: pairTakenAs([
      { beforeOffset: 61, input: flare(0) },
      { beforeOffset: 63, input: phase3.markOfDarkness },
      { beforeOffset: 64, input: flare(0) },
      { beforeOffset: 68, input: flare(1) },
    ]),
    failsOn: twoCasts,
  },
  {
    name: 'Mark late, but before the first cast at a flare: one cast each',
    variation: SHADOW,
    take: pairTakenAs([
      { beforeOffset: 60, input: phase3.markOfDarkness },
      { beforeOffset: 61, input: flare(0) },
      { beforeOffset: 63, input: flare(1) },
      { beforeOffset: 68, input: phase3.attackYama },
    ]),
    passes: true,
  },
  {
    name: 'stays on Yama through the flares',
    variation: SHADOW,
    take: each((input) => (flareIndex(input) === null ? input : { ...input, input: phase3.attackYama })),
    failsOn: exploded,
  },
  {
    name: 'the second flare first',
    variation: SHADOW,
    take: each((input) => {
      const index = flareIndex(input);
      return index === null ? input : { ...input, input: clickSpawned('voidflare', 1 - index) };
    }),
    passes: true,
  },
  ...crashStepControls(mageFlares, { sectionId: 'opening' }, 'ordinary'),
  ...waveStepControls(mageFlares, 'opening'),
  ...returnStepControls(mageFlares, 'loop'),
]);
