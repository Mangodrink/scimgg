import { getPresetById } from '../../../data/tilePackPresets';
import type { OffsetInput, Take, Tech, Tile, Variation } from '../../model';
import { beforeOffset, decision, tech } from '../../tech';
import { type CrashAim, type PhaseLayers, phase3, type RouteStep } from './binding';

/**
 * "Learn the phase": four Techs, each the real phase 3 from its first beat with the Learner (Mage)
 * set, each adding one of Yama's mechanics to the one before, so the last is the whole fight. They
 * share the example's way of playing, built here layer by layer: stand on the middle tile of the
 * wiki's mage tiles, attack Yama throughout, switch prayers on each attack he starts, and step off
 * each Shadow Crash line. An opening section plays the first, irregular cycle; a loop section then
 * repeats Yama's 70-tick song.
 */

/**
 * The wiki's Yama Mage Contract tiles (`yama_p3_mage_contract`): the five solid tiles a mage stands
 * on in phase 3, which share the pack's first color; the rest of the pack is reference marks.
 */
const MAGE_PACK = getPresetById('yama_p3_mage_contract');
export const MAGE_TILES: readonly Tile[] = (MAGE_PACK?.markers ?? [])
  .filter((marker, _, markers) => marker.color === markers[0].color)
  .map((marker): Tile => [marker.x, marker.y]);

/** The middle of the mage tiles, where the example stands. */
export const HOME: Tile = [30, 36];
/** The tiles a wave's arms reach as the moment to click comes, for a learner on the middle tile (`phase3.waveCueTiles`). */
export const WAVE_CUE_TILES: readonly Tile[] = phase3.waveCueTiles(HOME);

/**
 * The fights the learner meets, the same in every Tech of the path. Yama's first attack is either
 * style (facts spec §1), so the learner must look. Each burst's lines are a seeded coin flip, and the
 * example's loop is played in every loop, so the fireball seeds were searched for ones that deal the
 * same lines for `SAME_LINES_LOOPS` loops (`phase3.route` checks it): the whole phase's example kills
 * Yama in its third, and the ghost of open-ended practice matches the fight that long.
 */
const WORLDS = [
  { opener: 'range', fireballSeed: 10500, name: 'Yama opens with shadow' },
  { opener: 'magic', fireballSeed: 15584, name: 'Yama opens with fire' },
] as const;
type World = (typeof WORLDS)[number];

/** Loops the example plays: the loop must repeat for practice to stay open-ended. */
const LOOPS = 2;
/** Loops each world's seed deals the same lines in. */
const SAME_LINES_LOOPS = 5;
/** The whole phase's bound on loops to the kill. */
const KILL_LOOPS = 10;

interface WorldPlan {
  readonly take: Take;
  readonly route: readonly RouteStep[];
  readonly aims: { readonly opening: Record<number, CrashAim>; readonly loop: Record<number, CrashAim> };
}

function byOffset(inputs: readonly OffsetInput[]): OffsetInput[] {
  return inputs
    .map((input, index) => ({ input, index }))
    .sort((a, b) => a.input.beforeOffset - b.input.beforeOffset || a.index - b.index)
    .map(({ input }) => input);
}

/**
 * The route's inputs with each void flare pair taken (`phase3.flareClicks`): the route's own clicks on
 * Yama while the pair is being taken give way to the flare clicks. A step in that span would cancel a
 * cast at a flare, so it is refused rather than planned around.
 */
function withFlares(
  section: string,
  span: { readonly startTick: number; readonly ticks: number },
  inputs: readonly OffsetInput[],
): OffsetInput[] {
  let kept = [...inputs];
  for (const spawned of phase3.flarePairs(span)) {
    const from = spawned + phase3.flareClickSpan.first;
    const to = spawned + phase3.flareClickSpan.back;
    const step = kept.find(
      (input) => input.input.kind === 'walk' && input.beforeOffset >= from && input.beforeOffset <= to,
    );
    if (step !== undefined) {
      throw new Error(
        `learnerPath, section '${section}': a step on offset ${step.beforeOffset} falls while the flares appearing on ${spawned} are taken`,
      );
    }
    kept = kept.filter((input) => input.input.kind === 'walk' || input.beforeOffset < from || input.beforeOffset > to);
    kept.push(...phase3.flareClicks(spawned, { askBack: true }));
  }
  return kept;
}

function plan(world: World, layers: PhaseLayers): WorldPlan {
  const spans = {
    opening: { startTick: phase3.phaseStartTick, ticks: phase3.openingTicks, cycles: 1 },
    loop: { startTick: phase3.firstLoopTick, ticks: phase3.loopTicks, cycles: SAME_LINES_LOOPS },
  } as const;
  const take: Record<string, OffsetInput[]> = {};
  const route: RouteStep[] = [];
  const aims: WorldPlan['aims'] = { opening: {}, loop: {} };
  for (const section of ['opening', 'loop'] as const) {
    const span = spans[section];
    const inputs: OffsetInput[] = [
      ...(section === 'opening'
        ? [
            // Mark of Darkness lasts 1,485 ticks with the Purging staff: cast once, it outlasts the phase.
            ...(layers.voidFlares === true
              ? [decision('Start: Mark of Darkness.', beforeOffset(1, phase3.markOfDarkness))]
              : []),
            // Asked for: re-attacking after a step is a reminder, but the first attack is the learner's to start.
            decision(phase3.firstAttackPrompt, beforeOffset(1, phase3.attackYama)),
          ]
        : []),
      ...phase3.prayerSwitches({ startTick: span.startTick, ticks: span.ticks, opener: world.opener }),
    ];
    const planned = phase3.route({ section, ...span, layers, fireballSeed: world.fireballSeed, home: HOME });
    inputs.push(...(layers.voidFlares === true ? withFlares(section, span, planned.inputs) : planned.inputs));
    route.push(...planned.steps);
    Object.assign(aims[section], planned.aims);
    take[section] = byOffset(inputs);
  }
  return { take, route, aims };
}

