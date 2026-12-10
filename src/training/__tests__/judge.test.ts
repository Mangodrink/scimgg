import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../core/events/types';
import { PrayerType, type SimulationState } from '../../types/simulation';
import { type JudgeUpdate, practicesOpenEnded, TechJudge } from '../judge';
import type { Baseline, Goal, Hazard, Measure, Opportunity, Outcome, Sample, Section, Signal, Tech } from '../model';
import { attackStarted, movedTo, onTile, prayerActive, tech } from '../tech';

/**
 * Sequencing on synthetic samples: no encounter, so these pin the judge's rules, including the
 * cycle shapes (a beat with no boss attack, 4:1-style counts, entry) no shipped Tech uses yet.
 */

let eventId = 0;
function event(tick: number, type: string, fields: Record<string, unknown> = {}): GameEvent {
  eventId += 1;
  return { eventId, tick, type, ...fields };
}

function sample(tick: number, events: readonly GameEvent[] = [], state: Partial<SimulationState> = {}): Sample {
  return {
    tick,
    events,
    walkHeld: false,
    walkTarget: null,
    state: {
      playerPosition: [0, 0],
      npcs: [],
      activePrayer: null,
      boostPrayers: [],
      independentPrayers: [],
      damageHistory: [],
      ...state,
    } as SimulationState,
  };
}

const beat: Opportunity = {
  name: 'the beat',
  within: 20,
  matches: ({ events }) => events.some((candidate) => candidate.type === 'beat'),
};
const orb: Opportunity = {
  name: 'the orb',
  within: 10,
  matches: ({ events }) => events.some((candidate) => candidate.type === 'orb'),
};
const phaseEnd: Signal = {
  name: 'the phase end',
  matches: ({ events }) => events.some((candidate) => candidate.type === 'phase_end'),
};
const marked: Outcome = {
  name: 'the mark',
  observe: ({ events }) => {
    const mark = events.find((candidate) => candidate.type === 'mark');
    if (mark === undefined) return null;
    return (mark as Record<string, unknown>).good ? { passed: true } : { passed: false, reason: 'bad mark' };
  },
};
const burned: Hazard = {
  name: 'burn',
  observe: ({ events, tick }) =>
    events.some((candidate) => candidate.type === 'burn') ? `burned on tick ${tick}` : null,
};

function goal(partial: Partial<Goal>): Goal {
  return { expect: [], avoid: [], checkpoints: [], within: 10, timeout: 'ran out', ...partial };
}

function drill(sections: readonly Section[], extra: Partial<Tech> = {}): Tech {
  return tech({
    id: 'synthetic',
    title: 'Synthetic',
    goalVersion: 1,
    evidence: ['docs/architecture/training.md'],
    situation: { encounter: 'synthetic', baseline: {} as Baseline, prefix: [], throughTick: 0 },
    sections,
    ...extra,
  });
}

/** `attack:<source>` is an attack start on the boss, `mark:good`/`mark:bad` a mark; anything else a bare event. */
function events(tick: number, types: readonly string[]): GameEvent[] {
  return types.map((type) =>
    type.startsWith('attack:')
      ? event(tick, 'attack_started', { sourceId: type.slice(7), targetId: 'boss', style: 'melee' })
      : type.startsWith('mark:')
        ? event(tick, 'mark', { good: type === 'mark:good' })
        : event(tick, type),
  );
}

/** Feeds ticks 1..last; `byTick[tick]` are that tick's events, `at[tick]` the player's tile. */
function judge(
  subject: Tech,
  last: number,
  byTick: Record<number, readonly string[]>,
  at: Record<number, readonly [number, number]> = {},
): TechJudge {
  const judged = new TechJudge(subject, 0);
  for (let tick = 1; tick <= last && !judged.done; tick++) {
    const tile = at[tick] ?? [0, 0];
    judged.observe(sample(tick, events(tick, byTick[tick] ?? []), { playerPosition: [tile[0], tile[1]] }));
  }
  return judged;
}

