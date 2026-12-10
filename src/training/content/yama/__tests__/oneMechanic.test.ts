// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MechanicsConfig } from '../../../../types/simulation';
import { setStorageNamespace } from '../../../../util/storage';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { Take, Tech } from '../../../model';
import { loadTechProgress, recordSoloVerdict } from '../../../progress';
import { listTechs } from '../../../sessionView';
import { variationName, variationsOf } from '../../../tech';
import { phase3 } from '../binding';
import crashRead from '../crash-read.tech';
import flarePair from '../flare-pair.tech';
import mageCrash from '../mage-crash.tech';
import mageFlares from '../mage-flares.tech';
import perfectDodge from '../perfect-dodge.tech';
import shadowWaves from '../shadow-waves.tech';

/**
 * The lessons under "Practice one mechanic" have only their mechanic live: Yama's own attacks and the
 * other hazards are off. That is only honest if the mechanic then runs as it does in the full phase,
 * so this certifies it: a Shadow Crash burst lands on the same ticks and tiles, and a pair of void
 * flares appears and explodes on the same ticks and corners, with his attacks on or off, and as in
 * the layered lesson that adds the mechanic to the fight. (The waves' certificate is `waveRule.test.ts`.)
 */

function clearStorage(): void {
  setStorageNamespace('');
  localStorage.clear();
}

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  clearStorage();
});
afterEach(() => {
  restoreArena();
  clearStorage();
});

const mechanicsOf = (lesson: Tech): Partial<MechanicsConfig> => lesson.situation.baseline.mechanics ?? {};

/** The same world with Yama's magic, ranged and melee attacks on, as the layered lessons have them. */
function withHisAttacks(world: Tech): Tech {
  return {
    ...world,
    situation: {
      ...world.situation,
      baseline: {
        ...world.situation.baseline,
        mechanics: { ...mechanicsOf(world), yamaMageRange: true, yamaMelee: true },
      },
    },
  };
}

interface Seen {
  /** Each Shadow Crash and void flare event as `tick type [x,y]`, in order. */
  readonly hazards: string[];
  /** The ticks Yama started an attack on. */
  readonly hisAttacks: number[];
  /** The ticks the learner's attacks on Yama left on. */
  readonly castsAtYama: number[];
}

/** What a run of `world` shows from tick `from` through `to`, for `take` (its example by default). */
function seen(world: Tech, window: readonly [number, number], take: Take = exampleTake(world)): Seen {
  const [from, to] = window;
  const found: Seen = { hazards: [], hisAttacks: [], castsAtYama: [] };
  runAttempt(engineFor(world), world, scriptedPerformer(take, world), ({ sample }) => {
    if (sample.tick < from || sample.tick > to) return;
    for (const event of sample.events) {
      if (/^(fireball_spawned|fireball_impact|voidflare_spawned|voidflare_exploded)$/.test(event.type)) {
        const at = 'targetPosition' in event ? event.targetPosition : 'position' in event ? event.position : null;
        found.hazards.push(`${sample.tick} ${event.type} ${JSON.stringify(at)}`);
      }
      if (event.type !== 'attack_started' || !('sourceId' in event) || !('targetId' in event)) continue;
      if (event.sourceId === 'yama') found.hisAttacks.push(sample.tick);
      if (event.sourceId === 'player' && event.targetId === 'yama') found.castsAtYama.push(sample.tick);
    }
  });
  return found;
}

/** A take with every click on a void flare left out: the pair is never attacked. */
function withoutFlareClicks(take: Take): Take {
  return Object.fromEntries(
    Object.entries(take).map(([section, inputs]) => [
      section,
      inputs.filter((input) => input.input.kind !== 'spawned'),
    ]),
  );
}

const ONE_MECHANIC = [crashRead, perfectDodge, flarePair, shadowWaves] as const;
/** The burst is aimed on 56, 59 and 62 and its last line explodes on 66. */
const BURST: readonly [number, number] = [50, 66];
/** The pair appears on 61 and its fuse runs out on 86. */
const FLARES: readonly [number, number] = [55, 90];

describe('a one-mechanic lesson has only its mechanic live', () => {
  it.each(ONE_MECHANIC.map((lesson) => [lesson.id, lesson] as const))('%s', (_id, lesson) => {
    const HAZARDS = { 'Shadow Crash': 'fireballs', 'Shadow waves': 'waves', 'Void flares': 'voidFlares' } as const;
    for (const world of variationsOf(lesson)) {
      const mechanics = mechanicsOf(world);
      expect(mechanics).toMatchObject({ yamaMageRange: false, yamaMelee: false });
      const own = HAZARDS[lesson.topic as keyof typeof HAZARDS];
      for (const hazard of Object.values(HAZARDS)) expect(mechanics[hazard], hazard).toBe(hazard === own);
      // Nothing of his to pray against: no prayer is asked for, judged or advised.
      const checks = world.sections.flatMap(({ goal }) => [...goal.expect, ...goal.avoid, ...goal.checkpoints]);
      expect(checks.map((check) => check.name)).not.toContain('unprotected attack');
      const prompts = world.sections.flatMap((section) => section.example.map((input) => input.decision ?? ''));
      expect(prompts.filter((prompt) => /Protect from/.test(prompt))).toEqual([]);
      expect((world.tips ?? []).filter((tip) => /Protect from/.test(tip.text))).toEqual([]);
      const copy = [world.about, ...world.sections.map((section) => section.summary)].join(' ');
      expect(copy).not.toMatch(/pray|Protect from|his attack/i);
    }
  });

  it('starts no attack of his, in any of them, while the layered lessons do', () => {
    for (const lesson of ONE_MECHANIC) {
      for (const world of variationsOf(lesson)) expect(seen(world, [0, 200]).hisAttacks, world.id).toEqual([]);
    }
    expect(seen(variationsOf(mageCrash)[0], BURST).hisAttacks.length).toBeGreaterThan(0);
  });
});

