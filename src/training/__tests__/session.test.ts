// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStorageNamespace } from '../../util/storage';
import { TECHS } from '../catalog';
import { missLine, stripMessage } from '../components/stripModel';
import { loadHelpToggles, TRAINING_HELP_KEY } from '../help';
import type { Hazard, Measure, Opportunity, Outcome, Sample, Signal, Tech } from '../model';
import { loadTechProgress } from '../progress';
import { readingTicks, wordCount } from '../reading';
import {
  NOTE_TICKS,
  NOTE_WAIT_TICKS,
  PREVIEW_HOLD_MS,
  REARM_DELAY_MS,
  REVIEW_FRAME_LIMIT,
  randomVariation,
  rearmDelayMs,
} from '../session';
import {
  fakeTrainingView,
  listTechs,
  missWords,
  practiceOffers,
  RECEIPT_LIMIT,
  type TrainingSessionView,
  topicOrder,
} from '../sessionView';
import { beforeOffset, decision, onTile, protect, tech, techVariation, walkTo } from '../tech';
import type { FakeHost } from './fakeHost';
import lineDodge from './fixtures/lobby/line-dodge.tech';
import {
  AWAY,
  asPlayed,
  clickMarkers,
  everySixth,
  holdTheSpot,
  lobbyTech,
  open,
  prayerSwitch,
  SPOT,
  twoWays,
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

/** One-shot with a long cycle: the example moves away at once, idle misses only at offset 150. */
const longWait = lobbyTech({
  id: 'long-wait',
  sections: [
    {
      id: 'wait',
      start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
      example: [beforeOffset(1, walkTo(AWAY))],
      goal: {
        expect: [],
        avoid: [],
        checkpoints: [onTile(AWAY, [140, 150], 'You were not on the other tile.')],
        within: 150,
        timeout: '',
      },
    },
  ],
});

/** The wave lane's example by absolute tick for groups starting on `starts`. */
function playGroups(host: FakeHost, starts: readonly number[]): void {
  for (const start of starts) {
    for (const { beforeOffset: offset, input } of waveLane.sections[0].example) {
      host.learnerScript.set(start + offset, [asPlayed(input)]);
    }
  }
}

/** How long the verdict now showing waits before the next attempt: longer after a miss, to read it. */
const verdictWait = (view: () => TrainingSessionView) => view().verdictWaitMs ?? REARM_DELAY_MS;

describe('TrainingSession in Solo, one-shot', () => {
  it('waits for the learner first, then re-arms itself after every verdict without waiting', async () => {
    const { host, session, view } = open(prayerSwitch);
    expect(view()).toMatchObject({ mode: 'solo', phase: 'preparing' });
    await host.settle();
    expect(view()).toMatchObject({
      phase: 'ready',
      actions: { start: true, restart: true, solo: true, watch: true, review: false, exit: true },
      prompt: { text: 'Ranged tell: switch to Protect from Missiles.', offset: 1, now: false },
      summary: 'Yama starts a ranged attack: switch to Protect from Missiles before it lands.',
      stats: { unit: 'attempt', attempts: 0, cleanPasses: 0 },
    });
    // Nothing moves while ready.
    expect(host.clock).toBe('held');
    expect(host.input).toBe('blocked');
    expect(host.tick()).toBe(false);

    session.start();
    expect(view()).toMatchObject({ phase: 'live', tick: 18 });
    expect(host.clock).toBe('running');
    // Solo advances as the player's own play does: their auto-advance, or their stepping.
    expect(host.pace).toBe('player');
    expect(host.input).toBe('allowed');

    // Idle: the hit on 22 lands unprayed.
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: false, tick: 22, sectionId: 'switch', cycle: 1 });
    expect(view().stats).toMatchObject({ attempts: 1, cleanPasses: 0 });
    expect(view().actions.review).toBe(true);
    expect(view().mode).toBe('solo');
    // The verdict shows while the fight runs on: nothing pauses.
    expect(host.clock).toBe('running');
    expect(host.ticks(2)).toBe(2);
    expect(view().stats.attempts).toBe(1);

    host.elapse(verdictWait(view) - 1);
    expect(view().phase).toBe('verdict');
    host.elapse(1);
    await host.settle();
    // Straight back to live, no ready state; the last verdict stays until the next replaces it.
    expect(view()).toMatchObject({ phase: 'live', tick: 18, lastVerdict: { passed: false, tick: 22 } });

    host.tick();
    expect(view().prompt).toEqual({ text: 'Ranged tell: switch to Protect from Missiles.', offset: 1, now: true });
    expect(view().cycle).toMatchObject({
      sectionId: 'switch',
      number: 1,
      offset: 0,
      beats: [{ offset: 1 }],
      repeating: false,
    });
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toEqual({
      passed: true,
      tick: 22,
      sectionId: null,
      cycle: null,
      evidence: null,
      reason: null,
    });
    expect(view().stats).toMatchObject({ attempts: 2, cleanPasses: 1 });
    expect(view().recent).toEqual([
      { id: 1, passed: false },
      { id: 2, passed: true },
    ]);
    expect(loadTechProgress(prayerSwitch.id, 1)).toEqual({ goalVersion: 1, attempts: 2, successes: 1 });
  });

  it('never counts a restart as a miss', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tick();
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    session.restart();
    await host.settle();
    host.ticks(2);
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', tick: 18, stats: { attempts: 1 } });
    expect(loadTechProgress(prayerSwitch.id, 1)?.attempts).toBe(1);
  });
});

describe('TrainingSession in Solo, open-ended', () => {
  it('counts cycles through pass, miss and pass, and never stops or pauses', async () => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99, 239]);
    session.start();
    host.tickUntil(() => view().tick === 99);
    expect(view().cycle).toEqual({
      sectionId: 'cross-and-return',
      number: 1,
      offset: 0,
      length: 70,
      beats: [
        { offset: 1, prompt: 'Wave four tiles ahead: run to the first marker.' },
        { offset: 14, prompt: 'Next wave: run to the second marker.' },
        { offset: 20, prompt: 'Last wave: run to the third marker.' },
      ],
      repeating: true,
      decided: false,
    });
    expect(view().prompt).toMatchObject({ offset: 1, now: true });
    host.tickUntil(() => view().tick === 105);
    expect(view().prompt).toMatchObject({ offset: 14, now: false });

    host.tickUntil(() => view().tick === 171);
    // The miss in group 2 shows at once; play goes on.
    expect(view()).toMatchObject({
      phase: 'live',
      lastVerdict: { passed: false, tick: 171, cycle: 2, evidence: 'shadow wave hit' },
      review: { tick: 171, sectionId: 'cross-and-return', cycle: 2, evidence: 'shadow wave hit' },
      actions: { review: true },
      stats: { attempts: 1, cleanPasses: 1 },
    });
    expect(host.clock).toBe('running');

    host.tickUntil(() => view().recent.length === 3);
    expect(view().tick).toBe(309);
    expect(view().recent.map((result) => result.passed)).toEqual([true, false, true]);
    expect(view()).toMatchObject({
      phase: 'live',
      stats: { unit: 'cycle', attempts: 3, cleanPasses: 2 },
      cycle: { number: 4, offset: 0 },
    });
    expect(loadTechProgress(waveLane.id, 1)).toEqual({ goalVersion: 1, attempts: 3, successes: 2 });
    // Past the authored count, still going.
    expect(host.ticks(80)).toBe(80);
    expect(view().stats.attempts).toBe(4);
  });

  it('records a miss decided before Review exactly as waiting it out does', async () => {
    const waited = open(waveLane);
    await waited.host.settle();
    playGroups(waited.host, [99, 239]);
    waited.session.start();
    waited.host.tickUntil(() => waited.view().recent.length === 2);
    const recorded = loadTechProgress(waveLane.id, 1);
    const { recent, stats } = waited.view();
    expect(recorded).toEqual({ goalVersion: 1, attempts: 2, successes: 1 });
    localStorage.clear();

    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99, 239]);
    session.start();
    host.tickUntil(() => view().tick === 171);
    expect(view().lastVerdict).toMatchObject({ passed: false, tick: 171, cycle: 2 });
    session.review();
    expect(loadTechProgress(waveLane.id, 1)).toEqual(recorded);
    expect(view().recent).toEqual(recent);
    expect(view().stats).toEqual(stats);
    // Counted once: leaving Review and exiting add nothing.
    session.solo();
    await host.settle();
    session.exit();
    expect(loadTechProgress(waveLane.id, 1)).toEqual(recorded);
  });

  it.each([
    'restart',
    'watch',
    'exit',
  ] as const)('records nothing for an undecided cycle a %s interrupts, and a decided miss once', async (action) => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    playGroups(host, [99]);
    session.start();
    host.tickUntil(() => view().tick === 100);
    expect(view().cycle).toMatchObject({ number: 1, decided: false });
    session[action]();
    await host.settle();
    expect(loadTechProgress(waveLane.id, 1)).toBeNull();
    expect(view().stats.attempts).toBe(0);
    if (action === 'exit') return;

    if (action === 'watch') session.solo();
    await host.settle();
    if (view().phase === 'ready') session.start();
    // Group 1 passes (counted when it closes at 169); group 2's miss is decided at 171, still open.
    host.tickUntil(() => view().tick === 171);
    expect(view()).toMatchObject({ lastVerdict: { passed: false, cycle: 2 }, cycle: { number: 2, decided: true } });
    expect(loadTechProgress(waveLane.id, 1)?.attempts).toBe(1);
    session[action]();
    await host.settle();
    expect(loadTechProgress(waveLane.id, 1)).toEqual({ goalVersion: 1, attempts: 2, successes: 1 });
    session.exit();
    expect(loadTechProgress(waveLane.id, 1)?.attempts).toBe(2);
  });

  it('publishes once for the tick the fight ends on', async () => {
    const { host, session, views, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tick();
    const advance = host.engine.advanceTick.bind(host.engine);
    vi.spyOn(host.engine, 'advanceTick').mockImplementation((target) => {
      advance(target);
      vi.spyOn(host.engine, 'canAdvance').mockReturnValue(false);
    });
    const before = views.length;
    host.tick();
    expect(views.length - before).toBe(1);
    expect(view()).toMatchObject({ phase: 'verdict', tick: 20, lastVerdict: { passed: false, tick: 20 } });
  });

  it('publishes at most once per committed tick', async () => {
    const { host, session, views } = open(waveLane);
    await host.settle();
    session.start();
    const before = views.length;
    expect(host.ticks(150)).toBe(150);
    expect(views.length - before).toBeLessThanOrEqual(150);
    expect(new Set(views.slice(before).map((view) => view.tick)).size).toBe(views.length - before);
  });

  it('finds the rhythm through an entry again after a miss', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    expect(view()).toMatchObject({ entry: 'finding', prompt: null, summary: 'Be on the spot after every beat.' });
    session.start();
    expect(view()).toMatchObject({ entry: 'finding', waitingFor: 'the sixth tick' });
    host.tickUntil(() => view().entry === 'in-cycle');
    expect(view().tick).toBe(7);
    host.tickUntil(() => view().recent.length === 2);
    expect(view().recent.map((result) => result.passed)).toEqual([true, true]);

    // Step away before the next beat: a miss, then finding the rhythm again.
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().lastVerdict?.passed === false);
    expect(view()).toMatchObject({ entry: 'finding', lastVerdict: { reason: 'You left the spot.' }, phase: 'live' });
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().recent.length === 4);
    expect(view().recent.map((result) => result.passed)).toEqual([true, true, false, true]);
    expect(view().entry).toBe('in-cycle');
    expect(loadTechProgress(holdTheSpot.id, 1)).toMatchObject({ attempts: 4, successes: 3 });
  });
});