describe('TechJudge', () => {
  it('starts each cycle on its signal, though no attack comes with it, and judges each on its own', () => {
    const subject = drill([
      {
        id: 'rhythm',
        count: 2,
        start: beat,
        example: [],
        goal: goal({
          within: 5,
          checkpoints: [
            attackStarted({ source: 'player', target: 'boss' }, [1, 4], 'first attack missing'),
            attackStarted({ source: 'player', target: 'boss' }, [1, 4], 'second attack missing'),
          ],
        }),
      },
    ]);
    // Two attacks on one tick meet both checkpoints; one attack cannot meet two.
    const judged = judge(subject, 20, {
      2: ['beat'],
      3: ['attack:player', 'attack:player'],
      8: ['beat'],
      9: ['attack:player'],
    });
    const result = judged.result();
    expect(result.cycles).toEqual([
      {
        sectionId: 'rhythm',
        cycle: 1,
        startTick: 2,
        verdict: { passed: true, tick: 3 },
        report: expect.objectContaining({ passed: true }),
      },
      {
        sectionId: 'rhythm',
        cycle: 2,
        startTick: 8,
        verdict: expect.objectContaining({
          passed: false,
          tick: 12,
          kind: 'checkpoint',
          reason: 'second attack missing',
        }),
        report: expect.objectContaining({ passed: false }),
      },
    ]);
    expect(result.verdict).toMatchObject({ passed: false, tick: 12, cycle: 2 });
  });

  it('meets prayer and tile checkpoints in order, each state fact once per sample', () => {
    const subject = drill([
      {
        id: 'once',
        start: beat,
        example: [],
        goal: goal({
          checkpoints: [
            prayerActive(PrayerType.ProtectMelee, [1, 3], 'no melee prayer'),
            onTile([5, 5], [1, 3], 'boss never moved', 'boss'),
            onTile([5, 5], [1, 4], 'boss never moved twice', 'boss'),
          ],
        }),
      },
    ]);
    const judged = new TechJudge(subject, 0);
    const boss = (x: number) => ({ npcs: [{ id: 'boss', position: [x, 5] }] }) as unknown as Partial<SimulationState>;
    judged.observe(sample(1, events(1, ['beat'])));
    judged.observe(sample(2, [], { ...boss(5) }));
    judged.observe(sample(3, [], { ...boss(5), activePrayer: PrayerType.ProtectMelee }));
    judged.observe(sample(4, [], { ...boss(5) }));
    for (let tick = 5; tick <= 11; tick++) judged.observe(sample(tick));
    // The boss stood there on tick 2, before the prayer came up; tick 3 meets the prayer and one boss checkpoint.
    expect(judged.result().verdict).toEqual({ passed: true, tick: 4 });
  });

  it('lets a failure beat a pass on the same tick', () => {
    const subject = drill([
      { id: 'once', start: beat, example: [], goal: goal({ expect: [marked], avoid: [burned] }) },
    ]);
    const result = judge(subject, 20, { 1: ['beat'], 3: ['mark:good', 'burn'] }).result();
    expect(result.verdict).toMatchObject({ passed: false, tick: 3, kind: 'hazard', reason: 'burned on tick 3' });
  });

  it('holds a goal with hazards open until its window ends', () => {
    const subject = drill([
      { id: 'once', start: beat, example: [], goal: goal({ expect: [marked], avoid: [burned], within: 6 }) },
    ]);
    expect(judge(subject, 20, { 1: ['beat'], 2: ['mark:good'] }).result().verdict).toEqual({ passed: true, tick: 7 });
    expect(judge(subject, 20, { 1: ['beat'], 2: ['mark:good'], 6: ['burn'] }).result().verdict).toMatchObject({
      passed: false,
      tick: 6,
    });
  });

  it('closes and judges an undecided cycle before a new start, so re-locking keeps the miss', () => {
    const subject = drill([
      { id: 'rhythm', count: 2, start: beat, example: [], goal: goal({ expect: [marked], within: 10 }) },
    ]);
    const result = judge(subject, 30, { 1: ['beat'], 4: ['beat'], 6: ['mark:good'] }).result();
    expect(result.cycles.map(({ startTick, verdict }) => [startTick, verdict?.passed])).toEqual([
      [1, false],
      [4, true],
    ]);
    expect(result.verdict).toMatchObject({ passed: false, tick: 4, kind: 'timeout', cycle: 1 });
  });

  it('observes nothing before the first sample after the seek', () => {
    const subject = drill([{ id: 'once', start: beat, example: [], goal: goal({ expect: [marked] }) }]);
    const judged = new TechJudge(subject, 5);
    expect(() => judged.observe(sample(5, [event(5, 'beat')]))).toThrow(/expected sample 6, got 5/);
  });

  it('times out a start that never comes, naming the signal and the tick', () => {
    const subject = drill([{ id: 'once', start: beat, example: [], goal: goal({ expect: [marked] }) }]);
    const result = judge(subject, 40, {}).result();
    expect(result.verdict).toMatchObject({ passed: false, tick: 20, kind: 'timeout', evidence: 'the beat' });
    if (!result.verdict.passed) expect(result.verdict.reason).toBe('The beat did not come by tick 20.');
  });

  it('ends an until section on its signal, leaving an undecided cycle unjudged', () => {
    const subject = drill([
      {
        id: 'hold',
        start: beat,
        until: { signal: phaseEnd, within: 30, onTimeout: { passed: false, reason: 'the phase never ended' } },
        example: [],
        goal: goal({ expect: [marked] }),
      },
    ]);
    const ended = judge(subject, 40, { 1: ['beat'], 2: ['mark:good'], 11: ['beat'], 13: ['phase_end'] }).result();
    expect(ended.cycles.map((cycle) => cycle.verdict)).toEqual([{ passed: true, tick: 2 }, null]);
    expect(ended.verdict).toEqual({ passed: true, tick: 2 });
    const timedOut = judge(subject, 40, { 1: ['beat'], 2: ['mark:good'] }).result();
    expect(timedOut.verdict).toMatchObject({
      passed: false,
      tick: 30,
      kind: 'timeout',
      reason: 'the phase never ended',
    });
  });

  it('finds the rhythm through entry, then reports a later miss as a lost cycle', () => {
    const subject = drill(
      [{ id: 'rhythm', count: 2, start: beat, example: [], goal: goal({ expect: [marked], within: 5 }) }],
      {
        entry: {
          acquire: beat,
          corroborate: { ...onTile([3, 3], [1, 2], 'Not on the spot.') },
          example: [],
          withinCycles: 2,
          withinTicks: 30,
        },
      },
    );
    const judged = new TechJudge(subject, 0);
    const feed = (tick: number, types: readonly string[], at: readonly [number, number] = [0, 0]): void => {
      judged.observe(sample(tick, events(tick, types), { playerPosition: [at[0], at[1]] }));
    };
    feed(1, ['beat']);
    expect(judged.entry).toBe('finding');
    expect(judged.position).toEqual({ sectionId: 'entry', cycle: 1, startTick: 1, decided: false });
    feed(2, []);
    feed(3, []);
    feed(4, ['beat']);
    feed(5, [], [3, 3]);
    expect(judged.entry).toBe('in-cycle');
    feed(6, ['beat']);
    feed(7, ['mark:good']);
    for (let tick = 8; tick <= 11; tick++) feed(tick, []);
    feed(12, ['beat']);
    for (let tick = 13; tick <= 17 && !judged.done; tick++) feed(tick, []);
    expect(judged.entry).toBe('lost');
    expect(judged.result().cycles.map((cycle) => cycle.verdict?.passed)).toEqual([true, false]);
  });

  it('fails an entry that never corroborates within its cycles', () => {
    const subject = drill([{ id: 'rhythm', start: beat, example: [], goal: goal({ expect: [marked] }) }], {
      entry: {
        acquire: beat,
        corroborate: onTile([3, 3], [1, 2], 'Not on the spot.'),
        example: [],
        withinCycles: 2,
        withinTicks: 30,
      },
    });
    const result = judge(subject, 30, { 1: ['beat'], 5: ['beat'] }).result();
    expect(result.verdict).toMatchObject({ passed: false, tick: 7, kind: 'entry', sectionId: 'entry', cycle: 2 });
    if (!result.verdict.passed)
      expect(result.verdict.reason).toBe('Not on the spot. You did not find the rhythm in 2 cycles.');
  });

  it('fails an attempt the fight ends early', () => {
    const subject = drill([
      { id: 'rhythm', count: 2, start: beat, example: [], goal: goal({ expect: [marked], within: 3 }) },
    ]);
    const judged = judge(subject, 3, { 1: ['beat'], 2: ['mark:good'] });
    judged.fightEnded(3);
    expect(judged.result().verdict).toMatchObject({ passed: false, tick: 3, kind: 'fight-ended', cycle: 1 });
  });

  it('misses a checkpoint whose window closed while it waited behind an earlier one', () => {
    const subject = drill([
      {
        id: 'once',
        start: beat,
        example: [],
        goal: goal({
          checkpoints: [
            attackStarted({ source: 'player' }, [1, 3], 'no attack'),
            onTile([5, 5], [1, 1], 'not on the spot in time'),
          ],
        }),
      },
    ]);
    // Both first hold at offset 3: the tile's window (offset 1) had closed.
    const result = judge(subject, 20, { 1: ['beat'], 4: ['attack:player'] }, { 4: [5, 5] }).result();
    expect(result.verdict).toMatchObject({
      passed: false,
      tick: 2,
      kind: 'checkpoint',
      evidence: 'player on [5,5]',
      reason: 'not on the spot in time',
    });
  });

  it('meets a move only when it arrives inside its window, straight from its tile', () => {
    const lane = drill([
      {
        id: 'lane',
        start: beat,
        example: [],
        goal: goal({
          within: 10,
          checkpoints: [
            movedTo([0, 0], [0, 2], [2, 3], 'first move missed'),
            movedTo([0, 2], [0, 4], [5, 6], 'second move missed'),
          ],
        }),
      },
    ]);
    /** The player holds each listed tile until the next one; ticks 1..12, the beat on 1. */
    const verdict = (moves: Record<number, readonly [number, number]>) => {
      const at: Record<number, readonly [number, number]> = {};
      let tile: readonly [number, number] = [0, 0];
      for (let tick = 1; tick <= 12; tick++) at[tick] = tile = moves[tick] ?? tile;
      return judge(lane, 12, { 1: ['beat'] }, at).result().verdict;
    };
    // Window [2,3] is ticks 3-4, [5,6] ticks 6-7. Each destination is the next move's start.
    expect(verdict({ 3: [0, 1], 4: [0, 2], 6: [0, 4] })).toEqual({ passed: true, tick: 6 });
    expect(verdict({ 3: [0, 2], 6: [0, 3], 7: [0, 4] })).toEqual({ passed: true, tick: 7 });
    // Visiting the tile is not enough: a step off a shortest path loses the departure.
    expect(verdict({ 2: [1, 0], 3: [0, 2] })).toMatchObject({ passed: false, reason: 'first move missed', tick: 4 });
    expect(verdict({ 3: [0, 2], 4: [1, 2], 5: [0, 4] })).toMatchObject({
      passed: false,
      reason: 'second move missed',
      tick: 7,
    });
    // Nor is arriving early and waiting there into the window.
    expect(verdict({ 2: [0, 2] })).toMatchObject({ passed: false, reason: 'first move missed', tick: 4 });
  });

  it('reads ordered attack checkpoints in event order within a sample', () => {
    const subject = drill([
      {
        id: 'once',
        start: beat,
        example: [],
        goal: goal({
          checkpoints: [
            attackStarted({ source: 'a' }, [1, 1], 'A missing'),
            attackStarted({ source: 'b' }, [1, 1], 'B missing'),
          ],
        }),
      },
    ]);
    expect(judge(subject, 20, { 1: ['beat'], 2: ['attack:a', 'attack:b'] }).result().verdict).toEqual({
      passed: true,
      tick: 2,
    });
    expect(judge(subject, 20, { 1: ['beat'], 2: ['attack:b', 'attack:a'] }).result().verdict).toMatchObject({
      passed: false,
      tick: 2,
      evidence: 'b attack started',
    });
  });

  it('settles a last counted cycle at the next origin, before evidence from after it', () => {
    const subject = drill([
      {
        id: 'once',
        count: 1,
        start: beat,
        example: [],
        goal: goal({ checkpoints: [onTile([5, 5], [1, 10], 'not on the spot')] }),
      },
    ]);
    const result = judge(subject, 20, { 1: ['beat'], 3: ['beat'] }, { 4: [5, 5] }).result();
    expect(result.cycles).toEqual([
      {
        sectionId: 'once',
        cycle: 1,
        startTick: 1,
        verdict: expect.objectContaining({ passed: false, tick: 3, kind: 'timeout', evidence: 'the beat' }),
        // Cut short, not run out: the checkpoint's window was still open.
        report: expect.objectContaining({
          passed: false,
          complete: false,
          missed: [],
          ended: 'ran out The next cycle began at tick 3.',
        }),
      },
    ]);
  });

  it('gives the boundary sample to the closing cycle, and the next cycle what follows', () => {
    const subject = drill([
      {
        id: 'rhythm',
        count: 2,
        start: beat,
        example: [],
        goal: goal({ checkpoints: [onTile([5, 5], [1, 10], 'not on the spot')] }),
      },
    ]);
    const result = judge(subject, 20, { 1: ['beat'], 4: ['beat'] }, { 4: [5, 5] }).result();
    expect(result.cycles.map(({ startTick, verdict }) => [startTick, verdict?.passed, verdict?.tick])).toEqual([
      [1, true, 4],
      [4, false, 14],
    ]);
  });

  it("says when the attempt's result can no longer change: a failure, or a pass of the last cycle it judges", () => {
    const twoSections = drill([
      { id: 'first', start: beat, example: [], goal: goal({ expect: [marked], within: 3 }) },
      { id: 'last', start: orb, example: [], goal: goal({ expect: [marked], within: 3 }) },
    ]);
    const judged = new TechJudge(twoSections, 0);
    const feed = (tick: number, types: readonly string[] = []) => judged.observe(sample(tick, events(tick, types)));
    expect(feed(1, ['beat'])).toMatchObject({ final: false });
    // An intermediate section's pass can still be overturned by a later one's failure.
    expect(feed(2, ['mark:good'])).toMatchObject({ decided: { passed: true }, final: false });
    feed(3);
    feed(4);
    expect(feed(5, ['orb'])).toMatchObject({ opened: { sectionId: 'last' }, final: false });
    // The last cycle passed: its window still runs, and nothing after it can fail the attempt.
    expect(feed(6, ['mark:good'])).toMatchObject({ decided: { passed: true }, final: true, done: false });
    expect(judged.fightEnded(7)).toMatchObject({ final: true, done: true });
    expect(judged.result().verdict).toEqual({ passed: true, tick: 6 });

    // A failure is final at once, in any section.
    const failed = new TechJudge(twoSections, 0);
    failed.observe(sample(1, events(1, ['beat'])));
    expect(failed.observe(sample(2, events(2, ['mark:bad'])))).toMatchObject({ final: true, done: false });

    // A last section ended by a signal can still time out; open-ended practice can still open and miss a cycle.
    const untilEnds = drill([
      {
        id: 'hold',
        start: beat,
        until: { signal: phaseEnd, within: 30, onTimeout: { passed: false, reason: 'the phase never ended' } },
        example: [],
        goal: goal({ expect: [marked] }),
      },
    ]);
    const held = new TechJudge(untilEnds, 0);
    held.observe(sample(1, events(1, ['beat'])));
    expect(held.observe(sample(2, events(2, ['mark:good'])))).toMatchObject({
      decided: { passed: true },
      final: false,
    });
    const practice = new TechJudge(
      drill([{ id: 'rhythm', count: 1, start: beat, example: [], goal: goal({ expect: [marked], within: 3 }) }]),
      0,
      'practice',
    );
    practice.observe(sample(1, events(1, ['beat'])));
    expect(practice.observe(sample(2, events(2, ['mark:good'])))).toMatchObject({ final: true });
    const openEnded = new TechJudge(
      drill([{ id: 'rhythm', count: 2, start: beat, example: [], goal: goal({ expect: [marked], within: 3 }) }]),
      0,
      'practice',
    );
    const script: Record<number, readonly string[]> = { 1: ['beat'], 2: ['mark:good'], 5: ['beat'] };
    for (let tick = 1; tick <= 5; tick++) openEnded.observe(sample(tick, events(tick, script[tick] ?? [])));
    // Its second (last authored) cycle passed, but practice opens and judges more for as long as they come.
    expect(openEnded.observe(sample(6, events(6, ['mark:good'])))).toMatchObject({
      decided: { passed: true, cycle: 2 },
      final: false,
    });
  });

  it('reports each slip of the open cycle on its sample, after the deciding one too, the first of a sample in its order', () => {
    const subject = drill([
      {
        id: 'rhythm',
        count: 2,
        start: beat,
        example: [],
        goal: goal({ expect: [marked], avoid: [burned], within: 5 }),
      },
    ]);
    const judged = new TechJudge(subject, 0);
    const slips = [['beat'], ['burn', 'mark:bad'], [], ['burn']].map(
      (names, index) => judged.observe(sample(index + 1, events(index + 1, names))).slip,
    );
    const where = { sectionId: 'rhythm', cycle: 1 };
    // A hazard and an outcome on one sample: the hazard, as it decides the cycle.
    expect(slips).toEqual([
      null,
      { tick: 2, ...where, name: 'burn', reason: 'burned on tick 2' },
      null,
      // Past the verdict, still said on its own sample.
      { tick: 4, ...where, name: 'burn', reason: 'burned on tick 4' },
    ]);
  });

  // A reason may decline its check's tip (`MissReason.untipped`): the judge only carries that on.
  it('carries a reason’s refusal of its tip on the slip and on the verdict, and nothing when there is none', () => {
    const untipped: Hazard = {
      ...burned,
      observe: (...seen) => {
        const reason = burned.observe(...seen);
        return typeof reason === 'string' ? { reason, untipped: true } : reason;
      },
    };
    const run = (hazard: Hazard) => {
      const subject = drill([{ id: 'rhythm', start: beat, example: [], goal: goal({ avoid: [hazard], within: 5 }) }]);
      const judged = new TechJudge(subject, 0);
      judged.observe(sample(1, events(1, ['beat'])));
      return judged.observe(sample(2, events(2, ['burn'])));
    };
    const where = { sectionId: 'rhythm', cycle: 1 };
    expect(run(untipped).slip).toStrictEqual({
      tick: 2,
      ...where,
      name: 'burn',
      reason: 'burned on tick 2',
      untipped: true,
    });
    expect(run(untipped).decided).toMatchObject({ passed: false, evidence: 'burn', untipped: true });
    expect(run(burned).slip).toStrictEqual({ tick: 2, ...where, name: 'burn', reason: 'burned on tick 2' });
    expect(run(burned).decided).not.toHaveProperty('untipped');
    // An outcome's failing observation says it the same way.
    const outcome = drill([
      {
        id: 'rhythm',
        start: beat,
        example: [],
        goal: goal({
          expect: [{ name: 'kept', observe: () => ({ passed: false, reason: 'Not kept.', untipped: true }) }],
          within: 5,
        }),
      },
    ]);
    const judged = new TechJudge(outcome, 0);
    judged.observe(sample(1, events(1, ['beat'])));
    expect(judged.observe(sample(2)).slip).toStrictEqual({
      tick: 2,
      ...where,
      name: 'kept',
      reason: 'Not kept.',
      untipped: true,
    });
  });

  it('reports each sample live: opened, closed and the first decision, before the attempt ends', () => {
    const subject = drill([
      { id: 'rhythm', count: 2, start: beat, example: [], goal: goal({ avoid: [burned], within: 5 }) },
    ]);
    const judged = new TechJudge(subject, 0);
    const updates = [1, 2, 3].map((tick) =>
      judged.observe(sample(tick, events(tick, tick === 1 ? ['beat'] : tick === 2 ? ['burn'] : []))),
    );
    expect(updates[0]).toEqual({
      tick: 1,
      sectionId: 'rhythm',
      waiting: false,
      entry: null,
      opened: { sectionId: 'rhythm', cycle: 1, startTick: 1, decided: false },
      closed: [],
      decided: null,
      final: false,
      done: false,
      slip: null,
      reminder: null,
    });
    expect(updates[1].decided).toEqual({
      passed: false,
      tick: 2,
      sectionId: 'rhythm',
      cycle: 1,
      kind: 'hazard',
      evidence: 'burn',
      reason: 'burned on tick 2',
    });
    expect(updates[2].decided).toBeNull();
    expect(judged.position).toEqual({ sectionId: 'rhythm', cycle: 1, startTick: 1, decided: true });
    expect(judged.done).toBe(false);
    const closing = [4, 5, 6].map((tick) => judged.observe(sample(tick)));
    expect(closing[2]).toMatchObject({ tick: 6, waiting: true, closed: [expect.objectContaining({ cycle: 1 })] });
  });

  it('expires an entry on the last sample of its bound', () => {
    const subject = drill([{ id: 'rhythm', start: beat, example: [], goal: goal({ expect: [marked] }) }], {
      entry: {
        acquire: beat,
        corroborate: onTile([3, 3], [1, 1], 'Not on the spot.'),
        example: [],
        withinCycles: 1,
        withinTicks: 2,
      },
    });
    const result = judge(subject, 5, {}).result();
    expect(result.verdict).toMatchObject({ passed: false, tick: 2, kind: 'entry' });
    if (!result.verdict.passed) expect(result.verdict.reason).toBe('You did not find the rhythm by tick 2.');
    // Found on that last sample, it counts.
    expect(judge(subject, 30, { 1: ['beat'], 3: ['beat'], 4: ['mark:good'] }, { 2: [3, 3] }).result().verdict).toEqual({
      passed: true,
      tick: 4,
    });
  });

  it("passes with the until's ending when its signal ends the Tech, and only then", () => {
    const until = {
      signal: phaseEnd,
      within: 30,
      onTimeout: { passed: true },
      ending: 'The boss is dead: the phase is over.',
    } as const;
    const subject = drill([{ id: 'hold', start: beat, until, example: [], goal: goal({ expect: [marked] }) }]);
    expect(judge(subject, 40, { 1: ['beat'], 2: ['mark:good'], 13: ['phase_end'] }).result().verdict).toEqual({
      passed: true,
      tick: 2,
      ending: 'The boss is dead: the phase is over.',
    });
    // Timed out (a pass here), the signal did not end it: no ending.
    expect(judge(subject, 40, { 1: ['beat'], 2: ['mark:good'] }).result().verdict).toEqual({ passed: true, tick: 2 });
    // A miss before the end is the attempt's verdict.
    expect(judge(subject, 40, { 1: ['beat'], 13: ['phase_end'] }).result().verdict).toMatchObject({ passed: false });
  });

  it('does not pass an attempt that judged no cycle', () => {
    const until = { signal: phaseEnd, within: 10, onTimeout: { passed: true } } as const;
    const subject = drill([{ id: 'hold', start: beat, until, example: [], goal: goal({ expect: [marked] }) }]);
    expect(judge(subject, 5, { 1: ['phase_end'] }).result().verdict).toMatchObject({
      passed: false,
      tick: 1,
      kind: 'nothing-judged',
    });
    // An interrupted cycle is no miss, but it is no pass either.
    expect(judge(subject, 5, { 1: ['beat'], 3: ['phase_end'] }).result()).toMatchObject({
      verdict: { passed: false, tick: 3, kind: 'nothing-judged' },
      cycles: [{ verdict: null }],
    });
  });

  it('runs a whole structured method: entry, a repeated section, a handoff, an interruption, re-entry', () => {
    const subject = drill(
      [
        {
          id: 'regular',
          count: 2,
          start: beat,
          example: [],
          goal: goal({ checkpoints: [attackStarted({ source: 'player' }, [1, 3], 'no attack')], within: 4 }),
        },
        {
          id: 'interruption',
          start: orb,
          until: { signal: phaseEnd, within: 20, onTimeout: { passed: false, reason: 'never cleared' } },
          example: [],
          goal: goal({ expect: [marked], within: 6 }),
        },
        {
          id: 'recovery',
          start: beat,
          example: [],
          goal: goal({ checkpoints: [attackStarted({ source: 'player' }, [1, 2], 'no attack')], within: 3 }),
        },
      ],
      {
        entry: {
          acquire: beat,
          corroborate: onTile([3, 3], [1, 2], 'Not on the spot.'),
          example: [],
          withinCycles: 2,
          withinTicks: 20,
        },
      },
    );
    const byTick: Record<number, readonly string[]> = {
      1: ['beat'],
      3: ['beat'],
      4: ['attack:player'],
      8: ['beat'],
      9: ['attack:player'],
      // The second regular cycle's window closes here, and the interruption starts on the same sample.
      12: ['orb'],
      14: ['mark:good'],
      19: ['orb'],
      21: ['phase_end'],
      22: ['beat'],
      23: ['attack:player'],
    };
    const judged = new TechJudge(subject, 0);
    let handoff = null;
    let last = 0;
    for (let tick = 1; tick <= 40 && !judged.done; tick++) {
      const update = judged.observe(
        sample(tick, events(tick, byTick[tick] ?? []), { playerPosition: tick === 2 ? [3, 3] : [0, 0] }),
      );
      if (tick === 12) handoff = update;
      last = tick;
    }
    expect(handoff).toMatchObject({
      closed: [expect.objectContaining({ sectionId: 'regular', cycle: 2 })],
      opened: { sectionId: 'interruption', cycle: 1, startTick: 12 },
    });
    const result = judged.result();
    expect(result.entryState).toBe('in-cycle');
    expect(
      result.cycles.map(({ sectionId, startTick, verdict }) => [sectionId, startTick, verdict?.passed ?? null]),
    ).toEqual([
      ['regular', 3, true],
      ['regular', 8, true],
      ['interruption', 12, true],
      ['interruption', 19, null],
      ['recovery', 22, true],
    ]);
    expect(result.verdict).toEqual({ passed: true, tick: 23 });
    expect(last).toBe(25);
  });

  it('reports the failure, not a pass, when both are decided on one sample', () => {
    const subject = drill([
      {
        id: 'hold',
        start: beat,
        until: { signal: phaseEnd, within: 5, onTimeout: { passed: false, reason: 'the phase never ended' } },
        example: [],
        goal: goal({ expect: [marked] }),
      },
      { id: 'after', start: beat, example: [], goal: goal({ expect: [marked] }) },
    ]);
    const judged = new TechJudge(subject, 0);
    const updates = [1, 2, 3, 4, 5].map((tick) =>
      judged.observe(sample(tick, events(tick, tick === 1 ? ['beat'] : tick === 5 ? ['mark:good'] : []))),
    );
    // The cycle passes on tick 5, the tick its section's bound runs out.
    expect(updates[4].closed).toEqual([
      {
        sectionId: 'hold',
        cycle: 1,
        startTick: 1,
        verdict: { passed: true, tick: 5 },
        report: expect.objectContaining({ passed: true }),
      },
    ]);
    expect(updates[4].decided).toMatchObject({
      passed: false,
      tick: 5,
      kind: 'timeout',
      reason: 'the phase never ended',
    });
    expect(updates[4].done).toBe(false);
  });
});

