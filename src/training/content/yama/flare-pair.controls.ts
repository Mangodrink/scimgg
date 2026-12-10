import { controls } from '../../controls';
import type { OffsetInput, Take, TakeInput } from '../../model';
import { beforeOffset, clickSpawned } from '../../tech';
import { phase3 } from './binding';
import flarePair from './flare-pair.tech';

/** The pair appears on tick 61 (offset 0); casts come round on 66, 71 and 76; the fuse runs out on 86. */
const own = flarePair.sections[0].example;
const isMark = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'castMarkOfDarkness';
const isYama = (input: OffsetInput) => input.input.kind === 'action' && input.input.action.type === 'attackTarget';
const clicks = (index: number) => (input: OffsetInput) =>
  input.input.kind === 'spawned' && input.input.target.index === index;

/** The example with each input `change` matches moved to `offset` (and given `input`), in offset order. */
function moved(change: (input: OffsetInput) => boolean, offset: number | null, input?: OffsetInput['input']): Take {
  const inputs = own.flatMap((each) =>
    !change(each) ? [each] : offset === null ? [] : [{ ...each, beforeOffset: offset, ...(input ? { input } : {}) }],
  );
  return { pair: [...inputs].sort((a, b) => a.beforeOffset - b.beforeOffset) };
}

const fail = (evidence: string, tick: number, kind: 'hazard' | 'outcome' = 'hazard') =>
  ({ sectionId: 'pair', evidence, kind, cycle: 1, tick }) as const;

export default controls(flarePair, [
  // Doing nothing is staying on Yama: the learner is attacking him as the pair appears.
  { name: 'idle: stays on Yama', take: {}, failsOn: fail('void flare exploded', 86) },
  {
    // A cast left on Yama, then both flares in one cast each and back on Yama before the fuse: the
    // flares are dealt with, so it passes; the cast at Yama is counted in the report.
    name: 'one more cast at Yama, then both flares, before the fuse',
    take: {
      pair: [
        ...own.filter(isMark),
        beforeOffset(6, clickSpawned('voidflare', 0)),
        beforeOffset(11, clickSpawned('voidflare', 1)),
        beforeOffset(16, phase3.attackYama),
      ].sort((a, b) => a.beforeOffset - b.beforeOffset),
    },
    passes: true,
  },
  { name: 'no Mark of Darkness', take: moved(isMark, null), failsOn: fail('a flare took two casts', 68) },
  {
    name: 'Mark of Darkness after the first cast leaves',
    take: moved(isMark, 6),
    failsOn: fail('a flare took two casts', 68),
  },
  { name: 'Mark of Darkness on the tick before the first cast', take: moved(isMark, 5), passes: true },
  {
    name: 'the second flare first',
    take: {
      pair: own.map((input) =>
        clicks(0)(input)
          ? { ...input, input: clickSpawned('voidflare', 1) }
          : clicks(1)(input)
            ? { ...input, input: clickSpawned('voidflare', 0) }
            : input,
      ),
    },
    passes: true,
  },
  {
    name: 'Yama instead of the second flare',
    take: moved(clicks(1), 6, phase3.attackYama as TakeInput),
    failsOn: fail('void flare exploded', 86),
  },
  // A click a tick late costs a tick, counted in the report (`ticks your cast waited`), not failed:
  // the controls pin verdicts only, so `practiced.test.ts` checks the counts.
  {
    name: 'the second flare a tick after the cast was due',
    take: { pair: moved(isYama, 16).pair.map((input) => (clicks(1)(input) ? { ...input, beforeOffset: 11 } : input)) },
    passes: true,
  },
  { name: 'back on Yama a tick late', take: moved(isYama, 16), passes: true },
  // Both flares dealt with is the lesson: never getting back on Yama is only a reminder.
  { name: 'never back on Yama', take: moved(isYama, null), passes: true, reminds: ['back on Yama'] },
]);