describe('TrainingSession when the fight ends on a re-entry tick', () => {
  /** Two passes, then a step away: the third cycle misses, which sends the learner back to finding. */
  async function passTwiceThenLeave(endAt?: number) {
    const opened = open(holdTheSpot);
    const { host, session, view } = opened;
    if (endAt !== undefined) {
      const canAdvance = host.engine.canAdvance.bind(host.engine);
      vi.spyOn(host.engine, 'canAdvance').mockImplementation(() => host.engine.currentTick < endAt && canAdvance());
    }
    await host.settle();
    session.start();
    host.tickUntil(() => view().recent.length === 2);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().lastVerdict?.passed === false || view().phase === 'verdict');
    return opened;
  }

  it('keeps the actual miss as the verdict and the Review anchor', async () => {
    const probe = await passTwiceThenLeave();
    const miss = probe.view().lastVerdict!;
    expect(miss).toMatchObject({ passed: false, sectionId: 'hold', cycle: 3, reason: 'You left the spot.' });
    expect(probe.view().entry).toBe('finding');
    probe.session.exit();
    localStorage.clear();

    const { session, view } = await passTwiceThenLeave(miss.tick);
    expect(view()).toMatchObject({
      phase: 'verdict',
      lastVerdict: miss,
      review: { tick: miss.tick, sectionId: 'hold', cycle: 3, reason: 'You left the spot.' },
      recent: [{ passed: true }, { passed: true }, { passed: false }],
      stats: { attempts: 3, cleanPasses: 2 },
    });
    session.review();
    expect(view()).toMatchObject({ mode: 'review', review: { tick: miss.tick, cycle: 3 } });
    session.seek(Number.MAX_SAFE_INTEGER);
    expect(view().tick).toBe(miss.tick);
  });
});

describe('TrainingSession in Watch', () => {
  it("plays the take on the learner's character with input blocked, and scores nothing", async () => {
    const { host, view } = open(prayerSwitch, 'watch');
    await host.settle();
    expect(view()).toMatchObject({
      mode: 'watch',
      phase: 'watching',
      transport: { position: 0, captured: 0, length: 8, playing: true, ended: false },
    });
    expect(host.input).toBe('blocked');
    // The demonstration plays by itself, whatever the player's auto-advance.
    expect(host.pace).toBe('self');
    host.learner(protect('magic'));
    expect(host.dropped).toEqual([protect('magic')]);

    host.tickUntil(() => view().phase === 'paused');
    expect(host.fedLog).toEqual([{ beforeTick: 20, input: protect('range') }]);
    expect(host.engine.getState().activePrayer).toBe('ProtectRange');
    expect(view()).toMatchObject({
      transport: { position: 7, captured: 8, length: 8, playing: false, ended: true },
      lastVerdict: null,
      stats: { attempts: 0 },
      recent: [],
      review: null,
    });
    expect(host.clock).toBe('held');
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
  });

  it('pauses, steps, scrubs over captured frames and replays', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch');
    await host.settle();
    host.ticks(3);
    session.pause();
    expect(view()).toMatchObject({ phase: 'paused', transport: { position: 2, captured: 3, playing: false } });
    expect(host.clock).toBe('held');
    expect(host.tick()).toBe(false);

    session.step(-1);
    expect(host.shown).toEqual(expect.objectContaining({ tick: 20 }));
    session.seek(0);
    expect(view()).toMatchObject({ tick: 19, transport: { position: 0 } });
    session.step(1);
    session.step(1);
    expect(host.shown).toBe('live');
    // A step from the newest frame plays one tick more, then holds.
    host.pace = null;
    session.step(1);
    expect(host.clock).toBe('running');
    expect(host.pace).toBe('self');
    host.tick();
    expect(host.clock).toBe('held');
    expect(view()).toMatchObject({ phase: 'paused', tick: 22, transport: { position: 3, captured: 4 } });

    session.play();
    host.tickUntil(() => view().transport?.ended === true);
    session.play();
    expect(view().phase).toBe('preparing');
    await host.settle();
    expect(view()).toMatchObject({ phase: 'watching', transport: { position: 0, captured: 0, ended: false } });
    expect(host.prepares).toBe(2);
    expect(host.performances).toBe(1);
  });

  it('replays a finished demonstration from the cursor over its captured frames, running nothing new', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch');
    await host.settle();
    host.tickUntil(() => view().transport?.ended === true);
    const captured = view().transport!.captured;
    session.seek(0);
    // The cursor is at the start; the demonstration is still finished.
    expect(view().transport).toMatchObject({ position: 0, captured, ended: false, playing: false });
    session.play();
    expect(view()).toMatchObject({ phase: 'watching', transport: { position: 0, playing: true } });
    expect(host.clock).toBe('held');
    expect(host.tick()).toBe(false);
    host.elapse(600 * (captured - 1));
    expect(view().transport).toEqual({
      position: captured - 1,
      captured,
      length: captured,
      playing: false,
      ended: true,
    });
    expect(view().phase).toBe('paused');
    expect(host.clock).toBe('held');
    expect(host.prepares).toBe(1);
  });

  it('plays captured frames up to an unfinished frontier, then extends it live', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch');
    await host.settle();
    host.ticks(3);
    session.seek(0);
    session.play();
    // Captured playback first: the engine stays held.
    expect(host.tick()).toBe(false);
    host.elapse(600);
    expect(view()).toMatchObject({ tick: 20, transport: { position: 1, captured: 3, playing: true } });
    expect(host.tick()).toBe(false);
    host.elapse(600);
    // At the frontier, the live fight goes on.
    expect(host.shown).toBe('live');
    expect(host.clock).toBe('running');
    host.tick();
    expect(view()).toMatchObject({ tick: 22, transport: { position: 3, captured: 4, playing: true } });
  });

  it('shows the cycle and the prompt of the frame shown, not of the live judge', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch');
    await host.settle();
    host.tickUntil(() => view().transport?.ended === true);
    expect(view().cycle).toBeNull();
    session.seek(0);
    expect(view()).toMatchObject({
      tick: 19,
      cycle: { sectionId: 'switch', number: 1, offset: 0 },
      prompt: { offset: 1, now: true },
    });
    session.step(1);
    expect(view()).toMatchObject({ tick: 20, cycle: { offset: 1 } });
    expect(view().prompt).toBeNull();
  });

  it('shows whether the rhythm was found as it stood on the frame shown', async () => {
    const { host, session, view } = open(holdTheSpot, 'watch');
    await host.settle();
    host.tickUntil(() => view().entry === 'in-cycle');
    host.ticks(2);
    session.pause();
    expect(view().entry).toBe('in-cycle');
    session.seek(0);
    expect(view()).toMatchObject({ tick: 3, entry: 'finding' });
  });

  it('restarts the demonstration from the start', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch');
    await host.settle();
    host.ticks(3);
    session.restart();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'preparing' });
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching', transport: { position: 0, captured: 0 } });
    expect(host.engine.currentTick).toBe(18);
    expect(host.prepares).toBe(2);
  });

  it('starts Solo from a fresh ready state', async () => {
    const { host, session, view } = open(prayerSwitch, 'watch');
    await host.settle();
    host.ticks(4);
    session.solo();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', tick: null, transport: null });
    expect(host.engine.currentTick).toBe(18);
  });
});

describe('TrainingSession after a setup error', () => {
  it('offers Watch again once a retry performs the example', async () => {
    const { host, session, view } = open(prayerSwitch);
    const perform = host.performance.bind(host);
    vi.spyOn(host, 'performance')
      .mockImplementationOnce(() => Promise.reject(new Error('transient')))
      .mockImplementation(perform);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'error', actions: { watch: false } });
    expect(session.getExampleTrack()).toBeNull();
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', error: null, actions: { watch: true } });
    // The performance arrived: the ghost and the pointer have an example to draw.
    expect(session.getExampleTrack()?.frames.length).toBeGreaterThan(0);
    session.watch();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching' });
  });
});

describe('TrainingSession in Review', () => {
  it('is unavailable until a miss, then scrubs the miss from its cycle start, and returns to ready', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.review();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', actions: { review: false } });

    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    session.review();
    expect(view()).toMatchObject({
      mode: 'review',
      phase: 'reviewing',
      tick: 19,
      review: { tick: 22, sectionId: 'switch', cycle: 1, evidence: "Yama's ranged hit" },
      transport: { position: 0, captured: 4, length: 4, playing: true, ended: false },
    });
    expect(host.clock).toBe('held');
    expect(host.input).toBe('blocked');
    host.elapse(600 * 3);
    expect(view()).toMatchObject({ tick: 22, transport: { position: 3, playing: false, ended: true } });
    expect(host.shown).toEqual({ tick: 22, tile: [31, 37] });

    session.step(-1);
    expect(view().tick).toBe(21);
    session.replay();
    expect(view()).toMatchObject({ tick: 19, transport: { playing: true } });
    host.elapse(600);
    expect(view().tick).toBe(20);

    session.solo();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', transport: null, actions: { review: true } });
    expect(host.shown).toBe('live');
    expect(loadTechProgress(prayerSwitch.id, 1)?.attempts).toBe(1);
  });

  it(`keeps at most ${REVIEW_FRAME_LIMIT} frames, the ones up to the miss`, async () => {
    const { host, session, view } = open(longWait);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: false, tick: 153, reason: 'You were not on the other tile.' });
    session.review();
    session.seek(0);
    expect(view()).toMatchObject({ tick: 54, transport: { captured: REVIEW_FRAME_LIMIT } });
    session.seek(REVIEW_FRAME_LIMIT);
    expect(view().tick).toBe(153);
  });

  it("shows the entry of the learner's own frames, not of the live judge", async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    session.start();
    host.tickUntil(() => view().recent.length === 2);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().lastVerdict?.passed === false);
    // The miss sent the live judge back to finding; the missed cycle was played in the rhythm.
    expect(view().entry).toBe('finding');
    session.review();
    session.pause();
    expect(view()).toMatchObject({ mode: 'review', entry: 'in-cycle' });
    // The miss frame shows what the live strip showed on it: back to finding.
    session.seek(Number.MAX_SAFE_INTEGER);
    expect(view().entry).toBe('finding');
  });

  it('ignores a restart', async () => {
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    session.review();
    session.seek(2);
    const shown = view();
    const prepares = host.prepares;
    session.restart();
    await host.settle();
    expect(view()).toBe(shown);
    expect(host.prepares).toBe(prepares);
  });

  it('anchors on the most recent miss in open-ended practice', async () => {
    const { host, session, view } = open(waveLane);
    await host.settle();
    session.start();
    host.tickUntil(() => view().recent.length === 3);
    expect(view().review).toMatchObject({ tick: 241, cycle: 3 });
    session.review();
    expect(view()).toMatchObject({ tick: 239, transport: { captured: 3 } });
  });
});