describe('TechJudge in practice', () => {
  const rhythm = (extra: Partial<Section> = {}): Section => ({
    id: 'rhythm',
    count: 2,
    start: beat,
    example: [],
    goal: goal({ expect: [marked], within: 5 }),
    ...extra,
  });

  function practice(
    subject: Tech,
    last: number,
    byTick: Record<number, readonly string[]>,
    at: Record<number, readonly [number, number]> = {},
  ) {
    const judged = new TechJudge(subject, 0, 'practice');
    const updates: JudgeUpdate[] = [];
    for (let tick = 1; tick <= last && !judged.done; tick++) {
      const tile = at[tick] ?? [0, 0];
      updates.push(
        judged.observe(sample(tick, events(tick, byTick[tick] ?? []), { playerPosition: [tile[0], tile[1]] })),
      );
    }
    return { judged, updates };
  }

  it('is open-ended only for a final section repeating a counted cycle', () => {
    expect(practicesOpenEnded(drill([rhythm()]))).toBe(true);
    expect(practicesOpenEnded(drill([rhythm({ count: 1 })]))).toBe(false);
    expect(
      practicesOpenEnded(
        drill([rhythm({ count: undefined, until: { signal: phaseEnd, within: 30, onTimeout: { passed: true } } })]),
      ),
    ).toBe(false);
    expect(practicesOpenEnded(drill([rhythm(), rhythm({ id: 'last', count: 1 })]))).toBe(false);
  });

  it('judges past the count, through a miss, and ends without one once the starts stop', () => {
    const byTick = { 1: ['beat'], 2: ['mark:good'], 7: ['beat'], 8: ['mark:bad'], 13: ['beat'], 14: ['mark:good'] };
    const { judged, updates } = practice(drill([rhythm()]), 60, byTick);
    expect(judged.done).toBe(true);
    expect(updates.find((update) => update.tick === 8)).toMatchObject({ decided: { passed: false }, done: false });
    const result = judged.result();
    expect(result.cycles.map((cycle) => cycle.verdict?.passed)).toEqual([true, false, true]);
    // The third cycle closes at 18; its start's bound of 20 runs out at 38, which ends the drill, not a miss.
    expect(updates.at(-1)).toMatchObject({ tick: 38, done: true, decided: null });
    expect(result.verdict).toMatchObject({ passed: false, tick: 8, cycle: 2 });

    // The same in the bounded run: two cycles, then done.
    const bounded = judge(drill([rhythm()]), 60, byTick);
    expect(bounded.result().cycles.map((cycle) => cycle.verdict?.passed)).toEqual([true, false]);
  });

  describe('ended by its endsWhen fact', () => {
    const killed: Signal = {
      name: 'the kill',
      matches: ({ events }) => events.some((candidate) => candidate.type === 'kill'),
    };
    /** Clean when nothing burns it for its whole window: nothing more to do once the boss is dead. */
    const loop = (extra: Partial<Section> = {}): Section =>
      rhythm({ goal: goal({ avoid: [burned], within: 5 }), endsWhen: { signal: killed, ending: 'Dead.' }, ...extra });
    const verdicts = (judged: TechJudge) => judged.result().cycles.map((cycle) => cycle.verdict?.passed ?? null);

    it('ends on the kill, closing the undecided cycle it cut short with no verdict', () => {
      // The reviewer's shape: a cycle opens (13), the boss dies (15), nothing lands after it.
      const { judged, updates } = practice(drill([loop()]), 60, {
        1: ['beat'],
        7: ['beat'],
        13: ['beat'],
        15: ['kill'],
      });
      expect(updates.at(-1)).toMatchObject({
        tick: 15,
        done: true,
        decided: null,
        closed: [{ cycle: 3, verdict: null, report: null }],
      });
      expect(verdicts(judged)).toEqual([true, true, null]);
      expect(judged.result()).toMatchObject({ verdict: { passed: true }, ending: 'Dead.' });
    });

    it('keeps a miss latched earlier in the cycle, and one on the kill sample itself', () => {
      const earlier = practice(drill([loop()]), 60, { 1: ['beat'], 7: ['beat'], 8: ['burn'], 10: ['kill'] });
      expect(earlier.updates.at(-1)).toMatchObject({
        tick: 10,
        done: true,
        closed: [{ cycle: 2, verdict: { passed: false } }],
      });
      expect(verdicts(earlier.judged)).toEqual([true, false]);

      const onTheKill = practice(drill([loop()]), 60, { 1: ['beat'], 7: ['beat'], 10: ['burn', 'kill'] });
      expect(onTheKill.updates.at(-1)).toMatchObject({
        tick: 10,
        done: true,
        decided: { passed: false, evidence: 'burn' },
      });
      expect(verdicts(onTheKill.judged)).toEqual([true, false]);
    });

    it('opens no cycle on the kill sample, and leaves practice before it unchanged', () => {
      const byTick = { 1: ['beat'], 7: ['beat'], 13: ['beat'], 19: ['beat', 'kill'] };
      const { judged, updates } = practice(drill([loop()]), 60, byTick);
      expect(updates.at(-1)).toMatchObject({ tick: 19, done: true, opened: null });
      expect(verdicts(judged)).toEqual([true, true, true]);
      // Without the fact, the same fight keeps judging.
      const plain = practice(drill([rhythm({ goal: goal({ avoid: [burned], within: 5 }) })]), 60, byTick);
      expect(verdicts(plain.judged)).toEqual([true, true, true, true]);
    });

    it('ends finding the rhythm again after a miss', () => {
      const subject = drill([loop()], {
        entry: {
          acquire: beat,
          corroborate: onTile([0, 0], [1, 2], 'Off.'),
          example: [],
          withinCycles: 2,
          withinTicks: 30,
        },
      });
      const { updates } = practice(subject, 60, { 1: ['beat'], 4: ['beat'], 5: ['burn'], 12: ['kill'] });
      expect(updates.at(-1)).toMatchObject({ tick: 12, done: true });
    });

    it('is never a failure by itself, even before any cycle is decided', () => {
      const { judged, updates } = practice(drill([loop()]), 60, { 1: ['beat'], 3: ['kill'] });
      expect(updates.at(-1)).toMatchObject({ tick: 3, done: true, decided: null, closed: [{ verdict: null }] });
      expect(judged.result()).toMatchObject({ verdict: { passed: true }, ending: 'Dead.' });
    });

    it('in a bounded attempt, is the fight ending', () => {
      const bounded = judge(drill([loop()]), 60, { 1: ['beat'], 7: ['beat'], 9: ['kill'] });
      expect(bounded.done).toBe(true);
      expect(bounded.result().verdict).toMatchObject({ passed: false, kind: 'fight-ended', tick: 9, cycle: 2 });
    });

    it('is refused anywhere but a repeating last section', () => {
      const ends = { signal: killed };
      expect(() => drill([loop({ count: 1 })])).toThrow(/expected endsWhen only on the last section/);
      expect(() => drill([rhythm({ endsWhen: ends }), rhythm({ id: 'last' })])).toThrow(/endsWhen only on the last/);
      expect(() => drill([loop({ endsWhen: { signal: killed, ending: 'two\nlines' } })])).toThrow(/one line/);
    });
  });

  it('still misses a start that does not come within the authored count', () => {
    const { judged } = practice(drill([rhythm()]), 60, { 1: ['beat'], 2: ['mark:good'] });
    expect(judged.result().verdict).toMatchObject({ passed: false, kind: 'timeout', tick: 26, cycle: 2 });
  });

  it('ends a single-cycle final section as the bounded run does', () => {
    const { judged } = practice(drill([rhythm({ count: 1 })]), 30, { 1: ['beat'], 2: ['mark:good'], 7: ['beat'] });
    expect(judged.done).toBe(true);
    expect(judged.result().cycles).toHaveLength(1);
  });

  it('sends the learner back to finding the rhythm after a miss, then judges again', () => {
    const subject = drill([rhythm()], {
      entry: {
        acquire: beat,
        corroborate: onTile([3, 3], [1, 2], 'Not on the spot.'),
        example: [],
        withinCycles: 2,
        withinTicks: 30,
      },
    });
    const { judged, updates } = practice(
      subject,
      17,
      {
        1: ['beat'],
        4: ['beat'],
        5: ['mark:bad'],
        6: ['beat'],
        10: ['beat'],
        11: ['mark:good'],
        16: ['beat'],
        17: ['mark:good'],
      },
      { 2: [3, 3], 7: [3, 3] },
    );
    expect(updates.find((update) => update.tick === 2)?.entry).toBe('in-cycle');
    expect(updates.find((update) => update.tick === 5)).toMatchObject({
      entry: 'finding',
      sectionId: 'entry',
      decided: { passed: false, tick: 5 },
      closed: [expect.objectContaining({ cycle: 1 })],
      done: false,
    });
    expect(updates.find((update) => update.tick === 6)?.opened).toMatchObject({ sectionId: 'entry', cycle: 1 });
    expect(updates.find((update) => update.tick === 7)?.entry).toBe('in-cycle');
    expect(judged.done).toBe(false);
    judged.stop();
    expect(judged.result().cycles.map((cycle) => [cycle.cycle, cycle.verdict?.passed])).toEqual([
      [1, false],
      [2, true],
      [3, true],
    ]);
  });

  const withEntry = (subject: Section): Tech =>
    drill([subject], {
      entry: {
        acquire: beat,
        corroborate: onTile([3, 3], [1, 2], 'Not on the spot.'),
        example: [],
        withinCycles: 2,
        withinTicks: 30,
      },
    });

  it('sends the learner back to finding the rhythm after a cycle cut short by an early next start', () => {
    // In the rhythm at 2; cycle 1 opens at 3; the next start at 5 ends it unmet.
    const { judged, updates } = practice(
      withEntry(rhythm()),
      5,
      { 1: ['beat'], 3: ['beat'], 5: ['beat'] },
      {
        2: [3, 3],
      },
    );
    expect(updates.find((update) => update.tick === 3)?.opened).toMatchObject({ sectionId: 'rhythm', cycle: 1 });
    expect(updates.find((update) => update.tick === 5)).toMatchObject({
      entry: 'finding',
      sectionId: 'entry',
      opened: null,
      closed: [
        expect.objectContaining({ cycle: 1, verdict: expect.objectContaining({ passed: false, kind: 'timeout' }) }),
      ],
      decided: { passed: false, tick: 5, cycle: 1 },
      done: false,
    });
    expect(judged.position).toBeNull();
    expect(judged.entry).toBe('finding');
  });

  describe('when the fight ends', () => {
    const passBoth = { 1: ['beat'], 2: ['mark:good'], 7: ['beat'], 8: ['mark:good'] };

    function ended(byTick: Record<number, readonly string[]>, last: number, mode: 'practice' | 'bounded' = 'practice') {
      const judged = new TechJudge(drill([rhythm()]), 0, mode);
      for (let tick = 1; tick <= last && !judged.done; tick++)
        judged.observe(sample(tick, events(tick, byTick[tick] ?? [])));
      return { judged, update: judged.fightEnded(last) };
    }

    it('interrupts an extra cycle the terminal tick opened: nothing is missed', () => {
      const { judged, update } = ended({ ...passBoth, 13: ['beat'] }, 13);
      expect(update).toMatchObject({
        done: true,
        decided: null,
        closed: [{ sectionId: 'rhythm', cycle: 3, startTick: 13, verdict: null }],
      });
      expect(judged.result().verdict).toEqual({ passed: true, tick: 8 });
    });

    it('interrupts an undecided extra cycle opened before the terminal tick', () => {
      const { judged, update } = ended({ ...passBoth, 13: ['beat'] }, 15);
      expect(update).toMatchObject({ decided: null, closed: [{ cycle: 3, verdict: null }] });
      expect(judged.result().verdict.passed).toBe(true);
    });

    it('keeps a real goal failure on the terminal sample of an extra cycle', () => {
      const { judged } = ended({ ...passBoth, 13: ['beat'], 14: ['mark:bad'] }, 14);
      expect(judged.result().cycles.at(-1)).toMatchObject({
        cycle: 3,
        verdict: { passed: false, tick: 14, kind: 'outcome' },
      });
      expect(judged.result().verdict).toMatchObject({ passed: false, tick: 14, cycle: 3 });
    });

    it('still misses an authored cycle the terminal tick opened, and one still to come', () => {
      const opened = ended({ 1: ['beat'], 2: ['mark:good'], 7: ['beat'] }, 7);
      expect(opened.update).toMatchObject({
        decided: { passed: false, kind: 'fight-ended', tick: 7, cycle: 2 },
        closed: [{ cycle: 2, verdict: expect.objectContaining({ passed: false }) }],
      });
      const waiting = ended({ 1: ['beat'], 2: ['mark:good'] }, 9);
      expect(waiting.update.decided).toMatchObject({ passed: false, kind: 'fight-ended', cycle: 2 });
    });

    it('keeps the miss that sent the learner back to finding on the terminal tick, adding no failure', () => {
      const judged = new TechJudge(withEntry(rhythm()), 0, 'practice');
      const byTick: Record<number, readonly string[]> = {
        1: ['beat'],
        3: ['beat'],
        4: ['mark:good'],
        9: ['beat'],
        10: ['mark:good'],
        15: ['beat'],
        16: ['mark:bad'],
      };
      let last: JudgeUpdate | null = null;
      for (let tick = 1; tick <= 16; tick++) {
        const tile: [number, number] = tick === 2 ? [3, 3] : [0, 0];
        last = judged.observe(sample(tick, events(tick, byTick[tick] ?? []), { playerPosition: tile }));
      }
      expect(last).toMatchObject({ entry: 'finding', decided: { passed: false, sectionId: 'rhythm', cycle: 3 } });
      expect(judged.fightEnded(16)).toMatchObject({ done: true, decided: null, closed: [] });
      const result = judged.result();
      expect(result.verdict).toMatchObject({ passed: false, tick: 16, sectionId: 'rhythm', cycle: 3, kind: 'outcome' });
      expect(result.cycles.map((cycle) => cycle.verdict?.passed)).toEqual([true, true, false]);
    });

    it('still fails a re-acquisition the fight ends after it began', () => {
      const judged = new TechJudge(withEntry(rhythm()), 0, 'practice');
      const byTick: Record<number, readonly string[]> = { 1: ['beat'], 3: ['beat'], 4: ['mark:bad'] };
      for (let tick = 1; tick <= 6; tick++) {
        const tile: [number, number] = tick === 2 ? [3, 3] : [0, 0];
        judged.observe(sample(tick, events(tick, byTick[tick] ?? []), { playerPosition: tile }));
      }
      expect(judged.fightEnded(6).decided).toMatchObject({
        passed: false,
        kind: 'entry',
        sectionId: 'entry',
        reason: 'The fight ended at tick 6 before the lesson was complete.',
      });
    });

    it('is unchanged in the bounded run, which never opens an extra cycle', () => {
      const { judged, update } = ended({ ...passBoth, 13: ['beat'] }, 13, 'bounded');
      expect(update.closed).toEqual([]);
      expect(judged.result().verdict).toEqual({ passed: true, tick: 8 });
      const short = ended({ 1: ['beat'], 2: ['mark:good'], 7: ['beat'] }, 7, 'bounded');
      expect(short.update.decided).toMatchObject({ passed: false, kind: 'fight-ended', cycle: 2 });
    });
  });

  it('interrupts an undecided cycle when the caller stops', () => {
    const { judged } = practice(drill([rhythm()]), 8, { 1: ['beat'], 2: ['mark:good'], 7: ['beat'] });
    expect(judged.done).toBe(false);
    expect(judged.stop()).toMatchObject({
      tick: 8,
      done: true,
      closed: [{ sectionId: 'rhythm', cycle: 2, startTick: 7, verdict: null }],
    });
    expect(judged.result().verdict).toEqual({ passed: true, tick: 2 });
  });
});

