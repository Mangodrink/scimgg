import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exampleTake, type Performer, runAttempt, scriptedPerformer } from '../driver';
import type { CycleResult, JudgeUpdate } from '../judge';
import type { Sample, Take } from '../model';
import prayerSwitchControls from './fixtures/yama/prayer-switch.controls';
import prayerSwitch from './fixtures/yama/prayer-switch.tech';
import waveLaneControls from './fixtures/yama/wave-lane.controls';
import waveLane from './fixtures/yama/wave-lane.tech';
import { engineFor, saveArena } from './testEngine';

/** Engine facts behind the fixture Yama Techs, beyond the verdicts their controls pin. */

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

function control(set: typeof waveLaneControls, name: string): Take {
  const found = set.controls.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`no control '${name}'`);
  return found.take;
}

function waveHits(take: Take): { hits: number[]; attempt: ReturnType<typeof runAttempt> } {
  const hits: number[] = [];
  const attempt = runAttempt(
    engineFor(waveLane),
    waveLane,
    scriptedPerformer(take),
    ({ sample }: { sample: Sample }) => {
      for (const hit of sample.state.damageHistory) {
        if (hit.tick === sample.tick && hit.targetId === 'player' && hit.source === 'Waves') hits.push(hit.tick);
      }
    },
  );
  return { hits, attempt };
}

describe('yama-prayer-switch', () => {
  it('starts on the ranged tell on tick 19 and passes on the hit on tick 22', () => {
    const attempt = runAttempt(engineFor(prayerSwitch), prayerSwitch, scriptedPerformer(exampleTake(prayerSwitch)));
    expect(attempt.cycles.map((cycle) => cycle.startTick)).toEqual([19]);
    expect(attempt.verdict).toEqual({ passed: true, tick: 22 });
  });

  it('explains a late switch in player terms, keeping the ticks in the verdict', () => {
    const take = control(prayerSwitchControls, 'switch before tick 23, after the hit');
    const { verdict } = runAttempt(engineFor(prayerSwitch), prayerSwitch, scriptedPerformer(take));
    expect(verdict).toMatchObject({
      passed: false,
      tick: 22,
      reason:
        "Yama's ranged attack landed without Protect from Missiles, 3 ticks after its tell. Switch as soon as you see the ranged tell.",
    });
  });
});

describe('yama-wave-lane', () => {
  it('locks each cycle on the lead wave of a full group and takes no hit with the example', () => {
    const { hits, attempt } = waveHits(exampleTake(waveLane));
    expect(hits).toEqual([]);
    expect(attempt.cycles.map((cycle) => [cycle.startTick, cycle.verdict])).toEqual([
      [99, { passed: true, tick: 169 }],
      [169, { passed: true, tick: 239 }],
      [239, { passed: true, tick: 309 }],
    ]);
  });

  it('names the lane in player terms: the home tile and the markers, never a tick or a coordinate', () => {
    const [section] = waveLane.sections;
    const copy = [section.start.name, ...section.goal.checkpoints.map((checkpoint) => checkpoint.miss)];
    expect(copy).toEqual([
      'the lead shadow wave reaching the second marker',
      'You did not cross the first wave onto the first marker. Wait on the home tile and step onto the first marker as that wave passes.',
      'You did not cross the second wave onto the second marker. Wait on the first marker and step onto the second marker as that wave passes.',
      'You did not cross the third wave onto the third marker. Wait on the second marker and step onto the third marker as that wave passes.',
      'You did not return to the home tile after the last wave passed.',
    ]);
    for (const text of copy) expect(text).not.toMatch(/\d/);
  });

  it('marks the lane: home and the three markers', () => {
    expect(waveLane.places).toEqual([
      [30, 40],
      [30, 38],
      [30, 36],
      [30, 34],
    ]);
  });

  it('judges each crossing against its own wave, and lets the return run to the next group', () => {
    // Wave k lights its marker on offsets 1, 14 and 20, and the tile before it one tick later.
    expect(waveLane.sections[0].goal.checkpoints.map(({ name, fact, window }) => [name, fact, window])).toEqual([
      ['crossing 1 onto [30,38]', { kind: 'moved', actor: 'player', from: [30, 40], to: [30, 38] }, [1, 2]],
      ['crossing 2 onto [30,36]', { kind: 'moved', actor: 'player', from: [30, 38], to: [30, 36] }, [14, 15]],
      ['crossing 3 onto [30,34]', { kind: 'moved', actor: 'player', from: [30, 36], to: [30, 34] }, [20, 21]],
      ['return to [30,40]', { kind: 'tile', actor: 'player', tile: [30, 40] }, [23, 70]],
    ]);
    expect(waveLane.sections[0].goal.within).toBe(70);
  });

  it('takes nine standing still, failing each cycle on its first', () => {
    const { hits, attempt } = waveHits({});
    expect(hits).toEqual([101, 115, 122, 171, 185, 192, 241, 255, 262]);
    expect(attempt.cycles.map((cycle) => cycle.verdict?.passed === false && cycle.verdict.tick)).toEqual([
      101, 171, 241,
    ]);
  });

  it('takes one per cycle when the first crossing is a tick late', () => {
    expect(waveHits(control(waveLaneControls, 'first crossing a tick late')).hits).toEqual([101, 171, 241]);
  });

  it('fails the rushed take on its second crossing in every cycle, though it takes no hit', () => {
    const { hits, attempt } = waveHits(control(waveLaneControls, 'rushed through the markers and out of the lane'));
    expect(hits).toEqual([]);
    expect(
      attempt.cycles.map((cycle) =>
        cycle.verdict?.passed === false ? [cycle.verdict.evidence, cycle.verdict.tick] : null,
      ),
    ).toEqual([
      ['crossing 2 onto [30,36]', 114],
      ['crossing 2 onto [30,36]', 184],
      ['crossing 2 onto [30,36]', 254],
    ]);
  });

  it('fails a third marker reached late from outside the lane on its crossing, though it takes no hit', () => {
    const tiles = new Map<number, readonly number[]>();
    const engine = engineFor(waveLane);
    const take = control(waveLaneControls, 'third marker visited late from outside the lane');
    const attempt = runAttempt(engine, waveLane, scriptedPerformer(take), ({ sample }) => {
      tiles.set(sample.tick, [...sample.state.playerPosition]);
    });
    expect(tiles.get(119)).toEqual([28, 36]);
    const onThird = [...tiles].filter(([, tile]) => tile[0] === 30 && tile[1] === 34).map(([tick]) => tick);
    expect(onThird[0]).toBe(143);
    expect(
      attempt.cycles.map((cycle) => cycle.verdict?.passed === false && [cycle.verdict.evidence, cycle.verdict.tick]),
    ).toEqual([
      ['crossing 3 onto [30,34]', 120],
      ['crossing 3 onto [30,34]', 190],
      ['crossing 3 onto [30,34]', 260],
    ]);
    expect(waveHits(take).hits).toEqual([]);
  });

  it("passes a return that lands on the next group's first sample, with no hit", () => {
    const take = control(waveLaneControls, 'return clicked 68 ticks in');
    const { hits, attempt } = waveHits(take);
    expect(hits).toEqual([]);
    expect(attempt.verdict).toEqual({ passed: true, tick: 309 });
  });
});

