// @vitest-environment node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../util/storage';
import { TECHS } from '../../catalog';
import { variationName, variationsOf } from '../../tech';
import {
  asksForGroundClick,
  type DisplacedRun,
  displacedMarkdown,
  displacedNumbers,
  displacedRuns,
} from '../displaced';
import { itemStatsAvailable, loadItemStats, saveArena } from '../testEngine';
import { exampleVerdict, PERSONAS, type Persona, play, type Run, reliesOnItemStats } from './play';
import { type LessonRuns, summaryMarkdown, transcriptMarkdown, type WorldFacts } from './render';

/**
 * Writes every shipped lesson's transcripts (`play.ts`) and their summary. Not part of `npm test`:
 * run it with `npx vitest run --config scripts/training-transcripts.vitest.config.ts`.
 *
 * - `TRAINING_TRANSCRIPTS_DIR`: where to write (default: `scimgg-training-transcripts` under the
 *   operating system's temp directory). The folder is printed when it finishes.
 * - `TRAINING_TRANSCRIPTS_ONLY`: a comma-separated list of Tech ids to play instead of all of them;
 *   the summary then covers only those.
 */
const OUT = process.env.TRAINING_TRANSCRIPTS_DIR ?? join(tmpdir(), 'scimgg-training-transcripts');
const ONLY = (process.env.TRAINING_TRANSCRIPTS_ONLY ?? '').split(',').filter((id) => id !== '');
const LESSONS = TECHS.filter((tech) => ONLY.length === 0 || ONLY.includes(tech.id));

/** The app always plays with the game's item stats, so the transcripts do too when the pinned cache is here. */
const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
  mkdirSync(OUT, { recursive: true });
}, REAL_CACHE_TEST_TIMEOUT_MS);

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

/** `yama_p3` lessons are filed as `yama-…`: the lesson ids already lead with their encounter. */
function fileName(lessonId: string, persona: Persona): string {
  return `${lessonId}-${persona}.md`;
}

const played: LessonRuns[] = [];
/** Each lesson that asks for a ground click, played by a learner who walks off before each such decision (`displaced.ts`). */
const displaced: { readonly lessonId: string; readonly runs: readonly DisplacedRun[] }[] = [];

describe.each(LESSONS.map((lesson) => [lesson.id, lesson] as const))('%s', (_id, lesson) => {
  it('plays every persona in every world and writes its transcripts', async () => {
    const worlds: WorldFacts[] = variationsOf(lesson).map((world) => ({
      world: variationName(world),
      reliesOnItemStats: reliesOnItemStats(world),
      withItemStats: itemStats === null ? null : exampleVerdict(world, itemStats),
      withoutItemStats: exampleVerdict(world, null),
    }));
    const runs: Run[] = [];
    for (const persona of PERSONAS) {
      for (const index of variationsOf(lesson).keys()) {
        // Fresh settings for every run: a session's saved toggles and progress never carry over.
        vi.stubGlobal('localStorage', memoryStorage());
        runs.push(await play(lesson, index, persona, itemStats));
      }
    }
    const record: LessonRuns = {
      lessonId: lesson.id,
      title: lesson.title,
      encounter: lesson.situation.encounter,
      worlds,
      runs,
    };
    played.push(record);
    for (const persona of PERSONAS)
      writeFileSync(join(OUT, fileName(lesson.id, persona)), transcriptMarkdown(record, persona));
    expect(runs).toHaveLength(PERSONAS.length * variationsOf(lesson).length);
  }, 600_000);

  it.skipIf(!asksForGroundClick(lesson))(
    'plays a learner who does not stand where the example stood, and writes what they were shown',
    async () => {
      const runs: DisplacedRun[] = [];
      for (const [index, world] of variationsOf(lesson).entries()) {
        if (reliesOnItemStats(world) && itemStats === null) continue;
        vi.stubGlobal('localStorage', memoryStorage());
        runs.push(...(await displacedRuns(lesson, index, itemStats)));
      }
      displaced.push({ lessonId: lesson.id, runs });
      writeFileSync(join(OUT, `${lesson.id}-guided-displaced.md`), displacedMarkdown(lesson.title, lesson.id, runs));
    },
    600_000,
  );
});

describe('the summary', () => {
  it('is computed from the runs just played', () => {
    const notes = join(OUT, 'observations.md');
    const { text, headline } = summaryMarkdown(played, existsSync(notes) ? readFileSync(notes, 'utf8') : null);
    const walkedOff = [
      '## A learner who does not stand where the example stood',
      '',
      'Guided, with the learner walked off to another tile before each ground-click decision (`<lesson>-guided-displaced.md`). "Held and marked": a marker on a tile Guided takes, from where they stood. "Said": nothing held, one line says why. "Quiet": staying put already answered. A violation is a marker that was refused, a hold with none, or a check the click answers going against the learner after it.',
      '',
      ...displaced.flatMap(({ lessonId, runs }) => displacedNumbers(lessonId, runs).map((line) => `- ${line.trim()}`)),
      '',
    ];
    writeFileSync(join(OUT, 'summary.md'), `${text}${walkedOff.join('\n')}\n`);
    // Straight to the terminal: the test runner keeps a passing test's console output to itself.
    process.stdout.write(`\ntranscripts written to ${OUT}\n${JSON.stringify(headline)}\n`);
    expect(played).toHaveLength(LESSONS.length);
  });
});