describe('the cycle report', () => {
  const frozen: Hazard = {
    name: 'freeze',
    observe: ({ events }) => (events.some((candidate) => candidate.type === 'freeze') ? 'frozen' : null),
  };
  const steps: Measure = {
    name: 'steps',
    observe: ({ events }) => events.filter((candidate) => candidate.type === 'step').length,
  };
  const attack = attackStarted({ source: 'player' }, [1, 3], 'no attack');
  const spot = onTile([5, 5], [2, 5], 'not on the spot');
  const slips = drill([
    {
      id: 'once',
      start: beat,
      example: [],
      goal: goal({
        expect: [marked],
        avoid: [burned, frozen],
        checkpoints: [attack, spot],
        within: 8,
        measures: [steps],
      }),
    },
  ]);

  it('observes the cycle to its end and lists every slip, keeping the first failure as the verdict', () => {
    // Burned twice and a bad mark; the attack never comes, so the spot is only met after its miss.
    const result = judge(
      slips,
      20,
      { 1: ['beat'], 2: ['step'], 3: ['burn', 'step'], 5: ['burn'], 6: ['mark:bad', 'step'] },
      { 3: [5, 5], 6: [5, 5] },
    ).result();
    expect(result.verdict).toMatchObject({ passed: false, tick: 3, kind: 'hazard', reason: 'burned on tick 3' });
    expect(result.cycles).toEqual([
      {
        sectionId: 'once',
        cycle: 1,
        startTick: 1,
        verdict: expect.objectContaining({ passed: false, tick: 3, kind: 'hazard' }),
        report: {
          passed: false,
          complete: true,
          hazards: [
            { name: 'burn', count: 2, reasons: ['burned on tick 3', 'burned on tick 5'] },
            { name: 'freeze', count: 0, reasons: [] },
          ],
          missed: [
            { kind: 'outcome', name: 'the mark', reason: 'bad mark' },
            { kind: 'checkpoint', name: attack.name, reason: 'no attack' },
          ],
          reminders: [],
          ended: null,
          measures: [{ name: 'steps', count: 3 }],
        },
      },
    ]);
  });

  it('keeps checkpoints in order: a later one is not met while it waits behind an earlier one', () => {
    // On the spot only at offset 2, while the attack is still pending: both are missed.
    const report = judge(slips, 20, { 1: ['beat'], 2: ['mark:good'] }, { 3: [5, 5] }).result().cycles[0].report;
    expect(report?.missed).toEqual([
      { kind: 'checkpoint', name: attack.name, reason: 'no attack' },
      { kind: 'checkpoint', name: spot.name, reason: 'not on the spot' },
    ]);
    expect(report?.hazards.every((hazard) => hazard.count === 0)).toBe(true);
  });

  it('passes only with nothing against it, and measures without judging', () => {
    const result = judge(
      slips,
      20,
      { 1: ['beat'], 2: ['attack:player', 'step', 'step'], 4: ['mark:good'] },
      { 4: [5, 5] },
    ).result();
    expect(result.verdict).toEqual({ passed: true, tick: 9 });
    expect(result.cycles[0].report).toEqual({
      passed: true,
      complete: true,
      hazards: [
        { name: 'burn', count: 0, reasons: [] },
        { name: 'freeze', count: 0, reasons: [] },
      ],
      missed: [],
      reminders: [],
      ended: null,
      measures: [{ name: 'steps', count: 2 }],
    });
  });

  it('lists what the window ran out on, and says when the next start cut the cycle short', () => {
    const rhythm = drill([
      { id: 'rhythm', count: 2, start: beat, example: [], goal: goal({ expect: [marked], within: 10 }) },
    ]);
    const result = judge(rhythm, 30, { 1: ['beat'], 4: ['beat'] }).result();
    expect(result.cycles.map((cycle) => cycle.report)).toEqual([
      {
        passed: false,
        complete: false,
        hazards: [],
        missed: [],
        reminders: [],
        ended: 'ran out The next cycle began at tick 4.',
        measures: [],
      },
      {
        passed: false,
        complete: true,
        hazards: [],
        missed: [{ kind: 'outcome', name: 'the mark', reason: 'ran out' }],
        reminders: [],
        ended: null,
        measures: [],
      },
    ]);
  });

  it('has none for a cycle interrupted undecided', () => {
    const subject = drill([
      {
        id: 'hold',
        start: beat,
        until: { signal: phaseEnd, within: 30, onTimeout: { passed: false, reason: 'the phase never ended' } },
        example: [],
        goal: goal({ expect: [marked] }),
      },
    ]);
    const result = judge(subject, 40, { 1: ['beat'], 2: ['mark:good'], 11: ['beat'], 13: ['phase_end'] }).result();
    expect(result.cycles.map((cycle) => cycle.report?.passed ?? null)).toEqual([true, null]);
  });

  it('settles as the verdict does for every decided cycle', () => {
    const byTick = { 1: ['beat'], 2: ['mark:good'], 7: ['beat'], 8: ['mark:bad'], 13: ['beat'], 14: ['burn'] };
    const subject = drill([
      {
        id: 'rhythm',
        count: 3,
        start: beat,
        example: [],
        goal: goal({ expect: [marked], avoid: [burned], within: 5 }),
      },
    ]);
    const { cycles } = judge(subject, 60, byTick).result();
    expect(cycles.map((cycle) => [cycle.verdict?.passed, cycle.report?.passed])).toEqual([
      [true, true],
      [false, false],
      [false, false],
    ]);
  });
});

