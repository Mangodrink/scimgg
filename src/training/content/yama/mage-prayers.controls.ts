import { PrayerType } from '../../../types/simulation';
import { controls } from '../../controls';
import type { OffsetInput, TakeInput } from '../../model';
import { beforeOffset, protect, walkTo } from '../../tech';
import magePrayers from './mage-prayers.tech';

const [opening, loop] = magePrayers.sections;
/** The prayer controls are written for the world Yama opens with shadow: the example's own. */
const SHADOW = 'Yama opens with shadow';
const attackYama: TakeInput = { kind: 'action', action: { type: 'attackTarget', targetId: 'yama' } };
const switches = (inputs: readonly OffsetInput[]) =>
  inputs.filter((input) => input.input.kind === 'action' && input.input.action.type === 'protectionPrayer');
/** The example's switches moved `by` ticks: +2 lands on the hit's own tick, +3 after it. */
const shifted = (inputs: readonly OffsetInput[], by: number) =>
  inputs.map((input) => (switches([input]).length === 0 ? input : { ...input, beforeOffset: input.beforeOffset + by }));

/**
 * Counting beats instead of watching: a switch on every beat after the first attack, the opening's
 * Shadow Crash beat (tick 26, no attack) included, so every switch from there on is the wrong way.
 */
const counted: OffsetInput[] = [beforeOffset(1, attackYama)];
for (let tick = 12, style: 'range' | 'magic' = 'range'; tick < 88; tick += 7) {
  counted.push(beforeOffset(tick + 1 - 4, protect(style)));
  style = style === 'range' ? 'magic' : 'range';
}

/** The next attack's prayer turned on as each attack lands: the alternation by what lands on you. */
function afterEachHit(): { opening: OffsetInput[]; loop: OffsetInput[] } {
  const o = switches(opening.example);
  const l = switches(loop.example);
  const after = (previous: OffsetInput, next: OffsetInput) => ({ ...next, beforeOffset: previous.beforeOffset + 3 });
  return {
    opening: [
      beforeOffset(1, attackYama),
      o[0],
      ...o.slice(1).map((next, k) => after(o[k], next)),
      after(o[o.length - 1], l[0]),
    ],
    loop: [...l.slice(1).map((next, k) => after(l[k], next)), after(l[l.length - 1], l[0])],
  };
}

/**
 * Next to Yama on Protect from Melee, attacking: he swings every beat instead of casting, so there is
 * no fire or shadow attack to pray against. Every hit is prayed against and the attacks never stop.
 */
const inHisReach: OffsetInput[] = [
  beforeOffset(1, walkTo([31, 33])),
  beforeOffset(1, { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMelee } }),
  // Once there: a click on Yama while still walking would replace the walk.
  beforeOffset(5, attackYama),
];

const protectMelee: TakeInput = {
  kind: 'action',
  action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMelee },
};

/**
 * One protected swing starting on offset `swing` (Yama decides it on the beat the tick before):
 * into his reach on Protect from Melee three ticks ahead, attacking from there, back out after it.
 * His previous cast has landed by then, and his next cast finds the learner home.
 */
function swingAt(swing: number): OffsetInput[] {
  return [
    beforeOffset(swing - 3, walkTo([31, 33])),
    beforeOffset(swing - 3, protectMelee),
    beforeOffset(swing - 1, attackYama),
    beforeOffset(swing + 1, walkTo([30, 36])),
    beforeOffset(swing + 4, attackYama),
  ];
}

const byOffset = (inputs: readonly OffsetInput[]) =>
  inputs
    .map((input, index) => ({ input, index }))
    .sort((a, b) => a.input.beforeOffset - b.input.beforeOffset || a.index - b.index)
    .map(({ input }) => input);

/** The example with a protected swing on a beat Yama would not have cast on (the alternation holds). */
function withSwing(inputs: readonly OffsetInput[], swing: number): OffsetInput[] {
  return byOffset([...inputs, ...swingAt(swing)]);
}

/**
 * A loop with protected swings on 96 and 110 (offsets 8 and 22), two beats he would have cast on: their
 * switches (offsets 9 and 23) go. His style swaps only on a cast he makes, so the cast on 102 is the
 * other style than the example's (its switch, offset 16, flipped), and the second swing brings the
 * alternation back for the rest of the loop: the same take is right in every loop.
 */
function withSwings(inputs: readonly OffsetInput[]): OffsetInput[] {
  const flipped = (input: OffsetInput): OffsetInput => {
    if (input.input.kind !== 'action' || input.input.action.type !== 'protectionPrayer') return input;
    const prayer = input.input.action.prayer === PrayerType.ProtectMagic ? 'range' : 'magic';
    return { ...input, input: protect(prayer) };
  };
  const kept = inputs.flatMap((input) =>
    switches([input]).length === 0
      ? [input]
      : input.beforeOffset === 9 || input.beforeOffset === 23
        ? []
        : [input.beforeOffset === 16 ? flipped(input) : input],
  );
  return byOffset([...kept, ...swingAt(8), ...swingAt(22)]);
}

export default controls(magePrayers, [
  {
    name: 'stands in his reach on Protect from Melee',
    take: { opening: inHisReach },
    failsOn: {
      sectionId: 'opening',
      evidence: 'right prayer for magic and ranged',
      kind: 'outcome',
      cycle: 1,
      tick: 88,
    },
  },
  {
    name: 'a protected swing on 26, every cast prayed against',
    variation: SHADOW,
    take: { opening: withSwing(opening.example, 26 - 4), loop: loop.example },
    passes: true,
  },
  {
    name: 'protected swings on 96 and 110 every loop, every cast prayed against',
    variation: SHADOW,
    take: { opening: opening.example, loop: withSwings(loop.example) },
    passes: true,
  },
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'opening', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 15 },
  },
  {
    name: 'attacks but never prays',
    variation: SHADOW,
    take: { opening: [beforeOffset(1, attackYama)] },
    failsOn: { sectionId: 'opening', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 15 },
  },
  {
    name: 'counts beats through the Shadow Crash beat',
    variation: SHADOW,
    take: { opening: counted, loop: loop.example },
    failsOn: { sectionId: 'opening', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 36 },
  },
  {
    name: 'switches a tick after each attack lands',
    variation: SHADOW,
    take: { opening: shifted(opening.example, 3), loop: shifted(loop.example, 3) },
    failsOn: { sectionId: 'opening', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 15 },
  },
  {
    name: 'switches on the tick each attack lands',
    variation: SHADOW,
    take: { opening: shifted(opening.example, 2), loop: shifted(loop.example, 2) },
    passes: true,
  },
  {
    name: "turns on the next attack's prayer as each attack lands",
    variation: SHADOW,
    take: afterEachHit(),
    passes: true,
  },
  {
    name: 'prays and attacks from another tile',
    variation: SHADOW,
    take: {
      opening: [beforeOffset(1, walkTo([33, 38])), beforeOffset(3, attackYama), ...switches(opening.example)],
      loop: loop.example,
    },
    passes: true,
  },
  {
    name: 'the opening right, then the loop without its Shadow Crash beat attack',
    variation: SHADOW,
    take: { opening: opening.example, loop: loop.example.filter((input) => input.beforeOffset !== 9) },
    failsOn: { sectionId: 'loop', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 99 },
  },
  {
    name: "the shadow world's prayers when Yama opens with fire",
    variation: 'Yama opens with fire',
    take: { opening: opening.example, loop: loop.example },
    failsOn: { sectionId: 'opening', evidence: 'unprotected attack', kind: 'hazard', cycle: 1, tick: 15 },
  },
]);
