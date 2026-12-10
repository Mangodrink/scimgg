// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setArenaBounds } from '../../core/constants';
import { PrayerType } from '../../types/simulation';
import { setStorageNamespace } from '../../util/storage';
import { noteLine, skipNote, stripMessage } from '../components/stripModel';
import { TrainingDriver } from '../driver';
import {
  applicableBeat,
  type Beat,
  beatAt,
  NOTHING_ANSWERS,
  ONLY_WITH_CTRL,
  promptOf,
  respond,
  tellBeat,
} from '../guided';
import type { LearnerInputGate } from '../host';
import type { GroundClickAim, Guidance, OffsetInput, Outcome, ProjectedMove, TakeInput, Tech, Tile } from '../model';
import { loadTechProgress } from '../progress';
import { NOTE_TICKS, REARM_DELAY_MS } from '../session';
import { beforeOffset, clickSpawned, decision, onTile, protect, tech, walkTo } from '../tech';
import columnDodge, { COLUMN_INSTRUCTION, ON_THE_COLUMN } from './fixtures/lobby/column-dodge.tech';
import lineDodge from './fixtures/lobby/line-dodge.tech';
import {
  AWAY,
  clickMarkers,
  fakeNpc,
  holdTheSpot,
  lobbyTech,
  markerNpcs,
  markers,
  open,
  prayerSwitch,
  SPOT,
  waveLane,
} from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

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

const RANGED_PROMPT = 'Ranged tell: switch to Protect from Missiles.';
/** The Yama bindings' skip reasons. */
const PROTECTION_ON = 'Protect from Missiles is already on.';
const CROSSING_FROM_HOME = 'This crossing starts from the home tile, and you are not on it.';
const runToggle: TakeInput = { kind: 'action', action: { type: 'runToggle' } };

/** Two marked inputs before the same tick, and a supporting one: turn run on, then step away. */
const runAndStep = lobbyTech({
  id: 'run-and-step',
  sections: [
    {
      id: 'go',
      start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
      example: [
        decision('Turn run on.', beforeOffset(1, runToggle)),
        decision('Step to the other tile.', beforeOffset(1, walkTo(AWAY))),
      ],
      goal: {
        expect: [],
        avoid: [],
        checkpoints: [onTile(AWAY, [1, 4], 'You did not reach the other tile.')],
        within: 6,
        timeout: '',
      },
    },
  ],
});

async function guidedOn(subject = prayerSwitch) {
  const opened = open(subject, 'guided');
  await opened.host.settle();
  expect(opened.view()).toMatchObject({ mode: 'guided', phase: 'ready', guided: { state: 'between', hold: null } });
  opened.session.start();
  return opened;
}

function gateOf(input: unknown): LearnerInputGate {
  if (typeof input === 'string') throw new Error(`expected a gate, the policy is '${input}'`);
  return input as LearnerInputGate;
}

describe('Guided holds', () => {
  it("holds on the beat's tell sample and nowhere else, then plays on at the learner's pace", async () => {
    const { host, view } = await guidedOn();
    expect(host).toMatchObject({ clock: 'running', pace: 'player', input: 'allowed' });
    // The first sample after the seek (18) shows the ranged tell; the switch lands before 20.
    expect(host.tick()).toBe(true);
    expect(view()).toMatchObject({
      phase: 'holding',
      tick: 19,
      prompt: { text: RANGED_PROMPT, offset: 1, now: true },
      guided: {
        state: 'holding',
        hold: {
          sectionId: 'switch',
          cycle: 1,
          offset: 1,
          tick: 19,
          prompt: RANGED_PROMPT,
          steps: [{ text: RANGED_PROMPT, done: false }],
          wrong: null,
        },
      },
    });
    expect(host.clock).toBe('held');
    expect(host.audio).toEqual([true]);
    expect(host.tick()).toBe(false);

    host.learner(protect('range'));
    expect(host.decisions.map(({ decision }) => decision)).toEqual(['accept']);
    expect(view()).toMatchObject({ phase: 'live', guided: { state: 'between', hold: null } });
    expect(host).toMatchObject({ clock: 'running', pace: 'player', audio: [true, false] });
    host.tick();
    expect(host.stagedLog).toEqual([{ beforeTick: 20, input: protect('range') }]);
    expect(host.engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
    // The answer tick has landed: input is the learner's again, and nothing else holds.
    expect(host.input).toBe('allowed');
    host.tickUntil(() => view().guided?.state === 'done');
    expect(host.audio).toEqual([true, false]);
    expect(view().lastVerdict).toBeNull();
    expect(view().guided?.playedThrough).toBe(true);
    // Played through, a one-shot attempt is set up again and waits for the learner's choice.
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', guided: { state: 'between', playedThrough: true } });
  });

  it("holds on each of the wave lane's beats in each cycle, and the supporting return is the learner's", async () => {
    const { host, view, views } = await guidedOn(waveLane);
    const holds: number[] = [];
    const answers: Record<number, TakeInput> = { 99: walkTo([30, 38]), 112: walkTo([30, 36]), 118: walkTo([30, 34]) };
    // The unmarked return before offset 38 is not guided: the learner makes it.
    host.learnerScript.set(137, [walkTo([30, 40])]);
    for (;;) {
      host.tickUntil(() => view().phase === 'holding');
      const tick = view().guided!.hold!.tick;
      holds.push(tick);
      if (holds.length === 4) break;
      host.learner(answers[tick]);
    }
    expect(holds).toEqual([99, 112, 118, 169]);
    expect(view()).toMatchObject({ cycle: { number: 2 }, guided: { hold: { cycle: 2, offset: 1 } } });
    // Cycle 1 passed, with the learner's own return: nothing was said against it.
    expect(views.some((shown) => shown.note?.kind === 'miss')).toBe(false);
    expect(host.appliedLog.find(({ beforeTick }) => beforeTick === 137)?.input).toEqual(walkTo([30, 40]));
  });
});

describe('Guided answers', () => {
  it('explains a wrong answer and changes nothing, then takes the right one', async () => {
    const { host, view } = await guidedOn();
    host.tick();
    host.learner(protect('magic'));
    expect(view().guided!.hold!.wrong).toBe(`Not that prayer. ${RANGED_PROMPT}`);
    host.learner(walkTo([31, 36]));
    expect(view().guided!.hold!.wrong).toBe(`That is not part of this beat. ${RANGED_PROMPT}`);
    host.learner({ kind: 'other', type: 'ctrlClick' });
    expect(view()).toMatchObject({ phase: 'holding', lastVerdict: null, stats: { attempts: 0 } });
    expect(host.dropped).toEqual([protect('magic'), walkTo([31, 36]), { kind: 'other', type: 'ctrlClick' }]);
    expect(host.clock).toBe('held');
    expect(host.engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);

    host.learner(protect('range'));
    expect(view()).toMatchObject({ phase: 'live', guided: { state: 'between', hold: null } });
    host.tick();
    expect(host.engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
  });

  it('ignores a repeat of the accepted answer until it lands', async () => {
    const { host, view } = await guidedOn();
    host.tick();
    host.learner(protect('range'));
    const views = view();
    host.learner(protect('range'));
    // Silently: no explanation, the answer stays staged once.
    expect(host.decisions.map(({ decision }) => decision)).toEqual(['accept', 'drop']);
    expect(view()).toBe(views);
    // Anything else the learner does before the answer tick is their own play.
    host.learner(runToggle);
    expect(host.decisions.at(-1)?.decision).toBe('pass');
    host.tick();
    expect(host.appliedLog).toEqual([
      { beforeTick: 20, input: protect('range') },
      { beforeTick: 20, input: runToggle },
    ]);
    // After the answer tick no gate is installed.
    expect(host.input).toBe('allowed');
  });

  it('lands nothing sent before the hold on the tick that answers it', async () => {
    const { host, view } = await guidedOn();
    // Sent with input lag before the tell: still in flight when the hold starts.
    host.learner(protect('magic'), 1);
    host.tick();
    expect(view().phase).toBe('holding');
    expect(host.discarded).toEqual([protect('magic')]);
    host.learner(protect('range'));
    host.tick();
    expect(host.appliedLog).toEqual([{ beforeTick: 20, input: protect('range') }]);
    expect(host.engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
  });

  it('stages a beat of several inputs in authored order and releases once it is complete', async () => {
    const { host, view } = await guidedOn(runAndStep);
    const running = host.engine.getState().isRunEnabled;
    host.tick();
    expect(view().guided!.hold).toMatchObject({
      tick: 3,
      prompt: 'Turn run on. Step to the other tile.',
      steps: [
        { text: 'Turn run on.', done: false },
        { text: 'Step to the other tile.', done: false },
      ],
    });
    host.learner(walkTo(AWAY));
    expect(view().guided!.hold!.wrong).toBe('First: Turn run on.');
    host.learner(runToggle);
    expect(view().guided!.hold).toMatchObject({ steps: [{ done: true }, { done: false }], wrong: null });
    expect(host.clock).toBe('held');
    host.learner(runToggle);
    expect(host.decisions.at(-1)?.decision).toBe('drop');
    expect(view().guided!.hold!.wrong).toBeNull();
    host.learner(walkTo(AWAY));
    expect(host.clock).toBe('running');
    host.tick();
    expect(host.stagedLog).toEqual([
      { beforeTick: 4, input: runToggle },
      { beforeTick: 4, input: walkTo(AWAY) },
    ]);
    expect(host.engine.getState().isRunEnabled).toBe(!running);
  });
});

describe('Guided while held', () => {
  it('resumes fight audio and stops gating on exit', async () => {
    const { host, session } = await guidedOn();
    host.tick();
    const gate = gateOf(host.input);
    session.exit();
    expect(host.audio).toEqual([true, false]);
    expect(host.left).toBe(1);
    expect(gate.decide(protect('range'))).toBe('drop');
  });

  it('re-arms on restart, with audio paired, and holds again on the new attempt', async () => {
    const { host, session, view } = await guidedOn();
    host.tick();
    const gate = gateOf(host.input);
    session.restart();
    expect(host.audio).toEqual([true, false]);
    expect(host.input).toBe('blocked');
    expect(gate.decide(protect('range'))).toBe('drop');
    await host.settle();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'live', tick: 18 });
    host.tick();
    expect(view().phase).toBe('holding');
    expect(host.audio).toEqual([true, false, true]);
  });

  it('switches mode cleanly', async () => {
    const { host, session, view } = await guidedOn();
    host.tick();
    session.watch();
    expect(host.audio).toEqual([true, false]);
    expect(view()).toMatchObject({ mode: 'watch', guided: null });
    await host.settle();
    expect(view().phase).toBe('watching');
    // The demonstration is not gated.
    expect(host.input).toBe('blocked');
  });
});

describe('Guided after a miss', () => {
  /** One attempt of two decisions in one cycle: step north, then back. */
  const twoSteps = lobbyTech({
    id: 'two-steps',
    sections: [
      {
        id: 'go',
        start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
        example: [
          decision('Step north.', beforeOffset(1, walkTo(AWAY))),
          decision('Step back.', beforeOffset(6, walkTo(SPOT))),
        ],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [
            onTile(AWAY, [1, 4], 'You did not reach the other tile.'),
            onTile(SPOT, [6, 9], 'You did not come back.'),
          ],
          within: 10,
          timeout: '',
        },
      },
    ],
  });

  it('says the miss aside and holds the next decision of the same cycle as ever', async () => {
    const { host, view } = await guidedOn(twoSteps);
    host.tickUntil(() => view().phase === 'holding');
    host.learner(walkTo(AWAY));
    // Their own click straight after the answer, before it lands: they never reach the other tile.
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().note !== null);
    expect(view()).toMatchObject({
      phase: 'live',
      note: { kind: 'miss', text: 'You did not reach the other tile.' },
      guided: { state: 'between', hold: null },
      lastVerdict: null,
    });
    expect(noteLine(view())).toEqual({
      tone: 'aside',
      lead: null,
      text: 'You did not reach the other tile.',
      flashKey: null,
    });
    expect(host.clock).toBe('running');
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided!.hold).toMatchObject({ sectionId: 'go', cycle: 1, offset: 6, prompt: 'Step back.' });
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().guided?.state === 'done');
    // The attempt came to its authored end: set up again, waiting for the learner as after any run.
    expect(view().guided?.playedThrough).toBe(true);
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    expect(view()).toMatchObject({ phase: 'ready', recent: [], guided: { state: 'between', playedThrough: true } });
  });

  it('plays a one-attempt drill through to its end after a miss', async () => {
    const { host, view } = await guidedOn();
    host.tick();
    host.learner(protect('range'));
    host.tick();
    // Back to the wrong prayer after the answer: their own play, and the hit lands unprayed.
    host.learner(protect('magic'));
    host.tickUntil(() => view().note !== null);
    expect(view()).toMatchObject({
      note: { kind: 'miss', text: expect.stringContaining('without Protect from Missiles') },
      actions: { restart: true },
      lastVerdict: null,
      recent: [],
    });
    // Played through to its end, never stopped by the miss, and the clock never held for it.
    expect(host.clock).toBe('running');
    host.tickUntil(() => view().guided?.state === 'done');
    expect(view().guided?.playedThrough).toBe(true);
  });

  it('guides the next cycle in open-ended practice, saying the miss in between', async () => {
    const { host, view } = await guidedOn(holdTheSpot);
    // Finding the rhythm has no beats; the first cycle's beat holds on its start.
    host.tickUntil(() => view().phase === 'holding');
    const first = view().guided!.hold!;
    expect(first).toMatchObject({ sectionId: 'hold', cycle: 1, offset: 1 });
    host.learner(walkTo(SPOT));
    // Then the learner wanders off: the cycle misses, said aside.
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().note !== null);
    expect(view()).toMatchObject({ phase: 'live', note: { kind: 'miss', text: 'You left the spot.' } });
    expect(host.clock).toBe('running');
    // Said for a few ticks, then the line is clear again.
    const said = view().tick!;
    host.tickUntil(() => view().note === null);
    expect(view().tick).toBe(said + NOTE_TICKS + 1);
    // Back on the spot: the rhythm is found again and the next cycle's beat is held.
    host.learner(walkTo(SPOT));
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided).toMatchObject({ state: 'holding', hold: { sectionId: 'hold' } });
    expect(view().guided!.hold!.tick).toBeGreaterThan(first.tick);
  });
});