export function learnerTech(definition: {
  readonly id: string;
  readonly title: string;
  /** The lesson's own: it changes when what earns this lesson's result does, not the whole path's. */
  readonly goalVersion: number;
  readonly about: string;
  readonly buildsOn?: string;
  readonly layers: PhaseLayers;
  readonly evidence: readonly string[];
  readonly summaries: { readonly opening: string; readonly loop: string };
  /**
   * The whole phase: Yama on the phase's own HP and the loop repeating until he dies, which the
   * example's kill relies on the game's item stats for. Otherwise practice is open-ended, with Yama
   * on his whole pool so it does not end on the kill. A Tech with void flares relies on the item
   * stats either way: a flare dies to one cast only on the gear's real numbers.
   */
  readonly untilKill?: true;
  /** The lesson that names one-cast flare kills: a flare a cast leaves alive is a miss there, a reminder elsewhere. */
  readonly oneCastPerFlare?: true;
}): Tech {
  const { layers } = definition;
  // Perfect dodges count only with Mark of Darkness up, which the learner casts once flares are in.
  const measures = [
    phase3.measures.castsAtYama,
    ...(layers.voidFlares === true ? [phase3.measures.perfectDodges] : []),
  ];
  const flareRule = { oneCastPerFlare: definition.oneCastPerFlare === true };
  const plans = WORLDS.map((world) => plan(world, layers));
  const situation = (world: World) =>
    phase3.situation({
      loadout: 'learner-mage',
      layers,
      start: HOME,
      opener: world.opener,
      fireballSeed: world.fireballSeed,
      // A flare in one cast, and the kill, rest on the gear's numbers: certified on the game's item stats.
      ...(layers.voidFlares === true || definition.untilKill === true ? { reliesOnItemStats: true as const } : {}),
      // Open-ended practice: Yama on his whole pool, so the loops run on instead of ending on the kill.
      ...(definition.untilKill === true ? {} : { bossHp: phase3.fullPoolHp }),
    });
  const variations: Variation[] = WORLDS.map((world, index) =>
    index === 0 ? { name: world.name } : { name: world.name, situation: situation(world), example: plans[index].take },
  );
  return tech({
    id: definition.id,
    title: definition.title,
    goalVersion: definition.goalVersion,
    // The path adds one mechanic at a time, open-ended; to the kill, it is the fight itself.
    purpose: definition.untilKill === true ? 'fight' : 'learn',
    about: definition.about,
    ...(definition.buildsOn === undefined ? {} : { buildsOn: definition.buildsOn }),
    evidence: [
      'docs/encounters/yama-facts-spec.md#1-shared-sigil-baseline',
      'src/npcs/yama/timing.ts',
      'src/npcs/yama/yama.ts',
      'src/data/playerPresets.ts',
      'src/data/tilePackPresets.ts',
      ...definition.evidence,
    ],
    situation: situation(WORLDS[0]),
    ...(layers.voidFlares === true ? { spawns: { voidflare: phase3.voidFlares() } } : {}),
    // One tip per mechanic the lesson has on.
    tips: [
      phase3.tips.prayers,
      ...(layers.fireballs === true ? [phase3.tips.crash(HOME)] : []),
      ...(layers.waves === true ? [phase3.tips.waves] : []),
      ...(layers.voidFlares === true ? [phase3.tips.flares] : []),
    ],
    // With waves live, the two tiles their arms reach as the moment to click comes are marked too.
    // With waves, only the middle tile is one to stand on (one step passes a wave there): it and the cues.
    places: layers.waves === true ? [HOME, ...WAVE_CUE_TILES] : MAGE_TILES,
    ...(layers.waves === true ? { cuePlaces: WAVE_CUE_TILES } : {}),
    guidance: phase3.guidance(plans.map((plan) => plan.route)),
    comparability: phase3.comparable(
      phase3.castOrder(WORLDS.map((world) => world.opener)),
      ...(layers.fireballs === true
        ? [
            phase3.aimedCrashes(
              plans.map((plan) => phase3.aimsByTick(plan.aims)),
              HOME,
            ),
          ]
        : []),
    ),
    sections: [
      {
        id: 'opening',
        name: 'Opening',
        start: phase3.phaseStart(),
        example: plans[0].take.opening,
        summary: definition.summaries.opening,
        goal: phase3.goal(layers, phase3.openingTicks, measures, flareRule),
      },
      {
        id: 'loop',
        name: 'Cycle',
        ...(definition.untilKill === true
          ? {
              until: {
                signal: phase3.yamaDefeated(),
                within: KILL_LOOPS * phase3.loopTicks,
                onTimeout: {
                  passed: false,
                  reason: `Yama was still alive after ${KILL_LOOPS} cycles. Attack him whenever there is no flare to kill, and kill the flares before they explode: each one that explodes heals him.`,
                },
                ending: 'Yama is dead. Phase 3 is done.',
              },
            }
          : { count: LOOPS, endsWhen: phase3.practiceEnds() }),
        start: phase3.loopStart(),
        example: plans[0].take.loop,
        summary: definition.summaries.loop,
        goal: phase3.goal(layers, phase3.loopTicks, measures, flareRule),
      },
    ],
    variations,
  });
}
