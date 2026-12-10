import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take } from '../../model';
import { clickSpawned } from '../../tech';
import { phase3 } from './binding';
import { crashStepControls } from './crashStepControls';
import magePhase from './mage-phase.tech';
import { returnStepControls, waveStepControls } from './waveStepControls';

/** Written for the world Yama opens with shadow; the pair appears on tick 61 and its fuse runs out on 86. */
const SHADOW = 'Yama opens with shadow';
const own: Take = exampleTake(magePhase);
const isMark = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'castMarkOfDarkness';
const flareIndex = (input: OffsetInput) => (input.input.kind === 'spawned' ? input.input.target.index : null);
const isPrayer = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'protectionPrayer';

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

export default controls(magePhase, [
  { name: 'idle', take: {}, failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1 } },
  {
    name: 'no Mark of Darkness',
    variation: SHADOW,
    take: each((input) => (isMark(input) ? null : input)),
    failsOn: exploded,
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
  {
    // Cast at the first flare without Mark (on 66), Mark, cast at it again (71), the second (76): both
    // dead before the fuse. One cast per flare is advice in the whole phase, required only in the
    // lessons that name it.
    name: 'Mark only after the first cast at a flare: it takes two, and the phase goes on',
    variation: SHADOW,
    take: {
      ...own,
      opening: [
        ...own.opening.filter(
          (input) => !isMark(input) && !(input.beforeOffset >= 60 && input.beforeOffset <= 68 && !isPrayer(input)),
        ),
        { beforeOffset: 61, input: clickSpawned('voidflare', 0) },
        { beforeOffset: 63, input: phase3.markOfDarkness },
        { beforeOffset: 64, input: clickSpawned('voidflare', 0) },
        { beforeOffset: 68, input: clickSpawned('voidflare', 1) },
      ].sort((a, b) => a.beforeOffset - b.beforeOffset),
    },
    passes: true,
    reminds: ['a flare took two casts'],
  },
  ...crashStepControls(magePhase, { sectionId: 'opening' }, 'ordinary'),
  ...waveStepControls(magePhase, 'opening'),
  ...returnStepControls(magePhase, 'loop'),
]);
