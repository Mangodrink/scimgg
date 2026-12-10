// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENCOUNTER_CATALOG } from '../../encounters/catalog';
import { setStorageNamespace } from '../../util/storage';
import { TECHS } from '../catalog';
import {
  loadAllTechProgress,
  loadTechProgress,
  recordSoloVerdict,
  resetAllTechProgress,
  resetTechProgress,
  TRAINING_PROGRESS_KEY,
} from '../progress';
import { listTechs } from '../sessionView';

/** Tutorial step progress, which drill progress must never write through. */
const TUTORIAL_PROGRESS_KEY = 'osrs-tutorial-progress';

function writeRaw(value: string): void {
  localStorage.setItem(TRAINING_PROGRESS_KEY, value);
}

function readRaw(): unknown {
  const raw = localStorage.getItem(TRAINING_PROGRESS_KEY);
  return raw === null ? null : JSON.parse(raw);
}

function pass(techId: string, goalVersion = 1) {
  return recordSoloVerdict({ techId, goalVersion, passed: true });
}

function fail(techId: string, goalVersion = 1) {
  return recordSoloVerdict({ techId, goalVersion, passed: false });
}

function clearStorage(): void {
  setStorageNamespace('');
  localStorage.clear();
}

beforeEach(clearStorage);
afterEach(() => {
  vi.restoreAllMocks();
  clearStorage();
});

describe('recordSoloVerdict', () => {
  it('creates the entry on the first verdict, in a versioned map apart from tutorial progress', () => {
    expect(loadTechProgress('yama.flick', 1)).toBeNull();

    expect(pass('yama.flick')).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });

    expect(loadTechProgress('yama.flick', 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
    expect(readRaw()).toEqual({
      version: 1,
      techs: { 'yama.flick': { goalVersion: 1, attempts: 1, successes: 1 } },
    });
    expect(localStorage.getItem(TUTORIAL_PROGRESS_KEY)).toBeNull();
  });

  it('counts every verdict as an attempt and only passes as successes', () => {
    pass('yama.flick');
    fail('yama.flick');
    fail('yama.flick');
    pass('yama.flick');

    expect(loadTechProgress('yama.flick', 1)).toEqual({ goalVersion: 1, attempts: 4, successes: 2 });
  });

  it('reads an entry an older build stored with a best streak, and keeps no streak on the next write', () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        techs: {
          'yama.flick': { goalVersion: 1, attempts: 4, successes: 3 },
          'zuk.step': { goalVersion: 1, attempts: 1, successes: 0 },
        },
      }),
    );
    expect(loadTechProgress('yama.flick', 1)).toEqual({ goalVersion: 1, attempts: 4, successes: 3 });
    pass('yama.flick');
    expect(readRaw()).toEqual({
      version: 1,
      techs: {
        'yama.flick': { goalVersion: 1, attempts: 5, successes: 4 },
        'zuk.step': { goalVersion: 1, attempts: 1, successes: 0 },
      },
    });
  });

  it('keeps each Tech separate', () => {
    pass('yama.flick');
    fail('zuk.step');

    expect(loadTechProgress('yama.flick', 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
    expect(loadTechProgress('zuk.step', 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 0 });
  });

  it('rejects a goal version that is not a non-negative integer, without writing', () => {
    expect(() => pass('yama.flick', -1)).toThrow(RangeError);
    expect(() => pass('yama.flick', Number.NaN)).toThrow(RangeError);
    expect(() => pass('yama.flick', 1.5)).toThrow(RangeError);

    expect(readRaw()).toBeNull();
  });
});

describe('goal version', () => {
  it('reads progress saved under another goal version as absent', () => {
    pass('yama.flick');

    expect(loadTechProgress('yama.flick', 2)).toBeNull();
    expect(loadAllTechProgress(new Map([['yama.flick', 2]])).size).toBe(0);
  });

  it('replaces it on the next write instead of inheriting its counts', () => {
    pass('yama.flick');
    fail('zuk.step', 1);

    expect(fail('yama.flick', 2)).toEqual({ goalVersion: 2, attempts: 1, successes: 0 });
    expect(loadTechProgress('yama.flick', 1)).toBeNull();
    // Other Techs keep theirs.
    expect(loadTechProgress('zuk.step', 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 0 });
  });
});

describe('loadAllTechProgress', () => {
  it('returns the requested Techs that have progress under their current goal version', () => {
    pass('yama.flick');
    fail('zuk.step', 1);
    pass('removed.tech');

    const all = loadAllTechProgress(
      new Map([
        ['yama.flick', 1],
        ['zuk.step', 2],
        ['never.played', 1],
      ]),
    );

    expect([...all.entries()]).toEqual([['yama.flick', { goalVersion: 1, attempts: 1, successes: 1 }]]);
  });
});

describe('reset', () => {
  it('resets one Tech and leaves the others', () => {
    pass('yama.flick');
    pass('zuk.step');

    resetTechProgress('yama.flick');

    expect(loadTechProgress('yama.flick', 1)).toBeNull();
    expect(loadTechProgress('zuk.step', 1)).not.toBeNull();
    expect(pass('yama.flick')).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
  });

  it('resets every Tech', () => {
    pass('yama.flick');
    pass('zuk.step');

    resetAllTechProgress();

    expect(localStorage.getItem(TRAINING_PROGRESS_KEY)).toBeNull();
    expect(loadAllTechProgress(new Map([['yama.flick', 1]])).size).toBe(0);
  });

  it('does not write when the Tech has no progress', () => {
    resetTechProgress('yama.flick');

    expect(localStorage.getItem(TRAINING_PROGRESS_KEY)).toBeNull();
  });
});