describe('Shadow Crash runs the same with only it on', () => {
  const bursts = [crashRead, perfectDodge].flatMap((lesson) =>
    variationsOf(lesson).map((world) => [`${lesson.id}, ${variationName(world)}`, world] as const),
  );

  it.each(bursts)('%s: the same ticks and tiles with his attacks on', (_name, world) => {
    const alone = seen(world, BURST);
    // Three sets, aimed three ticks apart from 56, each landing three ticks after it is aimed.
    expect(alone.hazards.map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual([
      '56 fireball_spawned',
      '59 fireball_impact',
      '59 fireball_spawned',
      '62 fireball_impact',
      '62 fireball_spawned',
      '65 fireball_impact',
    ]);
    const attacked = seen(withHisAttacks(world), BURST);
    expect(attacked.hisAttacks.length).toBeGreaterThan(0);
    expect(attacked.hazards).toEqual(alone.hazards);
    // The learner's own casts at Yama leave on the same ticks either way.
    expect(attacked.castsAtYama).toEqual(alone.castsAtYama);
    expect(alone.castsAtYama.length).toBeGreaterThan(0);
  });

  it('is the burst the layered lesson deals on the same ticks: one of the two ways it can open', () => {
    const worlds = variationsOf(crashRead).map((world) => seen(world, BURST).hazards);
    for (const layered of variationsOf(mageCrash)) {
      // The layered example dodges it from the same tile, so even the tiles are one world's.
      expect(worlds, variationName(layered) ?? layered.id).toContainEqual(seen(layered, BURST).hazards);
    }
  });
});

describe('the void flares run the same with only them on', () => {
  const [alone] = variationsOf(flarePair);
  const untouched = seen(alone, FLARES, {});

  it('appear on 61 and explode on 86 when left alone, on the same corners with his attacks on', () => {
    expect(untouched.hazards.map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual([
      '61 voidflare_spawned',
      '61 voidflare_spawned',
      '86 voidflare_exploded',
      '86 voidflare_exploded',
    ]);
    const attacked = seen(withHisAttacks(alone), FLARES, {});
    expect(attacked.hisAttacks.length).toBeGreaterThan(0);
    expect(attacked.hazards).toEqual(untouched.hazards);
    expect(attacked.castsAtYama).toEqual(untouched.castsAtYama);
  });

  it('are the pair the layered lesson deals: the same ticks and corners', () => {
    for (const layered of variationsOf(mageFlares)) {
      const flares = seen(layered, FLARES, withoutFlareClicks(exampleTake(layered))).hazards.filter((line) =>
        line.includes('voidflare'),
      );
      expect(flares, variationName(layered) ?? layered.id).toEqual(untouched.hazards);
    }
  });
});

/**
 * What the one-mechanic lessons no longer practice, praying while the mechanic is going on, the
 * layered path still asks for: each layered example has a prayer decision whose tell falls inside
 * the burst and inside the flare window.
 */
describe('praying through a mechanic stays on the layered path', () => {
  /** The ticks showing the tell of each prayer decision in the opening of each world of `lesson`. */
  const prayerTells = (lesson: Tech) =>
    variationsOf(lesson).map((world) =>
      world.sections[0].example
        .filter((input) => /Protect from/.test(input.decision ?? ''))
        .map((input) => phase3.phaseStartTick + input.beforeOffset - 1),
    );

  it('asks for a prayer in the middle of a Shadow Crash burst ("Add Shadow Crash")', () => {
    for (const tells of prayerTells(mageCrash)) {
      expect(tells.filter((tick) => tick > BURST[0] + 6 && tick < BURST[1])).toEqual([61]);
    }
  });

  it('asks for prayers while the void flares are up ("Add void flares")', () => {
    for (const tells of prayerTells(mageFlares)) {
      expect(tells.filter((tick) => tick >= 61 && tick < 86)).toEqual([61, 68, 82]);
    }
  });
});

/**
 * What counts changed in the three lessons that lost Yama's attacks (no prayer is judged), so their
 * goal versions moved and results stored under the old ones no longer describe them.
 */
describe('results stored before his attacks were taken out', () => {
  const PREVIOUS = [
    [crashRead, 2],
    [perfectDodge, 2],
    [flarePair, 3],
  ] as const;

  it('load as nothing, silently, and the next result starts the count again', () => {
    for (const [lesson, previous] of PREVIOUS) {
      expect(lesson.goalVersion, lesson.id).toBe(previous + 1);
      recordSoloVerdict({ techId: lesson.id, goalVersion: previous, passed: true });
      recordSoloVerdict({ techId: lesson.id, goalVersion: previous, passed: true });
    }
    // A lesson whose goal did not change keeps its results.
    recordSoloVerdict({ techId: shadowWaves.id, goalVersion: shadowWaves.goalVersion, passed: true });
    const listed = listTechs(TECHS, 'yama_p3');
    for (const [lesson] of PREVIOUS) {
      expect(loadTechProgress(lesson.id, lesson.goalVersion), lesson.id).toBeNull();
      expect(listed.find((tech) => tech.id === lesson.id)?.progress, lesson.id).toBeNull();
    }
    expect(listed.find((tech) => tech.id === shadowWaves.id)?.progress).toEqual({
      goalVersion: shadowWaves.goalVersion,
      attempts: 1,
      successes: 1,
    });
    const [[lesson]] = PREVIOUS;
    expect(recordSoloVerdict({ techId: lesson.id, goalVersion: lesson.goalVersion, passed: false })).toEqual({
      goalVersion: lesson.goalVersion,
      attempts: 1,
      successes: 0,
    });
  });
});
