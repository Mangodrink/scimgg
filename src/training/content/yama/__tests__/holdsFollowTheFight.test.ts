// @vitest-environment happy-dom

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isCoreEvent } from '../../../../core/events/types';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { displacedRuns } from '../../../__tests__/displaced';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import type { Sample, TakeInput, Tech } from '../../../model';
import { retainSample } from '../../../sample';
import { TrainingSession } from '../../../session';
import { variationsOf, walkTo } from '../../../tech';
import { phase3 } from '../binding';
import crashRead from '../crash-read.tech';
import flarePair from '../flare-pair.tech';
import mageFlares from '../mage-flares.tech';
import stepOut, { OUTSIDE } from '../melee-step-out.tech';
import shadowWaves from '../shadow-waves.tech';

// The flare lessons are played on the game's item stats, as the app plays them.
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (itemStatsAvailable()) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);

function guided(lesson: Tech) {
  const host = new FakeHost(engineFor(variationsOf(lesson)[0], itemStats));
  const session = new TrainingSession<FakeFrame>(lesson, host, 'guided', { pickVariation: () => 0 });
  return { host, session, view: () => session.getSnapshot() };
}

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

const chebyshev = (a: readonly number[], b: readonly number[]) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/**
 * A tip is shown with a hold only where it is true of the learner's situation: its rule, followed
 * from where they stand, is what answers. The contract (`displacedLearner.test.ts`) follows every tip
 * shown with a ground-click hold; this pins where Yama's are shown and where they are declined.
 */
describe('a tip beside a hold is true of where the learner stands', () => {
  it('the waves tip: on a tile where one step works, never off it', async () => {
    const WAVES = 'Four tiles away: click toward it.';
    const steps = (await displacedRuns(shadowWaves, 0, null))
      .flatMap((run) => run.tells)
      .filter((tell) => tell.kind === 'held' && /^Wave:/.test(tell.words ?? ''));
    const on = steps.filter((tell) => tell.away === 'same tile');
    const off = steps.filter((tell) => tell.away !== 'same tile');
    expect(on.length).toBeGreaterThan(0);
    expect(off.length).toBeGreaterThan(0);
    expect(new Set(on.map((tell) => tell.tip))).toEqual(new Set([WAVES]));
    // Held off the middle tile: a run through, or a step from another tile of its column. The tip only where one step toward it is what answers.
    for (const tell of off) {
      const oneStepToward =
        tell.marker !== null && tell.marker[0] === tell.learner[0] && tell.marker[1] === tell.learner[1] - 1;
      if (!oneStepToward) expect(tell.tip, `tick ${tell.tick} from ${tell.learner}`).toBeNull();
    }
    expect(off.some((tell) => tell.tip === null)).toBe(true);
  }, 120_000);

  it('the Shadow Crash tip: where one step to the side answers, not where the answer is further off', async () => {
    const CRASH = 'Step one tile to the side of the line of fireballs.';
    const holds = (await displacedRuns(crashRead, 0, null))
      .flatMap((run) => run.tells)
      .filter((tell) => tell.kind === 'held');
    const beside = holds.filter((tell) => chebyshev(tell.marker!, tell.learner) === 1);
    const further = holds.filter((tell) => chebyshev(tell.marker!, tell.learner) > 1);
    expect(beside.length).toBeGreaterThan(0);
    expect(further.length).toBeGreaterThan(0);
    expect(new Set(further.map((tell) => tell.tip))).toEqual(new Set([null]));
    // Standing on the center fireball's tile, the marker is the tip's own step.
    expect(beside.filter((tell) => tell.tip === CRASH).length).toBeGreaterThan(0);
    for (const tell of beside) if (tell.tip !== null) expect(tell.taught, `tick ${tell.tick}`).toBe(true);
  }, 120_000);
});

/**
 * The step out before his swing: he picks his attack on the beat, so Guided holds on the tick before
 * it, the last on which a click still has the learner out of melee range when he picks, with the
 * marker and the count as its tip. Nothing in the hold waits to see the attack.
 */
