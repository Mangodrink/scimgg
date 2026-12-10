import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../test/helpers/real-cache';
import { TECHS as CATALOG } from '../catalog';
import { type Control, controlWorlds, guidedAnswerMiss, guidedAnswerOf, type TechControls } from '../controls';
import {
  type Attempt,
  exampleTake,
  type Performer,
  runAttempt,
  scriptedPerformer,
  type TrainingEngine,
  tipPerformer,
} from '../driver';
import type { Sample, Take, Tech, Verdict } from '../model';
import { retainSample } from '../sample';
import { attemptTickBound, variationName, variationsOf } from '../tech';
import { FIXTURE_CONTROL_FILES, FIXTURE_TECHS } from './fixtures';
import {
  engineFor,
  itemStatsAvailable,
  loadItemStats,
  plainEngineFor,
  reliesOnItemStats,
  saveArena,
} from './testEngine';

/** The catalog's Techs and the framework's test Techs (`fixtures/`), certified alike. */
const TECHS: readonly Tech[] = [...CATALOG, ...FIXTURE_TECHS];

/** Every Tech's controls, beside it in `content/` (or `fixtures/`); CI only, never in the runtime catalog. */
const CONTROL_FILES = [
  ...Object.entries(
    import.meta.glob<{ readonly default: TechControls }>('../content/**/*.controls.ts', { eager: true }),
  ).map(([path, module]) => ({ path, controls: module.default })),
  ...FIXTURE_CONTROL_FILES,
];

/**
 * The game's item stats, when the pinned cache is here: the fight the app's pre-roll plays. Without
 * them every equipment bonus is zero. A Tech is certified both ways, except that a take declaring
 * `reliesOnItemStats` is certified only with them.
 */
const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => {
  restoreArena();
  vi.restoreAllMocks();
});

interface Run {
  readonly attempt: Attempt;
  readonly samples: Sample[];
}

function run(engine: TrainingEngine, tech: Tech, performer: Performer): Run {
  const samples: Sample[] = [];
  const attempt = runAttempt(engine, tech, performer, ({ sample }) => samples.push(retainSample(sample)));
  return { attempt, samples };
}

function describeVerdict(verdict: Verdict): string {
  return verdict.passed
    ? `passed on tick ${verdict.tick}`
    : `${verdict.sectionId} cycle ${verdict.cycle}, tick ${verdict.tick}: ${verdict.kind} '${verdict.evidence}': ${verdict.reason}`;
}

function withoutIds(sample: Sample): unknown {
  return {
    state: sample.state,
    events: sample.events.map((event) =>
      Object.fromEntries(Object.entries(event).filter(([key]) => key !== 'eventId')),
    ),
  };
}

const DECLARATION = 'situation.baseline.reliesOnItemStats: true';

/**
 * Why a take failed without item stats. With the pinned cache here it is played again on the game's
 * item stats: when it gets its verdict there, the take relies on gear numbers it does not declare.
 */
function withoutItemStatsMiss(techId: string, miss: string, onItemStats: (() => boolean) | null): string {
  if (onItemStats === null) {
    return `${miss}. Without item stats every equipment bonus is zero: if the take relies on gear numbers (a kill, a one-cast hit), certify it on the game's item stats (\`npm run setup\`) and declare \`${DECLARATION}\``;
  }
  if (!onItemStats()) return miss;
  return `${techId} gets its verdict on the game's item stats but not without them (${miss}): the take relies on gear numbers. Declare \`${DECLARATION}\` so it is certified only on the game's item stats`;
}

type VerdictControl = Exclude<Control, { readonly guidedAnswer: unknown }>;

/** The reminders an attempt was told, by check name. */
function remindedOf(attempt: Attempt): Set<string> {
  return new Set(
    attempt.cycles.flatMap((cycle) =>
      (cycle.report?.reminders ?? []).flatMap((reminder) => (reminder.count > 0 ? [reminder.name] : [])),
    ),
  );
}