describe('reminders', () => {
  const idle: Hazard = {
    name: 'idle',
    observe: ({ events }) => (events.some((candidate) => candidate.type === 'idle') ? 'you idled' : null),
    reminder: { advice: 'Keep busy.' },
  };
  const waved: Outcome = {
    name: 'the wave',
    observe: ({ events }) => (events.some((candidate) => candidate.type === 'wave') ? { passed: true } : null),
    reminder: { advice: 'Wave back.' },
  };
  const spot = onTile([5, 5], [2, 3], 'not on the spot');
  const spotReminder = { ...spot, reminder: { advice: 'Stand on the spot.' } };
  const attack = attackStarted({ source: 'player' }, [1, 6], 'no attack');

  /** Every update, by tick. */
  function updates(
    subject: Tech,
    last: number,
    byTick: Record<number, readonly string[]>,
    at = {} as Record<number, readonly [number, number]>,
  ) {
    const judged = new TechJudge(subject, 0);
    const seen: JudgeUpdate[] = [];
    for (let tick = 1; tick <= last && !judged.done; tick++) {
      const tile = at[tick] ?? [0, 0];
      seen.push(judged.observe(sample(tick, events(tick, byTick[tick] ?? []), { playerPosition: [tile[0], tile[1]] })));
    }
    return { judged, seen };
  }

  it('never fails the cycle for a reminder hazard, says each occurrence once and counts occurrences apart from the hazards', () => {
    const subject = drill([
      { id: 'once', start: beat, example: [], goal: goal({ expect: [marked], avoid: [burned, idle], within: 8 }) },
    ]);
    const { judged, seen } = updates(subject, 20, {
      1: ['beat'],
      2: ['idle', 'mark:good'],
      3: ['idle'],
      5: ['idle'],
    });
    expect(seen.map((update) => update.slip)).toEqual(seen.map(() => null));
    expect(seen.flatMap((update) => (update.reminder === null ? [] : [update.reminder]))).toEqual([
      { tick: 2, sectionId: 'once', cycle: 1, name: 'idle', reason: 'you idled', advice: 'Keep busy.' },
      { tick: 5, sectionId: 'once', cycle: 1, name: 'idle', reason: 'you idled', advice: 'Keep busy.' },
    ]);
    const result = judged.result();
    expect(result.verdict).toEqual({ passed: true, tick: 9 });
    expect(result.cycles[0].report).toEqual({
      passed: true,
      complete: true,
      hazards: [{ name: 'burn', count: 0, reasons: [] }],
      missed: [],
      reminders: [{ kind: 'hazard', name: 'idle', advice: 'Keep busy.', count: 2 }],
      ended: null,
      measures: [],
    });
  });

  // Advice, never a nag: said when its condition begins, and again only after it stopped and began again.
  it('says a reminder once while its condition lasts, across cycles, and counts it in each cycle it reaches', () => {
    const loop: Section = {
      id: 'loop',
      count: 3,
      start: beat,
      example: [],
      goal: goal({ expect: [marked], avoid: [burned, idle], within: 5 }),
    };
    const idleOn = (from: number, to: number) =>
      Object.fromEntries(Array.from({ length: to - from + 1 }, (_, index) => [from + index, ['idle']]));
    const byTick: Record<number, string[]> = { ...idleOn(3, 15), ...idleOn(17, 18) };
    // Three loops of six ticks; idle from tick 3 through the second loop, corrected on 16, idle again on 17.
    for (const tick of [1, 7, 13]) byTick[tick] = [...(byTick[tick] ?? []), 'beat'];
    for (const tick of [2, 8, 14]) byTick[tick] = [...(byTick[tick] ?? []), 'mark:good'];
    const { judged, seen } = updates(drill([loop]), 19, byTick);
    expect(seen.flatMap((update) => (update.reminder === null ? [] : [update.reminder]))).toEqual([
      { tick: 3, sectionId: 'loop', cycle: 1, name: 'idle', reason: 'you idled', advice: 'Keep busy.' },
      { tick: 17, sectionId: 'loop', cycle: 3, name: 'idle', reason: 'you idled', advice: 'Keep busy.' },
    ]);
    // Each loop's report still says what that loop had: the run it began in, the one it lasted through, and two in the third.
    expect(judged.result().cycles.map((cycle) => cycle.report?.reminders?.[0]?.count)).toEqual([1, 1, 2]);
    expect(judged.result().cycles.map((cycle) => cycle.verdict?.passed)).toEqual([true, true, true]);
  });

  it('lets a reminder that shares its first sample with another be said on the next', () => {
    const lazy: Hazard = { ...idle, name: 'lazy', reminder: { advice: 'Look alive.' } };
    const subject = drill([
      {
        id: 'once',
        start: beat,
        example: [],
        goal: goal({ expect: [marked], avoid: [burned, idle, lazy], within: 8 }),
      },
    ]);
    const { seen } = updates(subject, 8, { 1: ['beat'], 3: ['idle'], 4: ['idle'], 5: ['idle'] });
    expect(
      seen.flatMap((update) => (update.reminder === null ? [] : [`${update.tick}: ${update.reminder.advice}`])),
    ).toEqual(['3: Keep busy.', '4: Look alive.']);
  });

  it('keeps a goal open to its window only for required hazards', () => {
    const subject = drill([
      { id: 'once', start: beat, example: [], goal: goal({ expect: [marked], avoid: [idle], within: 8 }) },
    ]);
    // Passed on the mark, as a goal without hazards would; the reminder after it is still observed.
    const { judged } = updates(subject, 20, { 1: ['beat'], 2: ['mark:good'], 4: ['idle'] });
    expect(judged.result().verdict).toEqual({ passed: true, tick: 2 });
    expect(judged.result().cycles[0].report?.reminders).toEqual([
      { kind: 'hazard', name: 'idle', advice: 'Keep busy.', count: 1 },
    ]);
  });

  it('does not wait for a reminder outcome, and says one never seen when the window ends', () => {
    const subject = drill([
      { id: 'once', start: beat, example: [], goal: goal({ expect: [marked, waved], avoid: [burned], within: 6 }) },
    ]);
    const { judged, seen } = updates(subject, 20, { 1: ['beat'], 2: ['mark:good'] });
    expect(judged.result().verdict).toEqual({ passed: true, tick: 7 });
    expect(seen.flatMap((update) => (update.reminder === null ? [] : [update.reminder]))).toEqual([
      { tick: 7, sectionId: 'once', cycle: 1, name: 'the wave', reason: 'ran out', advice: 'Wave back.' },
    ]);
    expect(judged.result().cycles[0].report).toMatchObject({
      passed: true,
      missed: [],
      reminders: [{ kind: 'outcome', name: 'the wave', advice: 'Wave back.', count: 1 }],
    });
    // Met, it is nothing against the cycle.
    const met = updates(subject, 20, { 1: ['beat'], 2: ['mark:good', 'wave'] }).judged.result();
    expect(met.cycles[0].report?.reminders).toEqual([
      { kind: 'outcome', name: 'the wave', advice: 'Wave back.', count: 0 },
    ]);
  });

  it('moves the checkpoint order past a missed reminder: what comes after it is still met', () => {
    const subject = drill([
      { id: 'once', start: beat, example: [], goal: goal({ checkpoints: [spotReminder, attack], within: 8 }) },
    ]);
    const { judged, seen } = updates(subject, 20, { 1: ['beat'], 6: ['attack:player'] });
    expect(judged.result().verdict).toEqual({ passed: true, tick: 6 });
    expect(seen.flatMap((update) => (update.reminder === null ? [] : [update.reminder.name]))).toEqual([
      spotReminder.name,
    ]);
    expect(judged.result().cycles[0].report).toMatchObject({
      passed: true,
      missed: [],
      reminders: [{ kind: 'checkpoint', name: spotReminder.name, advice: 'Stand on the spot.', count: 1 }],
    });
  });

  it('keeps a required miss the slip and the verdict on a sample a reminder shares', () => {
    const subject = drill([
      { id: 'once', start: beat, example: [], goal: goal({ expect: [marked], avoid: [idle, burned], within: 8 }) },
    ]);
    const { judged, seen } = updates(subject, 20, { 1: ['beat'], 3: ['idle', 'burn'] });
    expect(seen[2]).toMatchObject({
      slip: { name: 'burn', reason: 'burned on tick 3' },
      reminder: { name: 'idle', advice: 'Keep busy.' },
      decided: { passed: false, evidence: 'burn' },
    });
    expect(judged.result().verdict).toMatchObject({ passed: false, evidence: 'burn' });
  });

  it('needs a required check in every goal, and one line of advice on each reminder', () => {
    const only = (check: Partial<Goal>) => () => drill([{ id: 'once', start: beat, example: [], goal: goal(check) }]);
    expect(only({ avoid: [idle], expect: [waved] })).toThrow(/at least one required outcome, hazard or checkpoint/);
    expect(only({ avoid: [burned, { ...idle, reminder: { advice: ' ' } }] })).toThrow(/one line of advice/);
    expect(only({ avoid: [burned, { ...idle, reminder: { advice: 'Two\nlines.' } }] })).toThrow(/one line of advice/);
    expect(only({ avoid: [burned, idle] })).not.toThrow();
  });
});