describe('Guided when a run ends before its authored end', () => {
  /** The section starts only with the learner on the spot on the sixth tick. */
  const onTheSpot = lobbyTech({
    id: 'on-the-spot',
    sections: [
      {
        id: 'go',
        start: {
          name: 'the sixth tick on the spot',
          within: 6,
          matches: ({ tick, state }) => tick === 6 && state.playerPosition[1] === SPOT[1],
        },
        example: [decision('Step north.', beforeOffset(1, walkTo(AWAY)))],
        goal: {
          expect: [],
          avoid: [],
          checkpoints: [onTile(AWAY, [1, 4], 'You did not reach the other tile.')],
          within: 5,
          timeout: '',
        },
      },
    ],
  });
  const RESTARTED = 'The sixth tick on the spot did not come by tick 8. The fight is set up again from the start.';

  it('sets the fight up again and holds its first decision again, with one line saying why', async () => {
    const { host, view } = await guidedOn(onTheSpot);
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().guided?.state === 'done');
    expect(view()).toMatchObject({
      note: { kind: 'restarted', text: RESTARTED },
      guided: { playedThrough: false },
      lastVerdict: null,
    });
    host.elapse(REARM_DELAY_MS);
    // Said while it is set up again.
    expect(view()).toMatchObject({ phase: 'preparing', note: { kind: 'restarted', text: RESTARTED } });
    expect(noteLine(view())).toMatchObject({ tone: 'aside', text: RESTARTED });
    await host.settle();
    expect(view()).toMatchObject({
      mode: 'guided',
      phase: 'live',
      tick: 2,
      note: { kind: 'restarted' },
      guided: { state: 'between', playedThrough: false },
    });
    expect(host.prepares).toBe(2);
    // Guided again: the first decision is held on its tell.
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided!.hold).toMatchObject({ sectionId: 'go', cycle: 1, offset: 1, tick: 6 });
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().guided?.state === 'done');
    expect(view()).toMatchObject({ guided: { playedThrough: true } });
  });
});

describe('Guided scores nothing', () => {
  it('writes no progress and counts no unit, pass or miss', async () => {
    const passed = await guidedOn();
    passed.host.tick();
    passed.host.learner(protect('range'));
    passed.host.tickUntil(() => passed.view().guided?.state === 'done');
    expect(passed.view()).toMatchObject({ recent: [], stats: { attempts: 0 }, lastVerdict: null });

    const lane = await guidedOn(waveLane);
    lane.host.tickUntil(() => lane.view().phase === 'holding');
    lane.session.restart();
    await lane.host.settle();
    expect(loadTechProgress(prayerSwitch.id, 1)).toBeNull();
    expect(loadTechProgress(waveLane.id, 1)).toBeNull();
  });
});

/** A lobby Tech whose one beat, on tick 3, is `example`; the goal only asks the learner to stay put. */
function beatOf(id: string, example: Tech['sections'][number]['example']): Tech {
  return lobbyTech({
    id,
    sections: [
      {
        id: 'beat',
        start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
        example,
        goal: { expect: [], avoid: [], checkpoints: [onTile(SPOT, [1, 4], 'You moved.')], within: 5, timeout: '' },
      },
    ],
  });
}

/**
 * A probe binding: its example never matches the learner's world, and it says its first section's
 * beat does not arise. The second section's beat is left to the framework.
 */
const outAndBack = lobbyTech({
  id: 'out-and-back',
  comparability: { diverged: () => 'The beat was aimed at your own tile.', realigns: () => false },
  guidance: {
    applies: ({ sectionId }) =>
      sectionId === 'out' ? { kind: 'not-applicable', reason: 'No wave comes this time.' } : undefined,
  },
  sections: [
    {
      id: 'out',
      start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
      example: [decision('Step out.', beforeOffset(1, walkTo(AWAY)))],
      goal: { expect: [], avoid: [], checkpoints: [onTile(AWAY, [1, 4], 'You stayed in.')], within: 5, timeout: '' },
    },
    {
      id: 'back',
      start: { name: 'tick nine', within: 5, matches: ({ tick }) => tick === 9 },
      example: [decision('Step back.', beforeOffset(1, walkTo(SPOT)))],
      goal: { expect: [], avoid: [], checkpoints: [onTile(SPOT, [1, 4], 'You stayed out.')], within: 5, timeout: '' },
    },
  ],
});

