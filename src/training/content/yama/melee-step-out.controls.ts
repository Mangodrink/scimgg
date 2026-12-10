import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, Take } from '../../model';
import { beforeOffset, walkTo } from '../../tech';
import stepOut from './melee-step-out.tech';

/** The controls are written for the world Yama opens with shadow, the example's own. */
const SHADOW = 'Yama opens with shadow';
const own: Take = exampleTake(stepOut);
const isStep = (input: OffsetInput) => input.input.kind === 'walk';
const isClick = (input: OffsetInput) => input.input.kind === 'action' && input.input.action.type === 'attackTarget';

/** Every section's take with `change` applied to each input (null drops it). */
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

/** The first beat inside the opening is on tick 11: its step lands on offset 10, from the opening's start on tick 1. */
const firstSwing = { sectionId: 'opening', evidence: 'axe swing', kind: 'hazard', cycle: 1, tick: 12 } as const;

const isPrayer = (input: OffsetInput) =>
  input.input.kind === 'action' && input.input.action.type === 'protectionPrayer';
const prayers = (inputs: readonly OffsetInput[]) => inputs.filter(isPrayer);
/** The switch for the attack that starts on tick 26, from the opening's start on tick 1. */
const CRASH_TURN_SWITCH = 26;

/** Out of his reach the whole attempt, casting with the preset's Purging staff: no step, no melee. */
const casting: Take = {
  opening: [
    beforeOffset(1, {
      kind: 'action',
      action: { type: 'equipFromInventory', inventoryIndex: 0, itemId: 29594, slot: 'weapon' },
    }),
    beforeOffset(1, { kind: 'action', action: { type: 'selectedSpellChange', spellName: 'Dark Demonbane' } }),
    beforeOffset(2, { kind: 'action', action: { type: 'attackTarget', targetId: 'yama' } }),
    ...prayers(own.opening),
  ].sort((a, b) => a.beforeOffset - b.beforeOffset),
  loop: prayers(own.loop),
};

export default controls(stepOut, [
  {
    name: 'stays back and casts with the staff',
    variation: SHADOW,
    take: casting,
    failsOn: { sectionId: 'opening', evidence: 'melee hit on Yama', kind: 'outcome', cycle: 1, tick: 85 },
  },
  {
    // His first attack starts on tick 5, at a learner still out of melee range, and lands on tick 8.
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'opening', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 8 },
  },
  {
    // In this drill he attacks on every turn, the ones that are Shadow Crash in the real fight included
    // (the beat on tick 25): the attack that starts on tick 26 lands on tick 29, on the prayer before it.
    name: 'does not switch prayer on a turn that is Shadow Crash in the real fight',
    variation: SHADOW,
    take: each((input) => (isPrayer(input) && input.beforeOffset === CRASH_TURN_SWITCH ? null : input)),
    failsOn: { sectionId: 'opening', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 29 },
  },
  {
    name: 'never steps out',
    variation: SHADOW,
    take: each((input) => (isStep(input) ? null : input)),
    failsOn: firstSwing,
  },
  {
    name: 'steps out a tick late',
    variation: SHADOW,
    take: each((input) =>
      isStep(input) || isClick(input) ? { ...input, beforeOffset: input.beforeOffset + 1 } : input,
    ),
    failsOn: firstSwing,
  },
  {
    name: 'steps out a tick early',
    variation: SHADOW,
    take: each((input) => (isStep(input) ? { ...input, beforeOffset: input.beforeOffset - 1 } : input)),
    passes: true,
  },
  {
    name: 'steps out diagonally',
    variation: SHADOW,
    take: each((input) => (isStep(input) ? { ...input, input: walkTo([32, 34]) } : input)),
    passes: true,
  },
  {
    name: 'steps out and stays out',
    variation: SHADOW,
    take: { ...own, opening: own.opening.filter((input) => !isClick(input) || input.beforeOffset < 10) },
    // It hit him in melee before staying out, and takes no swing: leaving attacks unused is only a reminder.
    passes: true,
    reminds: ['stopped attacking'],
  },
]);