/** A control's verdict (and the reminders it pins) as the control expects it, or why not. */
function controlMiss(control: VerdictControl, attempt: Attempt): string | null {
  const { verdict } = attempt;
  if ('passes' in control) {
    if (!verdict.passed) return describeVerdict(verdict);
    const told = remindedOf(attempt);
    const untold = (control.reminds ?? []).filter((name) => !told.has(name));
    return untold.length === 0
      ? null
      : `passed, but was never reminded of ${untold.map((name) => `'${name}'`).join(', ')}`;
  }
  if (verdict.passed) return 'the control passed';
  const expected = control.failsOn;
  const pinned = Object.entries(expected).every(
    ([key, value]) => (verdict as unknown as Record<string, unknown>)[key] === value,
  );
  return pinned ? null : `${describeVerdict(verdict)}, expected ${JSON.stringify(expected)}`;
}

/** Every Tech, each world, and every control, on engines built `withStats` or without. */
function certify(withStats: boolean): void {
  const stats = (): ObjTypeLoader | null => (withStats ? itemStats : null);
  /** Without item stats, a take that misses is played again on them, when the cache is here, to say why. */
  const explain = (tech: Tech, miss: string, take: Take, gets: (attempt: Attempt) => boolean): string => {
    if (withStats) return miss;
    const onItemStats =
      itemStats === null
        ? null
        : () => gets(run(engineFor(tech, itemStats), tech, scriptedPerformer(take, tech)).attempt);
    return withoutItemStatsMiss(tech.id, miss, onItemStats);
  };

  describe.each(TECHS.map((lesson) => [lesson.id, lesson] as const))('%s', (_id, lesson) => {
    // Every world of a lesson is certified on its own: each variation's example, situation and determinism.
    describe.each(
      variationsOf(lesson).map((world) => [variationName(world) ?? 'its world', world] as const),
    )('%s', (_name, tech) => {
      const declared = !withStats && reliesOnItemStats(tech);

      it.skipIf(declared)('the example passes its own goal within its bound, pinned by its inputs alone', () => {
        const engine = engineFor(tech, stats());
        const random = vi.spyOn(Math, 'random');
        const take = exampleTake(tech);
        // Each decision's click must be on what the player could click on its tell sample, as Guided holds there.
        const { attempt } = run(engine, tech, scriptedPerformer(take, tech, { clickableDecisions: true }));
        expect(random, 'an attempt read Math.random, so the situation does not pin it').not.toHaveBeenCalled();
        if (!attempt.verdict.passed) {
          random.mockRestore();
          expect.fail(explain(tech, describeVerdict(attempt.verdict), take, (played) => played.verdict.passed));
        }
        expect(attempt.endTick).toBeLessThanOrEqual(tech.situation.throughTick + attemptTickBound(tech));
        // An `until` may interrupt a cycle (no verdict); no completed cycle may fail.
        expect(attempt.cycles.filter((cycle) => cycle.verdict?.passed === false)).toEqual([]);
        // The example is the way to play: it is never reminded of anything.
        expect([...remindedOf(attempt)], 'the example was reminded').toEqual([]);
      });

      // A tip is a rule, and it must always be true: its decisions answered by the rule alone, everything
      // else as the example plays it, comes out clean in this world. One that relies on gear numbers is
      // certified where its lesson is: on the game's item stats only.
      for (const tip of tech.tips ?? []) {
        it.skipIf(declared)(`its tip holds when followed alone: "${tip.text}"`, () => {
          const { attempt } = run(engineFor(tech, stats()), tech, tipPerformer(tech, tip));
          const told = [...remindedOf(attempt)];
          const failed = attempt.cycles.filter((cycle) => cycle.verdict?.passed === false);
          if (attempt.verdict.passed && failed.length === 0 && told.length === 0) return;
          const what = !attempt.verdict.passed
            ? describeVerdict(attempt.verdict)
            : failed.length > 0
              ? describeVerdict(failed[0].verdict!)
              : `passed, but was reminded of ${told.map((name) => `'${name}'`).join(', ')}`;
          const gear = reliesOnItemStats(tech)
            ? ' This lesson relies on gear numbers, so its tips are certified only on the game’s item stats (`npm run setup`).'
            : '';
          expect.fail(
            `${tech.id}: the tip "${tip.text}" is not always true. Its decisions (${tip.decisions.join(' / ')}) were answered by its rule alone, the rest as the example plays it, and the result was: ${what}. Fix the rule or the words, or take the tip off this lesson.${gear}`,
          );
        });
      }

      it.skipIf(declared)('plays tick for tick the same from a dirty engine, twice, as from a plain one', () => {
        const take = exampleTake(tech);
        const plain = run(plainEngineFor(tech, stats()), tech, scriptedPerformer(take, tech));
        const engine = engineFor(tech, stats());
        const dirty = run(engine, tech, scriptedPerformer(take, tech));
        const again = run(engine, tech, scriptedPerformer(take, tech));
        for (const other of [dirty, again]) {
          expect(other.attempt.verdict).toEqual(plain.attempt.verdict);
          expect(other.samples.map(withoutIds)).toEqual(plain.samples.map(withoutIds));
        }
      });
    });

    if (!withStats) {
      it('has named controls beside it, at least one failing', () => {
        const files = CONTROL_FILES.filter((file) => file.controls.tech === lesson);
        expect(files, `add <name>.controls.ts beside ${lesson.id}'s Tech file`).toHaveLength(1);
        expect(files[0].controls.controls.some((control) => 'failsOn' in control)).toBe(true);
      });
    }
  });

  describe.each(
    CONTROL_FILES.map(({ controls }) => [controls.tech.id, controls] as const),
  )('%s controls', (_id, set) => {
    const runs = set.controls.flatMap((control) =>
      controlWorlds(set, control).map((world) => {
        const name = variationName(world);
        return [name === null ? control.name : `${control.name}, on '${name}'`, control, world] as const;
      }),
    );
    const skipped = runs.filter(([, , world]) => !withStats && reliesOnItemStats(world));
    if (skipped.length > 0) it.skip.each(skipped)('%s', () => {});
    it.each(runs.filter((entry) => !skipped.includes(entry)))('%s', (_name, control, world) => {
      if ('guidedAnswer' in control) {
        // Guided's answer to a click on one decision's tell, in this world.
        const miss = guidedAnswerMiss(
          control.guidedAnswer,
          guidedAnswerOf(engineFor(world, stats()), world, control.guidedAnswer, control.take),
        );
        if (miss !== null) expect.fail(miss);
        return;
      }
      const { attempt } = run(engineFor(world, stats()), world, scriptedPerformer(control.take, world));
      const miss = controlMiss(control, attempt);
      if (miss !== null) {
        expect.fail(explain(world, miss, control.take, (played) => controlMiss(control, played) === null));
      }
    });
  });
}