describe('Guided with no guidance from the binding', () => {
  /** Starts Guided on `subject` with Protect from Magic up before its tell on tick 3. */
  async function magicUp(subject: Tech) {
    const opened = await guidedOn(subject);
    opened.host.learner(protect('magic'));
    opened.host.tickUntil(() => opened.view().phase === 'holding');
    expect(opened.host.engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
    return opened;
  }

  it('holds for every authored input of a compound beat, in order, whatever is already on', async () => {
    const { host, view } = await magicUp(
      beatOf('range-then-magic', [
        decision('Range.', beforeOffset(1, protect('range'))),
        decision('Magic.', beforeOffset(1, protect('magic'))),
      ]),
    );
    expect(view().guided).toMatchObject({
      hold: {
        tick: 3,
        steps: [
          { text: 'Range.', done: false },
          { text: 'Magic.', done: false },
        ],
      },
      skipped: null,
    });
    host.learner(protect('magic'));
    expect(view().guided!.hold!.wrong).toBe('First: Range.');
    host.learner(protect('range'));
    host.learner(protect('magic'));
    expect(host.clock).toBe('running');
  });

  it('publishes as "now" only the prompts of a beat it still holds for, when the binding declines part', async () => {
    const runOn = tech({
      ...runAndStep,
      id: 'run-already-on',
      guidance: {
        applies: ({ input }) =>
          input.input.kind === 'action' ? { kind: 'satisfied', reason: 'Run is already on.' } : undefined,
      },
    });
    const { host, view } = await guidedOn(runOn);
    host.tickUntil(() => view().phase === 'holding');
    expect(view()).toMatchObject({
      prompt: { text: 'Step to the other tile.', offset: 1, now: true },
      guided: {
        hold: { prompt: 'Step to the other tile.' },
        skipped: { prompt: 'Turn run on.', kind: 'satisfied', reason: 'Run is already on.' },
      },
    });
  });

  it('holds for a control clicked twice on purpose, off and on again', async () => {
    const { host, view } = await magicUp(
      beatOf('magic-off-and-on', [
        decision('Magic off.', beforeOffset(1, protect('magic'))),
        decision('Magic on again.', beforeOffset(1, protect('magic'))),
      ]),
    );
    expect(view().guided).toMatchObject({ hold: { steps: [{ done: false }, { done: false }] }, skipped: null });
    host.learner(protect('magic'));
    host.learner(protect('magic'));
    expect(host.clock).toBe('running');
  });

  it('holds for a walk to the tile already stood on: the click itself replaces the destination', async () => {
    const { host, view } = await guidedOn(
      beatOf('walk-in-place', [decision('Click your tile.', beforeOffset(1, walkTo(SPOT)))]),
    );
    host.tickUntil(() => view().phase === 'holding');
    expect(host.engine.getState().playerPosition).toEqual(SPOT);
    expect(view().guided).toMatchObject({ hold: { steps: [{ text: 'Click your tile.' }] }, skipped: null });
  });

  it("follows the binding's word, and holds out of step: comparability is about the picture only", async () => {
    const { host, view } = await guidedOn(outAndBack);
    host.tick();
    expect(view()).toMatchObject({
      phase: 'live',
      guided: {
        hold: null,
        skipped: { tick: 3, prompt: 'Step out.', kind: 'not-applicable', reason: 'No wave comes this time.' },
      },
    });
    // The skip is the word for this tell: the declined prompt is not published as "now".
    expect(view()).toMatchObject({ tick: 3, prompt: null });
    // The strip's line says no "Now:" for it; the skip note is the one instruction.
    expect(stripMessage(view())).toMatchObject({ lead: null });
    expect(skipNote(view())).toMatchObject({ kind: 'not-applicable', prompt: 'Step out.' });
    // The learner steps out on their own; the binding leaves the next beat to the framework, which holds.
    host.learner(walkTo(AWAY));
    host.tickUntil(() => view().phase === 'holding');
    // The note gives way to the beat that is held.
    expect(view()).toMatchObject({
      outOfSync: { reason: 'The beat was aimed at your own tile.' },
      guided: { hold: { sectionId: 'back', prompt: 'Step back.' }, skipped: null },
    });
  });
});

describe("Guided with the Yama Techs' guidance", () => {
  it('does not hold for Protect from Missiles already on at the tell, and it stays on for the hit', async () => {
    const { host, view } = await guidedOn();
    // The learner switched before the tell: Range is on when it shows.
    host.learnerScript.set(19, [protect('range')]);
    host.tick();
    expect(host.engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
    expect(view()).toMatchObject({
      phase: 'live',
      guided: {
        state: 'between',
        hold: null,
        skipped: { tick: 19, prompt: RANGED_PROMPT, kind: 'satisfied', reason: PROTECTION_ON },
      },
    });
    expect(view()).toMatchObject({ tick: 19, prompt: null });
    expect(stripMessage(view())).toMatchObject({ lead: null });
    expect(skipNote(view())).toMatchObject({ kind: 'satisfied', prompt: RANGED_PROMPT });
    expect(host).toMatchObject({ clock: 'running', input: 'allowed', audio: [] });
    host.tick();
    expect(host.engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
    host.tickUntil(() => view().guided?.state !== 'between');
    expect(view().guided).toMatchObject({ state: 'done' });
  });

  it('holds the prayer switch as usual while the wrong prayer is up', async () => {
    const { host, view } = await guidedOn();
    host.tick();
    expect(view().guided).toMatchObject({ state: 'holding', hold: { tick: 19, prompt: RANGED_PROMPT }, skipped: null });
    expect(view().prompt).toMatchObject({ text: RANGED_PROMPT, now: true });
  });

  it('calls a crossing begun early not applicable, never satisfied, and the hit is said while the next beat holds', async () => {
    const { host, view } = await guidedOn(waveLane);
    // On the first marker a tick before the wave's tell.
    host.learnerScript.set(98, [walkTo([30, 38])]);
    host.tickUntil(() => host.engine.currentTick === 99);
    expect(host.engine.getState().playerPosition).toEqual([30, 38]);
    expect(view()).toMatchObject({
      phase: 'live',
      guided: {
        hold: null,
        skipped: {
          tick: 99,
          prompt: 'Wave four tiles ahead: run to the first marker.',
          kind: 'not-applicable',
          reason: CROSSING_FROM_HOME,
        },
      },
    });
    host.tick();
    expect(view()).toMatchObject({
      tick: 100,
      note: { kind: 'miss', text: expect.stringContaining('A shadow wave hit you on the first marker.') },
      guided: { state: 'between' },
    });
    // The rest of the cycle is guided as ever.
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided!.hold).toMatchObject({ cycle: 1, tick: 112 });
  });
});

describe('Guided at the end of a one-attempt drill', () => {
  /** The line dodge played through in Guided, by answering each hold to the west. */
  async function playedThrough() {
    const opened = await guidedOn(lineDodge);
    const { host, view } = opened;
    expect(view().guided?.playedThrough).toBe(false);
    host.tickUntil(() => view().phase === 'holding');
    host.learner(walkTo([30, 25]));
    host.tickUntil(() => view().phase === 'holding');
    host.learner(walkTo([29, 25]));
    host.tickUntil(() => view().guided?.state === 'done');
    return opened;
  }

  it('waits on a fresh ready state for the learner, the handoff kept', async () => {
    const { host, view } = await playedThrough();
    expect(view()).toMatchObject({ phase: 'live', guided: { state: 'done', playedThrough: true } });
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    // Set up again through the ordinary routine, and nothing runs until the learner starts it.
    expect(host.prepares).toBe(2);
    expect(view()).toMatchObject({
      mode: 'guided',
      phase: 'ready',
      tick: null,
      actions: { start: true },
      guided: { state: 'between', hold: null, playedThrough: true },
    });
    expect(host.clock).toBe('held');
    host.elapse(REARM_DELAY_MS * 4);
    await host.settle();
    expect(host.prepares).toBe(2);
    expect(view().phase).toBe('ready');
  });

  it('starts Guided again on Start, the handoff cleared', async () => {
    const { host, session, view } = await playedThrough();
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    session.start();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'live', guided: { state: 'between', playedThrough: false } });
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided?.hold?.sectionId).toBe('first');
  });

  it('goes again straight from the end, before the ready state, on a restart', async () => {
    const { host, session, view } = await playedThrough();
    session.restart();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'live', guided: { playedThrough: false } });
  });

  it("prepares Drill's ready state on Try the drill, and a mode switch forgets the handoff", async () => {
    const { host, session, view } = await playedThrough();
    host.elapse(REARM_DELAY_MS);
    await host.settle();
    session.solo();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'solo', phase: 'ready', guided: null });
    session.guided();
    await host.settle();
    expect(view()).toMatchObject({ mode: 'guided', phase: 'ready', guided: { playedThrough: false } });
  });

  it('leaves open-ended Guided practice running from loop to loop, with no handoff', async () => {
    const { host, view } = await guidedOn(holdTheSpot);
    const held: number[] = [];
    // Each loop's beat answered on the spot, past the authored count of two.
    while (held.length < 4) {
      host.tickUntil(() => view().phase === 'holding');
      held.push(view().guided!.hold!.cycle);
      host.learner(walkTo(SPOT));
      expect(view().guided?.playedThrough).toBe(false);
    }
    expect(held).toEqual([1, 2, 3, 4]);
    expect(host.prepares).toBe(1);
  });
});

