import { describe, expect, it } from 'vitest';
import { readingTicks } from '../../reading';
import { fakeTrainingView, type TrainingSessionView } from '../../sessionView';
import {
  assistedTag,
  cycleVerdict,
  factLines,
  holdSteps,
  holdWrong,
  missLine,
  noteLine,
  recentLabel,
  reminderTotals,
  reportModel,
  reportTag,
  SKIP_NOTE_TICKS,
  shownReports,
  showsTrack,
  skipLine,
  stripMessage,
  syncNote,
  trackLabel,
  transportReadout,
  variationLabel,
  watchAgainLabel,
} from '../stripModel';

const REASON = 'Switch before the hit lands.';
const MISS = { passed: false, tick: 40, sectionId: 'lane', cycle: 3, evidence: 'hit', reason: REASON } as const;
const TRANSPORT = { position: 4, captured: 5, length: 20, playing: true, ended: false } as const;

describe('stripMessage', () => {
  it('sets up a demonstration or a fight in words', () => {
    expect(stripMessage(fakeTrainingView({ phase: 'preparing' })).text).toBe('Setting up the fight.');
    expect(stripMessage(fakeTrainingView({ mode: 'watch', phase: 'preparing' })).text).toBe('Setting up the example.');
  });

  it('words a solo verdict per unit, and flashes it by its own key', () => {
    const cycleMiss = stripMessage(
      fakeTrainingView({
        phase: 'verdict',
        lastVerdict: MISS,
        stats: { unit: 'cycle', attempts: 3, cleanPasses: 2 },
      }),
    );
    expect(cycleMiss).toMatchObject({ tone: 'miss', lead: 'Cycle 3 missed.', text: REASON });
    expect(cycleMiss.flashKey).not.toBeNull();
    const pass = stripMessage(
      fakeTrainingView({ phase: 'verdict', lastVerdict: { ...MISS, passed: true, reason: null } }),
    );
    expect(pass).toMatchObject({ tone: 'pass', lead: 'Clean.' });
    expect(pass.flashKey).not.toBe(cycleMiss.flashKey);
  });

  describe('says why the fight stopped, however the last cycle went', () => {
    const ending = 'The boss is dead: the phase is over.';
    const pass = { passed: true, tick: 90, sectionId: null, cycle: null, evidence: null, reason: null } as const;
    const loops = { unit: 'cycle', attempts: 9, cleanPasses: 6 } as const;
    const names = { loop: { name: 'Loop', repeats: true } };

    it('after a clean one: beside the pass', () => {
      expect(stripMessage(fakeTrainingView({ phase: 'verdict', lastVerdict: pass, ending }))).toMatchObject({
        tone: 'pass',
        lead: 'Clean.',
        text: ending,
      });
      const loop = { ...pass, sectionId: 'loop', cycle: 9 };
      expect(
        stripMessage(
          fakeTrainingView({ phase: 'verdict', lastVerdict: loop, ending, stats: loops, sectionNames: names }),
        ),
      ).toMatchObject({ tone: 'pass', lead: 'Loop 9 clean.', text: ending });
      expect(stripMessage(fakeTrainingView({ phase: 'verdict', lastVerdict: pass }))).toMatchObject({ text: '' });
    });

    it('after a missed one: the miss as ever, then the ending as a sentence of its own', () => {
      const miss = { ...MISS, sectionId: 'loop', cycle: 9 };
      const message = stripMessage(
        fakeTrainingView({ phase: 'verdict', lastVerdict: miss, ending, stats: loops, sectionNames: names }),
      );
      const asEver = stripMessage(
        fakeTrainingView({ phase: 'verdict', lastVerdict: miss, stats: loops, sectionNames: names }),
      );
      expect(asEver).toMatchObject({ tone: 'miss', lead: 'Loop 9 missed.', text: REASON });
      expect(message).toEqual(asEver);
    });

    it('with nothing decided: the ending alone, neutral', () => {
      expect(stripMessage(fakeTrainingView({ phase: 'verdict', lastVerdict: null, ending }))).toEqual({
        tone: 'neutral',
        lead: null,
        text: ending,
        flashKey: null,
      });
    });

    it('in Guided, after the run played through: said, and then it waits', () => {
      const guided = fakeTrainingView({
        mode: 'guided',
        phase: 'live',
        ending,
        stats: loops,
        guided: { state: 'done', hold: null, skipped: null, playedThrough: true },
      });
      expect(stripMessage(guided)).toMatchObject({ tone: 'done', lead: 'Played through.', text: ending });
      // The run is over and waits for the learner's choice: nothing restarts by itself.
      expect(trackLabel(guided)).toBeNull();
      const ready = fakeTrainingView({
        mode: 'guided',
        phase: 'ready',
        guided: { state: 'between', hold: null, playedThrough: true },
      });
      expect(stripMessage(ready)).toEqual({ tone: 'done', lead: 'Played through.', text: '', flashKey: null });
      expect(trackLabel(ready)).toBeNull();
    });

    it('in open-ended Guided whose starts stopped, as ever: it restarts by itself', () => {
      const done = fakeTrainingView({
        mode: 'guided',
        phase: 'live',
        stats: loops,
        guided: { state: 'done', hold: null, playedThrough: false },
      });
      expect(trackLabel(done)?.text).toBe('Practice restarts automatically.');
    });

    it('only until the fight is set up again', () => {
      // The session clears it then; a live line never shows it.
      expect(stripMessage(fakeTrainingView({ phase: 'live', lastVerdict: pass, ending }))).toMatchObject({
        lead: null,
        text: '',
      });
    });
  });

  it('shows the summary, not an old verdict, before the learner starts', () => {
    expect(stripMessage(fakeTrainingView({ lastVerdict: MISS }))).toMatchObject({ tone: 'neutral', lead: null });
  });

  it('captions a demonstration with the beat now or next, then says it ended', () => {
    const watch = { mode: 'watch', phase: 'watching', transport: TRANSPORT } as const;
    expect(stripMessage(fakeTrainingView({ ...watch, prompt: { text: 'Step.', offset: 2, now: true } }))).toMatchObject(
      {
        lead: 'Now:',
        text: 'Step.',
      },
    );
    expect(stripMessage(fakeTrainingView({ ...watch, prompt: { text: 'Step.', offset: 9, now: false } })).lead).toBe(
      'Next:',
    );
    expect(stripMessage(fakeTrainingView({ ...watch, transport: { ...TRANSPORT, ended: true } })).lead).toBe(
      'Example finished.',
    );
  });

  it('names the cycle of a reviewed miss', () => {
    const view = fakeTrainingView({
      mode: 'review',
      phase: 'reviewing',
      review: { tick: 40, sectionId: 'lane', cycle: 3, evidence: 'hit', reason: REASON },
      stats: { unit: 'cycle', attempts: 3, cleanPasses: 2 },
    });
    expect(stripMessage(view)).toMatchObject({ lead: 'Your miss.', text: `Cycle 3: ${REASON}` });
  });
});