describe('an early end', () => {
  const once = drill([{ id: 'once', start: beat, example: [], goal: goal({ expect: [marked], within: 5 }) }]);
  const practice = drill([
    {
      id: 'loop',
      count: 2,
      start: beat,
      endsWhen: { signal: phaseEnd, ending: 'The phase is over.' },
      example: [],
      goal: goal({ expect: [marked], within: 5 }),
    },
  ]);
  function run(subject: Tech, last: number, byTick: Record<number, readonly string[]>, fightEnds = false) {
    const judged = new TechJudge(subject, 0, 'practice');
    for (let tick = 1; tick <= last && !judged.done; tick++)
      judged.observe(sample(tick, events(tick, byTick[tick] ?? [])));
    if (fightEnds && !judged.done) judged.fightEnded(last);
    return judged.result();
  }

  it('is not said for an attempt that ran to its end, a miss included', () => {
    expect(run(once, 20, { 1: ['beat'], 2: ['mark:good'] }).endedEarly).toBeUndefined();
    expect(run(once, 20, { 1: ['beat'], 2: ['mark:bad'] }).endedEarly).toBeUndefined();
    // Its last cycle decided, the fight's end only cuts the window.
    expect(run(once, 3, { 1: ['beat'], 2: ['mark:good'] }, true).endedEarly).toBeUndefined();
    expect(run(practice, 20, { 1: ['beat'], 2: ['mark:good'], 4: ['phase_end'] })).toMatchObject({
      ending: 'The phase is over.',
    });
    expect(run(practice, 20, { 1: ['beat'], 2: ['mark:good'], 4: ['phase_end'] }).endedEarly).toBeUndefined();
  });

  it('says why one ended before its end: a start that never came, the fight cut short, practice whose starts stopped', () => {
    expect(run(once, 30, {}).endedEarly).toBe('The beat did not come by tick 20.');
    expect(run(once, 3, { 1: ['beat'] }, true).endedEarly).toBe(
      'The fight ended at tick 3 before the lesson was complete.',
    );
    expect(run(practice, 9, { 1: ['beat'], 2: ['mark:good'], 7: ['beat'], 8: ['mark:good'] }, true).endedEarly).toBe(
      'The fight ended at tick 9 before the lesson was complete.',
    );
    expect(run(practice, 60, { 1: ['beat'], 2: ['mark:good'], 7: ['beat'], 8: ['mark:good'] }).endedEarly).toBe(
      'The beat did not come by tick 32.',
    );
  });
});