describe('Guided on a ground click judged by its aim', () => {
  const INSTRUCTION = 'North-south line: get clear to either side.';
  const ON_THE_LINE = 'That keeps you on the line: step to either side.';
  const EXAMPLE_PROMPT = 'Step east off the line.';
  /** Guided on the line dodge, held on the first beat's tell (tick 3), with the player on the spot. */
  async function heldOnTheLine() {
    const opened = await guidedOn(lineDodge);
    opened.host.tick();
    expect(opened.view()).toMatchObject({ phase: 'holding', tick: 3 });
    return opened;
  }

  it("holds with the aim's instruction, never the example's prompt, and Watch and the ghost keep the example's", async () => {
    const { session, view } = await heldOnTheLine();
    expect(view()).toMatchObject({
      prompt: { text: INSTRUCTION, offset: 1, now: true },
      guided: { hold: { prompt: INSTRUCTION, steps: [{ text: INSTRUCTION, done: false }] } },
    });
    // The ghost speaks the example's own prompt.
    expect(session.getExampleTrack()?.cues.map((cue) => cue.prompt)).toEqual([EXAMPLE_PROMPT, EXAMPLE_PROMPT]);
    const watched = open(lineDodge, 'watch');
    await watched.host.settle();
    watched.host.tickUntil(() => watched.view().prompt?.now === true);
    expect(watched.view().prompt).toMatchObject({ text: EXAMPLE_PROMPT });
  });

  it('takes a click to either side, and only that click reaches the fight, once', async () => {
    const { host, view } = await heldOnTheLine();
    // West: not the example's tile.
    host.learner(walkTo([30, 25]));
    expect(host.decisions.map(({ decision }) => decision)).toEqual(['accept']);
    expect(host).toMatchObject({ clock: 'running', pace: 'player' });
    // A repeat before it lands is the click staged, ignored.
    host.learner(walkTo([30, 25]));
    expect(host.decisions.at(-1)?.decision).toBe('drop');
    host.tickUntil(() => host.engine.currentTick === 6);
    expect(host.stagedLog).toEqual([{ beforeTick: 4, input: walkTo([30, 25]) }]);
    expect(host.appliedLog).toEqual([{ beforeTick: 4, input: walkTo([30, 25]) }]);
    expect(host.engine.getState().playerPosition).toEqual([30, 25]);
    expect(view().guided).toMatchObject({ state: 'between' });
  });

  it('refuses a click that stays on the line, changing nothing, then takes a corrected one', async () => {
    const { host, view } = await heldOnTheLine();
    host.learner(walkTo([31, 28]));
    expect(view()).toMatchObject({
      phase: 'holding',
      tick: 3,
      lastVerdict: null,
      stats: { attempts: 0 },
      guided: { hold: { prompt: INSTRUCTION, wrong: ON_THE_LINE } },
    });
    expect(host).toMatchObject({ clock: 'held', stagedLog: [], appliedLog: [] });
    expect(host.dropped).toEqual([walkTo([31, 28])]);
    expect(host.engine.getState().playerPosition).toEqual(SPOT);
    // Not a walk: not an answer to a ground click, whatever it targets.
    host.learner({ kind: 'action', action: { type: 'attackTarget', targetId: 'boss' } });
    expect(view().guided!.hold!.wrong).toBe(`That is not part of this beat. ${INSTRUCTION}`);
    // Judged by where it goes, however clicked: Ctrl-clicked along the line, it is refused for that.
    host.learner({ kind: 'walk', to: [31, 22], ctrl: true });
    expect(view().guided!.hold!.wrong).toBe(ON_THE_LINE);
    host.learner(walkTo([32, 26]));
    expect(view()).toMatchObject({ phase: 'live', guided: { state: 'between', hold: null } });
    host.tick();
    expect(host.stagedLog).toEqual([{ beforeTick: 4, input: walkTo([32, 26]) }]);
  });

  it('says what the hold still waits for, as the learner’s fight has it, to a driver that asks', async () => {
    const { host, session } = await heldOnTheLine();
    const waiting = session.getHeldInputs()!;
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ input: walkTo([32, 25]), decision: 'Step east off the line.' });
    expect(waiting[0].aim).toMatchObject({ instruction: INSTRUCTION, aimed: { checks: ['clear of the line'] } });
    // Read-only: asking changes nothing, and it is null once nothing is held.
    expect(session.getHeldInputs()).toEqual(waiting);
    host.learner(walkTo([32, 25]));
    expect(session.getHeldInputs()).toBeNull();
  });

  it('takes a Ctrl-click that clears the line, though the example clicked with no key held', async () => {
    const { host, view } = await heldOnTheLine();
    // Run is on, so Ctrl walks: one tile a tick, off the line before it hits.
    const ctrlEast: TakeInput = { kind: 'walk', to: [33, 25], ctrl: true };
    host.learner(ctrlEast);
    expect(host.decisions.map(({ decision }) => decision)).toEqual(['accept']);
    expect(view().guided).toMatchObject({ state: 'between', hold: null });
    host.tickUntil(() => host.engine.currentTick === 6);
    expect(host.appliedLog).toEqual([{ beforeTick: 4, input: ctrlEast }]);
    expect(host.engine.getState().playerPosition).toEqual([33, 25]);
  });

  it("holds the next beat on its own tell from the learner's tile, with no pass for the example's click", async () => {
    const { host, view, views } = await heldOnTheLine();
    // Two tiles east: the column the example steps to for the second beat.
    host.learner(walkTo([33, 25]));
    host.tickUntil(() => view().phase === 'holding');
    expect(view()).toMatchObject({ tick: 9, guided: { hold: { sectionId: 'second', prompt: INSTRUCTION } } });
    expect(host.engine.getState().playerPosition).toEqual([33, 25]);
    // The example's own click, from here, keeps the learner on this beat's line.
    host.learner(walkTo([33, 25]));
    expect(view().guided!.hold!.wrong).toBe(ON_THE_LINE);
    host.learner(walkTo([34, 25]));
    host.tickUntil(() => view().guided?.state === 'done');
    expect(views.some((shown) => shown.note !== null)).toBe(false);
    expect(host.stagedLog.map(({ input }) => input)).toEqual([walkTo([33, 25]), walkTo([34, 25])]);
  });

  describe('which beats it asks the binding about', () => {
    const tell = () => new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge).sample;
    const firstBeat = (example: readonly OffsetInput[]) =>
      beatAt(example, { sectionId: 'first', cycle: 1, offset: 1, tick: 3 }) as Beat;

    it('does not hold when the player cannot move, or when the binding says the tell is not there', () => {
      const beat = firstBeat(lineDodge.sections[0].example);
      expect(applicableBeat(beat, { ...tell(), walkHeld: true }, lineDodge.guidance).skipped).toEqual([
        expect.objectContaining({ applicability: { kind: 'not-applicable', reason: 'You cannot move on this tick.' } }),
      ]);
      const absent = { kind: 'not-applicable', reason: 'No line this time.' } as const;
      expect(applicableBeat(beat, tell(), { groundClickAim: () => absent }).skipped).toEqual([
        expect.objectContaining({ applicability: absent }),
      ]);
      // Undefined: the example's click, exactly, as without an aim.
      const { held } = applicableBeat(beat, tell(), { groundClickAim: () => undefined });
      expect(held!.required[0].aim).toBeUndefined();
    });

    it('asks only for a beat whose one marked input is its only ground click', () => {
      const asked = vi.fn(lineDodge.guidance!.groundClickAim!);
      const step = decision('Step.', beforeOffset(1, walkTo([32, 25])));
      for (const example of [
        [step, decision('Pray.', beforeOffset(1, protect('magic')))],
        [step, beforeOffset(1, walkTo([33, 25]))],
        [decision('Pray.', beforeOffset(1, protect('magic')))],
      ]) {
        const { held } = applicableBeat(firstBeat(example), tell(), { groundClickAim: asked });
        expect(held!.required.every((input) => input.aim === undefined)).toBe(true);
      }
      expect(asked).not.toHaveBeenCalled();
      applicableBeat(firstBeat([step, beforeOffset(1, runToggle)]), tell(), { groundClickAim: asked });
      expect(asked).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * A ground click the learner's fight asks for where the example marks none: the example stood
   * where no input was needed, so nothing of its own would hold a learner who stands elsewhere.
   */
  describe('a ground click the example makes no input for', () => {
    const tell = () => new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge).sample;
    const where = { sectionId: 'first', cycle: 1, offset: 1, tick: 3 };
    const [x, y] = SPOT;
    /** A line on column `column`, read three ticks on: off the column answers. */
    const lineOn = (column: number, tick: number): GroundClickAim => ({
      instruction: 'Off the line.',
      readsThrough: tick + 3,
      checks: ['clear of the line'],
      answeredBy: (move) =>
        move.at(tick + 3)[0] === column ? { accepted: false, reason: 'Still on it.' } : { accepted: true },
    });
    const due = (column: number): Guidance => ({
      unmarkedGroundClick: ({ sample }) => ({ prompt: 'Step off the line.', aim: lineOn(column, sample.tick) }),
    });

    it('is held, with its aim, when the learner stands under it and a click answers', () => {
      const { held, skipped } = tellBeat(null, null, where, tell(), due(x));
      expect(skipped).toEqual([]);
      expect(held!.required).toHaveLength(1);
      const [asked] = held!.required;
      expect(promptOf(asked)).toBe('Off the line.');
      expect(asked).toMatchObject({ decision: 'Step off the line.', index: -1, input: walkTo([x, y]) });
      expect(asked.aim!.answer({ kind: 'walk', to: [x + 1, y] }, [])).toEqual({ accepted: true });
      expect(asked.aim!.answer({ kind: 'walk', to: [x, y + 1] }, [])).toEqual({
        accepted: false,
        reason: 'Still on it.',
      });
    });

    it('is passed over in silence where staying put answers, as it does for the example', () => {
      expect(tellBeat(null, null, where, tell(), due(x + 3))).toEqual({ held: null, skipped: [], waiting: null });
      // And nothing is asked where the binding sees no such mechanic, or has no say.
      expect(tellBeat(null, null, where, tell(), { unmarkedGroundClick: () => undefined }).held).toBeNull();
      expect(tellBeat(null, null, where, tell(), undefined).held).toBeNull();
    });

    it('is said, not held, when nothing answers, or when the binding says why it does not arise', () => {
      const nowhere: Guidance = {
        unmarkedGroundClick: ({ sample }) => ({
          prompt: 'Step off the line.',
          aim: { ...lineOn(x, sample.tick), answeredBy: () => ({ accepted: false, reason: 'Everywhere.' }) },
        }),
      };
      expect(tellBeat(null, null, where, tell(), nowhere).skipped).toEqual([
        expect.objectContaining({ applicability: { kind: 'not-applicable', reason: NOTHING_ANSWERS } }),
      ]);
      const absent = { kind: 'not-applicable', reason: 'No tile clears it.' } as const;
      expect(
        tellBeat(null, null, where, tell(), { unmarkedGroundClick: () => ({ prompt: 'Step.', aim: absent }) }).skipped,
      ).toEqual([expect.objectContaining({ applicability: absent })]);
    });

    it('is held for beside what the example does mark on the tell, and never where the example marks a ground click', () => {
      const pray = decision('Pray.', beforeOffset(1, protect('magic')));
      const beat = beatAt([pray], where) as Beat;
      const both = tellBeat(beat, null, where, tell(), due(x)).held!;
      expect(both.required.map(promptOf)).toEqual(['Pray.', 'Off the line.']);
      // The example's own step on this tell is the ground click: the binding is not asked for another.
      const asked = vi.fn(due(x).unmarkedGroundClick!);
      const stepping = beatAt(lineDodge.sections[0].example, where) as Beat;
      tellBeat(stepping, null, where, tell(), { ...lineDodge.guidance, unmarkedGroundClick: asked });
      expect(asked).not.toHaveBeenCalled();
    });
  });

  describe('a tile that answers only with a key held', () => {
    const tell = () => new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge).sample;
    const where = { sectionId: 'first', cycle: 1, offset: 1, tick: 3 };
    const [x, y] = SPOT;

    it('is not held for: a marker says "click here", so Guided says what would answer instead', () => {
      // Run is on, so a plain click runs: this aim takes only a walk (Ctrl) two tiles west.
      const walked: Guidance = {
        unmarkedGroundClick: ({ sample }) => ({
          prompt: 'Walk west.',
          aim: {
            instruction: 'Walk two tiles west.',
            readsThrough: sample.tick + 2,
            answeredBy: (move) =>
              move.to[0] === x - 2 && move.to[1] === y && move.at(sample.tick + 1)[0] === x - 1
                ? { accepted: true }
                : { accepted: false, reason: 'Not like that.' },
          },
        }),
      };
      expect(tell().state.isRunEnabled).toBe(true);
      const { held, skipped } = tellBeat(null, null, where, tell(), walked);
      expect(held).toBeNull();
      expect(skipped).toEqual([
        expect.objectContaining({ applicability: { kind: 'not-applicable', reason: ONLY_WITH_CTRL } }),
      ]);
    });
  });

  describe('a decision whose moment has not come in the learner’s fight', () => {
    const tell = () => new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge).sample;
    const where = (offset: number) => ({ sectionId: 'first', cycle: 1, offset, tick: offset + 2 });
    const pray = decision('Pray.', beforeOffset(1, protect('magic')));
    const step = decision('Step.', beforeOffset(2, walkTo([32, 25])));
    const example = [pray, step];
    /** Puts the prayer off while `ready` says so; everything else applies. */
    const waitsFor = (ready: () => boolean): Guidance => ({
      applies: ({ input }) => (input === pray && !ready() ? { kind: 'later' } : undefined),
      groundClickAim: lineDodge.guidance!.groundClickAim,
    });

    it('is neither held nor skipped on its own tell, and is asked again on each tell until it applies', () => {
      let ready = false;
      const guidance = waitsFor(() => ready);
      const first = tellBeat(beatAt(example, where(1)) as Beat, null, where(1), tell(), guidance);
      expect(first).toMatchObject({ held: null, skipped: [], waiting: { sectionId: 'first', cycle: 1 } });
      expect(first.waiting!.inputs.map(promptOf)).toEqual(['Pray.']);
      // A tell the example marks nothing on: still waiting, nothing asked.
      const quiet = tellBeat(null, first.waiting, where(3), tell(), guidance);
      expect(quiet).toMatchObject({ held: null, skipped: [] });
      expect(quiet.waiting!.inputs.map(promptOf)).toEqual(['Pray.']);
      // Its moment: held on this tell, at this tell's offset, and no longer waiting.
      ready = true;
      const due = tellBeat(null, quiet.waiting, where(4), tell(), guidance);
      expect(due.waiting).toBeNull();
      expect(due.held).toMatchObject({ offset: 4, tick: 6 });
      expect(due.held!.required.map(promptOf)).toEqual(['Pray.']);
    });

    it('is held with the tell it comes on, before that tell’s own decision, which keeps its aim', () => {
      let ready = false;
      const guidance = waitsFor(() => ready);
      const { waiting } = tellBeat(beatAt(example, where(1)) as Beat, null, where(1), tell(), guidance);
      ready = true;
      const together = tellBeat(beatAt(example, where(2)) as Beat, waiting, where(2), tell(), guidance);
      expect(together.waiting).toBeNull();
      expect(together.held!.required.map(promptOf)).toEqual(['Pray.', INSTRUCTION]);
      expect(together.held!.required[1].aim).toBeDefined();
    });

    it('is dropped when its cycle is over', () => {
      const guidance = waitsFor(() => false);
      const { waiting } = tellBeat(beatAt(example, where(1)) as Beat, null, where(1), tell(), guidance);
      const next = tellBeat(
        null,
        waiting,
        { ...where(1), cycle: 2 },
        tell(),
        waitsFor(() => true),
      );
      expect(next).toEqual({ held: null, skipped: [], waiting: null });
    });
  });

  /**
   * A ground click judged by its aim is projected from the tell, and a click on a target made on the
   * same tick decides where the learner goes instead: before it, no destination can be judged; after
   * it, it cancels the walk. The two are never held for together. Each case is answered through
   * `respond` to the end of the hold, as a learner would, never read off the list of inputs.
   */
  describe('a ground click and an input that would move the learner too', () => {
    const tell = () => new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge).sample;
    const where = (offset: number) => ({ sectionId: 'first', cycle: 1, offset, tick: offset + 2 });
    const [x, y] = SPOT;
    const attack: TakeInput = { kind: 'action', action: { type: 'attackTarget', targetId: 'boss' } };
    const attackFirst = decision('Attack.', beforeOffset(1, attack));
    const step = decision('Step.', beforeOffset(2, walkTo([x + 1, y])));

    /** Answers `held` as a learner does: each input it asks for in turn, a ground click by `click`. */
    function answerThrough(held: Beat, click: TakeInput) {
      const answer = { beat: held, staged: [] as TakeInput[], next: 0 };
      const responses: ReturnType<typeof respond>[] = [];
      for (let guard = 0; guard < 8; guard++) {
        const expected = answer.beat.required[answer.next];
        const response = respond(answer, expected.aim === undefined ? expected.input : click);
        responses.push(response);
        if (response.kind !== 'stage' || response.complete) break;
      }
      return { responses, staged: answer.staged };
    }

    it('holds for the ground click alone when a waiting click on a target comes due on its tell, and asks for that on the next', () => {
      let ready = false;
      const guidance: Guidance = {
        applies: ({ input }) => (input === attackFirst && !ready ? { kind: 'later' } : undefined),
        groundClickAim: lineDodge.guidance!.groundClickAim,
      };
      const example = [attackFirst, step];
      const { waiting } = tellBeat(beatAt(example, where(1)) as Beat, null, where(1), tell(), guidance);
      ready = true;
      const together = tellBeat(beatAt(example, where(2)) as Beat, waiting, where(2), tell(), guidance);
      // Every click that clears the line is taken, and the hold is then over.
      for (const to of [
        [x + 1, y],
        [x - 1, y],
        [x + 2, y + 1],
      ] as const) {
        expect(answerThrough(together.held!, walkTo(to))).toEqual({
          responses: [{ kind: 'stage', complete: true }],
          staged: [walkTo(to)],
        });
      }
      expect(together.held!.required.map(promptOf)).toEqual([INSTRUCTION]);
      // The click on the target is not lost: it is asked for on the next tell, by itself.
      expect(together.waiting!.inputs.map(promptOf)).toEqual(['Attack.']);
      const next = tellBeat(null, together.waiting, where(3), tell(), guidance);
      expect(next.waiting).toBeNull();
      expect(answerThrough(next.held!, walkTo([x, y]))).toEqual({
        responses: [{ kind: 'stage', complete: true }],
        staged: [attack],
      });
    });

    it('holds for the ground click the fight asks for alone, beside a marked click on a target', () => {
      const due: Guidance = {
        unmarkedGroundClick: ({ sample }) => ({
          prompt: 'Step off the line.',
          aim: {
            instruction: 'Off the line.',
            readsThrough: sample.tick + 3,
            answeredBy: (move) =>
              move.at(sample.tick + 3)[0] === x ? { accepted: false, reason: 'Still on it.' } : { accepted: true },
          },
        }),
      };
      const beat = beatAt([attackFirst], where(1)) as Beat;
      const asked = tellBeat(beat, null, where(1), tell(), due);
      expect(answerThrough(asked.held!, walkTo([x + 1, y]))).toEqual({
        responses: [{ kind: 'stage', complete: true }],
        staged: [walkTo([x + 1, y])],
      });
      expect(asked.waiting!.inputs.map(promptOf)).toEqual(['Attack.']);
      // A prayer changes nothing about where the click goes: the two are still held for together.
      const pray = decision('Pray.', beforeOffset(1, protect('magic')));
      const both = tellBeat(beatAt([pray], where(1)) as Beat, null, where(1), tell(), due);
      expect(both.waiting).toBeNull();
      expect(answerThrough(both.held!, walkTo([x + 1, y]))).toEqual({
        responses: [
          { kind: 'stage', complete: false },
          { kind: 'stage', complete: true },
        ],
        staged: [protect('magic'), walkTo([x + 1, y])],
      });
    });

    /**
     * The run orb changes how far a click goes, and a marker is verified as a click made on its own.
     * So a run-orb click the hold asks for is never asked with an aimed click: it waits a tell. One the
     * learner makes of their own accord during the hold moves the marker to a tile the hold then takes.
     */
    it('does not hold for a waiting run-orb click with the ground click: the marked tile would no longer be taken', () => {
      let ready = false;
      const turnOff = decision('Turn run off.', beforeOffset(1, runToggle));
      const far = decision('Run.', beforeOffset(2, walkTo([x + 2, y])));
      // Two tiles east on the tick after the tell: only a run gets there.
      const guidance: Guidance = {
        applies: ({ input }) => (input === turnOff && !ready ? { kind: 'later' } : undefined),
        groundClickAim: ({ sample }) => ({
          instruction: 'Two tiles east, now.',
          readsThrough: sample.tick + 1,
          answeredBy: (move) =>
            move.at(sample.tick + 1)[0] === x + 2 ? { accepted: true } : { accepted: false, reason: 'Too slow.' },
        }),
      };
      const example = [turnOff, far];
      const { waiting } = tellBeat(beatAt(example, where(1)) as Beat, null, where(1), tell(), guidance);
      ready = true;
      const together = tellBeat(beatAt(example, where(2)) as Beat, waiting, where(2), tell(), guidance);
      const [aimed] = together.held!.required.filter((input) => input.aim !== undefined);
      expect(aimed.aim!.mark?.step).toEqual([x + 2, y]);
      // Answered as asked, the marked tile is taken and the hold is over; the run orb is asked for next.
      expect(answerThrough(together.held!, walkTo(aimed.aim!.mark!.step))).toEqual({
        responses: [{ kind: 'stage', complete: true }],
        staged: [walkTo([x + 2, y])],
      });
      expect(together.waiting!.inputs.map(promptOf)).toEqual(['Turn run off.']);
    });

    it('moves the marker when the learner clicks the run orb during the hold, to a tile the hold then takes', async () => {
      const [first] = lineDodge.sections;
      // On the tick after the tell: two tiles east (a run), or one tile west (a walk gets there too).
      const eitherWay = tech({
        ...lineDodge,
        id: 'run-or-walk',
        guidance: {
          groundClickAim: ({ sample }) => ({
            instruction: 'Two east or one west, now.',
            readsThrough: sample.tick + 1,
            answeredBy: (move) => {
              const column = move.at(sample.tick + 1)[0];
              return column === x + 2 || column === x - 1
                ? { accepted: true }
                : { accepted: false, reason: 'Not there.' };
            },
          }),
        },
        sections: [
          {
            ...first,
            // The run orb is the learner's to click or not: a supporting input beside the marked run.
            example: [beforeOffset(1, runToggle), decision('Go.', beforeOffset(1, walkTo([x + 2, y])))],
            goal: {
              expect: [],
              avoid: [{ name: 'nothing', observe: () => null }],
              checkpoints: [],
              within: 4,
              timeout: '',
            },
          },
        ],
      });
      const { host, view } = await guidedOn(eitherWay);
      host.tick();
      expect(view()).toMatchObject({ phase: 'holding', stepMarks: [expect.objectContaining({ step: [x + 2, y] })] });
      // Run off: a click two tiles east now walks one. The marker moves to the tile a walk still reaches.
      host.learner(runToggle);
      expect(view().guided?.hold?.wrong).toBeNull();
      const [mark] = view().stepMarks ?? [];
      expect(mark.step).toEqual([x - 1, y]);
      host.learner(walkTo([x + 2, y]));
      expect(view().guided?.hold?.wrong).toBe('Not there.');
      host.learner(walkTo(mark.step));
      expect(view()).toMatchObject({ phase: 'live', guided: { hold: null } });
    });

    it('releases the fight on the ground click, then holds for the other input on the next tell', async () => {
      const cast: TakeInput = { kind: 'action', action: { type: 'castMarkOfDarkness' } };
      const [first] = lineDodge.sections;
      const castThenStep = tech({
        ...lineDodge,
        id: 'cast-then-step',
        guidance: {
          ...lineDodge.guidance,
          // The cast waits a tell, and so comes due on the step's.
          applies: ({ input, sample }) =>
            input.decision === 'Cast.' && sample.tick < 4 ? { kind: 'later' } : undefined,
        },
        sections: [
          {
            ...first,
            example: [
              decision('Cast.', beforeOffset(1, cast)),
              decision(EXAMPLE_PROMPT, beforeOffset(2, walkTo([x + 1, y]))),
            ],
            goal: { ...first.goal, within: 6 },
          },
        ],
      });
      const { host, view } = await guidedOn(castThenStep);
      host.tickUntil(() => view().phase === 'holding');
      expect(view()).toMatchObject({ tick: 4, guided: { hold: { steps: [{ text: INSTRUCTION, done: false }] } } });
      host.learner(walkTo([x - 1, y]));
      expect(view()).toMatchObject({ phase: 'live', guided: { state: 'between', hold: null } });
      expect(host.clock).toBe('running');
      host.tickUntil(() => view().phase === 'holding');
      expect(view()).toMatchObject({ tick: 5, guided: { hold: { steps: [{ text: 'Cast.', done: false }] } } });
      expect(host.engine.getState().playerPosition).toEqual([x - 1, y]);
      host.learner(cast);
      expect(host.clock).toBe('running');
      host.tick();
      expect(host.stagedLog.map(({ input }) => input)).toEqual([walkTo([x - 1, y]), cast]);
    });
  });

  /**
   * Doing nothing is not a click on the tile the learner stands on: a learner already walking goes on
   * walking. Whether Guided may pass a decision over in silence is checked the only way that proves
   * it, by letting the engine advance with no click and reading where the learner then is.
   */
  describe('a learner already walking on the tell', () => {
    const [x, y] = SPOT;
    /**
     * One beat on tick 3: two ticks later the learner must be on the column `wanted` gives from the
     * column they are on at the tell. The example makes `click` from the spot.
     */
    function columnLesson(id: string, wanted: (column: number) => number, click: Tile) {
      const onIt: Outcome = {
        name: 'on the column',
        observe: (sample, { start, offset }) => {
          if (offset < 2) return null;
          return sample.state.playerPosition[0] === wanted(start.state.playerPosition[0])
            ? { passed: true }
            : { passed: false, reason: 'You are not on the column.' };
        },
      };
      return lobbyTech({
        id,
        guidance: {
          groundClickAim: ({ sample }) => {
            const column = wanted(sample.state.playerPosition[0]);
            const read = sample.tick + 2;
            return {
              instruction: 'Be on the column.',
              readsThrough: read,
              checks: [onIt.name],
              answeredBy: (move) =>
                move.at(read)[0] === column ? { accepted: true } : { accepted: false, reason: 'Not that column.' },
            };
          },
        },
        sections: [
          {
            id: 'column',
            start: { name: 'tick three', within: 5, matches: ({ tick }) => tick === 3 },
            example: [decision('Go.', beforeOffset(1, walkTo(click)))],
            goal: { expect: [onIt], avoid: [], checkpoints: [], within: 4, timeout: '' },
          },
        ],
      });
    }
    /** Guided on `lesson`, with the learner's own click `first` made before the beat's tell (tick 3). */
    async function walkingInto(lesson: Tech, first: Tile) {
      const opened = await guidedOn(lesson);
      opened.host.learner(walkTo(first));
      opened.host.tick();
      expect(opened.view().tick).toBe(3);
      return opened;
    }
    /** Lets the fight run to the read tick with no click of the learner's: where they are then, and whether a miss was said. */
    function leftAlone({ host, views }: Awaited<ReturnType<typeof walkingInto>>) {
      host.tickUntil(() => host.engine.currentTick === 5);
      return {
        column: host.engine.getState().playerPosition[0],
        missed: views.some((shown) => shown.note?.kind === 'miss'),
      };
    }

    it('holds, and marks the tile they are on, when only stopping answers', async () => {
      // Running east from the spot: on (33, 25) on the tell, and on (37, 25) two ticks on unless they stop.
      const opened = await walkingInto(
        columnLesson('stay-on-the-column', (column) => column, SPOT),
        [x + 8, y],
      );
      const { host, view } = opened;
      expect(host.engine.getState().playerPosition).toEqual([x + 2, y]);
      expect(view()).toMatchObject({ phase: 'holding', guided: { hold: { prompt: 'Be on the column.' } } });
      expect(view().stepMarks).toEqual([expect.objectContaining({ tellTick: 3, step: [x + 2, y] })]);
      // The click that stops them is the answer; one that lets them run on is not.
      host.learner(walkTo([x + 8, y]));
      expect(view().guided?.hold?.wrong).toBe('Not that column.');
      host.learner(walkTo([x + 2, y]));
      expect(view().phase).toBe('live');
      expect(leftAlone(opened)).toEqual({ column: x + 2, missed: false });
    });

    it('is silent when the walk under way answers, though a click where they stand would not', async () => {
      // The column four east of the tell's: the run under way gets there, standing still does not.
      const opened = await walkingInto(
        columnLesson('four-columns-east', (column) => column + 4, [x + 4, y]),
        [x + 8, y],
      );
      expect(opened.view()).toMatchObject({ phase: 'live', guided: { hold: null, skipped: null } });
      expect(leftAlone(opened)).toEqual({ column: x + 6, missed: false });
    });

    it('is silent for a learner who has arrived and stands, as for one walking on along the column', async () => {
      const lesson = columnLesson('stay-on-the-column', (column) => column, SPOT);
      const arrived = await walkingInto(lesson, [x + 2, y]);
      expect(arrived.view()).toMatchObject({ phase: 'live', guided: { hold: null } });
      expect(leftAlone(arrived)).toEqual({ column: x + 2, missed: false });
      const north = await walkingInto(lesson, [x, y + 8]);
      expect(north.view()).toMatchObject({ phase: 'live', guided: { hold: null } });
      expect(leftAlone(north)).toEqual({ column: x, missed: false });
    });
  });

  it('lands nothing sent before the hold on the tick that answers it', async () => {
    const { host, view } = await guidedOn(lineDodge);
    host.learner(walkTo([31, 28]), 1);
    host.tick();
    expect(view().phase).toBe('holding');
    expect(host.discarded).toEqual([walkTo([31, 28])]);
    host.learner(walkTo([30, 25]));
    host.tick();
    expect(host.appliedLog).toEqual([{ beforeTick: 4, input: walkTo([30, 25]) }]);
  });

  it('projects the click after a supporting run-orb click, and takes nothing first that could change where it goes', async () => {
    const cast: TakeInput = { kind: 'action', action: { type: 'castMarkOfDarkness' } };
    const [first, second] = lineDodge.sections;
    const supported = tech({
      ...lineDodge,
      id: 'line-dodge-supported',
      sections: [{ ...first, example: [beforeOffset(1, runToggle), beforeOffset(1, cast), ...first.example] }, second],
    });
    const { host, view } = await guidedOn(supported);
    host.tick();
    host.learner(cast);
    expect(view().guided!.hold!.wrong).toBe(`First: ${INSTRUCTION}`);
    host.learner(runToggle);
    expect(view().guided!.hold).toMatchObject({ wrong: null, steps: [{ done: false }] });
    // Staged before the click, and projected with it (groundClick.test checks that projection against the engine).
    host.learner(walkTo([35, 25]));
    host.tick();
    expect(host.stagedLog.map(({ input }) => input)).toEqual([runToggle, walkTo([35, 25])]);
  });

  it('answers a Ctrl-click after a staged run-orb click as the engine then moves the player', async () => {
    // The example turns run over and Ctrl-clicks: both the learner's to make.
    const [first, second] = lineDodge.sections;
    const ctrlEast: TakeInput = { kind: 'walk', to: [32, 25], ctrl: true };
    const toggled = tech({
      ...lineDodge,
      id: 'line-dodge-toggled',
      sections: [
        { ...first, example: [beforeOffset(1, runToggle), decision('Step east.', beforeOffset(1, ctrlEast))] },
        second,
      ],
    });
    // Up the line, then off it: only fast enough to clear it if Ctrl decided the pace.
    const click: TakeInput = { kind: 'walk', to: [32, 31], ctrl: true };
    const driver = new TrainingDriver(engineFor(toggled));
    let tell = driver.applySituation(toggled).sample;
    // The first beat's tell.
    while (tell.tick < 3) tell = driver.advance()!;
    driver.apply(runToggle);
    driver.apply(click);
    let hit = tell;
    while (hit.tick < tell.tick + 3) hit = driver.advance()!;
    // The engine: draining the run-orb click clears the Ctrl override, so the player is still on the line.
    expect(hit.state.playerPosition[0]).toBe(SPOT[0]);

    const { host, view } = await guidedOn(toggled);
    host.tick();
    expect(view()).toMatchObject({ phase: 'holding', tick: tell.tick });
    host.learner(runToggle);
    host.learner(click);
    expect(view()).toMatchObject({ phase: 'holding', guided: { hold: { wrong: ON_THE_LINE } } });
  });

  it('lets go of a hold whose arena is reinstalled under it, taking the click as the learner’s own', async () => {
    const { host, view } = await heldOnTheLine();
    // Collision reinstalled while held, as the app does once the cache's map resolves.
    setArenaBounds({ minX: 0, minY: 0, maxX: 63, maxY: 63, width: 64, height: 64 });
    host.learner(walkTo([31, 28]));
    expect(view()).toMatchObject({
      phase: 'live',
      lastVerdict: null,
      guided: { state: 'between', hold: null },
      note: {
        kind: 'unguided',
        text: 'Guided cannot judge this step any more (the arena was reloaded under the hold), so your click stands as you made it.',
      },
    });
    expect(host).toMatchObject({ clock: 'running', input: 'allowed' });
    host.tick();
    expect(host.appliedLog).toEqual([{ beforeTick: 4, input: walkTo([31, 28]) }]);
    // The next cycle is guided again, from its own tell.
    host.tickUntil(() => view().phase === 'holding');
    expect(view()).toMatchObject({ tick: 9, guided: { hold: { sectionId: 'second' } } });
  });

  it('lets go of a hold whose aim fails, reading past the ticks it declared', async () => {
    const reading = tech({
      ...lineDodge,
      id: 'line-dodge-overreads',
      guidance: {
        groundClickAim: ({ sample }) => ({
          instruction: INSTRUCTION,
          readsThrough: sample.tick + 1,
          answeredBy: (move) =>
            move.at(sample.tick + 3)[0] === 31 ? { accepted: false, reason: ON_THE_LINE } : { accepted: true },
        }),
      },
    });
    const { host, view } = await guidedOn(reading);
    host.tick();
    host.learner(walkTo([31, 31]));
    expect(view()).toMatchObject({
      guided: { state: 'between', hold: null },
      note: { kind: 'unguided', text: expect.stringContaining("past the aim's readsThrough") },
    });
    expect(host.clock).toBe('running');
    // The next decision is held as ever.
    host.tickUntil(() => view().phase === 'holding');
    expect(view()).toMatchObject({ tick: 9, guided: { hold: { sectionId: 'second' } } });
  });

  it("scores and stores nothing, and leaves Drill's judging as it was", async () => {
    const { host, view } = await heldOnTheLine();
    host.learner(walkTo([30, 25]));
    host.tickUntil(() => view().phase === 'holding');
    host.learner(walkTo([29, 25]));
    host.tickUntil(() => view().guided?.state === 'done');
    expect(view()).toMatchObject({ lastVerdict: null, stats: { attempts: 0, cleanPasses: 0 }, recent: [], slip: null });
    expect(view().reports ?? []).toEqual([]);
    expect(loadTechProgress(lineDodge.id, 1)).toBeNull();
    // The same play in a Drill is judged by its goal alone, and stored.
    const drill = open(lineDodge);
    await drill.host.settle();
    drill.session.start();
    drill.host.learnerScript.set(4, [walkTo([30, 25])]);
    drill.host.learnerScript.set(10, [walkTo([29, 25])]);
    drill.host.tickUntil(() => drill.view().phase === 'verdict');
    expect(drill.view()).toMatchObject({ lastVerdict: { passed: true }, assisted: false });
    expect(loadTechProgress(lineDodge.id, 1)).toEqual({ goalVersion: 1, attempts: 1, successes: 1 });
  });
});