describe('the track row', () => {
  it('shows only while a drill or demonstration runs', () => {
    expect(showsTrack(fakeTrainingView())).toBe(false);
    expect(showsTrack(fakeTrainingView({ phase: 'live' }))).toBe(true);
    expect(showsTrack(fakeTrainingView({ mode: 'watch', phase: 'paused' }))).toBe(true);
    expect(showsTrack(fakeTrainingView({ mode: 'review', phase: 'reviewing' }))).toBe(false);
  });

  it('labels the waiting time and the re-arm', () => {
    expect(trackLabel(fakeTrainingView({ phase: 'live', waitingFor: 'the tell' }))?.text).toBe('Waiting for the tell');
    expect(trackLabel(fakeTrainingView({ phase: 'verdict' }))?.text).toBe('Practice restarts automatically.');
    expect(trackLabel(fakeTrainingView({ phase: 'verdict', ending: 'Over.' }))?.text).toBe(
      'Practice restarts automatically.',
    );
    expect(trackLabel(fakeTrainingView({ phase: 'verdict', lastVerdict: MISS, ending: 'Over.' }))?.text).toBe(
      'Practice restarts automatically.',
    );
    expect(trackLabel(fakeTrainingView())).toBeNull();
  });

  it('tints a decided cycle only with its own verdict', () => {
    const cycle = { sectionId: 'lane', number: 3, offset: 30, length: 40, beats: [], repeating: true, decided: true };
    expect(cycleVerdict(fakeTrainingView({ phase: 'live', lastVerdict: MISS }), cycle)).toBe('miss');
    expect(cycleVerdict(fakeTrainingView({ phase: 'live', lastVerdict: MISS }), { ...cycle, number: 4 })).toBeNull();
    expect(
      cycleVerdict(fakeTrainingView({ phase: 'live', lastVerdict: MISS }), { ...cycle, decided: false }),
    ).toBeNull();
  });
});

