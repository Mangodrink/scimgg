// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isCoreEvent } from '../../../../core/events/types';
import type { MechanicsConfig } from '../../../../types/simulation';
import { setStorageNamespace } from '../../../../util/storage';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import { exampleTake, runAttempt, scriptedPerformer, takeWithoutTip, tipPerformer } from '../../../driver';
import type { Sample, Take, Tech } from '../../../model';
import { loadTechProgress, recordSoloVerdict } from '../../../progress';
import { retainSample } from '../../../sample';
import { listTechs } from '../../../sessionView';
import { variationsOf } from '../../../tech';
import { phase3 } from '../binding';
import stepOut, { INSIDE, OUTSIDE } from '../melee-step-out.tech';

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

/** The lesson's world with its mechanics changed. */
function withMechanics(world: Tech, change: Partial<MechanicsConfig>): Tech {
  const mechanics = { ...world.situation.baseline.mechanics, ...change };
  return { ...world, situation: { ...world.situation, baseline: { ...world.situation.baseline, mechanics } } };
}

/** Yama's attacks in a run through tick `to`: `[start tick, kind]`, and the ticks the learner's step-out clicks land before. */
function attacks(world: Tech, take: Take, to = 80) {
  const starts: [number, string][] = [];
  const samples: Sample[] = [];
  runAttempt(engineFor(world), world, scriptedPerformer(take, world), ({ sample }) => {
    if (sample.tick > to) return;
    samples.push(retainSample(sample));
    for (const event of sample.events) {
      if (isCoreEvent(event, 'attack_started') && event.sourceId === 'yama')
        starts.push([sample.tick, event.attackKind]);
    }
  });
  return { starts, samples };
}

const [shadow, fire] = variationsOf(stepOut);
const example = exampleTake(shadow);
/** The example with no step out and no step back in: the learner stays next to him. */
const staysIn: Take = Object.fromEntries(
  Object.entries(example).map(([section, inputs]) => [section, inputs.filter((input) => input.input.kind !== 'walk')]),
);

/**
 * The drill's practice option (`yamaAttackOnShadowCrashBeats`): with Shadow Crash off, a beat he
 * would spend on a Shadow Crash brings a standard attack too. Off, the fight is as it always was.
 */
describe('an attack on every beat, for the melee drill', () => {
  it('answers every step out with a magic or ranged attack, seven ticks apart, alternating each time', () => {
    const { starts } = attacks(shadow, example);
    expect(starts.map(([tick]) => tick)).toEqual([5, 12, 19, 26, 33, 40, 47, 54, 61, 68, 75]);
    expect(starts.map(([, kind]) => kind)).toEqual(
      starts.map((_, index) => (index % 2 === 0 ? 'range_shadow' : 'magic_fire')),
    );
    expect(attacks(fire, exampleTake(fire)).starts[0]).toEqual([5, 'magic_fire']);
  });

  it('is off unless asked for: the same fight without it leaves the Shadow Crash beats empty and the order alone', () => {
    const off = withMechanics(shadow, { yamaAttackOnShadowCrashBeats: false });
    const unset = withMechanics(shadow, { yamaAttackOnShadowCrashBeats: undefined });
    // Beats on 4, 25 and 53 are Shadow Crash beats of the first cycle, and 74 the first of the second.
    const expected = [12, 19, 33, 40, 47, 61, 68];
    for (const world of [off, unset]) {
      const { starts } = attacks(world, example);
      expect(starts.map(([tick]) => tick)).toEqual(expected);
      // The alternation swaps once per cast and a beat with none leaves it alone.
      expect(starts.map(([, kind]) => kind)).toEqual(
        starts.map((_, index) => (index % 2 === 0 ? 'range_shadow' : 'magic_fire')),
      );
    }
  });

  it('changes nothing while Shadow Crash is on: those beats are the Shadow Crash', () => {
    const crashOn = (asked: boolean) =>
      attacks(withMechanics(shadow, { fireballs: true, yamaAttackOnShadowCrashBeats: asked }), example).starts;
    expect(crashOn(true)).toEqual(crashOn(false));
    expect(crashOn(true).map(([tick]) => tick)).not.toContain(26);
  });

  it('next to him he swings his axe on every beat, with or without it', () => {
    for (const world of [shadow, withMechanics(shadow, { yamaAttackOnShadowCrashBeats: false })]) {
      // In melee range from the step in on tick 5: every beat from the one on 11 is a swing.
      const { starts } = attacks(world, staysIn);
      expect(starts.filter(([tick]) => tick >= 12)).toEqual(
        [12, 19, 26, 33, 40, 47, 54, 61, 68, 75].map((tick) => [tick, 'melee_crush']),
      );
    }
  });
});