describe('the step out before he attacks, held while it still works', () => {
  it('holds on the tick before he picks his attack, two before the swing would show, and says before', async () => {
    const { host, session, view } = guided(stepOut);
    const swings: number[] = [];
    host.subscribe((event) => {
      if (event.type !== 'tick') return;
      for (const each of event.sample.events) {
        if (isCoreEvent(each, 'attack_started') && each.sourceId === 'yama' && each.attackKind === 'melee_crush') {
          swings.push(event.sample.tick);
        }
      }
    });
    await host.settle();
    session.start();
    const holds: { tick: number; prompt: string; tip: string | null; marker: readonly number[] | null }[] = [];
    while (holds.filter((hold) => hold.marker !== null).length < 3) {
      host.tickUntil(() => view().guided?.state !== 'between', 30);
      const hold = view().guided!.hold!;
      holds.push({
        tick: hold.tick,
        prompt: hold.prompt,
        tip: hold.tip ?? null,
        marker: view().stepMarks?.[0]?.step ?? null,
      });
      for (const input of session.getHeldInputs() ?? []) {
        const mark = view().stepMarks?.[0];
        host.learner(input.aim !== undefined && mark !== undefined ? walkTo(mark.step) : input.input);
      }
    }
    // His beats are on 11, 18 and 25; a swing would first show on 12, 19 and 26.
    expect(holds.filter((hold) => hold.marker !== null)).toEqual(
      [10, 17, 24].map((tick) => ({
        tick,
        prompt: 'Before he swings: step out of melee range.',
        tip: 'Next to him, Yama swings every 7 ticks: step out 2 ticks before.',
        marker: OUTSIDE,
      })),
    );
    // Following the holds, he never picks the axe.
    host.ticks(3);
    expect(swings).toEqual([]);
    session.exit();
  });
});

/**
 * A hold is only for inputs that can be made on one tick. The click back on Yama waits while a flare
 * of the pair stands, and for a learner who is late to the flares it comes due on the tell of the next
 * Shadow Crash step. Asked for together, the click on Yama is taken and then no step is: the step is
 * judged by where it takes the learner, and a click on a target before it decides that instead.
 */
describe('a click on Yama that comes due on the tell of a Shadow Crash step', () => {
  const withStats = it.skipIf(!itemStatsAvailable());

  withStats('holds for the step alone, takes the marked tile, and asks for the click on the next tell', async () => {
    const { host, session, view } = guided(mageFlares);
    await host.settle();
    session.start();
    const holds: { tick: number; asks: string[] }[] = [];
    // Follows every hold as asked (a ground click by its marker), and walks far west before the first cycle's flares.
    for (let ran = 0; ran < 400 && (view().tick ?? 0) < 152; ran++) {
      if (view().tick === 118) {
        const [x, y] = host.engine.getState().playerPosition;
        host.learner(walkTo([x - 18, y]));
      }
      host.tick();
      if (view().phase !== 'holding') continue;
      const hold = view().guided!.hold!;
      holds.push({ tick: hold.tick, asks: hold.steps.map((step) => step.text) });
      for (const input of session.getHeldInputs() ?? []) {
        const mark = view().stepMarks?.[0];
        host.learner(input.aim !== undefined && mark !== undefined ? walkTo(mark.step) : input.input);
        // Every input the hold asks for is one it takes.
        expect(
          view().guided?.hold?.wrong ?? null,
          `tick ${hold.tick}: ${hold.steps.map((step) => step.text)}`,
        ).toBeNull();
      }
      expect(view().phase, `the hold of tick ${hold.tick} is answered`).toBe('live');
    }
    const at = holds.findIndex((hold) => hold.tick === 147);
    expect(holds[at].asks).toEqual([expect.stringMatching(/^Fireballs .*: step to either side\.$/)]);
    // Asked again on each tell after it: the flare still stands on 148 (the binding has it wait), and is dead on 149.
    expect(holds[at + 1]).toEqual({ tick: 149, asks: ['Attack Yama again.'] });
    expect(host.stagedLog).toContainEqual({ beforeTick: 150, input: phase3.attackYama });
    session.exit();
  });
});