describe('quiet facts', () => {
  const stats = { unit: 'attempt', attempts: 0, cleanPasses: 0 } as const;

  it('counts judged units and clean passes', () => {
    expect(factLines(stats)).toEqual(['No attempts judged yet.']);
    expect(factLines({ ...stats, unit: 'cycle', attempts: 1, cleanPasses: 1 })).toEqual(['1 cycle judged, 1 clean.']);
  });

  it('reads the transport one-based and never past its length', () => {
    expect(transportReadout(0, 20)).toBe('1 / 20');
    expect(transportReadout(25, 20)).toBe('20 / 20');
    expect(transportReadout(0, 0)).toBe('1 / 1');
  });
});

describe('Guided and the ghost', () => {
  const hold = {
    sectionId: 'switch',
    cycle: 1,
    offset: 1,
    tick: 40,
    prompt: 'Switch.',
    steps: [{ text: 'Switch.', done: false }],
    wrong: 'Not that prayer. Switch.',
  } as const;

  it('reads a hold only while holding, with steps only for a beat of several inputs', () => {
    const holding = fakeTrainingView({
      mode: 'guided',
      phase: 'holding',
      guided: { state: 'holding', hold },
    });
    expect(holdSteps(holding)).toBeNull();
    expect(holdWrong(holding)).toBe('Not that prayer. Switch.');
    const two = fakeTrainingView({
      mode: 'guided',
      phase: 'holding',
      guided: {
        state: 'holding',
        hold: { ...hold, steps: [hold.steps[0], { text: 'Step.', done: false }] },
      },
    });
    expect(holdSteps(two)).toHaveLength(2);
    expect(stripMessage(two)).toMatchObject({ tone: 'hold', lead: 'Paused.', text: '' });
    expect(holdWrong(fakeTrainingView({ mode: 'guided', phase: 'live' }))).toBeNull();
  });

  it('flashes each new hold once', () => {
    const at = (tick: number) =>
      stripMessage(
        fakeTrainingView({
          mode: 'guided',
          phase: 'holding',
          guided: { state: 'holding', hold: { ...hold, tick } },
        }),
      ).flashKey;
    expect(at(40)).not.toBeNull();
    expect(at(40)).toBe(at(40));
    expect(at(52)).not.toBe(at(40));
  });

  it('tags only an assisted drill', () => {
    expect(assistedTag(fakeTrainingView({ assisted: true }))?.text).toBe('Assisted · not counted');
    expect(assistedTag(fakeTrainingView({ assisted: false }))).toBeNull();
    expect(assistedTag(fakeTrainingView({ mode: 'watch', assisted: true }))).toBeNull();
    const markers = fakeTrainingView({ assisted: true }).help;
    expect(assistedTag(fakeTrainingView({ assisted: true, help: { ...markers, drillStepMarkers: true } }))?.text).toBe(
      'Step markers on · not counted',
    );
  });

  it('notes an example out of step only where the learner sees the example', () => {
    const outOfSync = { reason: 'A different fight.' };
    const ghostOn = {
      rhythmBar: true,
      markedTiles: true,
      ghost: true,
      pointer: true,
      stepMarkers: true,
      drillStepMarkers: false,
    } as const;
    const ghostOff = { ...ghostOn, ghost: false } as const;
    // Drill and Guided: only with the ghost on, and then it says the ghost is hidden.
    expect(syncNote(fakeTrainingView({ outOfSync, help: ghostOn }))?.text).toBe(
      'A different fight. The ghost is hidden until they match again.',
    );
    expect(syncNote(fakeTrainingView({ outOfSync, help: ghostOff }))).toBeNull();
    expect(syncNote(fakeTrainingView({ mode: 'guided', outOfSync, help: ghostOff }))).toBeNull();
    expect(syncNote(fakeTrainingView({ mode: 'guided', outOfSync, help: ghostOn }))).not.toBeNull();
    // Review compares the frame shown with the example, ghost or not.
    expect(syncNote(fakeTrainingView({ mode: 'review', outOfSync, help: ghostOff }))?.text).toBe('A different fight.');
    // Watch shows the example itself.
    expect(syncNote(fakeTrainingView({ mode: 'watch', outOfSync, help: ghostOn }))).toBeNull();
    expect(syncNote(fakeTrainingView({ outOfSync: null, help: ghostOn }))).toBeNull();
  });

  it('counts assisted results apart in words', () => {
    expect(
      recentLabel([
        { id: 1, passed: true },
        { id: 2, passed: false, assisted: true },
      ]),
    ).toBe('Latest 2: 1 clean, 1 missed, 1 assisted');
    expect(recentLabel([{ id: 1, passed: true }])).toBe('Latest 1: 1 clean, 0 missed');
  });
});

