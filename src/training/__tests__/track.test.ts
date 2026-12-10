// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setStorageNamespace } from '../../util/storage';
import type { Tech } from '../model';
import { loadTechProgress } from '../progress';
import { REARM_DELAY_MS } from '../session';
import { beforeOffset, onTile, protect, walkTo } from '../tech';
import { cuesAround, exampleFrameAt, exampleTickAt, GHOST_LEAD_TICKS, upcomingFootprints } from '../track';
import {
  AWAY,
  asPlayed,
  everySixth,
  holdTheSpot,
  lobbyTech,
  open,
  prayerSwitch,
  SPOT,
  waveLane,
} from './sessionFixtures';
import { saveArena } from './testEngine';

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

const AIMED = 'The beat was aimed at your own tile.';

/** Three beats; the example stops matching on tick 8 and only the third cycle's start brings it back. */
function aimedBeats(observed: number[]): Tech {
  return lobbyTech({
    id: 'aimed-beats',
    comparability: {
      diverged: (sample) => {
        observed.push(sample.tick);
        return sample.tick === 8 ? AIMED : null;
      },
      realigns: ({ cycle }) => cycle !== 2,
    },
    sections: [
      {
        id: 'beat',
        count: 3,
        start: everySixth,
        example: [beforeOffset(1, walkTo(SPOT))],
        goal: { expect: [], avoid: [], checkpoints: [onTile(SPOT, [1, 2], 'Off the spot.')], within: 5, timeout: '' },
      },
    ],
  });
}

async function soloStarted(subject: Tech) {
  const opened = open(subject);
  await opened.host.settle();
  opened.session.start();
  return opened;
}

describe('the example track', () => {
  it('is there once the example is performed, and keeps its identity until something in it changes', async () => {
    const { host, session } = open(waveLane);
    expect(session.getExampleTrack()).toBeNull();
    await host.settle();
    const ready = session.getExampleTrack()!;
    expect(ready).toMatchObject({
      leadTicks: GHOST_LEAD_TICKS,
      comparable: true,
      reason: null,
      ghost: false,
      pointer: false,
      alignment: { learnerTick: 97, exampleTick: 97, sectionId: null, cycle: null },
    });
    expect(ready.frames[0].tick).toBe(98);
    expect(Object.isFrozen(ready)).toBe(true);

    session.start();
    const live = session.getExampleTrack()!;
    expect(live.attempt).not.toBe(ready.attempt);
    host.tick();
    expect(session.getExampleTrack()).toBe(live);
    // The first cycle starts on 99: re-anchored on the example's own first cycle.
    host.tickUntil(() => host.engine.currentTick === 99);
    const cycle = session.getExampleTrack()!;
    expect(cycle).not.toBe(live);
    expect(cycle.attempt).toBe(live.attempt);
    expect(cycle.alignment).toEqual({ learnerTick: 99, exampleTick: 99, sectionId: 'cross-and-return', cycle: 1 });
    host.tick();
    expect(session.getExampleTrack()).toBe(cycle);

    session.setHelp('ghost', true);
    const ghosted = session.getExampleTrack()!;
    expect(ghosted).toMatchObject({ ghost: true, attempt: cycle.attempt });
    expect(ghosted).not.toBe(cycle);

    session.restart();
    await host.settle();
    expect(session.getExampleTrack()!.attempt).not.toBe(ghosted.attempt);
    const rearmed = session.getExampleTrack()!;
    session.setHelp('pointer', true);
    session.watch();
    await host.settle();
    expect(session.getExampleTrack()).toMatchObject({ ghost: false, pointer: true });
    expect(session.getExampleTrack()!.attempt).not.toBe(rearmed.attempt);
  });

  it('never lets an early or a late learner drag the ghost inside a cycle', async () => {
    const idle = await soloStarted(waveLane);
    idle.host.tickUntil(() => idle.host.engine.currentTick === 100);
    const early = await soloStarted(waveLane);
    // Off to the first marker a tick before the example goes.
    early.host.learner(walkTo([30, 38]));
    early.host.tickUntil(() => early.host.engine.currentTick === 100);
    expect(early.host.engine.getState().playerPosition).not.toEqual(idle.host.engine.getState().playerPosition);

    const [idleTrack, earlyTrack] = [idle.session.getExampleTrack()!, early.session.getExampleTrack()!];
    for (const tick of [100, 101, 105]) {
      expect(exampleFrameAt(earlyTrack, tick)).toEqual(exampleFrameAt(idleTrack, tick));
      expect(exampleFrameAt(idleTrack, tick)?.tick).toBe(tick);
    }
    // The example runs ahead onto the first marker.
    expect(upcomingFootprints(idleTrack, 99)).toContainEqual([30, 38]);
  });

  it("re-aligns a learner who finds the rhythm a cycle late onto the example's own cycle", async () => {
    const { host, session, view } = await soloStarted(holdTheSpot);
    // Away for the first beat, back for the second: the rhythm is found a candidate late.
    host.learner(walkTo(AWAY));
    host.tickUntil(() => host.engine.currentTick === 9);
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().cycle?.sectionId === 'hold');
    const learnerStart = view().cycle!.offset === 0 ? view().tick! : -1;
    const track = session.getExampleTrack()!;
    const exampleStart = track.alignment.exampleTick;
    expect(track.alignment).toMatchObject({ learnerTick: learnerStart, sectionId: 'hold', cycle: 1 });
    expect(learnerStart - exampleStart).toBe(6);
    expect(exampleTickAt(track, learnerStart + 2)).toBe(exampleStart + 2);
  });

  it("anchors a learner past the example's cycles on its last one", async () => {
    const { host, session, view } = await soloStarted(waveLane);
    host.tickUntil(() => view().cycle?.number === 4);
    expect(session.getExampleTrack()!.alignment).toEqual({
      learnerTick: 309,
      exampleTick: 239,
      sectionId: 'cross-and-return',
      cycle: 4,
    });
  });

  it('aligns Review on the reviewed cycle and Watch on its own ticks', async () => {
    const { host, session, view } = await soloStarted(waveLane);
    host.tickUntil(() => view().lastVerdict?.passed === false);
    session.review();
    expect(session.getExampleTrack()!.alignment).toMatchObject({ learnerTick: 99, exampleTick: 99, cycle: 1 });
    session.setHelp('pointer', true);
    session.watch();
    await host.settle();
    host.ticks(1);
    const watched = session.getExampleTrack()!;
    expect(watched).toMatchObject({ pointer: true, alignment: { learnerTick: 97, exampleTick: 97 } });
    // Aligned to the playhead: the first marker's cue shows from its tell.
    expect(cuesAround(watched, 99).map((cue) => cue.tick)).toEqual([100]);
  });
});

