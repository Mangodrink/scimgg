import type { Control, GuidedAnswerCheck } from '../../controls';
import { exampleTake } from '../../driver';
import type { Tech, Tile } from '../../model';
import { variationName, variationsOf, walkTo } from '../../tech';
import { phase3 } from './binding';

/**
 * Controls for Guided's answer to a Shadow Crash step (`phase3.guidance`'s `groundClickAim`): on the
 * tell of a section's first crash step, in every world, the example's own step and the mirrored side
 * are taken, a step along the line and staying put are refused, and two tiles across is taken for
 * ordinary avoidance but refused for a perfect dodge, each played up to the tell by the world's own
 * example. For the controls files only.
 */

export const plus = (a: Tile, b: Tile): Tile => [a[0] + b[0], a[1] + b[1]];
export const minus = (a: Tile, b: Tile): Tile => [a[0] - b[0], a[1] - b[1]];

export interface CrashStep {
  readonly offset: number;
  readonly from: Tile;
  readonly to: Tile;
}

/**
 * The crash steps of `world`'s section `sectionId`, as authored: the steps of its route that answer a
 * Shadow Crash set (`phase3.routeOf`), each with its offset and the tiles it goes between. Picked by
 * the mechanic, never by the words of its prompt.
 */
export function crashSteps(world: Tech, sectionId: string): CrashStep[] {
  return phase3
    .routeOf(world)
    .filter((step) => step.section === sectionId && step.aim !== undefined)
    .map(({ offset, from, to }) => ({ offset, from, to }));
}

const ON_THE_LINE = /^(You would still be on the line|The explosion spreads along the line and would catch you there)/;

export function crashStepControls(
  lesson: Tech,
  at: { readonly sectionId: string; readonly cycle?: number },
  rule: 'ordinary' | 'perfect',
): Control[] {
  return variationsOf(lesson).flatMap((world) => {
    const name = variationName(world);
    const [first] = crashSteps(world, at.sectionId);
    if (first === undefined) throw new Error(`${lesson.id}: no crash step in '${at.sectionId}' to check`);
    const across = minus(first.to, first.from);
    // Along the line: the step across it turned a quarter.
    const along = plus(first.from, [-across[1], across[0]]);
    const where: Omit<GuidedAnswerCheck, 'click' | 'expect'> =
      at.cycle === undefined
        ? { sectionId: at.sectionId, offset: first.offset }
        : { sectionId: at.sectionId, offset: first.offset, cycle: at.cycle };
    const label = `${at.sectionId}${at.cycle === undefined ? '' : ` ${at.cycle}`}, first crash step`;
    const check = (what: string, to: Tile, expect: 'accepted' | { readonly refused: RegExp }): Control => {
      const control = {
        name: `${label}: Guided ${expect === 'accepted' ? 'takes' : 'refuses'} ${what}${name === null ? '' : ` (${name})`}`,
        take: exampleTake(world),
        guidedAnswer: { ...where, click: walkTo(to), expect },
      };
      return name === null ? control : { ...control, variation: name };
    };
    return [
      check("the example's step", first.to, 'accepted'),
      check('the mirrored side', minus(first.from, across), 'accepted'),
      check('a step along the line', along, { refused: ON_THE_LINE }),
      check('staying put', first.from, { refused: /^You would still be on the line/ }),
      rule === 'perfect'
        ? check('two tiles across', plus(first.to, across), {
            refused: /^Not a perfect dodge\. Only the tile exactly one step to the side/,
          })
        : check('two tiles across', plus(first.to, across), 'accepted'),
    ];
  });
}