describe('what a cycle produced', () => {
  /** `spawn` events carry the id they produced. */
  const spawnsOf = ({ events }: Sample) =>
    events.flatMap((candidate) =>
      candidate.type === 'spawn' ? [String((candidate as Record<string, unknown>).id)] : [],
    );
  const subject = drill(
    [{ id: 'rhythm', count: 2, start: beat, example: [], goal: goal({ expect: [marked], within: 5 }) }],
    { spawns: { thing: { name: 'thing', spawnedIn: spawnsOf } } },
  );

  it("lists each cycle's own, from its start sample on, and nothing between cycles", () => {
    const judged = new TechJudge(subject, 0);
    const seen: string[][] = [];
    const feed = (tick: number, events: readonly GameEvent[]) => {
      judged.observe(sample(tick, events));
      seen.push([...(judged.spawns.thing ?? [])]);
    };
    feed(1, [event(1, 'spawn', { id: 'early' })]);
    feed(2, [event(2, 'beat'), event(2, 'spawn', { id: 'a' })]);
    feed(3, [event(3, 'spawn', { id: 'b' }), event(3, 'spawn', { id: 'c' })]);
    feed(4, [event(4, 'mark', { good: true })]);
    feed(5, []);
    feed(6, []);
    feed(7, []);
    feed(8, [event(8, 'beat')]);
    expect(seen).toEqual([[], ['a'], ['a', 'b', 'c'], ['a', 'b', 'c'], ['a', 'b', 'c'], ['a', 'b', 'c'], [], []]);
  });
});