describe('comparability', () => {
  it('needs nothing for the Yama Techs: their example always matches', async () => {
    for (const subject of [prayerSwitch, waveLane]) {
      const { host, session, view } = await soloStarted(subject);
      host.ticks(80);
      expect(subject.comparability).toBeUndefined();
      expect(session.getExampleTrack()).toMatchObject({ comparable: true, reason: null });
      expect(view().outOfSync).toBeNull();
      session.exit();
    }
  });

  it('goes out of sync with a reason, and back only at a start the binding accepts', async () => {
    const observed: number[] = [];
    const { host, session, view } = await soloStarted(aimedBeats(observed));
    host.tickUntil(() => host.engine.currentTick === 8);
    expect(view().outOfSync).toEqual({ reason: AIMED });
    const out = session.getExampleTrack()!;
    expect(out).toMatchObject({ comparable: false, reason: AIMED });
    expect(exampleFrameAt(out, 9)).toBeNull();
    expect(upcomingFootprints(out, 9)).toEqual([]);
    // The second cycle's start is refused; the third's is accepted.
    host.tickUntil(() => host.engine.currentTick === 12);
    expect(view()).toMatchObject({ outOfSync: { reason: AIMED }, cycle: { number: 2 } });
    host.tickUntil(() => host.engine.currentTick === 18);
    expect(view()).toMatchObject({ outOfSync: null, cycle: { number: 3 } });
    expect(session.getExampleTrack()).toMatchObject({ comparable: true, reason: null });
    // Observed only while matching.
    expect(observed.filter((tick) => tick > 8 && tick < 18)).toEqual([]);
    expect(observed).toContain(18);
  });
});