describe('TrainingSession mode switches and stale work', () => {
  async function withMiss() {
    const opened = open(prayerSwitch);
    await opened.host.settle();
    opened.session.start();
    opened.host.tickUntil(() => opened.view().phase === 'verdict');
    return opened;
  }

  const permutations: (readonly ('solo' | 'watch' | 'review')[])[] = [
    ['solo', 'watch', 'review'],
    ['solo', 'review', 'watch'],
    ['watch', 'solo', 'review'],
    ['watch', 'review', 'solo'],
    ['review', 'solo', 'watch'],
    ['review', 'watch', 'solo'],
  ];
  const settledPhase = { solo: 'ready', watch: 'watching', review: 'reviewing' } as const;

  it.each(permutations)('switches %s, %s, %s, settling between and not', async (...modes) => {
    for (const settle of [true, false]) {
      const { host, session, view } = await withMiss();
      for (const mode of modes) {
        session[mode]();
        if (settle) await host.settle();
        if (settle) host.ticks(2);
      }
      await host.settle();
      const last = modes[modes.length - 1];
      expect(view()).toMatchObject({ mode: last, phase: settledPhase[last], error: null });
      expect(view().stats.attempts).toBe(1);
      expect(loadTechProgress(prayerSwitch.id, 1)?.attempts).toBe(1);
      localStorage.clear();
    }
  });

  it('ignores the re-arm after a switch to Watch during the verdict', async () => {
    const { host, session, view } = await withMiss();
    session.watch();
    await host.settle();
    host.ticks(2);
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching', transport: { captured: 2 } });
    expect(host.prepares).toBe(2);
  });

  it('ignores everything after exit: mid-verdict, mid-preparation and mid-watch', async () => {
    const midVerdict = await withMiss();
    midVerdict.session.exit();
    midVerdict.host.elapse(verdictWait(midVerdict.view));
    await midVerdict.host.settle();
    expect(midVerdict.host.prepares).toBe(1);
    expect(midVerdict.host.left).toBe(1);
    expect(midVerdict.host.listenerCount).toBe(0);
    expect(midVerdict.view().actions).toEqual({
      start: false,
      restart: false,
      solo: false,
      guided: false,
      watch: false,
      review: false,
      exit: false,
    });
    midVerdict.session.solo();
    midVerdict.session.exit();
    expect(midVerdict.host.left).toBe(1);

    const midPreparation = open(prayerSwitch);
    midPreparation.host.gated = true;
    await midPreparation.host.settle();
    midPreparation.session.exit();
    midPreparation.host.openGates();
    await midPreparation.host.settle();
    expect(midPreparation.view().phase).toBe('preparing');
    expect(midPreparation.host.releases).toBe(0);
    expect(midPreparation.host.clock).toBe('held');

    const midWatch = open(prayerSwitch, 'watch');
    await midWatch.host.settle();
    midWatch.host.ticks(2);
    const fed = midWatch.host.fedLog.length;
    midWatch.session.exit();
    expect(midWatch.host.tick()).toBe(false);
    midWatch.host.clock = 'running';
    midWatch.host.ticks(3);
    expect(midWatch.host.fedLog.length).toBe(fed);
    expect(midWatch.host.shown).toBe('live');
  });

  it('ignores a preparation a restart superseded', async () => {
    const { host, session, view } = await withMiss();
    host.gated = true;
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view().phase).toBe('preparing');
    session.restart();
    host.openGates();
    await host.settle();
    host.openGates();
    await host.settle();
    expect(host.prepares).toBe(3);
    expect(host.releases).toBe(2);
    expect(view()).toMatchObject({ phase: 'live', tick: 18 });
    host.tick();
    host.learner(protect('range'));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().stats).toMatchObject({ attempts: 2, cleanPasses: 1 });
  });
});

describe('TrainingSession setup failures', () => {
  it('ends in an error, not a miss, when the example fails its own goal', async () => {
    const [section] = prayerSwitch.sections;
    const broken = tech({
      ...prayerSwitch,
      sections: [{ ...section, goal: { ...section.goal, avoid: [{ name: 'always', observe: () => 'no' }] } }],
    });
    const { host, session, view } = open(broken);
    await host.settle();
    expect(view()).toMatchObject({
      phase: 'error',
      error: {
        message: 'This lesson could not be set up, so nothing was counted. Try again, or pick another lesson.',
      },
      actions: { watch: false, restart: true, start: false },
      lastVerdict: null,
      stats: { attempts: 0 },
    });
    expect(view().error?.detail).toMatch(/expected the example to pass its own goal/);
    expect(host.prepares).toBe(0);
    session.watch();
    expect(view().phase).toBe('error');
    expect(loadTechProgress(broken.id, 1)).toBeNull();
  });

  it('ends in an error when the baseline is refused, and retries from ready', async () => {
    const { host, session, view } = open(prayerSwitch);
    host.refusePrepare = new Error('baseline refused');
    await host.settle();
    expect(view()).toMatchObject({ phase: 'error', error: { detail: 'baseline refused' }, actions: { watch: true } });
    host.refusePrepare = null;
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', error: null });
  });
});

describe('help toggles', () => {
  it('are remembered and only change when the learner changes them', async () => {
    const first = open(prayerSwitch);
    await first.host.settle();
    expect(first.view().help).toEqual({
      rhythmBar: true,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    first.session.setHelp('rhythmBar', false);
    expect(first.view().help).toEqual({
      rhythmBar: false,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    first.session.start();
    first.host.tickUntil(() => first.view().phase === 'verdict');
    expect(first.view().help.rhythmBar).toBe(false);
    first.session.exit();

    expect(loadHelpToggles()).toEqual({
      rhythmBar: false,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    const second = open(waveLane);
    expect(second.view().help).toEqual({
      rhythmBar: false,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
    localStorage.setItem(TRAINING_HELP_KEY, JSON.stringify({ rhythmBar: 'yes', other: false }));
    expect(loadHelpToggles()).toEqual({
      rhythmBar: true,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
  });

  it('show the pointer by default, and keep a stored choice made before that default', () => {
    // Stored before the pointer existed: the default applies.
    localStorage.setItem(TRAINING_HELP_KEY, JSON.stringify({ rhythmBar: false, markedTiles: true }));
    expect(loadHelpToggles()).toMatchObject({ rhythmBar: false, pointer: true });
    // Stored while it defaulted off: the stored value is the learner's and stays.
    localStorage.setItem(
      TRAINING_HELP_KEY,
      JSON.stringify({ rhythmBar: true, markedTiles: true, ghost: false, pointer: false }),
    );
    expect(loadHelpToggles()).toMatchObject({ pointer: false });
    localStorage.removeItem(TRAINING_HELP_KEY);
    expect(loadHelpToggles()).toEqual({
      rhythmBar: true,
      markedTiles: true,
      ghost: false,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    });
  });
});

describe('views for the UI', () => {
  it('builds frozen fake views', () => {
    const view = fakeTrainingView({
      phase: 'live',
      stats: { unit: 'cycle', attempts: 9, cleanPasses: 6 },
    });
    expect(view).toMatchObject({ phase: 'live', mode: 'solo', stats: { unit: 'cycle', attempts: 9, cleanPasses: 6 } });
    expect(Object.isFrozen(view)).toBe(true);
    expect(Object.isFrozen(view.actions)).toBe(true);
  });

  it('lists the Techs for an encounter with their stored progress', async () => {
    expect(listTechs(TECHS, 'lobby')).toEqual([]);
    const { host, session, view } = open(prayerSwitch);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    // Only the encounter's Techs, in the order given; whatever else the catalog holds is not this test's.
    expect(listTechs([prayerSwitch, holdTheSpot, waveLane], 'yama_p3')).toEqual([
      {
        id: 'yama-prayer-switch',
        title: 'Switch prayers on the tell',
        summary: 'Yama starts a ranged attack: switch to Protect from Missiles before it lands.',
        unit: 'attempt',
        progress: { goalVersion: 1, attempts: 1, successes: 0 },
        purpose: null,
        topic: null,
        about: null,
        buildsOn: null,
      },
      expect.objectContaining({ id: 'yama-wave-lane', unit: 'cycle', progress: null }),
    ]);
  });

  it('lists what each Tech is for, its topic, what it gives and what it builds on', () => {
    const first = lobbyTech({
      id: 'stand',
      sections: holdTheSpot.sections,
      purpose: 'learn',
      topic: 'Standing',
      about: 'Stand still.',
    });
    const second = lobbyTech({ id: 'step', sections: holdTheSpot.sections, purpose: 'drill', buildsOn: 'stand' });
    expect(listTechs([first, second], 'lobby')).toEqual([
      expect.objectContaining({
        id: 'stand',
        purpose: 'learn',
        topic: 'Standing',
        about: 'Stand still.',
        buildsOn: null,
      }),
      expect.objectContaining({ id: 'step', purpose: 'drill', topic: null, about: null, buildsOn: 'stand' }),
    ]);
  });

  it('orders an encounter’s topics as its binding declares them, whatever order its Techs come in', () => {
    const menu = { summary: 'The lobby.', topics: { Standing: 'Stand still.', Stepping: 'Step.', Turning: 'Turn.' } };
    const about = (id: string, topic: string | undefined, declared = true) => {
      const made = lobbyTech({ id, sections: holdTheSpot.sections, purpose: 'drill', ...(topic ? { topic } : {}) });
      return declared ? { ...made, situation: { ...made.situation, trainingMenu: menu } } : made;
    };
    // By file the Techs come Turning, Stepping, Standing; one uses a topic no menu lists.
    const techs = [
      about('turn', 'Turning'),
      about('step', 'Stepping'),
      about('odd', 'Extras', false),
      about('stand', 'Standing'),
    ];
    expect(topicOrder(techs, 'lobby')).toEqual(['Standing', 'Stepping', 'Turning', 'Extras']);
    expect(topicOrder(techs, 'yama_p3')).toEqual([]);
    expect(Object.isFrozen(topicOrder(techs, 'lobby'))).toBe(true);
  });
});

describe('randomVariation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function drawing(values: number[]) {
    const getRandomValues = vi.fn((array: Uint32Array) => {
      array[0] = values.shift() ?? 0;
      return array;
    });
    vi.stubGlobal('crypto', { getRandomValues });
    return getRandomValues;
  }

  it('redraws a value past the count instead of folding it onto a low index', () => {
    // 3 is masked to 3 and redrawn; 0xffff_fffe is masked to 2.
    const getRandomValues = drawing([3, 0xffff_fffe]);
    expect(randomVariation(3)).toBe(2);
    expect(getRandomValues).toHaveBeenCalledTimes(2);
  });

  it('needs no draw for one world, and refuses no worlds', () => {
    const getRandomValues = drawing([]);
    expect(randomVariation(1)).toBe(0);
    expect(getRandomValues).not.toHaveBeenCalled();
    expect(() => randomVariation(0)).toThrow(RangeError);
  });
});

describe('a Tech with variations', () => {
  const [fromSpot, fromAway] = [techVariation(twoWays, 0), techVariation(twoWays, 1)];

  function opened(picks: number[], mode: 'solo' | 'guided' | 'watch' = 'solo') {
    const pickVariation = vi.fn((count: number) => {
      expect(count).toBe(2);
      return picks.shift() ?? 0;
    });
    const subject = open(twoWays, mode, { pickVariation });
    const prepared = vi.spyOn(subject.host, 'prepare');
    return { ...subject, pickVariation, prepared };
  }

  it('picks a world for every attempt, never names it, and coaches with the picked one', async () => {
    const { host, session, view, pickVariation, prepared } = opened([1, 0]);
    await host.settle();
    expect(prepared).toHaveBeenLastCalledWith(fromAway);
    expect(view()).toMatchObject({ phase: 'ready', variation: null });
    // The first prompts differ between the worlds, so waiting for the start shows neither.
    expect(view().prompt).toBeNull();
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(SPOT)]);

    session.start();
    host.tick();
    // The fight has shown its start: the picked world's prompt.
    expect(view().prompt).toMatchObject({ text: 'Step south.' });
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: true });
    host.elapse(verdictWait(view));
    await host.settle();
    // A retry is a new pick.
    expect(pickVariation).toHaveBeenCalledTimes(2);
    expect(prepared).toHaveBeenLastCalledWith(fromSpot);
    expect(view().variation).toBeNull();
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(AWAY)]);
    // Progress is the lesson's, whichever world was played.
    expect(loadTechProgress('two-ways', twoWays.goalVersion)).toMatchObject({ attempts: 1, successes: 1 });
  });

  describe('before a tell', () => {
    /** Both worlds decide on offset 3, so a cycle is open three samples before its tell. */
    const later = (south: string) =>
      tech({
        ...twoWays,
        id: 'two-ways-later',
        sections: [{ ...twoWays.sections[0], example: [decision('Step north.', beforeOffset(3, walkTo(AWAY)))] }],
        variations: [
          { name: 'From the spot' },
          {
            ...twoWays.variations![1],
            example: { go: [decision(south, beforeOffset(3, walkTo(SPOT)))] },
          },
        ],
      });
    const promptsTo = async (subject: Tech, mode: 'solo' | 'guided' | 'watch') => {
      const { host, session, view } = open(subject, mode, { pickVariation: () => 1 });
      await host.settle();
      // Watch opens on its first world and plays at once.
      if (mode !== 'watch') session.start();
      await host.settle();
      const seen: (string | null)[] = [];
      for (let tick = 0; tick < 3 && view().cycle === null; tick++) host.tick();
      // From the start sample to the tell: offsets 0, 1 (not now) and 2 (now).
      for (let step = 0; step < 3; step++) {
        const prompt = view().prompt;
        seen.push(prompt === null ? null : `${prompt.now ? 'now' : 'next'}: ${prompt.text}`);
        host.tick();
      }
      return seen;
    };

    it.each([
      'solo',
      'guided',
    ] as const)("says nothing a world's prompt would give away in %s until the tell, then the picked world's", async (mode) => {
      expect(await promptsTo(later('Step south.'), mode)).toEqual([null, null, 'now: Step south.']);
      // A cue every world shares gives nothing away.
      expect(await promptsTo(later('Step north.'), mode)).toEqual([
        'next: Step north.',
        'next: Step north.',
        'now: Step north.',
      ]);
    });

    it("keeps Watch's preview of the world it names", async () => {
      expect(await promptsTo(later('Step south.'), 'watch')).toEqual([
        'next: Step north.',
        'next: Step north.',
        'now: Step north.',
      ]);
    });
  });

  it("holds Guided on the picked world's decision", async () => {
    const { host, session, view } = opened([1], 'guided');
    await host.settle();
    session.start();
    host.tickUntil(() => view().guided?.state === 'holding');
    expect(view().guided?.hold).toMatchObject({ sectionId: 'go', prompt: 'Step south.' });
    expect(view().variation).toBeNull();
  });

  it('shows each world in turn in Watch, and names the one it shows', async () => {
    const { host, session, view, pickVariation, prepared } = opened([]);
    await host.settle();
    const watched: (string | undefined)[] = [];
    for (let viewing = 0; viewing < 3; viewing++) {
      session.watch();
      await host.settle();
      watched.push(view().variation?.name);
      expect(prepared).toHaveBeenLastCalledWith(viewing % 2 === 0 ? fromSpot : fromAway);
    }
    expect(watched).toEqual(['From the spot', 'From the other tile', 'From the spot']);
    expect(view().variation).toEqual({ name: 'From the spot', index: 0, count: 2 });
    // Only Solo's attempts were picked.
    expect(pickVariation).toHaveBeenCalledTimes(1);
  });

  it('reviews the world that was played, after a retry has picked another', async () => {
    const { host, session, view } = opened([1, 0]);
    session.setHelp('ghost', true);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().lastVerdict).toMatchObject({ passed: false });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(AWAY)]);

    session.review();
    expect(view()).toMatchObject({ mode: 'review', variation: { name: 'From the other tile', index: 1, count: 2 } });
    expect(session.getExampleTrack()?.cues.map((cue) => cue.input)).toEqual([walkTo(SPOT)]);
  });

  it('tells guidance and comparability which world is playing', async () => {
    const seen: string[] = [];
    const told = tech({
      ...twoWays,
      guidance: {
        applies: ({ variation }) => {
          seen.push(`guidance: ${variation?.name} (${variation?.index})`);
          return undefined;
        },
      },
      comparability: {
        diverged: (_sample, { variation }) => {
          seen.push(`diverged: ${variation?.name}`);
          return null;
        },
        realigns: ({ variation }) => {
          seen.push(`realigns: ${variation?.name}`);
          return true;
        },
      },
    });
    const { host, session, view } = open(told, 'guided', { pickVariation: () => 1 });
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'holding');
    expect(new Set(seen)).toEqual(new Set(['diverged: From the other tile', 'guidance: From the other tile (1)']));
  });

  it('picks with no engine randomness by default', async () => {
    const random = vi.spyOn(Math, 'random');
    const { host, view } = open(twoWays);
    await host.settle();
    expect(view().phase).toBe('ready');
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it('names nothing for a Tech without variations', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    expect(view().variation).toBeNull();
    session.watch();
    await host.settle();
    expect(view().variation).toBeNull();
  });
});

