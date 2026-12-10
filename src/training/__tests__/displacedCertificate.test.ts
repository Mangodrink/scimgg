// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setStorageNamespace } from '../../util/storage';
import type { GroundClickAim, Hazard, Outcome, Sample, Tech } from '../model';
import { beforeOffset, decision, onTile, walkTo } from '../tech';
import { playDisplaced } from './displaced';
import lineDodge from './fixtures/lobby/line-dodge.tech';
import { lobbyTech, SPOT } from './sessionFixtures';
import { saveArena } from './testEngine';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  setStorageNamespace('');
  localStorage.clear();
});
afterEach(() => {
  restoreArena();
  localStorage.clear();
});

const [x, y] = SPOT;

/**
 * The certificate certifies itself on lessons that are wrong on purpose: an aim that takes a click
 * the fight then punishes must be reported, whenever in the cycle the fight says so and whatever the
 * kind of check; and an aim must name checks its section really judges.
 */
describe('the displaced-learner certificate reads the fight as the judge does', () => {
  /** One beat on tick 3, with `goal`'s checks; its aim takes any step off the column and names `checks`. */
  function lesson(id: string, goal: Partial<Tech['sections'][number]['goal']>, checks: readonly string[]) {
    return lobbyTech({
      id,
      guidance: {
        groundClickAim: ({ sample }): GroundClickAim => {
          const read = sample.tick + 3;
          return {
            instruction: 'Step off the column.',
            readsThrough: read,
            checks,
            answeredBy: (move) =>
              move.at(read)[0] === x ? { accepted: false, reason: 'Still on it.' } : { accepted: true },
          };
        },
      },
      sections: [
        {
          id: 'step',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [decision('Step east.', beforeOffset(1, walkTo([x + 1, y])))],
          goal: { expect: [], avoid: [], checkpoints: [], within: 4, timeout: 'Nothing came of it.', ...goal },
        },
      ],
    });
  }
  /** The one tile the fight spares: the example's own landing. The aim takes any step off the column. */
  const SAFE = [x + 1, y] as const;
  const onSafe = (sample: Sample) =>
    sample.state.playerPosition[0] === SAFE[0] && sample.state.playerPosition[1] === SAFE[1];
  /** Fires on the cycle's last sample on a learner who is anywhere else: the fight punishes a click the aim took. */
  const lateHit: Hazard = {
    name: 'late hit',
    observe: (sample, { offset }) => (offset === 4 && !onSafe(sample) ? 'Hit, late.' : null),
  };
  /** A learner who has walked a tile north before the tell: the marker is then one step off the column from there. */
  const violationsOf = async (subject: Tech) =>
    (await playDisplaced(subject, 0, null, { label: 'one tile north', to: [x, y + 1], from: 2, before: 3 }, null, null))
      .violations;
  const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const clicked = (name: string) =>
    expect.stringMatching(
      new RegExp(
        `'${escapeRegExp(name)}' went against the learner after they clicked \\[3[02],26\\] on the hold of tick 3`,
      ),
    );

  it('reports a marked click that is hit on the sample that closes its cycle', async () => {
    expect(await violationsOf(lesson('hit-on-the-closing-sample', { avoid: [lateHit] }, ['late hit']))).toEqual([
      clicked('late hit'),
    ]);
  });

  it('reports an outcome the click never earned, when its window runs out', async () => {
    const cleared: Outcome = {
      name: 'cleared it',
      observe: (sample, { offset }) => (offset >= 3 && onSafe(sample) ? { passed: true } : null),
    };
    expect(await violationsOf(lesson('never-earned', { expect: [cleared] }, ['cleared it']))).toEqual([
      clicked('cleared it'),
    ]);
  });

  it('reports a checkpoint the marked click misses', async () => {
    const there = onTile(SAFE, [2, 3], 'You are not on the tile.');
    expect(await violationsOf(lesson('checkpoint-missed', { checkpoints: [there] }, [there.name]))).toEqual([
      clicked(there.name),
    ]);
  });

  it('refuses an aim whose check names are none of its section’s required checks', async () => {
    const misspelled = await violationsOf(lesson('misspelled-check', { avoid: [lateHit] }, ['late hti']));
    expect(misspelled).toEqual([
      expect.stringContaining(
        'names none of the checks its section requires (late hti; the section requires late hit)',
      ),
    ]);
    // Naming a check of another lesson beside its own is right: a shared aim serves both.
    const quiet: Hazard = { ...lateHit, observe: () => null };
    expect(await violationsOf(lesson('shared-aim', { avoid: [quiet] }, ['late hit', "another lesson's"]))).toEqual([]);
  });

  it('finds nothing against a lesson whose aim is true', async () => {
    expect(await violationsOf(lineDodge)).toEqual([]);
  });
});