describe('the cycle report', () => {
  const slipped = {
    sectionId: 'lane',
    cycle: 3,
    passed: false,
    complete: true,
    hazards: [
      { name: 'shadow wave hit', count: 2, reasons: ['Hit on the home tile.', 'Hit on the first marker.'] },
      { name: 'fire wave hit', count: 0, reasons: [] },
    ],
    missed: [{ kind: 'checkpoint', name: 'crossing 1', reason: 'You did not cross the first wave.' }],
    ended: null,
    measures: [{ name: 'prayer clicks', count: 4 }],
  } as const;

  it('lists every slip with how often and why, the hazards that stayed clean, and the measures', () => {
    expect(reportModel(slipped, 'cycle')).toEqual({
      key: 'lane:3',
      passed: false,
      lead: 'Cycle 3',
      slips: [
        {
          kind: 'hazard',
          name: 'shadow wave hit',
          count: 2,
          label: 'Shadow wave hit ×2',
          reasons: ['Hit on the home tile.', 'Hit on the first marker.'],
        },
        {
          kind: 'missed',
          name: 'crossing 1',
          count: null,
          label: 'Missed: crossing 1',
          reasons: ['You did not cross the first wave.'],
        },
      ],
      clean: ['Fire wave hit'],
      measures: [{ name: 'Prayer clicks', count: 4 }],
    });
  });

  it('names a hazard without a count when it fired once, and says why a cycle ended early', () => {
    const cut = {
      ...slipped,
      hazards: [{ name: 'shadow wave hit', count: 1, reasons: ['Hit on the home tile.'] }],
      missed: [],
      ended: 'The next cycle began first.',
      measures: [],
    };
    expect(reportModel(cut, 'cycle').slips.map((slip) => [slip.kind, slip.label, slip.reasons])).toEqual([
      ['hazard', 'Shadow wave hit', ['Hit on the home tile.']],
      ['ended', 'Ended early', ['The next cycle began first.']],
    ]);
  });

  it('numbers the cycle in an open-ended drill, and calls a one-shot attempt by name', () => {
    expect(reportModel(slipped, 'cycle').lead).toBe('Cycle 3');
    expect(reportModel(slipped, 'attempt').lead).toBe('This attempt');
    expect(reportModel(slipped, 'attempt', true).lead).toBe('Cycle 3');
  });

  it('fits a report in one tag for the Mobile layout: which cycle, and its first slip', () => {
    expect(reportTag(reportModel(slipped, 'cycle'))).toBe('Cycle 3: Shadow wave hit ×2 +1');
    expect(reportTag(reportModel({ ...slipped, passed: true, hazards: [], missed: [] }, 'cycle'))).toBe(
      'Cycle 3 clean',
    );
  });

  it('shows the Drill its latest reports while it plays, Review the cycle it replays, and nothing else', () => {
    const other = { ...slipped, cycle: 4 };
    const view = (change: Partial<TrainingSessionView>) =>
      fakeTrainingView({ phase: 'live', reports: [slipped], ...change });
    expect(shownReports(view({}))).toEqual([slipped]);
    expect(shownReports(view({ phase: 'ready' }))).toEqual([]);
    expect(shownReports(view({ mode: 'guided' }))).toEqual([]);
    expect(shownReports(view({ mode: 'watch', phase: 'watching' }))).toEqual([]);
    const review = { tick: 1, sectionId: 'lane', cycle: 3, evidence: 'shadow wave hit', reason: 'x' };
    expect(shownReports(view({ mode: 'review', phase: 'reviewing', review, reports: [slipped] }))).toEqual([slipped]);
    expect(shownReports(view({ mode: 'review', phase: 'reviewing', review, reports: [other] }))).toEqual([]);
    // One loop's report at a time, for a one-shot attempt of many loops too.
    expect(shownReports(view({ reports: [slipped, other] }))).toEqual([other]);
  });
});