describe('the cycle report', () => {
  const offTheSpot: Hazard = {
    name: 'off the spot',
    observe: ({ state }) =>
      state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? null : 'You stepped off the spot.',
  };
  const onTheSpot: Measure = {
    name: 'ticks on the spot',
    observe: ({ state }) => (state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? 1 : 0),
  };
  const stayGoal = { expect: [], avoid: [offTheSpot], checkpoints: [], within: 5, timeout: '', measures: [onTheSpot] };
  /** Open-ended: stay on the spot through every beat. */
  const stay = lobbyTech({
    id: 'stay',
    sections: [{ id: 'stay', count: 2, start: everySixth, example: [], summary: 'Stay.', goal: stayGoal }],
  });

  it('settles each cycle at its end with everything against it, after the live notice', async () => {
    const { host, session, view } = open(stay);
    await host.settle();
    session.start();
    host.learnerScript.set(8, [walkTo(AWAY)]);
    host.learnerScript.set(10, [walkTo(SPOT)]);
    host.tickUntil(() => view().lastVerdict !== null);
    // The slip shows at once; the cycle's report waits for its end.
    expect(view().lastVerdict).toMatchObject({ passed: false, sectionId: 'stay', cycle: 1 });
    expect(view().reports).toEqual([]);
    host.tickUntil(() => (view().reports?.length ?? 0) > 0);
    const [report] = view().reports!;
    expect(report).toMatchObject({
      sectionId: 'stay',
      cycle: 1,
      passed: false,
      complete: true,
      hazards: [{ name: 'off the spot', reasons: ['You stepped off the spot.'] }],
      missed: [],
      ended: null,
    });
    const slips = report.hazards[0].count;
    expect(slips).toBeGreaterThan(1);
    expect(report.measures).toEqual([{ name: 'ticks on the spot', count: 5 - slips }]);

    // Unchanged while nothing settles, so the strip does not re-render it.
    const settled = view().reports;
    host.tick();
    expect(view().reports).toBe(settled);

    // The next cycle's report replaces it.
    host.tickUntil(() => view().reports !== settled);
    expect(view().reports).toEqual([
      expect.objectContaining({
        sectionId: 'stay',
        cycle: 2,
        passed: true,
        hazards: [{ name: 'off the spot', count: 0, reasons: [] }],
        measures: [{ name: 'ticks on the spot', count: 5 }],
      }),
    ]);
  });

  describe('the slip', () => {
    /** Each new slip object the view published, ticking until `done`. */
    function slipsUntil(host: FakeHost, view: () => TrainingSessionView, done: () => boolean) {
      const seen: NonNullable<TrainingSessionView['slip']>[] = [];
      let last = view().slip;
      host.tickUntil(() => {
        const slip = view().slip;
        if (slip !== last && slip !== null) seen.push(slip);
        last = slip;
        return done();
      });
      return seen;
    }

    it('says each slip of the open cycle as it happens, the first as the verdict does, and clears at its close', async () => {
      const { host, session, view } = open(stay);
      await host.settle();
      session.start();
      expect(view().slip).toBeNull();
      host.learnerScript.set(8, [walkTo(AWAY)]);
      host.learnerScript.set(10, [walkTo(SPOT)]);
      const seen = slipsUntil(host, view, () => view().slip !== null && view().slip!.tick >= 9);
      const verdict = view().lastVerdict!;
      // The first is the verdict's own failure, said the same way.
      expect(seen[0]).toEqual({
        tick: verdict.tick,
        sectionId: verdict.sectionId,
        cycle: verdict.cycle,
        name: verdict.evidence,
        reason: verdict.reason,
        tip: null,
      });
      // Every later one is said on its own tick, not at the report.
      expect(seen.map((slip) => slip.tick)).toEqual([8, 9]);
      expect(seen[1]).toEqual({
        tick: 9,
        sectionId: 'stay',
        cycle: 1,
        name: 'off the spot',
        reason: 'You stepped off the spot.',
        tip: null,
      });
      expect(view().reports).toEqual([]);
      // Back on the spot: no new slip, the same object.
      const said = view().slip;
      host.tick();
      expect(view()).toMatchObject({ tick: 10, reports: [] });
      expect(view().slip).toBe(said);
      // The cycle closes: its report says the rest, and the slip is gone.
      const more = slipsUntil(host, view, () => (view().reports?.length ?? 0) > 0);
      const [report] = view().reports!;
      expect(seen.length + more.length).toBe(report.hazards[0].count);
      expect(view().slip).toBeNull();
      // Nothing about the verdict, the count or the report changed for it.
      expect(view().lastVerdict).toBe(verdict);
      expect(view().stats).toMatchObject({ attempts: 1, cleanPasses: 0 });
    });

    it('is null in Guided and Watch, through the same slips', async () => {
      for (const mode of ['guided', 'watch'] as const) {
        const { host, session, view } = open(stay, mode);
        await host.settle();
        if (mode === 'guided') session.start();
        host.learnerScript.set(8, [walkTo(AWAY)]);
        host.learnerScript.set(10, [walkTo(SPOT)]);
        expect(slipsUntil(host, view, () => host.engine.currentTick === 14)).toEqual([]);
        expect(view().slip).toBeNull();
      }
    });

    it('is null once a one-shot miss settles, and after the re-arm', async () => {
      const once = lobbyTech({
        id: 'stay-once',
        sections: [{ ...stay.sections[0], id: 'stay', count: 1, start: everySixth }],
      });
      const { host, session, view } = open(once);
      await host.settle();
      session.start();
      host.learnerScript.set(8, [walkTo(AWAY)]);
      host.tickUntil(() => view().lastVerdict !== null);
      // Said while the missed attempt plays out, gone once it settles.
      expect(view().slip).toMatchObject({ tick: 8, name: 'off the spot' });
      host.tickUntil(() => view().phase === 'verdict');
      expect(view().slip).toBeNull();
      host.elapse(verdictWait(view));
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', slip: null });
    });
  });

  it("lists a one-shot attempt's cycles together, until the next attempt settles one", async () => {
    const twoSteps = lobbyTech({
      id: 'two-steps',
      sections: [
        {
          id: 'first',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [],
          goal: { ...stayGoal, within: 3 },
        },
        {
          id: 'second',
          start: { name: 'tick eight', within: 8, matches: ({ tick }) => tick === 8 },
          example: [],
          goal: { ...stayGoal, within: 3 },
        },
      ],
    });
    const { host, session, view } = open(twoSteps);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().reports?.map(({ sectionId, passed }) => [sectionId, passed])).toEqual([
      ['first', true],
      ['second', true],
    ]);
    host.elapse(verdictWait(view));
    await host.settle();
    session.start();
    host.tickUntil(() => view().reports?.length === 1);
    expect(view().reports?.[0]).toMatchObject({ sectionId: 'first', passed: true });
  });
});

