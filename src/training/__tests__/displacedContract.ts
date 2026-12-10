import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../test/helpers/real-cache';
import { setStorageNamespace } from '../../util/storage';
import type { Tech } from '../model';
import { variationName, variationsOf } from '../tech';
import { type DisplacedRun, displacedNumbers, displacedRuns } from './displaced';
import { itemStatsAvailable, loadItemStats, reliesOnItemStats, saveArena } from './testEngine';

/**
 * The contract for every lesson that asks for a ground click, present and future (`displaced.ts`
 * says it in full): wherever the learner stands when the decision comes, Guided either holds with a
 * marker on a tile whose click it takes and that earns what the lesson judges, chosen from the
 * learner's own position; or holds nothing and says why in one line; or is quiet because making no
 * click already answers. It is played through the session and read from what the scene is handed to
 * draw, for each world, with the learner walked off to a spread of other tiles before each decision:
 * a tile away, several, and far across the arena, arrived or still on the way.
 *
 * Declares the contract's tests for `lessons`. Each lesson has a file of its own under `displaced/`
 * that calls this, so the worker pool runs the lessons side by side: every case of every lesson is
 * played exactly as before, and `displacedLearner.test.ts` fails when a lesson has no file.
 */
export function displacedContract(lessons: readonly Tech[]): void {
  let itemStats: ObjTypeLoader | null = null;
  beforeAll(async () => {
    if (itemStatsAvailable()) itemStats = await loadItemStats();
  }, REAL_CACHE_TEST_TIMEOUT_MS);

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

  const worlds = lessons.flatMap((lesson) =>
    variationsOf(lesson).map(
      (world, index) => [`${lesson.id}, ${variationName(world) ?? 'its world'}`, lesson, index] as const,
    ),
  );
  const played: DisplacedRun[] = [];

  describe('a learner who does not stand where the example stood', () => {
    it.each(worlds)(
      '%s',
      async (_name, lesson, index) => {
        if (reliesOnItemStats(variationsOf(lesson)[index]) && itemStats === null) return;
        const runs = await displacedRuns(lesson, index, itemStats);
        played.push(...runs);
        const [followed, ...moved] = runs;
        // A learner with no move of their own is held for a ground click, marked, and nothing goes against them.
        expect(followed.tells.some((tell) => tell.kind === 'held')).toBe(true);
        expect(followed.others).toEqual([]);
        // The moves put the learner off the tile at the decisions that follow.
        const off = moved.flatMap((run) => run.tells).filter((tell) => tell.away !== 'same tile');
        expect(off.some((tell) => tell.away === 'adjacent')).toBe(true);
        expect(off.some((tell) => tell.away === 'several tiles' || tell.away === 'far')).toBe(true);
        expect(off.some((tell) => tell.moving)).toBe(true);
        // A held decision is marked, on a tile that is taken; a said one says something and marks nothing.
        for (const tell of runs.flatMap((run) => run.tells)) {
          if (tell.kind === 'held') expect(tell.marker, `${tell.key} on tick ${tell.tick}`).not.toBeNull();
          else expect(tell.marker, `${tell.key} on tick ${tell.tick}`).toBeNull();
          if (tell.kind === 'said') expect(tell.words ?? '', `${tell.key} on tick ${tell.tick}`).not.toBe('');
        }
        expect(runs.flatMap((run) => run.violations)).toEqual([]);
      },
      240_000,
    );

    // The numbers, for whoever reads the run: `npx vitest run src/training/__tests__/displaced`.
    afterAll(() => {
      const lines = lessons.flatMap((lesson) => {
        const runs = played.filter((run) => run.lesson === lesson.id);
        return runs.length === 0 ? [] : displacedNumbers(lesson.id, runs);
      });
      process.stdout.write(`\n${lines.join('\n')}\n`);
    });
  });
}