describe('the ghost in a drill', () => {
  it('is off by default, and a unit played with it shows but is never stored', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    expect(view().help.ghost).toBe(false);
    session.setHelp('ghost', true);
    expect(view()).toMatchObject({ assisted: true });
    session.start();
    host.learnerScript.set(20, [protect('range')]);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      lastVerdict: { passed: true },
      recent: [{ id: 1, passed: true, assisted: true }],
      stats: { attempts: 0 },
    });
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();

    // Off again: the next attempt is the learner's own, and is stored.
    session.setHelp('ghost', false);
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', assisted: false });
    host.learnerScript.set(20, [protect('range')]);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().recent).toEqual([
      { id: 1, passed: true, assisted: true },
      { id: 2, passed: true },
    ]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
  });

  it('marks only the open-ended cycles it was on in', async () => {
    const { host, session, view } = await soloStarted(waveLane);
    for (const { beforeOffset: offset, input } of waveLane.sections[0].example) {
      host.learnerScript.set(99 + offset, [asPlayed(input)]);
    }
    host.tickUntil(() => host.engine.currentTick === 120);
    // On, then off, inside the first cycle; the second is idle and unassisted.
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(true);
    host.ticks(10);
    session.setHelp('ghost', false);
    expect(view().assisted).toBe(true);
    host.tickUntil(() => view().recent.length === 2);
    expect(view().recent).toEqual([
      { id: 1, passed: true, assisted: true },
      { id: 2, passed: false },
    ]);
    expect(loadTechProgress(waveLane.id, 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 0 });
  });
});

describe('the ghost after a verdict', () => {
  it('leaves an open-ended cycle missed without it unassisted, at its closure and on exit', async () => {
    for (const leave of ['closure', 'exit'] as const) {
      localStorage.clear();
      const { host, session, view } = await soloStarted(waveLane);
      host.tickUntil(() => view().lastVerdict?.passed === false);
      expect(view().tick).toBe(101);
      // The miss is final: help turned on and off after it does not reach back.
      session.setHelp('ghost', true);
      expect(view().assisted).toBe(false);
      host.ticks(2);
      session.setHelp('ghost', false);
      if (leave === 'closure') {
        host.tickUntil(() => view().recent.length === 1);
        expect(view().recent).toEqual([{ id: 1, passed: false }]);
      } else {
        session.exit();
      }
      expect(loadTechProgress(waveLane.id, 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 0 });
    }
  });

  it('leaves a one-shot attempt already failed unassisted', async () => {
    const { host, session, view } = await soloStarted(prayerSwitch);
    host.tickUntil(() => view().lastVerdict?.passed === false);
    expect(view().phase).toBe('live');
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(false);
    host.tickUntil(() => view().phase === 'verdict');
    session.setHelp('ghost', false);
    expect(view().recent).toEqual([{ id: 1, passed: false }]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 0 });
  });

  it('leaves a one-shot attempt already passed for good unassisted, and stores the clean pass', async () => {
    const { host, session, view } = await soloStarted(prayerSwitch);
    host.learnerScript.set(20, [protect('range')]);
    // The ranged hit lands with the prayer up on 22: the only cycle has passed, and nothing can undo it.
    host.tickUntil(() => host.engine.currentTick === 22);
    expect(view().phase).toBe('live');
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(false);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      tick: 26,
      lastVerdict: { passed: true, tick: 22 },
      recent: [{ id: 1, passed: true }],
      stats: { attempts: 1, cleanPasses: 1 },
    });
    expect(view().recent[0]).not.toHaveProperty('assisted');
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
  });

  it('marks a one-shot attempt whose earlier section passed, when the ghost is on as a later one fails', async () => {
    const outThenBack = lobbyTech({
      id: 'out-then-back',
      sections: [
        {
          id: 'out',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [beforeOffset(1, walkTo(AWAY))],
          goal: {
            expect: [],
            avoid: [],
            checkpoints: [onTile(AWAY, [1, 4], 'You stayed in.')],
            within: 5,
            timeout: '',
          },
        },
        {
          id: 'back',
          start: { name: 'tick nine', within: 5, matches: ({ tick }) => tick === 9 },
          example: [beforeOffset(1, walkTo(SPOT))],
          goal: {
            expect: [],
            avoid: [],
            checkpoints: [onTile(SPOT, [1, 4], 'You stayed out.')],
            within: 5,
            timeout: '',
          },
        },
      ],
    });
    const { host, session, view } = await soloStarted(outThenBack);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => host.engine.currentTick === 5);
    expect(host.engine.getState().playerPosition).toEqual(AWAY);
    // The first section passed; the attempt can still fail, so the ghost turned on now counts.
    session.setHelp('ghost', true);
    expect(view().assisted).toBe(true);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      lastVerdict: { passed: false, sectionId: 'back' },
      recent: [{ id: 1, passed: false, assisted: true }],
    });
    expect(loadTechProgress(outThenBack.id, 1)).toBeNull();
  });

  it('still counts a unit assisted when the ghost was turned off before its verdict', async () => {
    const { host, session, view } = await soloStarted(prayerSwitch);
    session.setHelp('ghost', true);
    host.tick();
    session.setHelp('ghost', false);
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().recent).toEqual([{ id: 1, passed: false, assisted: true }]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
  });
});