/**
 * The tip is a count: from the phase's first beat, the click on the tick before every seventh. He
 * picks his attack on the beat from where the learner stands once that tick has moved them; the
 * swing is first seen the tick after and lands the tick after that.
 */
describe('the melee tip, by counting alone', () => {
  const tip = phase3.tips.melee;

  it('is the lesson played clean with every step out made by the count, in every world', () => {
    for (const world of variationsOf(stepOut)) {
      expect(
        Object.values(takeWithoutTip(world, tip))
          .flat()
          .some((input) => input.input.kind === 'walk'),
      ).toBe(false);
      const attempt = runAttempt(engineFor(world), world, tipPerformer(world, tip));
      expect(attempt.verdict, world.id).toMatchObject({ passed: true });
      const reminded = attempt.cycles.flatMap((cycle) =>
        (cycle.report?.reminders ?? []).filter((each) => each.count > 0),
      );
      expect(reminded).toEqual([]);
    }
  });

  it('clicks two ticks before each swing would show, and reads nothing of what he is doing', () => {
    const { samples } = attacks(shadow, example, 40);
    const clicked = samples.flatMap((sample) => (tip.follow(sample).length > 0 ? [sample.tick] : []));
    // The beats after the step in are on 11, 18, 25, 32 and 39; the swing would show the tick after each.
    expect(clicked).toEqual([10, 17, 24, 31, 38]);
    for (const sample of samples) {
      // The same answer with every event and all of his attack state taken away: only the tick and the tiles.
      const blind = {
        ...sample,
        events: [],
        state: { ...sample.state, damageHistory: [], encounter: null },
      } as unknown as Sample;
      expect(tip.follow(blind)).toEqual(tip.follow(sample));
      const [step] = tip.follow(sample);
      if (step !== undefined) expect(step).toEqual({ kind: 'walk', to: OUTSIDE });
    }
    // Out of melee range there is nothing to step out of.
    const out = samples.find((sample) => sample.tick === 10)!;
    expect(tip.follow({ ...out, state: { ...out.state, playerPosition: OUTSIDE } } as Sample)).toEqual([]);
    expect(out.state.playerPosition).toEqual(INSIDE);
  });

  it('a click a tick later is too late, and a mistake does not move his count', () => {
    // Never stepping out: he swings on the tick after each beat, and the beats stay where they were.
    const { starts } = attacks(shadow, staysIn);
    expect(starts.filter(([, kind]) => kind === 'melee_crush').map(([tick]) => tick % 7)).toEqual(
      starts.filter(([, kind]) => kind === 'melee_crush').map(() => 12 % 7),
    );
    // Stepping out on the beat itself instead of the tick before it: he has already picked the axe.
    const late: Take = Object.fromEntries(
      Object.entries(example).map(([section, inputs]) => [
        section,
        inputs.map((input) =>
          input.input.kind === 'walk' ||
          (input.input.kind === 'action' && input.input.action.type === 'attackTarget' && input.beforeOffset > 10)
            ? { ...input, beforeOffset: input.beforeOffset + 1 }
            : input,
        ),
      ]),
    );
    expect(attacks(shadow, late, 20).starts).toContainEqual([12, 'melee_crush']);
  });
});

describe('results stored before the drill attacked on every beat', () => {
  it('load as nothing, and the next result starts the count again', () => {
    expect(stepOut.goalVersion).toBe(4);
    recordSoloVerdict({ techId: stepOut.id, goalVersion: 3, passed: true });
    expect(loadTechProgress(stepOut.id, stepOut.goalVersion)).toBeNull();
    expect(listTechs(TECHS, 'yama_p3').find((tech) => tech.id === stepOut.id)?.progress).toBeNull();
    expect(recordSoloVerdict({ techId: stepOut.id, goalVersion: stepOut.goalVersion, passed: true })).toEqual({
      goalVersion: 4,
      attempts: 1,
      successes: 1,
    });
  });
});