/** A hold asks only for what is not already so, like the prayer holds for a prayer that is already on. */
describe('a hold does not ask for what is already done', () => {
  const withStats = it.skipIf(!itemStatsAvailable());

  withStats('Mark of Darkness already active at the start: only the attack on Yama is held for', async () => {
    const { host, session, view } = guided(mageFlares);
    await host.settle();
    session.start();
    // Cast by the learner on their own, before anything asks.
    host.learner(phase3.markOfDarkness);
    host.tickUntil(() => view().guided?.state !== 'between', 20);
    expect(host.engine.getState().markOfDarknessActive).toBe(true);
    expect(view().guided?.hold?.steps.map((step) => step.text)).toEqual(['Attack Yama.']);
    expect(view().guided?.skipped).toMatchObject({
      kind: 'satisfied',
      prompt: 'Start: Mark of Darkness.',
      reason: 'Mark of Darkness is already active.',
    });
    session.exit();
  });

  withStats('Mark of Darkness already active when the flares appear: the first hold is the flare', async () => {
    const { host, session, view } = guided(flarePair);
    await host.settle();
    session.start();
    host.learner(phase3.markOfDarkness);
    const skips: string[] = [];
    session.subscribe(() => {
      const skipped = view().guided?.skipped;
      if (skipped && !skips.includes(skipped.reason)) skips.push(skipped.reason);
    });
    host.tickUntil(() => view().guided?.state !== 'between', 30);
    expect(view().guided?.hold?.prompt).toBe('Flare: attack it.');
    expect(skips).toEqual(['Mark of Darkness is already active.']);
    session.exit();
  });

  withStats('without it, the hold asks for it, with its tip', async () => {
    const { host, session, view } = guided(flarePair);
    await host.settle();
    session.start();
    host.tickUntil(() => view().guided?.state !== 'between', 30);
    expect(view().guided?.hold).toMatchObject({
      prompt: 'Flares: Mark of Darkness.',
      tip: 'Mark of Darkness before your first cast.',
    });
    session.exit();
  });

  it('a flare the learner is already attacking is not asked for again', () => {
    // The pair as the lesson's fight has it once both can be clicked.
    const [world] = variationsOf(flarePair);
    const samples: Sample[] = [];
    runAttempt(engineFor(world), world, scriptedPerformer({}, world), ({ sample }) =>
      samples.push(retainSample(sample)),
    );
    const tell = samples.find(
      (sample) =>
        sample.state.npcs.filter((npc) => npc.archetypeId === 'voidflare' && npc.alive).length === 2 &&
        sample.tick >= 64,
    )!;
    const [first, second] = tell.state.npcs.filter((npc) => npc.archetypeId === 'voidflare').map((npc) => npc.id);
    const asked = exampleTake(world).pair.find((input) => input.decision === 'Other flare: attack it.')!;
    const click = (targetId: string): TakeInput => ({ kind: 'action', action: { type: 'attackTarget', targetId } });
    const applies = (attackTarget: string | null) =>
      world.guidance?.applies?.({
        sectionId: 'pair',
        cycle: 1,
        offset: asked.beforeOffset,
        input: asked,
        resolved: click(second),
        sample: { ...tell, state: { ...tell.state, attackTarget } } as Sample,
        variation: null,
      });
    expect(applies(second)).toEqual({ kind: 'satisfied', reason: 'You are already attacking that flare.' });
    // On Yama, it is asked for; on the other flare with no cast left yet, it waits for that cast.
    expect(applies('yama')).toBeUndefined();
    expect(applies(first)).toEqual({ kind: 'later' });
  });
});