describe('every Tech on the real engine, without item stats', () => {
  it('discovers Techs', () => {
    expect(CATALOG.map((tech) => tech.id)).toEqual(expect.arrayContaining(['yama-mage-phase']));
    expect(TECHS.map((tech) => tech.id)).toEqual(expect.arrayContaining(['yama-prayer-switch', 'yama-wave-lane']));
  });

  // The generic driver, judge and baseline are certified on more than one encounter: the catalog's
  // (all one fight today) and the fixtures' second fight and the lobby.
  it('certifies more than one encounter', () => {
    const encounters = new Set(TECHS.map((tech) => tech.situation.encounter));
    expect(encounters.size).toBeGreaterThan(new Set(CATALOG.map((tech) => tech.situation.encounter)).size);
    expect(TECHS.map((tech) => tech.id)).toContain('duke-gaze-cover');
  });

  it('runs only controls whose Tech is in the catalog or the fixtures', () => {
    for (const { path, controls } of CONTROL_FILES) expect(TECHS, path).toContain(controls.tech);
  });

  certify(false);
});

describe.skipIf(!WITH_ITEM_STATS)("every Tech on the real engine, on the game's item stats (the pinned cache)", () => {
  certify(true);
});

describe('a take that relies on item stats without saying so', () => {
  it('is told so plainly when the item stats are here, naming the declaration', () => {
    expect(withoutItemStatsMiss('a-tech', 'burst cycle 1, tick 40: outcome', () => true)).toBe(
      "a-tech gets its verdict on the game's item stats but not without them (burst cycle 1, tick 40: outcome): the take relies on gear numbers. Declare `situation.baseline.reliesOnItemStats: true` so it is certified only on the game's item stats",
    );
    expect(withoutItemStatsMiss('a-tech', 'miss', () => false)).toBe('miss');
    expect(withoutItemStatsMiss('a-tech', 'miss', null)).toMatch(
      /^miss\. Without item stats every equipment bonus is zero: .*declare `situation\.baseline\.reliesOnItemStats: true`$/,
    );
  });
});