describe('Guided on an aimed ground click, from wherever the learner stands', () => {
  /** Guided on the column dodge, its first beat answered with `first`; the second beat's tell is tick 9. */
  async function afterFirst(first: Tile) {
    const opened = await guidedOn(columnDodge);
    opened.host.tick();
    expect(opened.view()).toMatchObject({ phase: 'holding', tick: 3 });
    opened.host.learner(walkTo(first));
    expect(opened.view().guided).toMatchObject({ state: 'between' });
    return opened;
  }

  it("holds from another tile on the hazard, with the aim's instruction, and takes any click that answers", async () => {
    const { host, view, views } = await afterFirst([32, 29]);
    host.tickUntil(() => view().phase === 'holding' || view().guided?.state === 'done');
    expect(host.engine.getState().playerPosition).toEqual([32, 29]);
    expect(view()).toMatchObject({
      tick: 9,
      prompt: { text: COLUMN_INSTRUCTION, now: true },
      guided: { hold: { sectionId: 'second', prompt: COLUMN_INSTRUCTION } },
    });
    // Staying on the column is refused for what it does; west, not the example's way, is taken.
    host.learner(walkTo([32, 27]));
    expect(view().guided!.hold!.wrong).toBe(ON_THE_COLUMN);
    host.learner(walkTo([31, 29]));
    host.tickUntil(() => view().guided?.state === 'done');
    expect(views.some((shown) => shown.note !== null || shown.guided?.skipped != null)).toBe(false);
    expect(host.stagedLog.map(({ input }) => input)).toEqual([walkTo([32, 29]), walkTo([31, 29])]);
  });

  it('neither holds nor says anything where the learner is already clear of it', async () => {
    const { host, view, views } = await afterFirst([30, 29]);
    host.tickUntil(() => view().guided?.state === 'done');
    expect(views.filter((shown) => shown.phase === 'holding').map((shown) => shown.tick)).toEqual([3]);
    expect(views.some((shown) => shown.note !== null || shown.guided?.skipped != null)).toBe(false);
  });

  describe('what it asks the binding, on the tell', () => {
    const tell = () => new TrainingDriver(engineFor(lineDodge)).applySituation(lineDodge).sample;
    const firstBeat = () =>
      beatAt(lineDodge.sections[0].example, { sectionId: 'first', cycle: 1, offset: 1, tick: 3 }) as Beat;
    const aim = (answeredBy: GroundClickAim['answeredBy']): Guidance => ({
      groundClickAim: () => ({ instruction: 'Somewhere.', answeredBy }),
    });

    it('holds on the example’s own click without sweeping for others', () => {
      const answeredBy = vi.fn((move: ProjectedMove) =>
        move.to[0] === SPOT[0] + 1 ? { accepted: true as const } : { accepted: false as const, reason: 'No.' },
      );
      const { held, skipped, clear } = applicableBeat(firstBeat(), tell(), aim(answeredBy));
      expect(held?.required).toHaveLength(1);
      expect([skipped, clear]).toEqual([[], []]);
      // Standing still, then the example's click.
      expect(answeredBy).toHaveBeenCalledTimes(2);
    });

    it('holds where only another click answers, found by a search within reach that stops at the first', () => {
      const answeredBy = vi.fn((move: ProjectedMove) =>
        move.to[0] === SPOT[0] - 3 && move.to[1] === SPOT[1]
          ? { accepted: true as const }
          : { accepted: false as const, reason: 'No.' },
      );
      const { held } = applicableBeat(firstBeat(), tell(), aim(answeredBy));
      expect(held?.required).toHaveLength(1);
      // Every tile within two and part of those three away, no farther.
      expect(answeredBy.mock.calls.length).toBeLessThan(2 + 2 * 48);
      expect(answeredBy.mock.calls.every(([move]) => Math.abs(move.to[0] - SPOT[0]) <= 3)).toBe(true);
    });

    it('is clear, neither held nor skipped, when standing still answers; skipped with why when nothing does', () => {
      const still = applicableBeat(
        firstBeat(),
        tell(),
        aim(() => ({ accepted: true })),
      );
      expect(still).toMatchObject({ held: null, skipped: [], clear: [expect.anything()] });
      const none = applicableBeat(
        firstBeat(),
        tell(),
        aim(() => ({ accepted: false, reason: 'No.' })),
      );
      expect(none).toMatchObject({ held: null, clear: [] });
      expect(none.skipped).toEqual([
        expect.objectContaining({ applicability: { kind: 'not-applicable', reason: NOTHING_ANSWERS } }),
      ]);
      // The skip shows what the aim asks, not the example's prompt, which may name its own way.
      expect(promptOf(none.skipped[0].input)).toBe('Somewhere.');
    });
  });
});