describe('sections named for the learner', () => {
  // An opening that plays once, then a loop; `lane` has no name and keeps "Cycle".
  const sectionNames = { opening: { name: 'Opening', repeats: false }, loop: { name: 'Loop', repeats: true } };
  const cycleStats = { unit: 'cycle', attempts: 3, cleanPasses: 2 } as const;
  const verdict = (sectionId: string, cycle: number, passed: boolean) =>
    passed
      ? { passed, tick: 40, sectionId, cycle, evidence: null, reason: null }
      : { passed, tick: 40, sectionId, cycle, evidence: 'hit', reason: REASON };
  const notice = (sectionId: string, cycle: number, passed: boolean) =>
    stripMessage(
      fakeTrainingView({
        phase: 'verdict',
        sectionNames,
        stats: cycleStats,
        lastVerdict: verdict(sectionId, cycle, passed),
      }),
    );

  it('names a section that plays once by its name alone, a repeating one with its number', () => {
    expect(notice('opening', 1, false)).toMatchObject({ lead: 'Opening missed.', text: REASON });
    expect(notice('loop', 5, true)).toMatchObject({ lead: 'Loop 5 clean.' });
    expect(notice('lane', 3, false)).toMatchObject({ lead: 'Cycle 3 missed.' });
  });

  it('names the reviewed miss, the rhythm bar and Guided falling out of a cycle the same way', () => {
    const review = (sectionId: string, cycle: number) =>
      stripMessage(
        fakeTrainingView({
          mode: 'review',
          phase: 'reviewing',
          sectionNames,
          stats: cycleStats,
          review: { tick: 40, sectionId, cycle, evidence: 'hit', reason: REASON },
        }),
      ).text;
    expect(review('opening', 1)).toBe(`Opening: ${REASON}`);
    expect(review('loop', 2)).toBe(`Loop 2: ${REASON}`);

    const bar = (sectionId: string, number: number, repeating: boolean) =>
      trackLabel(
        fakeTrainingView({
          phase: 'live',
          sectionNames,
          cycle: { sectionId, number, offset: 3, length: 40, beats: [], repeating, decided: false },
        }),
      )?.text;
    expect(bar('opening', 1, false)).toBe('Opening');
    expect(bar('loop', 4, true)).toBe('Loop 4');
    expect(bar('lane', 4, true)).toBe('Cycle 4');
    expect(bar('lane', 1, false)).toBe('Answer window');
  });

  it('leads a report and its Mobile tag with the name', () => {
    const report = {
      sectionId: 'loop',
      cycle: 5,
      passed: false,
      complete: true,
      hazards: [{ name: 'shadow wave hit', count: 1, reasons: ['Hit.'] }],
      missed: [],
      ended: null,
      measures: [],
    } as const;
    expect(reportModel(report, 'cycle', true, sectionNames).lead).toBe('Loop 5');
    expect(reportTag(reportModel(report, 'cycle', true, sectionNames))).toBe('Loop 5: Shadow wave hit');
    expect(reportModel({ ...report, sectionId: 'opening', cycle: 1 }, 'attempt', true, sectionNames).lead).toBe(
      'Opening',
    );
    // A named section is named even as a one-shot attempt's only cycle; an unnamed one is the attempt.
    expect(reportModel(report, 'attempt', false, sectionNames).lead).toBe('Loop 5');
    expect(reportModel({ ...report, sectionId: 'lane' }, 'attempt', false, sectionNames).lead).toBe('This attempt');
  });
});

