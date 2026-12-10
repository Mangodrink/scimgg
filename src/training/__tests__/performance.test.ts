import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../test/helpers/real-cache';
import { TECHS as CATALOG } from '../catalog';
import { exampleTake, runAttempt, scriptedPerformer } from '../driver';
import type { Sample, Tech } from '../model';
import { PerformanceCache, performanceKey, performTake, withoutEventId } from '../performance';
import { retainSample } from '../sample';
import { protect, tech, walkTo } from '../tech';
import { FIXTURE_TECHS } from './fixtures';
import { engineFor, itemStatsAvailable, loadItemStats, reliesOnItemStats, saveArena } from './testEngine';

/** The catalog's Techs and the framework's test Techs, pre-rolled alike. */
const TECHS: readonly Tech[] = [...CATALOG, ...FIXTURE_TECHS];

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => {
  restoreArena();
  vi.restoreAllMocks();
});

function learnerRun(engine: ReturnType<typeof engineFor>, tech: Tech): Sample[] {
  const samples: Sample[] = [];
  runAttempt(engine, tech, scriptedPerformer(exampleTake(tech)), ({ sample }) => samples.push(retainSample(sample)));
  return samples;
}

function byId(id: string): Tech {
  return TECHS.find((candidate) => candidate.id === id)!;
}

/** The prayer switch with an extra hazard that throws on the given cycle offset. */
function throwingOn(offset: number): Tech {
  const base = byId('yama-prayer-switch');
  const [section] = base.sections;
  return tech({
    ...base,
    sections: [
      {
        ...section,
        goal: {
          ...section.goal,
          avoid: [
            {
              name: 'probe',
              observe: (_sample, cycle) => {
                if (cycle.offset === offset) throw new Error('observer failed');
                return null;
              },
            },
          ],
        },
      },
    ],
  });
}

/** A Tech whose take relies on the game's item stats is pre-rolled on them, so only where the pinned cache is. */
const WITH_ITEM_STATS = TECHS.some(reliesOnItemStats) && itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);