describe('Guided matching', () => {
  /** A beat of three: a toggle made twice around a step, the second toggle after the step. */
  const toggleStepToggle = lobbyTech({
    id: 'toggle-step-toggle',
    sections: [
      {
        ...runAndStep.sections[0],
        example: [
          decision('Turn run on.', beforeOffset(1, runToggle)),
          decision('Step to the other tile.', beforeOffset(1, walkTo(AWAY))),
          decision('Turn run off again.', beforeOffset(1, runToggle)),
        ],
      },
    ],
  });

  it('takes a repeated control as the next occurrence, and says what comes first when out of order', async () => {
    const { host, view } = await guidedOn(toggleStepToggle);
    host.tick();
    host.learner(runToggle);
    // The second toggle belongs after the step.
    host.learner(runToggle);
    expect(view().guided!.hold).toMatchObject({
      wrong: 'First: Step to the other tile.',
      steps: [{ done: true }, { done: false }, { done: false }],
    });
    host.learner(walkTo(AWAY));
    host.learner(runToggle);
    expect(host.clock).toBe('running');
    host.tick();
    expect(host.stagedLog.map(({ input }) => input)).toEqual([runToggle, walkTo(AWAY), runToggle]);
  });

  it('completes a beat that repeats one control', async () => {
    const twice = lobbyTech({
      id: 'twice',
      sections: [
        {
          ...runAndStep.sections[0],
          example: [
            decision('Turn run on.', beforeOffset(1, runToggle)),
            decision('And off again.', beforeOffset(1, runToggle)),
            decision('Step to the other tile.', beforeOffset(1, walkTo(AWAY))),
          ],
        },
      ],
    });
    const { host, view } = await guidedOn(twice);
    host.tick();
    host.learner(runToggle);
    host.learner(runToggle);
    expect(view().guided!.hold).toMatchObject({
      steps: [{ done: true }, { done: true }, { done: false }],
      wrong: null,
    });
    // A third is an unintended repeat: ignored silently.
    host.learner(runToggle);
    expect(host.decisions.at(-1)?.decision).toBe('drop');
    expect(view().guided!.hold!.wrong).toBeNull();
    host.learner(walkTo(AWAY));
    expect(host.clock).toBe('running');
  });

  it('takes a Ctrl-click exactly when the example made one, naming the key otherwise', async () => {
    const ctrlStep = lobbyTech({
      id: 'ctrl-step',
      sections: [
        {
          ...runAndStep.sections[0],
          example: [decision('Step across.', beforeOffset(1, { kind: 'walk', to: AWAY, ctrl: true }))],
        },
      ],
    });
    const { host, view } = await guidedOn(ctrlStep);
    host.tick();
    host.learner(walkTo(AWAY));
    expect(host.decisions.at(-1)?.decision).toBe('drop');
    expect(view().guided!.hold!.wrong).toBe('With Ctrl: the example held Ctrl for this click. Step across.');
    host.learner({ kind: 'walk', to: AWAY, ctrl: true });
    expect(host.decisions.at(-1)?.decision).toBe('accept');
    expect(host.clock).toBe('running');
    host.tick();
    expect(host.stagedLog.map(({ input }) => input)).toEqual([{ kind: 'walk', to: AWAY, ctrl: true }]);
  });

  it('refuses a click whose modifier keys differ from the example, naming the difference', async () => {
    const { host, view } = await guidedOn(waveLane);
    host.tickUntil(() => view().phase === 'holding');
    host.learner({ kind: 'walk', to: [30, 38], ctrl: true });
    expect(host.decisions.at(-1)?.decision).toBe('drop');
    expect(view().guided!.hold!.wrong).toBe(
      'Without Ctrl: the example clicked with no key held. Wave four tiles ahead: run to the first marker.',
    );
    host.learner(walkTo([30, 38]));
    expect(host.decisions.at(-1)?.decision).toBe('accept');
    host.tick();
    expect(host.engine.getState().playerPosition).toEqual([30, 38]);
  });
});

