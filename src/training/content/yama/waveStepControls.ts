import type { Control } from '../../controls';
import { exampleTake } from '../../driver';
import type { OffsetInput, TakeInput, Tech, Tile } from '../../model';
import { variationName, variationsOf, walkTo } from '../../tech';
import { phase3, type RouteStep } from './binding';

/** The take's own input for an authored step: its walk before the step's offset. */
const inputOf = (inputs: readonly OffsetInput[], step: RouteStep) =>
  inputs.find((input) => input.beforeOffset === step.offset && input.input.kind === 'walk');

const HIT = /^The wave would hit you there\./;

/**
 * The first wave step of `sectionId`, in every world of `lesson`: Guided takes the example's step onto
 * the wave and a run two tiles through it, Ctrl-clicked or not, and refuses a step away from it; in a
 * drill the run two tiles through passes and the step away fails on the wave. The step is taken from
 * home, so the tile two through is one past the example's and the tile away is on the other side of home.
 */
export function waveStepControls(lesson: Tech, sectionId: string): Control[] {
  return variationsOf(lesson).flatMap((world) => {
    const name = variationName(world);
    const take = exampleTake(world);
    const inputs = take[sectionId] ?? [];
    // The section's first step into a wave, by the mechanic it is authored for (`phase3.routeOf`).
    const authored = phase3.routeOf(world).find((each) => each.section === sectionId && each.wave === true);
    const step = authored === undefined ? undefined : inputOf(inputs, authored);
    if (step === undefined || step.input.kind !== 'walk')
      throw new Error(`${lesson.id}: no wave step in '${sectionId}'`);
    const into = step.input.to;
    const toward: Tile = [into[0], into[1] - 1];
    const away: Tile = [into[0], into[1] + 2];
    const suffix = name === null ? '' : ` (${name})`;
    const label = `${sectionId}, first wave step`;
    const where = { sectionId, offset: step.beforeOffset };
    const variation = name === null ? {} : { variation: name };
    const check = (
      what: string,
      to: Tile,
      expect: 'accepted' | { readonly refused: RegExp },
      ctrl = false,
    ): Control => {
      const click: TakeInput = ctrl ? { kind: 'walk', to, ctrl: true } : walkTo(to);
      return {
        name: `${label}: Guided ${expect === 'accepted' ? 'takes' : 'refuses'} ${what}${suffix}`,
        take,
        guidedAnswer: { ...where, click, expect },
        ...variation,
      };
    };
    return [
      check("the example's step", into, 'accepted'),
      check('two tiles through the wave', toward, 'accepted'),
      check('two tiles through the wave with Ctrl held', toward, 'accepted', true),
      check('a step away from it', away, { refused: HIT }),
      {
        name: `${label}: two tiles through the wave is clean${suffix}`,
        take: {
          ...take,
          [sectionId]: inputs.map((input) => (input === step ? { ...input, input: walkTo(toward) } : input)),
        },
        passes: true,
        ...variation,
      },
      {
        name: `${label}: a step away from it is a miss${suffix}`,
        take: {
          ...take,
          [sectionId]: inputs.map((input) => (input === step ? { ...input, input: walkTo(away) } : input)),
        },
        failsOn: { sectionId, evidence: 'shadow wave hit', kind: 'hazard', cycle: 1 },
        ...variation,
      },
    ];
  });
}

const TOO_LATE = /^From there the next wave reaches you before you can step into it\./;

/**
 * The first step back of `sectionId` that Guided holds (another wave follows it), in every world of
 * `lesson`, after a run two tiles through the wave before it: Guided takes the example's step home
 * and another tile the next wave can still be answered from (one north of home), and refuses staying
 * out there or stopping one tile short, where the next wave arrives before a click could land.
 */
export function returnStepControls(lesson: Tech, sectionId: string): Control[] {
  return variationsOf(lesson).flatMap((world) => {
    const name = variationName(world);
    const own = exampleTake(world);
    const inputs = own[sectionId] ?? [];
    // The first step back that another wave follows, and the wave step before it, by mechanic.
    const route = phase3.routeOf(world).filter((each) => each.section === sectionId);
    const returns = route.find((each) => each.back !== undefined);
    const before = [...route]
      .reverse()
      .find((each) => each.wave === true && returns !== undefined && each.offset < returns.offset);
    const back = returns === undefined ? undefined : inputOf(inputs, returns);
    const wave = before === undefined ? undefined : inputOf(inputs, before);
    if (back === undefined || back.input.kind !== 'walk' || wave === undefined || wave.input.kind !== 'walk') {
      throw new Error(`${lesson.id}: no step back after a wave in '${sectionId}'`);
    }
    const home = back.input.to;
    const out: Tile = [wave.input.to[0], wave.input.to[1] - 1];
    // Played up to the step back's tell: two tiles through the wave before it.
    const take = {
      ...own,
      [sectionId]: inputs.map((input) => (input === wave ? { ...input, input: walkTo(out) } : input)),
    };
    const suffix = name === null ? '' : ` (${name})`;
    const variation = name === null ? {} : { variation: name };
    const check = (what: string, to: Tile, expect: 'accepted' | { readonly refused: RegExp }): Control => ({
      name: `${sectionId}, first held step back: Guided ${expect === 'accepted' ? 'takes' : 'refuses'} ${what}${suffix}`,
      take,
      guidedAnswer: { sectionId, offset: back.beforeOffset, click: walkTo(to), expect },
      ...variation,
    });
    return [
      check("the example's step home", home, 'accepted'),
      check('a tile one north of home', [home[0], home[1] + 1], 'accepted'),
      check('staying two tiles out', out, { refused: TOO_LATE }),
      check('stopping one tile short of home', wave.input.to, { refused: TOO_LATE }),
    ];
  });
}