describe('a Tech with several fights', () => {
  const fire = { name: 'Opens with fire', index: 1, count: 2 } as const;
  const watching = (change: Partial<TrainingSessionView> = {}) =>
    fakeTrainingView({
      mode: 'watch',
      phase: 'watching',
      variation: fire,
      transport: { position: 3, captured: 4, length: 9, playing: true, ended: false },
      ...change,
    });

  it('names the fight Watch shows with which of how many, and the one Review replays by name alone', () => {
    expect(variationLabel(watching())).toBe('Opens with fire · 2 of 2');
    expect(variationLabel(watching({ mode: 'review', phase: 'reviewing' }))).toBe('Opens with fire');
    expect(variationLabel(watching({ variation: null }))).toBeNull();
  });

  it('says at the end of a viewing that playing again shows the other fight', () => {
    const ended = watching({
      phase: 'paused',
      transport: { position: 8, captured: 9, length: 9, playing: false, ended: true },
    });
    expect(stripMessage(ended)).toMatchObject({
      lead: 'Example finished.',
      text: '',
    });
    expect(watchAgainLabel(ended)).toBe('Watch the other fight');
    expect(watchAgainLabel(watching({ variation: { ...fire, count: 3 } }))).toBe('Watch the next fight');
    expect(watchAgainLabel(watching({ variation: { ...fire, count: 1 } }))).toBeNull();
    expect(watchAgainLabel(watching({ mode: 'review', phase: 'reviewing' }))).toBeNull();
  });
});

describe('notes and reminders', () => {
  const ADVICE = 'Keep attacking the boss between steps.';

  it('says a reminder in neutral ink while the fight runs, never in the miss tone or a hold', () => {
    const live = (mode: 'solo' | 'guided', change: Partial<TrainingSessionView> = {}) =>
      fakeTrainingView({ mode, phase: 'live', note: { kind: 'reminder', text: ADVICE }, ...change });
    for (const mode of ['solo', 'guided'] as const) {
      expect(noteLine(live(mode))).toEqual({ tone: 'neutral', lead: null, text: ADVICE, flashKey: null });
      // The line between decisions stays as it was: the note is said on its own.
      expect(stripMessage(live(mode)).tone).not.toBe('miss');
    }
    expect(noteLine(live('guided', { phase: 'holding' }))).toBeNull();
    expect(noteLine(live('solo', { phase: 'verdict' }))).toBeNull();
    expect(noteLine(fakeTrainingView({ phase: 'live' }))).toBeNull();
  });

  it("says Guided's miss, skipped decision and restart aside; a restart also while the fight is set up again", () => {
    const said = (kind: 'miss' | 'unguided' | 'restarted', phase: TrainingSessionView['phase']) =>
      noteLine(fakeTrainingView({ mode: 'guided', phase, note: { kind, text: 'Said.' } }));
    expect(said('miss', 'live')).toMatchObject({ tone: 'aside', text: 'Said.' });
    expect(said('unguided', 'live')).toMatchObject({ tone: 'aside', text: 'Said.' });
    expect(said('restarted', 'preparing')).toMatchObject({ tone: 'aside', text: 'Said.' });
    expect(said('miss', 'preparing')).toBeNull();
  });

  it("totals a receipt's reminders over its cycles, in the order they first came, leaving out those that never came", () => {
    const report = (cycle: number, counts: Record<string, number>) => ({
      sectionId: 'loop',
      cycle,
      passed: true,
      complete: true,
      hazards: [],
      missed: [],
      reminders: Object.entries(counts).map(([name, count]) => ({
        kind: 'hazard' as const,
        name,
        advice: `${name} advice.`,
        count,
      })),
      ended: null,
      measures: [],
    });
    expect(reminderTotals([report(1, { idle: 1, late: 0 }), report(2, { late: 1, idle: 2 })])).toEqual([
      { name: 'idle', count: 3, label: 'idle advice. ×3' },
      { name: 'late', count: 1, label: 'late advice.' },
    ]);
    // A report from before reminders has none.
    const { reminders: _none, ...older } = report(3, {});
    expect(reminderTotals([older])).toEqual([]);
  });
});