describe('yama-wave-lane in open-ended practice', () => {
  /** Plays `take(cycle)` for each cycle and stops once `cycles` cycles have closed. */
  function practice(take: (cycle: number) => Take, cycles: number) {
    const closed: CycleResult[] = [];
    const updates: JudgeUpdate[] = [];
    const scripted = new Map<number, Performer>();
    const performer: Performer = (context) => {
      const cycle = context.position?.cycle ?? 0;
      if (!scripted.has(cycle)) scripted.set(cycle, scriptedPerformer(take(cycle)));
      return scripted.get(cycle)!(context);
    };
    const attempt = runAttempt(
      engineFor(waveLane),
      waveLane,
      performer,
      ({ update }) => {
        updates.push(update);
        closed.push(...update.closed);
      },
      { stopWhen: () => closed.length >= cycles },
    );
    return { attempt, closed, updates };
  }

  it('judges the example past its count, five groups for five passes', () => {
    const { attempt, closed, updates } = practice(() => exampleTake(waveLane), 5);
    expect(closed.map((cycle) => [cycle.cycle, cycle.startTick, cycle.verdict])).toEqual([
      [1, 99, { passed: true, tick: 169 }],
      [2, 169, { passed: true, tick: 239 }],
      [3, 239, { passed: true, tick: 309 }],
      [4, 309, { passed: true, tick: 379 }],
      [5, 379, { passed: true, tick: 449 }],
    ]);
    expect(updates.filter((update) => update.done)).toHaveLength(0);
    // The caller's stop interrupts the sixth, which opened on the fifth's boundary sample.
    expect(attempt.cycles.at(-1)).toEqual({
      sectionId: 'cross-and-return',
      cycle: 6,
      startTick: 449,
      verdict: null,
      report: null,
    });
    expect(attempt.endTick).toBe(449);
  });

  it('keeps going while idle, failing each group on its first wave', () => {
    const { closed, updates } = practice(() => ({}), 5);
    expect(closed.map((cycle) => cycle.verdict?.passed === false && [cycle.verdict.kind, cycle.verdict.tick])).toEqual([
      ['hazard', 101],
      ['hazard', 171],
      ['hazard', 241],
      ['hazard', 311],
      ['hazard', 381],
    ]);
    expect(closed[4].verdict).toMatchObject({
      evidence: 'shadow wave hit',
      tick: 381,
      reason: 'A shadow wave hit you on the home tile. Run to the next marker when the wave is four tiles ahead.',
    });
    // Each miss is reported live, on its own tick, without ending the attempt.
    expect(
      updates.filter((update) => update.decided?.passed === false).map((update) => [update.tick, update.done]),
    ).toEqual([
      [101, false],
      [171, false],
      [241, false],
      [311, false],
      [381, false],
    ]);
  });

  it('fails a missed group and passes the next one played right', () => {
    const { closed, updates } = practice((cycle) => (cycle === 2 ? {} : exampleTake(waveLane)), 3);
    expect(closed.map((cycle) => cycle.verdict?.passed)).toEqual([true, false, true]);
    expect(closed[1].verdict).toMatchObject({ kind: 'hazard', tick: 171 });
    expect(updates.some((update) => update.done)).toBe(false);
  });
});