describe('a take that clicks NPCs the cycle produced', () => {
  it("shows Watch each cycle's own NPCs, and points at the ones its world has", async () => {
    const { host, session, view } = open(clickMarkers, 'watch');
    await host.settle();
    session.setHelp('pointer', true);
    host.tickUntil(() => view().phase === 'paused');
    const attacked = host.fedLog.flatMap(({ input }) =>
      input.kind === 'action' && input.action.type === 'attackTarget' ? [input.action.targetId] : [],
    );
    expect(attacked).toEqual(['marker-6-a', 'marker-6-b', 'marker-12-a', 'marker-12-b']);
    // The pointer's targets are the same NPCs: the example's own world is the one Watch shows.
    expect(session.getExampleTrack()?.cues.map((cue) => cue.target)).toEqual(
      attacked.map((actorId) => ({ kind: 'npc', actorId })),
    );
  });
});

describe('an attempt the until signal ended', () => {
  const ENDING = 'The boss is dead: the phase is over.';
  const subject = lobbyTech({
    id: 'until-the-end',
    sections: [
      {
        id: 'hold',
        start: everySixth,
        until: {
          signal: { name: 'tick 20', matches: ({ tick }) => tick === 20 },
          within: 30,
          onTimeout: { passed: false, reason: 'It never ended.' },
          ending: ENDING,
        },
        example: [],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 2], 'You left the spot.')],
          within: 5,
          timeout: '',
        },
      },
    ],
  });

  it("says the until's ending with the passing verdict", async () => {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      ending: ENDING,
      lastVerdict: {
        passed: true,
        tick: expect.any(Number),
        sectionId: null,
        cycle: null,
        evidence: null,
        reason: null,
      },
    });
  });

  /** A whole fight is a place to stop: it never starts again by itself. */
  describe('a whole fight (purpose: fight) rests on its ending', () => {
    const fight = tech({ ...subject, id: 'the-whole-fight', purpose: 'fight' });

    it('stays on its ending after the kill until the learner restarts, in a Drill', async () => {
      const { host, session, view } = open(fight);
      await host.settle();
      session.start();
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({
        ending: ENDING,
        lastVerdict: { passed: true },
        awaitsRestart: true,
        verdictWaitMs: null,
        actions: { restart: true },
      });
      // What ended it is seen for the usual pause, the fight still running; then the fight is held there.
      expect(host.clock).toBe('running');
      host.elapse(REARM_DELAY_MS - 1);
      await host.settle();
      expect(host.clock).toBe('running');
      host.elapse(1);
      await host.settle();
      expect(host.clock).toBe('held');
      expect(host.tick()).toBe(false);
      // Fight audio is left alone: a sound already playing (the death's) finishes.
      expect(host.audio).toEqual([]);
      // However long it is left, nothing is set up again.
      host.elapse(REARM_DELAY_MS * 20);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', ending: ENDING, awaitsRestart: true });
      expect(host.prepares).toBe(1);
      session.restart();
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', ending: null, awaitsRestart: false });
      expect(host.prepares).toBe(2);
      expect(host.clock).toBe('running');
      expect(host.tick()).toBe(true);
    });

    it('stays on a miss the same way, with its reason still said', async () => {
      const { host, session, view } = open(fight);
      await host.settle();
      session.start();
      host.tickUntil(() => view().tick === 12);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({
        awaitsRestart: true,
        verdictWaitMs: null,
        missed: { reason: 'You left the spot.' },
        lastVerdict: { passed: false },
      });
      host.elapse(REARM_DELAY_MS * 20);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', missed: { reason: 'You left the spot.' } });
      expect(host.prepares).toBe(1);
    });

    it('holds the fight at once when it ends on a miss with no ending of its own: nothing runs on unjudged', async () => {
      // An end the example reaches and this learner does not: off the spot, the attempt runs out its bound.
      const [only] = fight.sections;
      const onTheSpot: Signal = {
        name: 'tick 20 on the spot',
        matches: ({ tick, state }) =>
          tick === 20 && state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1],
      };
      const endless = tech({
        ...fight,
        id: 'never-ends',
        sections: [
          {
            ...only,
            until: { ...only.until!, signal: onTheSpot, within: 20 },
            // Nothing else to miss: only the end that never comes.
            goal: { ...only.goal, checkpoints: [], avoid: [{ name: 'nothing', observe: () => null }] },
          },
        ],
      });
      const { host, session, view } = open(endless);
      await host.settle();
      session.start();
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({
        ending: null,
        lastVerdict: { passed: false, reason: 'It never ended.' },
        awaitsRestart: true,
        missed: { reason: 'It never ended.' },
      });
      expect(host.clock).toBe('held');
      expect(host.tick()).toBe(false);
      expect(host.audio).toEqual([]);
      // A change of mode sets the fight up afresh, like a restart.
      session.watch();
      await host.settle();
      expect(view()).toMatchObject({ mode: 'watch', awaitsRestart: false });
      expect(host.clock).toBe('running');
    });

    it('stays on it in Guided too, played through, until the learner restarts', async () => {
      const { host, session, view } = open(fight, 'guided');
      await host.settle();
      session.start();
      host.tickUntil(() => view().guided?.state === 'done');
      expect(view()).toMatchObject({ ending: ENDING, awaitsRestart: true, guided: { playedThrough: true } });
      host.elapse(REARM_DELAY_MS * 20);
      await host.settle();
      expect(view()).toMatchObject({ ending: ENDING, awaitsRestart: true, guided: { state: 'done' } });
      expect(host.prepares).toBe(1);
      expect(host.clock).toBe('held');
      // Not suspended by the end's hold: every suspension a decision's hold made was lifted.
      expect(host.audio.at(-1) ?? false).toBe(false);
      session.restart();
      await host.settle();
      expect(view()).toMatchObject({ mode: 'guided', phase: 'live', ending: null, awaitsRestart: false });
    });

    it('leaves every other lesson repeating: the same Tech with another purpose sets up again', async () => {
      const { host, session, view } = open(subject);
      await host.settle();
      session.start();
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({ ending: ENDING, awaitsRestart: false, verdictWaitMs: REARM_DELAY_MS });
      host.elapse(REARM_DELAY_MS);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', ending: null });
    });
  });

  it('says it after a miss too, and not once the fight is set up again', async () => {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.tickUntil(() => view().tick === 12);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({ ending: ENDING, lastVerdict: { passed: false, reason: 'You left the spot.' } });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', ending: null });
  });
});

describe('open-ended practice the boss’s death ends', () => {
  const ENDING = 'The boss is dead: the phase is over.';
  const offTheSpot: Hazard = {
    name: 'off the spot',
    observe: ({ state }) =>
      state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? null : 'Off the spot.',
  };
  /** Each sixth tick a cycle, clean when the player stays put for its whole window; the boss dies on `kill`. */
  const toTheKill = (kill: number, start: Opportunity = everySixth) =>
    lobbyTech({
      id: 'to-the-kill',
      sections: [
        {
          id: 'loop',
          name: 'Loop',
          count: 2,
          start,
          endsWhen: { signal: { name: 'the kill', matches: ({ tick }) => tick === kill }, ending: ENDING },
          example: [],
          goal: { expect: [], avoid: [offTheSpot], checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });

  it('ends on the kill: the cycle it cuts short is not counted, and the fight is set up afresh', async () => {
    const subject = toTheKill(21);
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.tickUntil(() => view().phase === 'verdict');
    // Loop 3 opened on 18; the kill on 21 interrupts it, so no third clean pass on 23.
    expect(view()).toMatchObject({
      tick: 21,
      ending: ENDING,
      lastVerdict: { passed: true, sectionId: 'loop', cycle: 2 },
      recent: [{ passed: true }, { passed: true }],
      stats: { unit: 'cycle', attempts: 2, cleanPasses: 2 },
    });
    expect(loadTechProgress(subject.id, 1)).toMatchObject({ attempts: 2, successes: 2 });
    host.elapse(verdictWait(view));
    await host.settle();
    expect(host.prepares).toBe(2);
    expect(view()).toMatchObject({ phase: 'live', ending: null });
  });

  it('says the ending after a missed loop, keeping the miss', async () => {
    const { host, session, view } = open(toTheKill(21));
    await host.settle();
    session.start();
    host.tickUntil(() => view().tick === 18);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      tick: 21,
      ending: ENDING,
      lastVerdict: { passed: false, sectionId: 'loop', cycle: 3, reason: 'Off the spot.' },
      recent: [{ passed: true }, { passed: true }, { passed: false }],
    });
    // The miss as ever; the strip says the ending beside it, in its own neutral note.
    expect(stripMessage(view())).toMatchObject({ tone: 'miss', lead: 'Loop 3 missed.', text: 'Off the spot.' });
  });

  it('with nothing decided, ends on the ending alone: no failure, nothing counted', async () => {
    // A loop starts only with the player on the spot; the learner leaves it at once, so none opens.
    const onTheSpot: Opportunity = {
      name: 'the sixth tick on the spot',
      within: 30,
      matches: ({ tick, state }) => tick % 6 === 0 && state.playerPosition[1] === SPOT[1],
    };
    const { host, session, view } = open(toTheKill(21, onTheSpot));
    await host.settle();
    session.start();
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view()).toMatchObject({
      tick: 21,
      ending: ENDING,
      lastVerdict: null,
      review: null,
      recent: [],
      stats: { attempts: 0, cleanPasses: 0 },
    });
    expect(stripMessage(view())).toEqual({ tone: 'neutral', lead: null, text: ENDING, flashKey: null });
  });

  it('in Guided, says the ending, then sets the fight up afresh and waits, even after a miss', async () => {
    const { host, session, view } = open(toTheKill(21), 'guided');
    await host.settle();
    session.start();
    host.tickUntil(() => view().tick === 18);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().note?.kind === 'miss');
    host.tickUntil(() => view().tick === 21);
    // The authored end: not a restart.
    expect(view()).toMatchObject({ ending: ENDING, guided: { state: 'done' } });
    expect(view().note?.kind).not.toBe('restarted');
    expect(host.clock).not.toBe('held');
    host.elapse(verdictWait(view));
    await host.settle();
    expect(host.prepares).toBe(2);
    expect(view()).toMatchObject({ phase: 'ready', mode: 'guided', ending: null, guided: { playedThrough: true } });
  });
});