/**
 * A Drill says a miss as it happens, and Guided says why it did not hold a decision: each as a line of
 * its own beside the prompt, for as long as it takes to read.
 */
describe('a miss in a Drill, and a decision Guided did not hold', () => {
  const LONG =
    'A shadow wave hit you. Click one tile toward the wave when it is four tiles away. At two tiles it is too late.';
  const slip = (tick: number, reason = REASON) => ({ tick, sectionId: 'loop', cycle: 2, name: 'hit', reason });
  const drill = (tick: number, change: Partial<TrainingSessionView>) =>
    fakeTrainingView({ mode: 'solo', phase: 'live', tick, ...change });

  it('says "Missed." and the check’s own reason while the fight runs on, as the session times it', () => {
    const line = missLine(drill(40, { missed: slip(40) }));
    expect(line).toEqual({ tone: 'miss', lead: 'Missed.', text: REASON, flashKey: 'miss:40:hit' });
    // The same miss on the next ticks is the same line: it flashes once.
    expect(missLine(drill(42, { missed: slip(40) }))).toEqual(line);
    expect(missLine(drill(42, { missed: slip(40, LONG) }))).toMatchObject({ text: LONG });
    // The prompt keeps its own line beside it.
    const withPrompt = drill(40, { missed: slip(40), prompt: { text: 'Step.', offset: 3, now: true } });
    expect(stripMessage(withPrompt)).toMatchObject({ tone: 'live', lead: 'Now:', text: 'Step.' });
    expect(missLine(withPrompt)).toEqual(line);
  });

  it('keeps the published miss during the verdict, but not in a ready state or a different mode', () => {
    expect(missLine(drill(40, { missed: slip(40), phase: 'verdict' }))).toMatchObject({ text: REASON });
    for (const change of [{ phase: 'ready' }, { mode: 'guided' }, { mode: 'watch' }, { mode: 'review' }] as const) {
      expect(missLine(drill(40, { missed: slip(40), slip: slip(40), lastVerdict: MISS, ...change }))).toBeNull();
    }
    // Nothing being said: an older slip or verdict in the view is not said again.
    expect(missLine(drill(40, { slip: slip(30), lastVerdict: MISS }))).toBeNull();
  });

  it('says why Guided did not hold a decision, under its lead, for as long as it takes to read', () => {
    const skipped = (kind: 'satisfied' | 'not-applicable', reason: string) => ({
      tick: 40,
      prompt: 'Fire: Protect from Magic.',
      kind,
      reason,
    });
    const guided = (tick: number, skip: ReturnType<typeof skipped>, change: Partial<TrainingSessionView> = {}) =>
      fakeTrainingView({
        mode: 'guided',
        phase: 'live',
        tick,
        guided: { state: 'between', hold: null, skipped: skip, playedThrough: false },
        ...change,
      });
    const done = skipped('satisfied', 'Protect from Magic is already on.');
    expect(skipLine(guided(40, done))).toEqual({
      tone: 'aside',
      lead: 'Already done.',
      text: 'Protect from Magic is already on.',
      flashKey: 'skip:40',
    });
    const away = skipped('not-applicable', 'No tile you can reach in time answers this from where you stand.');
    expect(skipLine(guided(40, away))).toMatchObject({ lead: 'Skipped.', text: away.reason });
    // Timed by the whole line, lead and prompt included.
    const ticks = readingTicks(`Skipped. ${away.prompt} ${away.reason}`);
    expect(ticks).toBeGreaterThan(SKIP_NOTE_TICKS);
    expect(skipLine(guided(40 + ticks, away))).not.toBeNull();
    expect(skipLine(guided(41 + ticks, away))).toBeNull();
    expect(skipLine(guided(41 + readingTicks(`Already done. ${done.prompt} ${done.reason}`), done))).toBeNull();
    // Not in a hold (the held part says it there), and not in a Drill.
    expect(
      skipLine(
        guided(40, done, {
          phase: 'holding',
          guided: { state: 'holding', hold: null, skipped: done, playedThrough: false },
        }),
      ),
    ).toBeNull();
    expect(skipLine(guided(40, done, { mode: 'solo' }))).toBeNull();
  });
});
