import { describe, expect, it } from 'vitest';
import { TECHS } from '../../../catalog';
import type { Goal } from '../../../model';
import { topicOrder } from '../../../sessionView';

/**
 * The binding's policy for the checks its lessons share, wherever a lesson uses one: keeping up
 * attacks on Yama is advice, and everything that hits the learner is required. It reads every Yama
 * lesson there is, so a new one is covered without being listed. What a lesson's own checks require
 * is proved by that lesson's controls (a `failsOn` for a required check, a `passes` with `reminds`
 * for a reminder).
 */
const ALWAYS_A_REMINDER = ['stopped attacking', 'back on Yama'];
const ALWAYS_REQUIRED = [
  'unprotected attack',
  'Shadow Crash hit',
  'shadow wave hit',
  'void flare exploded',
  'axe swing',
];

const checks = (goal: Goal) => [...goal.avoid, ...goal.expect, ...goal.checkpoints];
const yamaChecks = TECHS.filter((tech) => tech.situation.encounter === 'yama_p3').flatMap((tech) =>
  tech.sections.flatMap((section) => checks(section.goal).map((check) => ({ tech, section, check }))),
);

describe("Yama's shared checks, required or reminder", () => {
  it('keeps attacking Yama as advice in every lesson that checks it', () => {
    const upkeep = yamaChecks.filter(({ check }) => ALWAYS_A_REMINDER.includes(check.name));
    expect(upkeep.length).toBeGreaterThan(0);
    for (const { tech, section, check } of upkeep) {
      expect(check.reminder, `${tech.id} / ${section.id} / ${check.name}`).toBeDefined();
    }
  });

  it('requires everything that hits the learner in every lesson that checks it', () => {
    const hits = yamaChecks.filter(({ check }) => ALWAYS_REQUIRED.includes(check.name));
    expect(hits.length).toBeGreaterThan(0);
    for (const { tech, section, check } of hits) {
      expect(check.reminder, `${tech.id} / ${section.id} / ${check.name}`).toBeUndefined();
    }
  });

  it('words every reminder as advice: a sentence of its own, never the name of the check', () => {
    for (const { tech, check } of yamaChecks) {
      if (check.reminder === undefined) continue;
      expect(check.reminder.advice, `${tech.id} / ${check.name}`).toMatch(/^[A-Z].*\.$/);
      expect(check.reminder.advice).not.toContain(check.name);
    }
  });
});

/**
 * Where a miss points: the lesson that practices the missed mechanic on its own (`practicedIn`). The
 * catalog contract checks each id exists in this fight; this pins which mechanic points where.
 */
describe("Yama's topics", () => {
  // The fight's teaching order, as the path introduces the mechanics: the binding's fact, not the files' order.
  it('are declared in the order the path teaches them, and every topic a lesson uses is declared', () => {
    expect(topicOrder(TECHS, 'yama_p3')).toEqual(['Shadow Crash', 'Shadow waves', 'Void flares', 'Melee']);
    const used = new Set(
      TECHS.flatMap((tech) => (tech.situation.encounter === 'yama_p3' && tech.topic ? [tech.topic] : [])),
    );
    expect([...used].filter((topic) => !topicOrder(TECHS, 'yama_p3').includes(topic))).toEqual([]);
  });
});

describe("Yama's shared checks, and the lesson that practices each alone", () => {
  const PRACTICED_IN: Record<string, string> = {
    'unprotected attack': 'yama-mage-prayers',
    'right prayer for magic and ranged': 'yama-mage-prayers',
    'Shadow Crash hit': 'yama-crash-read',
    'shadow wave hit': 'yama-shadow-waves',
    'void flare exploded': 'yama-flare-pair',
    'a flare took two casts': 'yama-flare-pair',
  };

  it('points each shared mechanic at one lesson, wherever a lesson checks it', () => {
    for (const { tech, section, check } of yamaChecks) {
      if (check.name in PRACTICED_IN) {
        expect(check.practicedIn, `${tech.id} / ${section.id} / ${check.name}`).toBe(PRACTICED_IN[check.name]);
      }
    }
    // Each target is a lesson of this fight, and checks its own mechanic itself.
    for (const [check, id] of Object.entries(PRACTICED_IN)) {
      const target = TECHS.find((tech) => tech.id === id);
      expect(target?.situation.encounter, `${check} -> ${id}`).toBe('yama_p3');
    }
  });

  // A lesson is only offered for a mechanic it has: the one-mechanic lessons have one each, so a prayer
  // miss can offer nothing but the prayer lesson, wherever it happens.
  it('offers only a lesson in which the missed mechanic is live', () => {
    const MECHANIC = {
      'unprotected attack': 'yamaMageRange',
      'right prayer for magic and ranged': 'yamaMageRange',
      'Shadow Crash hit': 'fireballs',
      'shadow wave hit': 'waves',
      'void flare exploded': 'voidFlares',
      'a flare took two casts': 'voidFlares',
    } as const;
    expect(Object.keys(MECHANIC).sort()).toEqual(Object.keys(PRACTICED_IN).sort());
    const offered = yamaChecks.filter(({ check }) => check.practicedIn !== undefined);
    expect(offered.length).toBeGreaterThan(0);
    for (const { tech, check } of offered) {
      const target = TECHS.find((each) => each.id === check.practicedIn)!;
      const live = target.situation.baseline.mechanics ?? {};
      expect(live[MECHANIC[check.name as keyof typeof MECHANIC]], `${tech.id}: ${check.name} -> ${target.id}`).toBe(
        true,
      );
    }
    // A prayer miss: "Switch prayers", from every lesson that can have one.
    const prayer = offered.filter(({ check }) => MECHANIC[check.name as keyof typeof MECHANIC] === 'yamaMageRange');
    expect(new Set(prayer.map(({ check }) => check.practicedIn))).toEqual(new Set(['yama-mage-prayers']));
    // And no lesson without his attacks checks a prayer at all.
    for (const { tech, check } of yamaChecks) {
      if (tech.situation.baseline.mechanics?.yamaMageRange === false) {
        expect(MECHANIC[check.name as keyof typeof MECHANIC], `${tech.id}: ${check.name}`).not.toBe('yamaMageRange');
      }
    }
  });

  it('leaves a mechanic checked only in its own lesson pointing nowhere', () => {
    const elsewhere = yamaChecks.filter(
      ({ check }) => check.practicedIn !== undefined && !(check.name in PRACTICED_IN),
    );
    expect(elsewhere.map(({ tech, check }) => `${tech.id}: ${check.name}`)).toEqual([]);
  });
});