describe('settled result receipts', () => {
  const ENDING = 'The boss is dead: the phase is over.';
  /** One attempt: be on the spot just after the sixth tick. */
  const oneShot = lobbyTech({
    id: 'one-shot',
    sections: [
      {
        id: 'hold',
        start: everySixth,
        example: [],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 2], 'You left the spot.')],
          within: 5,
          timeout: '',
        },
      },
    ],
  });
  /** Open-ended: a loop every sixth tick, clean while the player stays put; the boss dies on `kill`. */
  const offTheSpot: Hazard = {
    name: 'off the spot',
    observe: ({ state }) =>
      state.playerPosition[0] === SPOT[0] && state.playerPosition[1] === SPOT[1] ? null : 'Off the spot.',
  };
  const toTheKill = (kill: number) =>
    lobbyTech({
      id: 'to-the-kill',
      sections: [
        {
          id: 'loop',
          name: 'Loop',
          count: 2,
          start: everySixth,
          endsWhen: { signal: { name: 'the kill', matches: ({ tick }) => tick === kill }, ending: ENDING },
          example: [],
          goal: { expect: [], avoid: [offTheSpot], checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });

  async function started(subject: Tech) {
    const opened = open(subject);
    await opened.host.settle();
    opened.session.start();
    return opened;
  }

  it('files a clean attempt once it settles, frozen, with its report and no ending', async () => {
    const { host, view } = await started(oneShot);
    expect(view().receipts).toEqual([]);
    host.tickUntil(() => view().phase === 'verdict');
    const [receipt] = view().receipts;
    expect(view().receipts).toHaveLength(1);
    expect(receipt).toMatchObject({
      id: 1,
      unit: 1,
      techId: 'one-shot',
      mode: 'solo',
      outcome: 'clean',
      sectionId: null,
      cycle: null,
      assisted: false,
      evidence: null,
      reason: null,
      slips: [],
      reports: [{ sectionId: 'hold', cycle: 1, passed: true }],
      ending: null,
    });
    expect(receipt.id).toBe(view().recent[0].id);
    expect(Object.isFrozen(receipt) && Object.isFrozen(receipt.reports)).toBe(true);
    expect(Object.isFrozen(view().receipts)).toBe(true);
  });

  describe('after a miss, time to read why before the next attempt', () => {
    const TIP = 'Stay on the spot until the sixth tick.';
    const LONG =
      'You left the spot before the sixth tick had come round, and the attempt only counts if you are standing on it then.';
    const longMiss = lobbyTech({
      id: 'long-miss',
      sections: [
        {
          ...oneShot.sections[0],
          goal: { ...oneShot.sections[0].goal, checkpoints: [onTile(SPOT, [1, 2], LONG)] },
        },
      ],
    });

    it('waits the reading time of the miss, never less than the usual pause, and nothing extra after a clean attempt', () => {
      expect(rearmDelayMs(null)).toBe(REARM_DELAY_MS);
      // A short reason still has the reading rule's minimum, which is longer than the usual pause.
      const short = { reason: 'You left the spot.' };
      expect(rearmDelayMs(short)).toBe(readingTicks('Missed. You left the spot.') * 600);
      expect(rearmDelayMs(short)).toBeGreaterThan(REARM_DELAY_MS);
      expect(rearmDelayMs({ reason: LONG })).toBe(readingTicks(`Missed. ${LONG}`) * 600);
      expect(rearmDelayMs({ reason: LONG })).toBeGreaterThan(rearmDelayMs(short));
    });

    it('counts the tip shown with the miss: the lead, the reason and the tip are read together', () => {
      expect(missWords({ reason: LONG, tip: null })).toBe(`Missed. ${LONG}`);
      expect(missWords({ reason: LONG, tip: TIP })).toBe(`Missed. ${LONG} ${TIP}`);
      expect(rearmDelayMs({ reason: LONG, tip: TIP })).toBe(readingTicks(`Missed. ${LONG} ${TIP}`) * 600);
      expect(rearmDelayMs({ reason: LONG, tip: TIP })).toBeGreaterThan(rearmDelayMs({ reason: LONG, tip: null }));
    });

    it('waits for the tip too when the missed check has one, and keeps the miss said through the wait', async () => {
      const [check] = longMiss.sections[0].goal.checkpoints;
      const tipped = tech({
        ...longMiss,
        id: 'long-miss-tip',
        tips: [{ text: TIP, checks: [check.name], decisions: [], follow: () => [] }],
      });
      const { host, view } = await started(tipped);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      const wait = rearmDelayMs({ reason: LONG, tip: TIP });
      expect(view()).toMatchObject({ verdictWaitMs: wait, missed: { reason: LONG, tip: TIP } });
      expect(wait).toBe(readingTicks(missWords(view().missed!)) * 600);
      host.elapse(wait - 1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', missed: { tip: TIP } });
      host.elapse(1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', missed: null, verdictWaitMs: null });
    });

    it('keeps the reason said through the wait, then sets the next attempt up', async () => {
      const { host, view } = await started(longMiss);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      const wait = rearmDelayMs({ reason: LONG });
      expect(view()).toMatchObject({ verdictWaitMs: wait, missed: { reason: LONG }, lastVerdict: { passed: false } });
      expect(missLine({ ...view(), phase: 'live' })).toMatchObject({ lead: 'Missed.', text: LONG });
      // The fight runs on meanwhile; the line and the wait stay as they are.
      host.ticks(3);
      host.elapse(wait - 1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'verdict', verdictWaitMs: wait, missed: { reason: LONG } });
      expect(host.prepares).toBe(1);
      host.elapse(1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', missed: null, verdictWaitMs: null });
      expect(host.prepares).toBe(2);
    });

    it('re-arms a clean attempt after the usual pause, with nothing said', async () => {
      const { host, view } = await started(longMiss);
      host.tickUntil(() => view().phase === 'verdict');
      expect(view()).toMatchObject({ lastVerdict: { passed: true }, missed: null, verdictWaitMs: REARM_DELAY_MS });
      host.elapse(REARM_DELAY_MS - 1);
      await host.settle();
      expect(view().phase).toBe('verdict');
      host.elapse(1);
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', verdictWaitMs: null });
    });

    it('never makes a restart wait: it starts the next attempt at once and clears the line', async () => {
      const { host, session, view } = await started(longMiss);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().phase === 'verdict');
      expect(view().missed).not.toBeNull();
      session.restart();
      expect(view()).toMatchObject({ phase: 'preparing', missed: null, verdictWaitMs: null });
      await host.settle();
      expect(view()).toMatchObject({ phase: 'live', missed: null });
      expect(host.prepares).toBe(2);
      // The wait it cut short sets nothing up again.
      host.elapse(rearmDelayMs({ reason: LONG }) * 2);
      await host.settle();
      expect(host.prepares).toBe(2);
      expect(view().phase).toBe('live');
    });

    it('leaves Guided as it was: its run ends and is set up again after the usual pause', async () => {
      const opened = open(longMiss, 'guided');
      await opened.host.settle();
      opened.session.start();
      opened.host.learner(walkTo(AWAY));
      opened.host.tickUntil(() => opened.view().guided?.state === 'done');
      expect(opened.view()).toMatchObject({ missed: null, verdictWaitMs: null });
      opened.host.elapse(REARM_DELAY_MS);
      await opened.host.settle();
      expect(opened.host.prepares).toBe(2);
    });
  });

  describe('the lesson that practices a missed check alone', () => {
    /** The loop's hazard, naming the Tech that practices it alone; a reminder beside it names one too. */
    const practiced = (id: string, practicedIn: string) =>
      lobbyTech({
        id,
        sections: [
          {
            id: 'loop',
            name: 'Loop',
            count: 2,
            start: everySixth,
            example: [],
            goal: {
              expect: [],
              avoid: [
                { ...offTheSpot, practicedIn },
                {
                  ...offTheSpot,
                  name: 'off the spot, as advice',
                  reminder: { advice: 'Stay on the spot.' },
                  practicedIn: 'reminded-alone',
                },
              ],
              checkpoints: [],
              within: 5,
              timeout: '',
            },
          },
        ],
      });
    const alone = lobbyTech({ id: 'spot-alone', title: 'Stay on the spot', sections: oneShot.sections });

    it('is on a miss’s receipt by the check missed, never on a clean one or for a reminder', async () => {
      const { host, view } = await started(practiced('layered', 'spot-alone'));
      host.tickUntil(() => view().receipts.length === 1);
      expect(view().receipts[0]).toMatchObject({ outcome: 'clean', practice: [] });
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().receipts.length === 2);
      const miss = view().receipts[1];
      expect(miss).toMatchObject({ outcome: 'miss', practice: [{ check: 'off the spot', techId: 'spot-alone' }] });
      expect(Object.isFrozen(miss.practice)).toBe(true);
      // Its title comes from the catalog; a Tech the catalog does not have offers nothing.
      expect(practiceOffers(miss, [alone])).toEqual([
        { techId: 'spot-alone', title: 'Stay on the spot', checks: ['off the spot'] },
      ]);
      expect(practiceOffers(miss, [])).toEqual([]);
      expect(practiceOffers(view().receipts[0], [alone])).toEqual([]);
      expect(practiceOffers(null, [alone])).toEqual([]);
    });

    /**
     * The offer is read from what the cycle settled with, not from the few slips kept for display: the
     * judge names one slip a sample and a receipt keeps eight, so a missed check can have none.
     */
    it('offers every lesson a settled miss names: two checks missed on one sample, and more than a receipt keeps slips for', async () => {
      const also = (name: string, practicedIn: string): Hazard => ({ ...offTheSpot, name, practicedIn });
      const many = Array.from({ length: 9 }, (_, index) => also(`check ${index + 1}`, `alone-${index + 1}`));
      const layered = lobbyTech({
        id: 'many-at-once',
        sections: [
          {
            id: 'hold',
            start: everySixth,
            example: [],
            goal: {
              expect: [],
              avoid: [{ ...offTheSpot, practicedIn: 'spot-alone' }, ...many],
              checkpoints: [],
              within: 5,
              timeout: '',
            },
          },
        ],
      });
      const { host, view } = await started(layered);
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().receipts.length === 1);
      const [miss] = view().receipts;
      // All ten fired on the same samples: the verdict's own check first, then the rest in the goal's order.
      expect(miss.reports[0].hazards.every((hazard) => hazard.count > 0)).toBe(true);
      expect(miss.practice).toEqual([
        { check: 'off the spot', techId: 'spot-alone' },
        ...many.map((check) => ({ check: check.name, techId: check.practicedIn })),
      ]);
    });

    it('takes a check’s lesson from the section it was missed in, where two sections name the same check', async () => {
      const section = (id: string, tick: number, practicedIn: string) => ({
        id,
        start: { name: `tick ${tick}`, within: 12, matches: (sample: Sample) => sample.tick === tick },
        example: [],
        goal: { expect: [], avoid: [{ ...offTheSpot, practicedIn }], checkpoints: [], within: 3, timeout: '' },
      });
      const twice = lobbyTech({
        id: 'same-check-twice',
        sections: [section('first', 3, 'first-alone'), section('second', 9, 'second-alone')],
      });
      // Off the spot for the first section only: back on it before the second begins.
      const one = await started(twice);
      one.host.learner(walkTo(AWAY));
      one.host.learnerScript.set(7, [walkTo(SPOT)]);
      one.host.tickUntil(() => one.view().receipts.length === 1);
      expect(one.view().receipts[0].reports.map((report) => [report.sectionId, report.passed])).toEqual([
        ['first', false],
        ['second', true],
      ]);
      expect(one.view().receipts[0].practice).toEqual([{ check: 'off the spot', techId: 'first-alone' }]);
      // Off it throughout: each section's own lesson, the verdict's first.
      const both = await started(twice);
      both.host.learner(walkTo(AWAY));
      both.host.tickUntil(() => both.view().receipts.length === 1);
      expect(both.view().receipts[0].practice).toEqual([
        { check: 'off the spot', techId: 'first-alone' },
        { check: 'off the spot', techId: 'second-alone' },
      ]);
    });

    it('is not offered inside that lesson itself', async () => {
      const { host, view } = await started(practiced('spot-alone', 'spot-alone'));
      host.learner(walkTo(AWAY));
      host.tickUntil(() => view().receipts.some((receipt) => receipt.outcome === 'miss'));
      expect(view().receipts.find((receipt) => receipt.outcome === 'miss')!.practice).toEqual([]);
    });
  });

  /**
   * An open-ended drill runs for as long as the learner practices: what it keeps for a cycle is
   * dropped once that cycle's receipt is filed, and Review of a miss holds its own copy.
   */
  it('keeps a long open-ended run’s bookkeeping to the cycles still open, and Review of a miss still works', async () => {
    const [x, y] = SPOT;
    const offTheLine: Outcome = {
      name: 'off the line',
      observe: (sample, { start, offset }) =>
        offset < 3
          ? null
          : sample.state.playerPosition[0] === start.state.playerPosition[0]
            ? { passed: false, reason: 'The line hit you.' }
            : { passed: true },
    };
    // A line through the learner's tile every sixth tick, with a marked step off it: a marker each cycle.
    const lineLoop = lobbyTech({
      id: 'line-loop',
      guidance: lineDodge.guidance,
      sections: [
        {
          id: 'loop',
          count: 2,
          start: everySixth,
          example: [
            decision('Step east off the line.', beforeOffset(1, walkTo([x + 1, y]))),
            beforeOffset(4, walkTo(SPOT)),
          ],
          goal: { expect: [offTheLine], avoid: [], checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });
    const { host, session, view } = await started(lineLoop);
    // The drill's own markers on (every cycle is assisted, and marked); the learner never steps: a miss each cycle.
    session.setHelp('drillStepMarkers', true);
    host.tickUntil(() => view().receipts.filter((receipt) => receipt.outcome === 'miss').length >= 3);
    const kept = () => {
      const { run } = session as unknown as {
        run: {
          marks: readonly unknown[];
          stood: Map<string, unknown>;
          starts: Map<string, unknown>;
          slips: Map<string, unknown>;
          assistedCycles: Set<string>;
          cycleReports: readonly unknown[];
        };
      };
      return {
        marks: run.marks.length,
        stood: run.stood.size,
        starts: run.starts.size,
        slips: run.slips.size,
        assistedCycles: run.assistedCycles.size,
        cycleReports: run.cycleReports.length,
      };
    };
    host.tickUntil(() => (view().tick ?? 0) >= 6 * 80);
    // Eighty cycles on, only the open cycle's is kept, and at most the one just closed.
    expect(view().stats).toMatchObject({ attempts: 0 });
    expect(view().recent.at(-1)).toMatchObject({ passed: false, assisted: true });
    const late = kept();
    for (const [what, size] of Object.entries(late)) expect(size, what).toBeLessThanOrEqual(2);
    expect(late.cycleReports).toBe(0);
    expect((view().stepMarks ?? []).length).toBeLessThanOrEqual(2);
    // The latest miss is still reviewable, with its own frames and its marker, and where the learner stood.
    const receipt = view().receipts.at(-1)!;
    expect(receipt).toMatchObject({ outcome: 'miss', reports: [{ passed: false }], slips: [{ name: 'off the line' }] });
    session.review(view().reviewableReceipt!);
    expect(view()).toMatchObject({ mode: 'review', review: { reason: 'The line hit you.' } });
    expect(view().transport!.captured).toBeGreaterThan(0);
    expect(view().stepMarks).toEqual([expect.objectContaining({ step: [x + 1, y], stood: SPOT })]);
  });

  it('files a miss with its words as shown, its slip, and Review of exactly it', async () => {
    const { host, session, view } = await started(oneShot);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'verdict');
    const [receipt] = view().receipts;
    expect(receipt).toMatchObject({
      outcome: 'miss',
      unit: 1,
      evidence: view().lastVerdict!.evidence,
      reason: 'You left the spot.',
      slips: [{ name: view().lastVerdict!.evidence, reason: 'You left the spot.' }],
      reports: [{ passed: false }],
    });
    expect(view().reviewableReceipt).toBe(receipt.id);
    expect(session.canReview(receipt.id)).toBe(true);
    expect(session.canReview(receipt.id + 1)).toBe(false);
    session.review(receipt.id + 1);
    expect(view().mode).toBe('solo');
    session.review(receipt.id);
    expect(view()).toMatchObject({
      mode: 'review',
      review: { tick: view().lastVerdict!.tick, reason: 'You left the spot.' },
    });
    // Back to drill: its ready state, one Start away.
    session.solo();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready' });
  });

  it('marks a unit played with the ghost as assisted', async () => {
    const opened = open(oneShot);
    await opened.host.settle();
    opened.session.setHelp('ghost', true);
    opened.session.start();
    opened.host.tickUntil(() => opened.view().phase === 'verdict');
    expect(opened.view().receipts[0]).toMatchObject({ outcome: 'clean', assisted: true, unit: 1 });
  });

  it('files each loop as it settles, the same list between settlements', async () => {
    const { host, view } = await started(toTheKill(200));
    host.tickUntil(() => view().receipts.length === 1);
    const first = view().receipts;
    expect(first[0]).toMatchObject({ outcome: 'clean', sectionId: 'loop', cycle: 1, unit: 1 });
    // Ticks inside the next loop settle nothing: the very same array.
    host.ticks(3);
    expect(view().receipts).toBe(first);
    host.tickUntil(() => view().receipts.length === 2);
    expect(view().receipts).not.toBe(first);
    expect(view().receipts[0]).toBe(first[0]);
  });

  it('keeps an ending that interrupts an undecided loop as that loop, interrupted, inventing no result', async () => {
    const { host, view } = await started(toTheKill(21));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().receipts.map(({ outcome, unit, ending }) => ({ outcome, unit, ending }))).toEqual([
      { outcome: 'clean', unit: 1, ending: null },
      { outcome: 'clean', unit: 2, ending: null },
      { outcome: 'interrupted', unit: null, ending: ENDING },
    ]);
    expect(view().receipts[2]).toMatchObject({ cycle: 3, evidence: null, reason: null, reports: [] });
    // Kept after the next setup clears the view's ending.
    host.elapse(verdictWait(view));
    await host.settle();
    expect(view()).toMatchObject({ phase: 'live', ending: null });
    expect(view().receipts[2].ending).toBe(ENDING);
  });

  it('files an ending between loops as an ending alone', async () => {
    // Loop 2 closes on 17; the boss dies on 18, before a third opens.
    const { host, view } = await started(toTheKill(18));
    host.tickUntil(() => view().phase === 'verdict');
    expect(view().receipts.at(-1)).toMatchObject({ outcome: null, unit: null, mode: 'solo', ending: ENDING });
    expect(view().receipts).toHaveLength(3);
  });

  it('files nothing for a loop the learner leaves undecided by switching', async () => {
    const { host, session, view } = await started(toTheKill(200));
    host.tickUntil(() => view().receipts.length === 1);
    host.tickUntil(() => view().cycle?.number === 2);
    session.guided();
    await host.settle();
    expect(view().receipts).toHaveLength(1);
  });

  it(`keeps at most ${RECEIPT_LIMIT}, dropping the oldest; a receipt held stays readable`, async () => {
    const { host, view } = await started(toTheKill(100_000));
    host.tickUntil(() => view().receipts.length === 1);
    const oldest = view().receipts[0];
    host.tickUntil(() => view().receipts.at(-1)!.id === RECEIPT_LIMIT + 1, (RECEIPT_LIMIT + 2) * 6);
    expect(view().receipts).toHaveLength(RECEIPT_LIMIT);
    expect(view().receipts[0].id).toBe(2);
    expect(view().receipts).not.toContain(oldest);
    expect(oldest).toMatchObject({ id: 1, outcome: 'clean', cycle: 1 });
  });

  it('reviews only the most recent miss: an older one stays readable but is refused', async () => {
    const { host, session, view } = await started(holdTheSpot);
    host.tickUntil(() => view().entry === 'in-cycle');
    const miss = async () => {
      const filed = view().receipts.at(-1)?.id ?? 0;
      host.learner(walkTo(AWAY));
      host.tickUntil(() => (view().receipts.at(-1)?.id ?? 0) > filed && view().receipts.at(-1)?.outcome === 'miss');
      const missed = view().receipts.at(-1)!;
      host.learner(walkTo(SPOT));
      host.tickUntil(() => view().entry === 'in-cycle');
      return missed;
    };
    const older = await miss();
    expect(session.canReview(older.id)).toBe(true);
    const newer = await miss();
    expect(newer.id).not.toBe(older.id);
    expect(session.canReview(older.id)).toBe(false);
    expect(view().reviewableReceipt).toBe(newer.id);
    session.review(older.id);
    expect(view().mode).toBe('solo');
    session.review(newer.id);
    expect(view()).toMatchObject({ mode: 'review', review: { sectionId: newer.sectionId, cycle: newer.cycle } });
    expect(older.reason).toBe('You left the spot.');
  });

  it('files a Guided run that an ending stopped as the ending alone', async () => {
    const opened = open(toTheKill(21), 'guided');
    await opened.host.settle();
    opened.session.start();
    opened.host.tickUntil(() => opened.view().guided?.playedThrough === true);
    expect(opened.view().receipts).toEqual([
      expect.objectContaining({ mode: 'guided', outcome: null, ending: ENDING }),
    ]);
  });
});

describe('atomic start intents', () => {
  it('prepares the mode and starts it once, straight from any state', async () => {
    const { host, session, view } = open(holdTheSpot, 'watch');
    await host.settle();
    const before = host.prepares;
    session.startGuided();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'preparing' });
    await host.settle();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'live' });
    expect(host.prepares).toBe(before + 1);
    expect(host.clock).toBe('running');
    host.ticks(2);
    await host.settle();
    expect(host.prepares).toBe(before + 1);
    session.startDrill();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'live' });
    expect(host.prepares).toBe(before + 2);
  });

  it('is canceled by a newer intent: only the last one starts', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    host.gated = true;
    session.startGuided();
    await host.settle();
    session.startDrill();
    host.openGates();
    await host.settle();
    host.openGates();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'live' });
  });

  it('is canceled by exit or a plain switch, the clock held', async () => {
    const left = open(holdTheSpot);
    await left.host.settle();
    left.host.gated = true;
    left.session.startDrill();
    await left.host.settle();
    left.session.exit();
    left.host.openGates();
    await left.host.settle();
    // Nothing started from the canceled intent.
    expect(left.host.clock).toBe('held');
    expect(left.view().phase).not.toBe('live');
    expect(left.host.ticks(3)).toBe(0);

    const switched = open(holdTheSpot);
    await switched.host.settle();
    switched.session.startDrill();
    switched.session.guided();
    await switched.host.settle();
    expect(switched.view()).toMatchObject({ mode: 'guided', phase: 'ready' });
    expect(switched.host.clock).toBe('held');
  });

  it('leaves the clock held on a setup error', async () => {
    const { host, session, view } = open(holdTheSpot);
    await host.settle();
    host.refusePrepare = new Error('no arena');
    session.startDrill();
    await host.settle();
    expect(view()).toMatchObject({ phase: 'error', error: { detail: 'no arena' } });
    expect(host.clock).toBe('held');
  });

  it('opens straight into a start when asked to, once', async () => {
    const guided = open(holdTheSpot, 'guided', { start: true });
    await guided.host.settle();
    expect(guided.view()).toMatchObject({ mode: 'guided', phase: 'live' });
    expect(guided.host.prepares).toBe(1);
    const drill = open(holdTheSpot, 'solo', { start: true });
    await drill.host.settle();
    expect(drill.view()).toMatchObject({ mode: 'solo', phase: 'live' });
    expect(drill.host.prepares).toBe(1);
    // Without it, as ever: ready.
    const ready = open(holdTheSpot, 'solo');
    await ready.host.settle();
    expect(ready.view()).toMatchObject({ mode: 'solo', phase: 'ready' });
  });

  it('leaves the one-shot re-arm at 1.5 s', () => {
    expect(REARM_DELAY_MS).toBe(1500);
  });
});