describe('malformed or foreign stored data', () => {
  it('ignores stored text that is not JSON', () => {
    writeRaw('{not json');

    expect(loadTechProgress('yama.flick', 1)).toBeNull();
    expect(pass('yama.flick')).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
  });

  it.each([
    ['null', 'null'],
    ['a number', '7'],
    ['an array', '[]'],
    [
      'another store version',
      JSON.stringify({
        version: 2,
        techs: { 'yama.flick': { goalVersion: 1, attempts: 9, successes: 9 } },
      }),
    ],
    ['an unversioned map', JSON.stringify({ 'yama.flick': { goalVersion: 1, attempts: 9, successes: 9 } })],
    ['techs that are not a map', JSON.stringify({ version: 1, techs: [1, 2] })],
  ])('reads %s as empty and replaces it on write', (_label, raw) => {
    writeRaw(raw);

    expect(loadTechProgress('yama.flick', 1)).toBeNull();
    expect(loadAllTechProgress(new Map([['yama.flick', 1]])).size).toBe(0);
    pass('yama.flick');
    expect(readRaw()).toEqual({
      version: 1,
      techs: { 'yama.flick': { goalVersion: 1, attempts: 1, successes: 1 } },
    });
  });

  it('ignores malformed entries and keeps the valid ones', () => {
    writeRaw(
      JSON.stringify({
        version: 1,
        techs: {
          good: { goalVersion: 1, attempts: 2, successes: 1 },
          stringy: { goalVersion: 1, attempts: '2', successes: 1 },
          negative: { goalVersion: 1, attempts: -1, successes: 0 },
          fractional: { goalVersion: 1, attempts: 1.5, successes: 0 },
          overcounted: { goalVersion: 1, attempts: 1, successes: 2 },
          missing: { goalVersion: 1 },
          scalar: 3,
        },
      }),
    );

    for (const techId of ['stringy', 'negative', 'fractional', 'overcounted', 'missing', 'scalar']) {
      expect(loadTechProgress(techId, 1)).toBeNull();
    }
    expect(loadTechProgress('good', 1)).toEqual({ goalVersion: 1, attempts: 2, successes: 1 });

    // A malformed entry is replaced like an absent one.
    expect(pass('stringy')).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
  });

  it('treats a Tech id named like an Object property as an ordinary key', () => {
    writeRaw(JSON.stringify({ version: 1, techs: {} }));

    expect(loadTechProgress('constructor', 1)).toBeNull();
    pass('__proto__');
    expect(loadTechProgress('__proto__', 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
    expect(loadTechProgress('toString', 1)).toBeNull();
  });
});

describe('storage', () => {
  it('reads as empty and does not throw when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(loadTechProgress('yama.flick', 1)).toBeNull();
    expect(loadAllTechProgress(new Map([['yama.flick', 1]])).size).toBe(0);
    expect(pass('yama.flick')).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
    expect(() => resetTechProgress('yama.flick')).not.toThrow();
    expect(() => resetAllTechProgress()).not.toThrow();
  });

  it('writes under the UI harness namespace, leaving real progress alone', () => {
    pass('yama.flick');
    setStorageNamespace('ui-harness:');

    expect(loadTechProgress('yama.flick', 1)).toBeNull();
    pass('yama.flick');

    expect(JSON.parse(localStorage.getItem(`ui-harness:${TRAINING_PROGRESS_KEY}`) ?? 'null')).toEqual({
      version: 1,
      techs: { 'yama.flick': { goalVersion: 1, attempts: 1, successes: 1 } },
    });
    expect(readRaw()).toEqual({
      version: 1,
      techs: { 'yama.flick': { goalVersion: 1, attempts: 1, successes: 1 } },
    });
  });
});

// A released build shipped a Duke lesson, since retired: a player may have its progress stored.
describe('progress for a lesson that no longer ships', () => {
  const RETIRED = 'duke-gaze-cover';

  it('loads as nothing, beside the rest of the store, and is left as stored', () => {
    const kept = TECHS[0];
    const retired = { goalVersion: 1, attempts: 6, successes: 4 };
    const current = { goalVersion: kept.goalVersion, attempts: 3, successes: 1 };
    writeRaw(JSON.stringify({ version: 1, techs: { [RETIRED]: retired, [kept.id]: current } }));

    expect(TECHS.map((tech) => tech.id)).not.toContain(RETIRED);
    // Nothing lists it: not its own fight's page, nor any other's.
    const kinds = ENCOUNTER_CATALOG.flatMap((entry) => [entry.kind, ...entry.variantKinds]);
    expect(kinds).toContain('duke');
    const listed = kinds.flatMap((kind) => listTechs(TECHS, kind));
    expect(listTechs(TECHS, 'duke')).toEqual([]);
    expect(listed.map((row) => row.id)).not.toContain(RETIRED);
    expect(listed.filter((row) => row.progress !== null).map((row) => [row.id, row.progress])).toEqual([
      [kept.id, current],
    ]);
    const shown = loadAllTechProgress(new Map(TECHS.map((tech) => [tech.id, tech.goalVersion])));
    expect([...shown.keys()]).toEqual([kept.id]);

    // No error, no prompt and no pruning: a later write keeps the stored entry as it was.
    recordSoloVerdict({ techId: kept.id, goalVersion: kept.goalVersion, passed: true });
    expect(readRaw()).toEqual({
      version: 1,
      techs: { [RETIRED]: retired, [kept.id]: { ...current, attempts: 4, successes: 2 } },
    });
  });
});