describe('performance pre-roll', () => {
  describe.each(TECHS.map((tech) => [tech.id, tech] as const))('%s', (_id, tech) => {
    const needs = reliesOnItemStats(tech);
    it.skipIf(needs && !WITH_ITEM_STATS)(
      "leaves the learner's run unchanged: state deep-equal, events equal but for their ids",
      () => {
        const stats = needs ? itemStats : null;
        const plain = learnerRun(engineFor(tech, stats), tech);

        const engine = engineFor(tech, stats);
        const performance = performTake(engine, tech);
        expect(performance.verdict.passed).toBe(true);
        expect(engine.currentTick).toBe(tech.situation.throughTick);
        const afterPreRoll = learnerRun(engine, tech);

        expect(afterPreRoll.map((sample) => sample.state)).toEqual(plain.map((sample) => sample.state));
        expect(afterPreRoll.map((sample) => sample.events.map(withoutEventId))).toEqual(
          plain.map((sample) => sample.events.map(withoutEventId)),
        );
        // Ids are engine-lifetime: the learner's continue after the pre-roll's, never rewound.
        const learnerIds = afterPreRoll.flatMap((sample) => sample.events.map((event) => event.eventId));
        const plainIds = plain.flatMap((sample) => sample.events.map((event) => event.eventId));
        if (learnerIds.length > 0) expect(Math.min(...learnerIds)).toBeGreaterThan(Math.max(...plainIds));
      },
    );
  });

  it('emits one beat per marked decision, on the sample that shows the tell', () => {
    const tech = byId('yama-prayer-switch');
    const performance = performTake(engineFor(tech), tech);
    expect(performance.intents).toEqual([{ beforeTick: 20, input: protect('range') }]);
    expect(performance.beats).toEqual([
      {
        sectionId: 'switch',
        cycle: 1,
        tick: 19,
        inputTick: 20,
        prompt: 'Ranged tell: switch to Protect from Missiles.',
      },
    ]);
    const switched = performance.frames.find((frame) => frame.tick === 20)!;
    expect(switched.intents).toEqual([protect('range')]);
    expect(switched.prayers.protection).toBe('ProtectRange');
    expect(switched.cues).toEqual([
      expect.objectContaining({ type: 'prayer_changed', from: 'ProtectMagic', to: 'ProtectRange' }),
    ]);
    expect(performance.frames.map((frame) => frame.tick)).toEqual([19, 20, 21, 22, 23, 24, 25, 26]);
    // The ranged hit on the player is kept, so the example's body flinches as the player's does.
    expect(performance.frames.find((frame) => frame.tick === 22)!.cues).toContainEqual(
      expect.objectContaining({ type: 'hit_applied', targetId: 'player' }),
    );
  });

  it('marks the three wave crossings as beats, and not the return', () => {
    const tech = byId('yama-wave-lane');
    const performance = performTake(engineFor(tech), tech);
    expect(performance.beats.map(({ cycle, tick, inputTick }) => [cycle, tick, inputTick])).toEqual([
      [1, 99, 100],
      [1, 112, 113],
      [1, 118, 119],
      [2, 169, 170],
      [2, 182, 183],
      [2, 188, 189],
      [3, 239, 240],
      [3, 252, 253],
      [3, 258, 259],
    ]);
    expect(performance.intents.slice(0, 2)).toEqual([
      { beforeTick: 100, input: walkTo([30, 38]) },
      { beforeTick: 113, input: walkTo([30, 36]) },
    ]);
    expect(performance.frames.find((frame) => frame.tick === 100)).toMatchObject({
      previousTile: [30, 40],
      tile: [30, 38],
      running: true,
    });
  });

  it('keeps frames and retained samples as they were when later ticks run', () => {
    const tech = byId('yama-wave-lane');
    const engine = engineFor(tech);
    const kept: { sample: Sample; copy: Sample }[] = [];
    runAttempt(engine, tech, scriptedPerformer(exampleTake(tech)), ({ sample }) => {
      if (sample.tick !== 98 && sample.tick !== 100) return;
      const retained = retainSample(sample);
      kept.push({ sample: retained, copy: structuredClone(retained) });
    });
    for (const { sample, copy } of kept) expect(sample).toEqual(copy);

    const performance = performTake(engine, tech);
    const frame = structuredClone(performance.frames[0]);
    runAttempt(engine, tech, scriptedPerformer(exampleTake(tech)));
    expect(performance.frames[0]).toEqual(frame);
  });

  it("keeps a cycle's start sample as it was for the whole cycle", () => {
    const base = byId('yama-wave-lane');
    const [section] = base.sections;
    const seen: Sample[] = [];
    const watched = tech({
      ...base,
      sections: [
        {
          ...section,
          goal: {
            ...section.goal,
            avoid: [
              ...section.goal.avoid,
              {
                name: 'watch the start',
                observe: (_sample, cycle) => {
                  if (cycle.offset === 1) seen.push(structuredClone(cycle.start));
                  if (cycle.offset === 30) expect(cycle.start).toEqual(seen.at(-1));
                  return null;
                },
              },
            ],
          },
        },
      ],
    });
    expect(runAttempt(engineFor(base), watched, scriptedPerformer(exampleTake(base))).verdict.passed).toBe(true);
    expect(seen).toHaveLength(3);
  });

  it('restores the situation when the pre-roll throws', () => {
    const engine = engineFor(byId('yama-prayer-switch'));
    expect(() => performTake(engine, throwingOn(2))).toThrow('observer failed');
    expect(engine.currentTick).toBe(18);
  });

  it('says the engine is not ready when the restoration fails too', () => {
    const tech = throwingOn(2);
    const engine = engineFor(tech);
    const reset = engine.reset.bind(engine);
    let resets = 0;
    vi.spyOn(engine, 'reset').mockImplementation((...args) => {
      resets += 1;
      if (resets > 1) throw new Error('reset refused');
      reset(...args);
    });
    expect(() => performTake(engine, tech)).toThrow(/could not restore the situation, so the engine is not ready/);
  });
});

describe('PerformanceCache', () => {
  it('caches by Tech, situation, take and version, and leaves the engine alone on a hit', () => {
    const tech = byId('yama-prayer-switch');
    const engine = engineFor(tech);
    const cache = new PerformanceCache();
    const first = cache.get(engine, tech);
    const advance = vi.spyOn(engine, 'advanceTick');
    expect(cache.get(engine, tech)).toBe(first);
    expect(advance).not.toHaveBeenCalled();
    advance.mockRestore();

    const later = { switch: [{ beforeOffset: 2, input: protect('range') }] };
    expect(performanceKey(engine, tech, later)).not.toBe(first.key);
    expect(cache.get(engine, tech, later).intents).toEqual([{ beforeTick: 21, input: protect('range') }]);
    expect(first.key).toContain('"engineVersion":');
    expect(first.key).toContain('"encounterVersion":');
  });

  it('never serves an example that fails its goal, and a changed goal is not the old performance', () => {
    const passing = byId('yama-prayer-switch');
    const engine = engineFor(passing);
    const cache = new PerformanceCache();
    expect(cache.get(engine, passing).verdict.passed).toBe(true);

    // Same situation and take, a goal the example cannot meet.
    const [section] = passing.sections;
    const changed = tech({
      ...passing,
      goalVersion: 2,
      sections: [
        {
          ...section,
          goal: {
            expect: [],
            avoid: [{ name: 'always', observe: () => 'no' }],
            checkpoints: [],
            within: 1,
            timeout: '',
          },
        },
      ],
    });
    expect(() => cache.get(engine, changed)).toThrow(/expected the example to pass its own goal, but it failed: no/);
    expect(() => cache.get(engine, changed)).toThrow(/expected the example to pass its own goal/);
    // Authoring diagnostics still get the failing performance.
    expect(performTake(engine, changed).verdict.passed).toBe(false);
  });
});
