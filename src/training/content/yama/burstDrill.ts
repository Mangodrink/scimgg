import type { OffsetInput, Take, TakeInput, Tech, Variation } from '../../model';
import { tech } from '../../tech';
import { phase3 } from './binding';
import { HOME, MAGE_TILES } from './learnerPath';

/**
 * One Shadow Crash burst and nothing else: the Max Mage set on the middle mage tile, attacking Yama
 * with Mark of Darkness up. Yama's own attacks, the shadow waves and the void flares are off; the
 * burst runs on the fight's clock exactly as in the full phase, on the same ticks and tiles
 * (`__tests__/oneMechanic.test.ts`). It is the opening cycle's beat-7 burst, whose first line is
 * aimed on tick 56. Every attempt is one burst, and its first line runs either way, as in the fight
 * (`getFireballBurstStartsVertical`): the variations are the two ways, pinned with the encounter's
 * own practice option (`fireballStart`), so a retry can deal either. Praying through a burst is the
 * layered path's ("Add Shadow Crash").
 */

const AIMED = 56;
/** The seek stops a beat before the burst: the learner has six ticks in the fight before it is aimed. */
const THROUGH_TICK = AIMED - 6;
const FIREBALL_SEED = 277;
const OPENER = 'range';

export const VERTICAL = 'First fireballs north–south';
const WORLDS = [
  { start: 'vertical', name: VERTICAL },
  { start: 'horizontal', name: 'First fireballs east–west' },
] as const;
type World = (typeof WORLDS)[number];

function plan(world: World) {
  const layers = { fireballs: true, fireballStart: world.start } as const;
  const route = phase3.route({
    section: 'burst',
    startTick: AIMED,
    ticks: phase3.burstTicks,
    layers,
    fireballSeed: FIREBALL_SEED,
    home: HOME,
  });
  const example: OffsetInput[] = route.inputs;
  const situation = phase3.situation({
    loadout: 'max-mage',
    layers,
    yamaAttacks: false,
    start: HOME,
    opener: OPENER,
    fireballSeed: FIREBALL_SEED,
    throughTick: THROUGH_TICK,
    prefix: phase3.inFight({ throughTick: THROUGH_TICK, opener: OPENER, markOfDarkness: true, yamaAttacks: false }),
  });
  return { route, example, situation };
}

export function burstTech(definition: {
  readonly id: string;
  readonly title: string;
  /** The lesson's own: it changes when what earns this lesson's result does, not its sibling's. */
  readonly goalVersion: number;
  readonly about: string;
  readonly buildsOn?: string;
  /** Judge a perfect dodge of each line, not only taking no damage. */
  readonly perfect: boolean;
  readonly summary: string;
  readonly evidence: readonly string[];
}): Tech {
  const plans = WORLDS.map(plan);
  const variations: Variation[] = WORLDS.map((world, index) =>
    index === 0
      ? { name: world.name }
      : { name: world.name, situation: plans[index].situation, example: { burst: plans[index].example } },
  );
  return tech({
    id: definition.id,
    title: definition.title,
    goalVersion: definition.goalVersion,
    purpose: 'drill',
    topic: 'Shadow Crash',
    about: definition.about,
    ...(definition.buildsOn === undefined ? {} : { buildsOn: definition.buildsOn }),
    evidence: [
      'docs/encounters/yama-facts-spec.md#5-phase-3-damage-numbers',
      'src/encounters/yamaP3/fireball.ts',
      'src/encounters/yamaP3/fireballHazards.ts',
      'src/encounters/yamaP3/constants.ts',
      'src/core/timers.ts',
      'src/data/playerPresets.ts',
      ...definition.evidence,
    ],
    situation: plans[0].situation,
    places: MAGE_TILES,
    tips: [phase3.tips.crash(HOME)],
    guidance: phase3.guidance(
      plans.map((plan) => plan.route.steps),
      { perfect: definition.perfect },
    ),
    comparability: phase3.aimedCrashes(
      plans.map((plan) => (tick: number) => plan.route.aims[tick - AIMED]),
      HOME,
    ),
    sections: [
      {
        id: 'burst',
        start: phase3.burstAimed(),
        example: plans[0].example,
        summary: definition.summary,
        goal: phase3.burstGoal(definition.perfect),
      },
    ],
    variations,
  });
}

/**
 * For a burst Tech's controls, written for its own world (the first line north–south): its example
 * take, the other world, and the take with the first step changed (its target, or later by `delay`
 * ticks with the click on Yama after it moved along).
 */
export function burstControls(drill: Tech) {
  const own: Take = { burst: drill.sections[0].example };
  const firstStep = (change: { readonly input?: TakeInput; readonly delay?: number }): Take => {
    const index = own.burst.findIndex((input) => input.input.kind === 'walk');
    const step = own.burst[index];
    const click = own.burst[index + 1];
    const delay = change.delay ?? 0;
    const moved: OffsetInput[] = [
      {
        ...step,
        beforeOffset: step.beforeOffset + delay,
        ...(change.input === undefined ? {} : { input: change.input }),
      },
      { ...click, beforeOffset: click.beforeOffset + delay },
    ];
    const rest = own.burst.filter((input) => input !== step && input !== click);
    return {
      burst: [...rest, ...moved]
        .map((input, order) => ({ input, order }))
        .sort((a, b) => a.input.beforeOffset - b.input.beforeOffset || a.order - b.order)
        .map(({ input }) => input),
    };
  };
  return { own, firstStep, otherWorld: WORLDS[1] };
}