describe('a preview: Watch looping beside the menu', () => {
  /** One attempt: be on the spot just after the sixth tick; the example stands there. */
  const shortLesson = lobbyTech({
    id: 'short-lesson',
    sections: [
      {
        id: 'hold',
        start: everySixth,
        example: [],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(SPOT, [1, 2], 'You left the spot.')],
          within: 5,
          timeout: '',
        },
      },
    ],
  });

  it('plays the example to its end, holds, and plays it again, scoring and storing nothing', async () => {
    const { host, view } = open(shortLesson, 'watch', { preview: true });
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching', preview: true });
    const prepared = host.prepares;
    host.tickUntil(() => view().transport?.ended === true);
    // Held at its end a moment, with no handoff to choose from.
    host.elapse(PREVIEW_HOLD_MS - 1);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'paused', transport: { ended: true } });
    expect(host.prepares).toBe(prepared);
    host.elapse(1);
    await host.settle();
    expect(view()).toMatchObject({ mode: 'watch', phase: 'watching', preview: true, transport: { position: 0 } });
    expect(host.prepares).toBe(prepared + 1);
    host.tickUntil(() => view().transport?.ended === true);
    host.elapse(PREVIEW_HOLD_MS);
    await host.settle();
    expect(host.prepares).toBe(prepared + 2);
    // Nothing judged, counted, filed or stored: the menu's suggested start still sees a lesson never tried.
    expect(view()).toMatchObject({
      stats: { attempts: 0, cleanPasses: 0 },
      recent: [],
      receipts: [],
      lastVerdict: null,
    });
    expect(loadTechProgress(shortLesson.id, 1)).toBeNull();
  });

  it('is an ordinary Watch without the option: it ends and waits', async () => {
    const { host, view } = open(shortLesson, 'watch');
    await host.settle();
    host.tickUntil(() => view().transport?.ended === true);
    const prepared = host.prepares;
    host.elapse(PREVIEW_HOLD_MS * 3);
    await host.settle();
    expect(view()).toMatchObject({ preview: false, phase: 'paused', transport: { ended: true } });
    expect(host.prepares).toBe(prepared);
  });

  it('stops looping once it leaves Watch or exits', async () => {
    const { host, session, view } = open(shortLesson, 'watch', { preview: true });
    await host.settle();
    host.tickUntil(() => view().transport?.ended === true);
    session.exit();
    const prepared = host.prepares;
    host.elapse(PREVIEW_HOLD_MS * 2);
    await host.settle();
    expect(host.prepares).toBe(prepared);
  });
});

