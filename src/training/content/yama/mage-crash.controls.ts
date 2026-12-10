import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take } from '../../model';
import { crashStepControls } from './crashStepControls';
import { HOME } from './learnerPath';
import mageCrash from './mage-crash.tech';
import magePrayers from './mage-prayers.tech';

/** The crash controls are written for the world Yama opens with shadow, the example's own. */
const SHADOW = 'Yama opens with shadow';
const own: Take = exampleTake(mageCrash);
const prayersOnly: Take = exampleTake(magePrayers);

const isWalk = (input: OffsetInput) => input.input.kind === 'walk';
const isAttack = (input: OffsetInput) => input.input.kind === 'action' && input.input.action.type === 'attackTarget';

/** Every section's take with `change` applied to each input. */
function each(change: (input: OffsetInput, section: string) => OffsetInput | null): Take {
  return Object.fromEntries(
    Object.entries(own).map(([section, inputs]) => [
      section,
      inputs.flatMap((input) => {
        const changed = change(input, section);
        return changed === null ? [] : [changed];
      }),
    ]),
  );
}

/**
 * The opening's first step moved to `offset`, and the click on Yama after it to the tick after: the
 * first set is aimed on offset 3 and lands on offset 6.
 */
function firstStepAt(offset: number, to?: readonly [number, number]): Take {
  const index = own.opening.findIndex(isWalk);
  const step = own.opening[index];
  const click = own.opening[index + 1];
  const moved = [
    { ...step, beforeOffset: offset, ...(to === undefined ? {} : { input: { kind: 'walk' as const, to } }) },
    { ...click, beforeOffset: offset + 1 },
  ];
  const rest = own.opening.filter((input) => input !== step && input !== click);
  const at = rest.findIndex((input) => input.beforeOffset > offset);
  return { ...own, opening: [...rest.slice(0, at), ...moved, ...rest.slice(at)] };
}

export default controls(mageCrash, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 10 },
  },
  {
    name: 'prays and attacks but never steps',
    variation: SHADOW,
    take: prayersOnly,
    failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 10 },
  },
  { name: 'first step a tick later, still before it lands', variation: SHADOW, take: firstStepAt(5), passes: true },
  {
    name: 'first step on the tick it lands',
    variation: SHADOW,
    take: firstStepAt(6),
    failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 10 },
  },
  {
    // The first line runs east-west; east is along it, into the explosion.
    name: 'first step along the line instead of across it',
    variation: SHADOW,
    take: firstStepAt(4, [31, 36]),
    failsOn: { sectionId: 'opening', evidence: 'Shadow Crash hit', kind: 'hazard', cycle: 1, tick: 11 },
  },
  {
    name: 'every step to the other side of the line',
    variation: SHADOW,
    take: each((input) =>
      input.input.kind === 'walk'
        ? { ...input, input: { kind: 'walk', to: [2 * HOME[0] - input.input.to[0], 2 * HOME[1] - input.input.to[1]] } }
        : input,
    ),
    passes: true,
  },
  {
    name: 'steps but never clicks Yama again',
    variation: SHADOW,
    take: each((input) => (isAttack(input) && input.beforeOffset > 1 ? null : input)),
    // Only a reminder: the crashes are dodged and the casts prayed against.
    passes: true,
    reminds: ['stopped attacking'],
  },
  ...crashStepControls(mageCrash, { sectionId: 'opening' }, 'ordinary'),
  ...crashStepControls(mageCrash, { sectionId: 'loop', cycle: 1 }, 'ordinary'),
]);
