// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setStorageNamespace } from '../../../../util/storage';
import { type DisplacedRun, playDisplaced } from '../../../__tests__/displaced';
import { saveArena } from '../../../__tests__/testEngine';
import type { Tile } from '../../../model';
import mageWaves from '../mage-waves.tech';
import shadowWaves from '../shadow-waves.tech';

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

/** The wave checks a ground click answers, known before a run's first decision. */
const WAVE_CHECKS = ['shadow wave hit', 'shadow wave skip', 'Shadow Crash hit'];
const WAVE_HOLD = 'Wave: step into it, or run through.';
/** The learner's own walk to `to`, made from `from` and before the tell on `before`. */
const walkedTo = (to: Tile, from: number, before: number) => ({ label: `to [${to}]`, to, from, before });
const waveHits = (run: DisplacedRun) =>
  [...run.unasked, ...run.tells.flatMap((tell) => [...tell.failed, ...tell.crossed])].filter((each) =>
    /shadow wave/.test(each),
  );

/**
 * A wave has a tell of the learner's own. The lesson asks for the step into a wave on the example's
 * clock, two ticks before the wave reaches the middle tile; a learner standing somewhere else in its
 * path is reached at another time, and is asked on the last tick a click of theirs still passes it,
 * with a marker, from where they stand. Played through Guided by a learner who answers every hold as
 * asked and makes one move of their own; what the fight then does is read from the real judge.
 */
describe('a wave that reaches the learner before the lesson’s tell for it', () => {
  it('far down the waves’ path in the full lesson: held for each wave before it reaches them, and never hit', async () => {
    // Eleven tiles south of the middle tile before the first loop's close pair of waves: they reach the
    // learner on ticks 107 and 113, six and seven ticks before the middle tile.
    const run = await playDisplaced(mageWaves, 0, null, walkedTo([30, 24], 88, 101), null, 131, WAVE_CHECKS);
    expect(run.moved).toBe(true);
    const own = run.tells.filter((tell) => tell.key.endsWith(':unmarked') && tell.words === WAVE_HOLD);
    expect(own.map((tell) => [tell.tick, tell.kind])).toEqual([
      [105, 'held'],
      [110, 'held'],
    ]);
    for (const tell of own) expect(tell.clicked, `tick ${tell.tick}`).toEqual(tell.marker);
    // The lesson's own tells for the same waves, on the example's clock, then ask nothing more of them.
    expect(run.tells.filter((tell) => [111, 118].includes(tell.tick)).map((tell) => tell.kind)).toEqual([
      'quiet',
      'quiet',
    ]);
    // No wave hits them, asked or not, and the clicks walk them into no fireballs.
    expect(waveHits(run)).toEqual([]);
    expect(run.unasked).toEqual([]);
    expect(run.violations).toEqual([]);
  });

  it('toward the wave in the waves lesson: held on their own tell, two ticks before the lesson’s, and the skip is earned', async () => {
    // Three tiles toward the wave it reaches them on tick 41, the lesson's own tell for it.
    const run = await playDisplaced(shadowWaves, 0, null, walkedTo([30, 33], 37, 41), null, null, WAVE_CHECKS);
    expect(run.moved).toBe(true);
    const [first] = run.tells;
    expect(first).toMatchObject({ kind: 'held', tick: 39, words: WAVE_HOLD, learner: [30, 33] });
    expect(first.key.endsWith(':unmarked')).toBe(true);
    expect(first.clicked).toEqual(first.marker);
    // The lesson's own tell for the same wave then asks nothing more of them.
    expect(run.tells.filter((tell) => tell.tick === 41).map((tell) => tell.kind)).toEqual(['quiet']);
    expect(waveHits(run)).toEqual([]);
    expect(run.unasked).toEqual([]);
    expect(run.violations).toEqual([]);
  });

  it('in the waves lesson a wave is skipped, not fled: a step out of its path is never what is marked', async () => {
    // Far north-west one step leaves the band the wave is confined to. It would not be hit there, and would not have skipped it.
    const run = await playDisplaced(shadowWaves, 0, null, walkedTo([23, 42], 32, 41), null, null, WAVE_CHECKS);
    expect(run.moved).toBe(true);
    expect(run.tells[0]).toMatchObject({
      kind: 'said',
      tick: 40,
      words: 'No tile you can reach in time answers this from where you stand.',
      failed: ['42 shadow wave skip'],
    });
    expect(run.tells.filter((tell) => tell.kind === 'held' && tell.tick < 42)).toEqual([]);
    expect(run.violations).toEqual([]);
  });

  it('where no click passes it any more, says so two ticks before it lands, not on the tick before', async () => {
    // One tile east of the middle tile the wave's first arm arrives a tick sooner, and from there nothing passes both arms.
    const run = await playDisplaced(shadowWaves, 0, null, walkedTo([31, 36], 38, 41), null, null, WAVE_CHECKS);
    expect(run.moved).toBe(true);
    const [first] = run.tells;
    expect(first).toMatchObject({
      kind: 'said',
      tick: 40,
      learner: [31, 36],
      words: 'No tile you can reach in time answers this from where you stand.',
      failed: ['42 shadow wave skip'],
    });
    expect(run.violations).toEqual([]);
  });

  it('asks nothing of a learner who follows the holds from the middle tile: the lesson’s own tells are theirs', async () => {
    for (const lesson of [mageWaves, shadowWaves]) {
      const followed = await playDisplaced(lesson, 0, null, null, null, lesson === mageWaves ? 131 : null, WAVE_CHECKS);
      expect(
        followed.tells.filter((tell) => tell.key.endsWith(':unmarked') && tell.words === WAVE_HOLD),
        lesson.id,
      ).toEqual([]);
      expect(waveHits(followed)).toEqual([]);
    }
  });
});