describe('a reminder in a drill', () => {
  const wandered: Hazard = {
    name: 'off the spot',
    observe: ({ state }) => (state.playerPosition[1] === SPOT[1] ? null : 'You wandered off the spot.'),
    reminder: { advice: 'Stay on the spot between steps.' },
  };
  /** One attempt: be on the spot just after tick three; wandering off afterward is only a reminder. */
  const strolls = lobbyTech({
    id: 'strolls',
    sections: [
      {
        id: 'go',
        start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
        example: [],
        goal: {
          expect: [],
          avoid: [wandered],
          checkpoints: [onTile(SPOT, [1, 2], 'You were not on the spot.')],
          within: 8,
          timeout: '',
        },
      },
    ],
  });

  it('says its advice once as it happens and counts the attempt clean, with nothing to review', async () => {
    const { host, session, view, views } = open(strolls);
    await host.settle();
    session.start();
    host.learnerScript.set(6, [walkTo(AWAY)]);
    host.tickUntil(() => view().note !== null);
    expect(view()).toMatchObject({
      phase: 'live',
      slip: null,
      note: { kind: 'reminder', text: 'Stay on the spot between steps.' },
    });
    expect(stripMessage(view())).toMatchObject({ tone: 'neutral', text: '' });
    host.tickUntil(() => view().phase === 'verdict');
    // Said once though it fired on every sample after: one occurrence.
    expect(new Set(views.map((shown) => shown.note).filter((note) => note !== null)).size).toBe(1);
    expect(view()).toMatchObject({
      lastVerdict: { passed: true },
      recent: [{ passed: true }],
      review: null,
      reviewableReceipt: null,
      stats: { attempts: 1, cleanPasses: 1 },
    });
    expect(session.canReview(view().receipts[0].id)).toBe(false);
    expect(view().receipts[0]).toMatchObject({
      outcome: 'clean',
      evidence: null,
      reason: null,
      slips: [],
      reports: [
        {
          passed: true,
          hazards: [],
          reminders: [{ kind: 'hazard', name: 'off the spot', advice: 'Stay on the spot between steps.', count: 1 }],
        },
      ],
    });
    expect(loadTechProgress(strolls.id, 1)).toMatchObject({ attempts: 1, successes: 1 });
  });
});

/**
 * Nothing the session says changes faster than it can be read: a note stays as long as its words take
 * (`readingTicks`), and one said meanwhile waits for it rather than replace it.
 */
describe('how long a note is said for', () => {
  const LONG =
    'Stay on the spot between steps, because a step cancels your attack and the next one only starts when you click again.';
  const SHORT = 'Keep your prayer on.';
  /** Advice said on each of `ticks`: a reminder hazard that goes against the learner on those samples alone. */
  const saidOn = (name: string, advice: string, ...ticks: number[]): Hazard => ({
    name,
    observe: ({ tick }) => (ticks.includes(tick) ? 'It happened.' : null),
    reminder: { advice },
  });
  const never: Hazard = { name: 'never', observe: () => null };
  /** A drill that stays live for forty ticks, saying `advice` as it goes. */
  const talks = (...advice: Hazard[]) =>
    lobbyTech({
      id: 'talks',
      sections: [
        {
          id: 'go',
          start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
          example: [],
          goal: { expect: [], avoid: [never, ...advice], checkpoints: [], within: 40, timeout: '' },
        },
      ],
    });

  /** The note's text on each tick from 4 to `through`. */
  async function notesOf(subject: Tech, through: number): Promise<Map<number, string | null>> {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    const shown = new Map<number, string | null>();
    host.tickUntil(() => {
      const tick = view().tick ?? 0;
      if (tick >= 4) shown.set(tick, view().note?.text ?? null);
      return tick >= through;
    });
    session.exit();
    return shown;
  }
  const ticksShowing = (shown: Map<number, string | null>, text: string) =>
    [...shown].filter(([, note]) => note === text).map(([tick]) => tick);
  const span = (from: number, ticks: number) => Array.from({ length: ticks + 1 }, (_, index) => from + index);

  it('follows the reading rule: three ticks for ten words and two to notice it, never under five', () => {
    expect(wordCount(LONG)).toBe(22);
    expect(readingTicks(LONG)).toBe(9);
    expect(readingTicks(SHORT)).toBe(NOTE_TICKS);
    expect(readingTicks('')).toBe(NOTE_TICKS);
  });

  it('says a long note for as long as it takes to read, a short one for the minimum', async () => {
    const long = await notesOf(talks(saidOn('long', LONG, 5)), 20);
    expect(ticksShowing(long, LONG)).toEqual(span(5, readingTicks(LONG)));
    const short = await notesOf(talks(saidOn('short', SHORT, 5)), 20);
    expect(ticksShowing(short, SHORT)).toEqual(span(5, NOTE_TICKS));
  });

  it('never replaces a note still being read: the next one waits, then has its own full time', async () => {
    const shown = await notesOf(talks(saidOn('long', LONG, 5), saidOn('short', SHORT, 8)), 30);
    const longTicks = span(5, readingTicks(LONG));
    expect(ticksShowing(shown, LONG)).toEqual(longTicks);
    const next = longTicks.at(-1)! + 1;
    expect(ticksShowing(shown, SHORT)).toEqual(span(next, readingTicks(SHORT)));
  });

  it('drops a waiting note whose turn does not come in time, rather than say it late', async () => {
    // Said on tick 6, behind a note read through tick 14: its turn would come nine ticks later.
    const shown = await notesOf(talks(saidOn('long', LONG, 5), saidOn('short', SHORT, 6)), 30);
    expect(14 + 1 - 6).toBeGreaterThan(NOTE_WAIT_TICKS);
    expect(ticksShowing(shown, LONG)).toEqual(span(5, readingTicks(LONG)));
    expect(ticksShowing(shown, SHORT)).toEqual([]);
  });

  it('does not say the line already showing a second time: it stays that much longer', async () => {
    const shown = await notesOf(talks(saidOn('short', SHORT, 5, 8)), 30);
    expect(ticksShowing(shown, SHORT)).toEqual(span(5, 3 + readingTicks(SHORT)));
  });

  /** A drill of loops, each six ticks, whose required hazards fire on the samples given: a miss each. */
  const missesOn = (...hazards: Hazard[]) =>
    lobbyTech({
      id: 'misses',
      sections: [
        {
          id: 'loop',
          name: 'Loop',
          count: 2,
          start: everySixth,
          example: [],
          goal: { expect: [], avoid: hazards, checkpoints: [], within: 5, timeout: '' },
        },
      ],
    });
  /** Hits a learner who is off the spot on any of `ticks`; the example never leaves it. */
  const hitOn = (name: string, reason: string, ...ticks: number[]): Hazard => ({
    name,
    observe: ({ tick, state }) => (ticks.includes(tick) && state.playerPosition[1] !== SPOT[1] ? reason : null),
  });
  /** What the Drill says of a miss (`missLine`) on each tick from 6 to `through`. */
  async function missesOf(subject: Tech, through: number): Promise<Map<number, string | null>> {
    const { host, session, view } = open(subject);
    await host.settle();
    session.start();
    host.learner(walkTo(AWAY));
    const shown = new Map<number, string | null>();
    host.tickUntil(() => {
      const tick = view().tick ?? 0;
      if (tick >= 6) shown.set(tick, missLine(view())?.text ?? null);
      return tick >= through;
    });
    session.exit();
    return shown;
  }

  it('says a Drill’s miss as it happens, for as long as it takes to read, while the fight runs on', async () => {
    const shown = await missesOf(missesOn(hitOn('long', LONG, 8)), 30);
    expect(ticksShowing(shown, LONG)).toEqual(span(8, readingTicks(`Missed. ${LONG}`)));
    const short = await missesOf(missesOn(hitOn('short', SHORT, 8)), 30);
    expect(ticksShowing(short, SHORT)).toEqual(span(8, readingTicks(`Missed. ${SHORT}`)));
  });

  it('says a miss whose check has a tip for the time the reason and the tip take together', async () => {
    const TIP = 'Stay on the spot until the loop is over.';
    const tipped = tech({
      ...missesOn(hitOn('long', LONG, 8)),
      tips: [{ text: TIP, checks: ['long'], decisions: [], follow: () => [] }],
    });
    const shown = await missesOf(tipped, 30);
    expect(readingTicks(`Missed. ${LONG} ${TIP}`)).toBeGreaterThan(readingTicks(`Missed. ${LONG}`));
    expect(ticksShowing(shown, LONG)).toEqual(span(8, readingTicks(`Missed. ${LONG} ${TIP}`)));
  });

  it('never replaces a miss still being read: the next one follows it, with its own full time', async () => {
    const shown = await missesOf(missesOn(hitOn('long', LONG, 8), hitOn('short', SHORT, 14)), 40);
    const longTicks = span(8, readingTicks(`Missed. ${LONG}`));
    expect(ticksShowing(shown, LONG)).toEqual(longTicks);
    expect(ticksShowing(shown, SHORT)).toEqual(span(longTicks.at(-1)! + 1, readingTicks(`Missed. ${SHORT}`)));
  });

  it('says a miss that goes on over several ticks once, and keeps it in the view for the strip alone', async () => {
    const { host, session, view, views } = open(missesOn(hitOn('long', LONG, 8, 9, 10)));
    await host.settle();
    session.start();
    host.learner(walkTo(AWAY));
    host.tickUntil(() => (view().tick ?? 0) >= 12);
    expect(view().missed).toMatchObject({ tick: 8, name: 'long', reason: LONG });
    expect(new Set(views.map((each) => each.missed).filter((missed) => missed != null)).size).toBe(1);
    // Guided, Watch and a Drill between attempts say nothing here.
    session.guided();
    expect(view().missed).toBeNull();
    session.exit();
  });
});
