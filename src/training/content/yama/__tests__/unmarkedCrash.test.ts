// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setStorageNamespace } from '../../../../util/storage';
import { displacedRuns, playDisplaced } from '../../../__tests__/displaced';
import { saveArena } from '../../../__tests__/testEngine';
import { variationsOf } from '../../../tech';
import { phase3 } from '../binding';
import { HOME } from '../learnerPath';
import mageWaves from '../mage-waves.tech';
import { RETURN_BEFORE_WAVE_INSTRUCTION } from '../waveAnswers';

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

/**
 * A Shadow Crash set the example makes no input for. In the loop a wave reaches the middle tile the
 * tick after a burst is aimed at it, and the example's step into the wave also takes it off the first
 * set's line: it marks no step for that set. A learner who stands anywhere else when that set is
 * aimed is still under it, and the example has nothing to hold for. The binding says so
 * (`Guidance.unmarkedGroundClick`), and Guided asks it of them like any other ground click.
 */
describe('a Shadow Crash set the example needed no step for', () => {
  const [world] = variationsOf(mageWaves);
  const [, loop] = world.sections;
  const tellOf = (prompt: RegExp) =>
    loop.example
      .filter((input) => prompt.test(input.decision ?? ''))
      .map((input) => phase3.firstLoopTick + input.beforeOffset - 1);
  // The wave step's tell, then the burst: its first set is aimed the tick after, and only the second and third are marked.
  const [wave] = tellOf(/^Wave:/);
  const [second, third] = tellOf(/^Fireballs /);
  const first = wave + 1;

  it('is not marked in the example: the step into the wave is its dodge', () => {
    expect([second - first, third - second]).toEqual([3, 3]);
    expect(
      loop.example.some(
        (input) => input.input.kind === 'walk' && input.beforeOffset === first + 1 - phase3.firstLoopTick,
      ),
    ).toBe(false);
  });

  it('is passed over in silence for a learner who follows the holds', async () => {
    const followed = await playDisplaced(mageWaves, 0, null, null, null, first + 12);
    const quiet = followed.tells.find((tell) => tell.tick === first);
    expect(quiet).toMatchObject({ kind: 'quiet', marker: null, failed: [] });
    expect(followed.violations).toEqual([]);
  });

  it('is held, with a marker beside them, for a learner who stands elsewhere when it is aimed', async () => {
    // Every move the contract makes before every decision of this world: some leave the learner under such a set.
    const runs = await displacedRuns(mageWaves, 0, null);
    const sets = runs
      .flatMap((run) => run.tells)
      .filter((tell) => tell.key.endsWith(':unmarked') && /^Fireballs /.test(tell.prompt));
    const held = sets.filter((tell) => tell.kind === 'held');
    expect(held.length).toBeGreaterThan(0);
    for (const tell of held) {
      // Held where the example has no input at all, marked from where they stand, and it clears the set.
      expect(tell.words).toMatch(/^Fireballs .*: step to either side\.$/);
      expect(tell).toMatchObject({ taught: true, failed: [] });
      const [x, y] = tell.learner;
      expect(Math.max(Math.abs(tell.marker![0] - x), Math.abs(tell.marker![1] - y))).toBeLessThanOrEqual(2);
    }
    // For the rest, staying put (or the walk under way) already cleared it, as it does for the example.
    expect(sets.filter((tell) => tell.kind === 'quiet').length).toBeGreaterThan(0);
    expect(runs.flatMap((run) => run.violations)).toEqual([]);
  }, 120_000);

  // The example goes back to its tile after a lone wave by a step nothing asks for; a learner who has
  // not is asked back before the next wave, so following the holds is enough to meet it.
  it('asks a learner who is off the tile the waves are met from back to it before the next wave', async () => {
    const followed = await playDisplaced(mageWaves, 0, null, null, null, first + 12);
    const back = followed.tells.filter((tell) => tell.kind === 'held' && tell.words === RETURN_BEFORE_WAVE_INSTRUCTION);
    expect(back.length).toBeGreaterThan(0);
    for (const tell of back) {
      expect(tell).toMatchObject({ marker: HOME, taught: true, failed: [] });
      expect(tell.learner).not.toEqual(HOME);
    }
    // And is then on it for the wave: held, stepped into, not hit.
    expect(followed.tells.find((tell) => tell.tick === wave)).toMatchObject({
      kind: 'held',
      learner: HOME,
      failed: [],
    });
    expect(followed.unasked).toEqual([]);
  });
});