describe('Guided on NPCs the cycle produced', () => {
  const attack = (targetId: string): TakeInput => ({ kind: 'action', action: { type: 'attackTarget', targetId } });

  it("holds for the learner's own cycle's NPCs, and takes a pair of one kind in either order", async () => {
    const { host, view } = await guidedOn(clickMarkers);
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided!.hold).toMatchObject({
      tick: 6,
      steps: [
        { text: 'Click the first marker.', done: false },
        { text: 'Click the second marker.', done: false },
      ],
    });
    // The second first: it becomes the step taken.
    host.learner(attack('marker-6-b'));
    expect(view().guided!.hold).toMatchObject({
      wrong: null,
      steps: [
        { text: 'Click the second marker.', done: true },
        { text: 'Click the first marker.', done: false },
      ],
    });
    // Another cycle's marker is not this beat's.
    host.learner(attack('marker-0-a'));
    expect(view().guided!.hold!.wrong).toBe('Not that target. Click the first marker.');
    host.learner(attack('marker-6-a'));
    expect(view().phase).toBe('live');
    // The next cycle's beat names that cycle's own markers.
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided!.hold).toMatchObject({ tick: 12 });
    host.learner(attack('marker-12-a'));
    expect(view().guided!.hold!.steps[0]).toMatchObject({ text: 'Click the first marker.', done: true });
  });

  describe('a pair of one kind clicked on different beats', () => {
    /** The first marker on offset 1, the second on offset 3: a cast each, as a flare pair needs. */
    const apart = (second: OffsetInput = beforeOffset(3, clickSpawned('marker', 1))) =>
      tech({
        ...clickMarkers,
        id: 'click-markers-apart',
        sections: [
          {
            ...clickMarkers.sections[0],
            example: [
              decision('Click the first marker.', beforeOffset(1, clickSpawned('marker', 0))),
              decision('Click the second marker.', second),
            ],
          },
        ],
      });

    it('takes the later beat’s NPC first, and has the later beat expect the one not yet clicked', async () => {
      const subject = apart();
      const { host, view } = await guidedOn(subject);
      host.tickUntil(() => view().phase === 'holding');
      expect(view().guided!.hold).toMatchObject({ tick: 6, steps: [{ text: 'Click the first marker.', done: false }] });
      host.learner(attack('marker-6-b'));
      expect(host.decisions.at(-1)?.decision).toBe('accept');
      expect(view().phase).toBe('live');
      host.tickUntil(() => view().phase === 'holding');
      expect(view().guided!.hold).toMatchObject({ tick: 8, steps: [{ text: 'Click the first marker.', done: false }] });
      // The one already clicked is not this beat's any more.
      host.learner(attack('marker-6-b'));
      expect(view().guided!.hold!.wrong).toBe('Not that target. Click the first marker.');
      host.learner(attack('marker-6-a'));
      expect(view().phase).toBe('live');
      // The next cycle starts from the example's order again, and the example itself is unchanged.
      host.tickUntil(() => view().phase === 'holding');
      expect(view().guided!.hold).toMatchObject({ tick: 12 });
      host.learner(attack('marker-12-a'));
      host.tickUntil(() => view().phase === 'holding');
      host.learner(attack('marker-12-b'));
      expect(view().phase).toBe('live');
      expect(subject.sections[0].example.map((input) => input.decision)).toEqual([
        'Click the first marker.',
        'Click the second marker.',
      ]);
    });

    it('does not swap a click with another action, or a click on a fixed id', async () => {
      const otherAction = apart(beforeOffset(3, clickSpawned('marker', 1, { type: 'npcInteraction' })));
      const first = await guidedOn(otherAction);
      first.host.tickUntil(() => first.view().phase === 'holding');
      first.host.learner(attack('marker-6-b'));
      expect(first.view().guided!.hold!.wrong).toBe('Not that target. Click the first marker.');

      const fixed = apart(
        beforeOffset(3, { kind: 'action', action: { type: 'attackTarget', targetId: 'marker-6-b' } }),
      );
      const second = await guidedOn(fixed);
      second.host.tickUntil(() => second.view().phase === 'holding');
      second.host.learner(attack('marker-6-b'));
      expect(second.view().guided!.hold!.wrong).toBe('Not that target. Click the first marker.');
    });
  });

  it.each([
    ['already dead', { alive: false, hp: 0 }, 'that marker is already dead'],
    ['not targetable yet', { targetableFromTick: 7 }, 'that marker cannot be clicked yet'],
  ] as const)('declines a hold on an NPC the learner cannot click (%s), and says what is there', async (_name, change, why) => {
    const { host, view } = await guidedOn(clickMarkers);
    // On the first cycle's tell the second marker is there but cannot be clicked; the next cycle's are fine.
    host.sampleNpcs = (tick) =>
      markerNpcs(tick).map((npc) => (npc.id === 'marker-6-b' ? fakeNpc(npc.id, change) : npc));
    host.tickUntil(() => view().note !== null || view().phase === 'holding');
    expect(view()).toMatchObject({
      guided: { state: 'between', hold: null },
      note: {
        kind: 'unguided',
        text: `The example clicks marker 2 of this cycle here, but ${why}, so Guided does not hold it.`,
      },
    });
    expect(host.clock).toBe('running');
    // Nothing is asked on that tell: no hold, and no "now" prompt for a click that cannot be made.
    expect(view()).toMatchObject({ tick: 6, prompt: null });
    // The next cycle's markers can be clicked: it is guided, on its own NPCs in spawn order.
    host.tickUntil(() => view().phase === 'holding');
    expect(view().guided!.hold).toMatchObject({ tick: 12 });
    host.learner(attack('marker-12-a'));
    expect(view().guided!.hold!.steps[0]).toMatchObject({ text: 'Click the first marker.', done: true });
  });

  it('a drill does not prompt for a click on an NPC that cannot be clicked on the tell, as Guided does not', async () => {
    const drilled = open(clickMarkers);
    await drilled.host.settle();
    drilled.session.start();
    drilled.host.sampleNpcs = (tick) =>
      markerNpcs(tick).map((npc) => (npc.id === 'marker-6-b' ? fakeNpc(npc.id, { alive: false, hp: 0 }) : npc));
    drilled.host.tickUntil(() => drilled.view().tick === 6);
    expect(drilled.view().prompt).toBeNull();
    // The next cycle's can: its tell is prompted as usual.
    drilled.host.tickUntil(() => drilled.view().tick === 12);
    expect(drilled.view().prompt).toMatchObject({
      now: true,
      text: 'Click the first marker. Click the second marker.',
    });
  });

  it("does not hold a decision whose NPC the learner's fight did not produce, and says which", async () => {
    /** Markers appear only while the player stands on the spot. */
    const shy = tech({
      ...clickMarkers,
      id: 'shy-markers',
      spawns: {
        marker: {
          name: 'marker',
          spawnedIn: (sample) => {
            const [x, y] = sample.state.playerPosition;
            return x === SPOT[0] && y === SPOT[1] ? markers.spawnedIn(sample) : [];
          },
        },
      },
    });
    const { host, view } = await guidedOn(shy);
    host.learnerScript.set(3, [walkTo(AWAY)]);
    host.tickUntil(() => view().note !== null);
    expect(view()).toMatchObject({
      guided: { state: 'between', hold: null },
      note: {
        kind: 'unguided',
        text: 'The example clicks marker 1 of this cycle here, but your fight has produced 0, so Guided does not hold it.',
      },
    });
    expect(view().phase).not.toBe('error');

    // A section with a name for the learner is called by it.
    const named = tech({ ...shy, id: 'shy-named', sections: [{ ...shy.sections[0], name: 'Loop' }] });
    const again = await guidedOn(named);
    expect(again.view().sectionNames).toEqual({ click: { name: 'Loop', repeats: true } });
    again.host.learnerScript.set(3, [walkTo(AWAY)]);
    again.host.tickUntil(() => again.view().note !== null);
    expect(again.view().note?.text).toBe(
      'The example clicks marker 1 in Loop 1 here, but your fight has produced 0, so Guided does not hold it.',
    );
  });
});
