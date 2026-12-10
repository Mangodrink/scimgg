// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';
import { MOBILE_UI_ATTRIBUTE } from '../../../components/ui/mobileSheet';
import {
  type BeatView,
  type CycleView,
  fakeTrainingView,
  type RecentResult,
  type ResultReceipt,
  type TrainingSessionView,
} from '../../sessionView';

import { type TrainingControls, TrainingStrip } from '../TrainingStrip';

// Generic copy only: the framework names no encounter (training/__tests__/dependencies.test.ts).
const BEATS: readonly BeatView[] = [
  { offset: 1, prompt: 'First beat: step to the marker.' },
  { offset: 14, prompt: 'Second beat: step again.' },
];
const REASON = 'The attack landed without the right protection, 3 ticks after its tell.';
const LIVE_ACTIONS = {
  start: false,
  restart: true,
  solo: true,
  guided: true,
  watch: true,
  review: true,
  exit: true,
} as const;
const WATCH_ACTIONS = { ...LIVE_ACTIONS, restart: false } as const;

/** Every control but `authoring`, which only development builds' sessions offer. */
type MockControls = { [K in Exclude<keyof TrainingControls, 'authoring'>]: Mock<TrainingControls[K]> };

function controls(): MockControls {
  return {
    start: vi.fn(),
    startDrill: vi.fn(),
    startGuided: vi.fn(),
    canReview: vi.fn(),
    restart: vi.fn(),
    solo: vi.fn(),
    guided: vi.fn(),
    watch: vi.fn(),
    review: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    step: vi.fn(),
    seek: vi.fn(),
    replay: vi.fn(),
    setHelp: vi.fn(),
    exit: vi.fn(),
  };
}

function rhythm(number: number, offset: number, decided = false): CycleView {
  return { sectionId: 'lane', number, offset, length: 40, beats: BEATS, repeating: true, decided };
}

function window1(offset: number): CycleView {
  return { sectionId: 'switch', number: 1, offset, length: 7, beats: [BEATS[0]], repeating: false, decided: false };
}

/** `+` a pass, `-` a miss; `p` and `m` the same played with the ghost. */
function marks(pattern: string): RecentResult[] {
  return [...pattern].map((mark, index) =>
    mark === 'p' || mark === 'm'
      ? { id: index + 1, passed: mark === 'p', assisted: true as const }
      : { id: index + 1, passed: mark === '+' },
  );
}

const HOLD = {
  sectionId: 'switch',
  cycle: 1,
  offset: 1,
  tick: 405,
  prompt: BEATS[0].prompt,
  steps: [{ text: BEATS[0].prompt, done: false }],
  wrong: null,
} as const;
const WRONG = 'Not that prayer. First beat: step to the marker.';
const OUT_OF_STEP = 'The fight aimed at your tile, so the example plays a different fight.';
const ADVICE = 'Keep attacking the boss between steps.';
const GHOST_ON = {
  rhythmBar: true,
  markedTiles: true,
  ghost: true,
  pointer: false,
  stepMarkers: true,
  drillStepMarkers: false,
} as const;

function guided(overrides: Partial<TrainingSessionView>): TrainingSessionView {
  return fakeTrainingView({
    mode: 'guided',
    phase: 'live',
    actions: LIVE_ACTIONS,
    guided: { state: 'between', hold: null },
    ...overrides,
  });
}

function mount(view: TrainingSessionView) {
  const c = controls();
  const onLessons = vi.fn();
  const result = render(<TrainingStrip onLessons={onLessons} view={view} controls={c} />);
  return { c, onLessons, ...result };
}

const strip = () => screen.getByRole('region', { name: /^Training:/ });

afterEach(() => {
  document.documentElement.removeAttribute(MOBILE_UI_ATTRIBUTE);
});

/** Every state the strip has, for the rules that hold in all of them. */
const ALL_STATES: Record<string, TrainingSessionView> = {
  preparing: fakeTrainingView({ phase: 'preparing' }),
  ready: fakeTrainingView(),
  waiting: fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, waitingFor: 'the tell' }),
  tell: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: window1(0),
    prompt: { text: BEATS[0].prompt, offset: 1, now: true },
  }),
  verdictPass: fakeTrainingView({
    phase: 'verdict',
    actions: LIVE_ACTIONS,
    lastVerdict: { passed: true, tick: 412, sectionId: null, cycle: null, evidence: null, reason: null },
    stats: { unit: 'attempt', attempts: 15, cleanPasses: 12 },
    recent: marks('+-+++-++++'),
  }),
  cycleMiss: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(5, 30, true),
    tick: 388,
    slip: { tick: 388, sectionId: 'lane', cycle: 5, name: 'hit', reason: REASON },
    lastVerdict: { passed: false, tick: 388, sectionId: 'lane', cycle: 5, evidence: 'hit', reason: REASON },
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    recent: marks('+-++++-++-'),
  }),
  entryLost: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    entry: 'lost',
    waitingFor: 'the lead wave',
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
  }),
  watching: fakeTrainingView({
    mode: 'watch',
    phase: 'watching',
    actions: WATCH_ACTIONS,
    cycle: rhythm(1, 13),
    prompt: { text: BEATS[1].prompt, offset: 14, now: true },
    transport: { position: 40, captured: 41, length: 238, playing: true, ended: false },
  }),
  review: fakeTrainingView({
    mode: 'review',
    phase: 'reviewing',
    actions: WATCH_ACTIONS,
    review: { tick: 412, sectionId: 'switch', cycle: 1, evidence: 'hit', reason: REASON },
    transport: { position: 5, captured: 9, length: 9, playing: false, ended: false },
  }),
  error: fakeTrainingView({
    phase: 'error',
    actions: { start: false, restart: true, solo: true, guided: true, watch: false, review: false, exit: true },
    error: {
      message: 'This lesson could not be set up, so nothing was counted.',
      detail: 'tick 18: seek stopped on 17',
    },
  }),
  guidedHolding: guided({
    phase: 'holding',
    cycle: window1(0),
    guided: { state: 'holding', hold: HOLD },
  }),
  guidedWrong: guided({
    phase: 'holding',
    cycle: window1(0),
    guided: { state: 'holding', hold: { ...HOLD, wrong: WRONG } },
  }),
  guidedSteps: guided({
    phase: 'holding',
    cycle: rhythm(2, 13),
    guided: {
      state: 'holding',
      hold: {
        ...HOLD,
        prompt: 'Switch prayer. Step to the marker.',
        steps: [
          { text: 'Switch prayer.', done: true },
          { text: 'Step to the marker.', done: false },
        ],
      },
    },
  }),
  guidedMiss: guided({
    cycle: rhythm(3, 31),
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    note: { kind: 'miss', text: 'You were still on the first marker when the wave set off.' },
  }),
  guidedReminder: guided({
    cycle: rhythm(3, 19),
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    note: { kind: 'reminder', text: ADVICE },
  }),
  drillReminder: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(4, 19),
    stats: { unit: 'cycle', attempts: 24, cleanPasses: 17 },
    note: { kind: 'reminder', text: ADVICE },
  }),
  guidedDone: guided({ guided: { state: 'done', hold: null, playedThrough: true } }),
  guidedSkipped: guided({
    tick: 407,
    guided: {
      state: 'between',
      hold: null,
      skipped: {
        tick: 405,
        prompt: BEATS[0].prompt,
        kind: 'satisfied',
        reason: 'Protect from Missiles is already on.',
      },
    },
  }),
  assisted: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(6, 9),
    stats: { unit: 'cycle', attempts: 23, cleanPasses: 17 },
    recent: marks('++-++++pmp'),
    help: GHOST_ON,
    assisted: true,
  }),
  outOfStep: fakeTrainingView({
    phase: 'live',
    actions: LIVE_ACTIONS,
    cycle: rhythm(6, 22),
    help: GHOST_ON,
    assisted: true,
    outOfSync: { reason: OUT_OF_STEP },
  }),
};

describe('Practice console', () => {
  it('draws the rhythm bar with its beats and tints a decided cycle with its verdict', () => {
    mount(ALL_STATES.cycleMiss);
    expect(screen.queryByText('Cycle 5')).toBeNull();
    expect(screen.queryByText(REASON)).toBeNull();
    const bar = strip().querySelector('.ts-bar') as HTMLElement;
    expect(bar).toHaveAttribute('data-repeating', 'true');
    expect(bar).toHaveAttribute('data-verdict', 'miss');
    expect(bar.querySelectorAll('.ts-bar__cell')).toHaveLength(40);
    expect(bar.querySelectorAll('.ts-bar__cell[data-beat]')).toHaveLength(2);
    expect(bar.querySelectorAll('.ts-bar__cell[data-state="past"]')).toHaveLength(30);
  });

  it('glides the playhead toward the next tick from the published offset, and re-arms per snapshot', () => {
    const { rerender } = mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 10) }));
    const head = strip().querySelector('.ts-bar__head') as HTMLElement;
    expect(head.style.transform).toBe('translateX(27.500000000000004%)');
    expect(head.style.transition).toContain('600ms');
    rerender(
      <TrainingStrip
        onLessons={vi.fn()}
        view={fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 11) })}
        controls={controls()}
      />,
    );
    expect(head.style.transform).toBe('translateX(30%)');
  });

  // Training motion always animates: the bar is the lesson's timing, as the pointer and step arrow are.
  it('glides the same when the system asks for reduced motion', () => {
    const matchMedia = vi.fn((query: string) => ({ matches: query.includes('prefers-reduced-motion') }));
    vi.stubGlobal('matchMedia', matchMedia);
    try {
      mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 10) }));
      const head = strip().querySelector('.ts-bar__head') as HTMLElement;
      const fill = strip().querySelector('.ts-bar__fill') as HTMLElement;
      expect(head.style.transform).toBe('translateX(27.500000000000004%)');
      expect(head.style.transition).toContain('600ms');
      expect(fill.style.transition).toContain('600ms');
      expect(matchMedia.mock.calls.filter(([query]) => query.includes('reduced-motion'))).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('holds the playhead still when the clock is not running', () => {
    mount(
      fakeTrainingView({
        mode: 'watch',
        phase: 'paused',
        actions: WATCH_ACTIONS,
        cycle: rhythm(1, 10),
        transport: { position: 10, captured: 11, length: 80, playing: false, ended: false },
      }),
    );
    const head = strip().querySelector('.ts-bar__head') as HTMLElement;
    expect(head.style.transform).toBe('translateX(25%)');
    expect(head.style.transition).toBe('none');
  });

  it('scrubs to the frame under the pointer, within the captured frames', () => {
    const { c } = mount(ALL_STATES.watching);
    const slider = screen.getByRole('slider', { name: 'Playback position' });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      width: 238,
      top: 0,
      right: 338,
      bottom: 28,
      height: 28,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(slider, { button: 0, clientX: 110, pointerId: 1 });
    // Past the captured frames: clamped to the newest one.
    fireEvent.pointerDown(slider, { button: 0, clientX: 300, pointerId: 1 });
    expect(c.seek.mock.calls).toEqual([[10], [40]]);
  });

  it('lists every help toggle with its state and changes only the one pressed', () => {
    const { c } = mount(
      fakeTrainingView({
        phase: 'live',
        actions: LIVE_ACTIONS,
        help: {
          rhythmBar: true,
          markedTiles: false,
          ghost: false,
          pointer: false,
          stepMarkers: true,
          drillStepMarkers: false,
        },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
    const panel = screen.getByRole('dialog', { name: 'Visual aids' });
    const rhythm = within(panel).getByRole('switch', { name: 'Rhythm bar' });
    const tiles = within(panel).getByRole('switch', { name: 'Marked tiles' });
    expect(rhythm).toHaveAttribute('aria-checked', 'true');
    expect(tiles).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(tiles);
    expect(c.setHelp).toHaveBeenCalledWith('markedTiles', true);
    expect(c.setHelp).toHaveBeenCalledTimes(1);
  });

  it('keeps lesson navigation and exit available while choosing visual aids', () => {
    const { c, onLessons } = mount(ALL_STATES.cycleMiss);
    fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
    const panel = screen.getByRole('dialog', { name: 'Visual aids' });
    expect(panel).not.toHaveTextContent(/record a take|cycles judged|your record/i);
    fireEvent.click(screen.getByRole('button', { name: 'Lessons' }));
    expect(onLessons).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Exit training' }));
    expect(c.exit).toHaveBeenCalledTimes(1);
  });

  describe('error', () => {
    it('says what went wrong in plain words, retries, and keeps the detail behind a disclosure', () => {
      const { c } = mount(ALL_STATES.error);
      expect(screen.getByText('This lesson could not be set up, so nothing was counted.')).toBeInTheDocument();
      expect(screen.queryByText('tick 18: seek stopped on 17')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Details' }));
      expect(screen.getByText('tick 18: seek stopped on 17')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(c.restart).toHaveBeenCalledTimes(1);
    });
  });

  describe('the ghost and the assisted drill', () => {
    it('says quietly that an assisted drill is not counted', () => {
      mount(ALL_STATES.assisted);
      expect(screen.getByText('Ghost on · not counted')).toBeInTheDocument();
    });

    it('still says so once the ghost is off for the rest of an assisted unit', () => {
      mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, assisted: true }));
      expect(screen.getByText('Assisted · not counted')).toBeInTheDocument();
    });

    it('tells the learner before they start', () => {
      mount(fakeTrainingView({ help: GHOST_ON, assisted: true }));
      expect(screen.getByText('Ghost on · not counted')).toBeInTheDocument();
    });

    it('explains the recording consequence beside the drill aids before they are changed', () => {
      mount(ALL_STATES.assisted);
      fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
      expect(screen.getByRole('dialog')).toHaveTextContent("With step markers or the ghost on, a Drill isn't counted.");
    });

    it('shows nothing assisted in a recorded drill or outside Drill', () => {
      const { unmount } = mount(ALL_STATES.cycleMiss);
      expect(screen.queryByText(/not counted/)).toBeNull();
      unmount();
      // Guided is never recorded, so it carries no tag of its own.
      mount(guided({ help: GHOST_ON, assisted: true }));
      expect(screen.queryByText(/not counted/)).toBeNull();
    });
  });

  describe('help toggles', () => {
    it('offers only the four drill aids, and sets each one alone', () => {
      const { c } = mount(ALL_STATES.assisted);
      fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
      const panel = screen.getByRole('dialog', { name: 'Visual aids' });
      const switches = within(panel).getAllByRole('switch');
      expect(switches.map((toggle) => toggle.getAttribute('aria-label'))).toEqual([
        'Rhythm bar',
        'Marked tiles',
        'Step markers',
        'Example ghost',
      ]);
      expect(switches.map((toggle) => toggle.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false', 'true']);
      fireEvent.click(within(panel).getByRole('switch', { name: 'Example ghost' }));
      // In a drill the step markers are the drill's own choice, stored apart.
      fireEvent.click(within(panel).getByRole('switch', { name: 'Step markers' }));
      expect(c.setHelp.mock.calls).toEqual([
        ['ghost', false],
        ['drillStepMarkers', true],
      ]);
    });

    it('sets the shown step markers outside a drill', () => {
      const { c } = mount({ ...ALL_STATES.assisted, mode: 'watch' });
      fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
      const panel = screen.getByRole('dialog', { name: 'Visual aids' });
      const markers = within(panel).getByRole('switch', { name: 'Step markers' });
      expect(within(panel).queryByRole('switch', { name: 'Example ghost' })).toBeNull();
      expect(within(panel).getByRole('switch', { name: 'Mouse pointer' })).toBeVisible();
      expect(markers.getAttribute('aria-checked')).toBe('true');
      fireEvent.click(markers);
      expect(c.setHelp.mock.calls).toEqual([['stepMarkers', false]]);
    });
  });

  describe('tick length', () => {
    it('glides the playhead over the published tick length', () => {
      mount(fakeTrainingView({ phase: 'live', actions: LIVE_ACTIONS, cycle: rhythm(2, 10), tickMs: 300 }));
      expect((strip().querySelector('.ts-bar__head') as HTMLElement).style.transition).toContain('300ms');
    });
  });

  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const miss: ResultReceipt = {
    techId: 'example',
    id: 1,
    unit: 1,
    mode: 'solo',
    outcome: 'miss',
    sectionId: null,
    cycle: null,
    tick: 7,
    assisted: false,
    evidence: 'attack',
    reason: REASON,
    slips: [],
    reports: [],
    ending: null,
  };
  it.each(
    Object.keys(ALL_STATES),
  )('%s shows the same choices, lesson navigation and exit without imposing a target', (state) => {
    mount(ALL_STATES[state]);
    for (const name of ['Lessons', 'Exit training', 'Watch', 'Guided', 'Drill'])
      expect(screen.getByRole('button', { name })).toBeVisible();
    expect(strip().querySelector('meter,progress')).toBeNull();
    expect(strip()).not.toHaveTextContent(/mastery|streak/i);
  });
  it('starts a chosen mode without a second confirmation', () => {
    const { c } = mount(ALL_STATES.ready);
    expect(strip().querySelector('[aria-pressed=true]')).toBeNull();
    click('Guided');
    expect(c.startGuided).toHaveBeenCalledOnce();
    click('Drill');
    expect(c.startDrill).toHaveBeenCalledOnce();
    click('Watch');
    expect(c.watch).toHaveBeenCalledOnce();
  });
  it('a finished demonstration still identifies Watch, and can replay or switch', () => {
    const watch = ALL_STATES.watching;
    const { c } = mount({ ...watch, transport: { ...watch.transport!, ended: true, playing: false } });
    expect(strip()).toHaveTextContent('Example finished');
    expect(screen.getByRole('button', { name: 'Watch' })).toHaveAttribute('aria-pressed', 'true');
    expect(strip()).toHaveTextContent('Play with pauses at each decision.');
    click('Start Guided');
    expect(c.startGuided).toHaveBeenCalledOnce();
    click('Watch again');
    expect(c.play).toHaveBeenCalledOnce();
    expect(c.start).not.toHaveBeenCalled();
  });
  it('does not start another attempt after Review until Drill is explicitly chosen', () => {
    const v = ALL_STATES.review;
    const { c } = mount({ ...v, transport: { ...v.transport!, ended: true } });
    expect(c.startDrill).not.toHaveBeenCalled();
    click('Back to Drill');
    expect(c.startDrill).toHaveBeenCalledOnce();
  });
  it('plays, steps, and pauses only through transport', () => {
    const { c } = mount(ALL_STATES.watching);
    click('Back one tick');
    click('Forward one tick');
    click('Pause');
    expect(c.step.mock.calls).toEqual([[-1], [1]]);
    expect(c.pause).toHaveBeenCalledOnce();
  });
  it.each([
    'waiting',
    'tell',
    'cycleMiss',
    'entryLost',
    'verdictPass',
    'watching',
  ] as const)('never asks a player to read tick or slip text while playing: %s', (state) => {
    const v = ALL_STATES[state];
    mount(v);
    for (const line of [v.prompt?.text, v.slip?.reason, v.waitingFor])
      if (line) expect(strip()).not.toHaveTextContent(line);
  });
  it.each([false, true])('keeps a held instruction, steps and refusals readable (Mobile: %s)', (mobile) => {
    if (mobile) document.documentElement.setAttribute(MOBILE_UI_ATTRIBUTE, '');
    const { c, rerender } = mount(ALL_STATES.guidedWrong);
    expect(screen.getByText('Paused')).toBeVisible();
    expect(strip()).toHaveTextContent(HOLD.prompt);
    expect(strip()).toHaveTextContent(WRONG);
    rerender(<TrainingStrip onLessons={vi.fn()} view={ALL_STATES.guidedSteps} controls={c} />);
    expect(strip().querySelector('[data-state=done]')).toHaveTextContent('Switch prayer.');
    expect(strip().querySelector('[data-state=next]')).toHaveTextContent('Step to the marker.');
    expect(c.start).not.toHaveBeenCalled();
  });
  it.each([
    'guidedReminder',
    'drillReminder',
  ] as const)('says a reminder as advice in the line between decisions, never as a miss: %s', (state) => {
    mount(ALL_STATES[state]);
    const line = screen.getByText(ADVICE);
    expect(line.closest('[data-outcome="miss"]')).toBeNull();
    expect(strip()).not.toHaveTextContent(/missed/i);
  });
  it('says a miss in Guided aside and keeps the switch on Guided', () => {
    mount(ALL_STATES.guidedMiss);
    expect(strip()).toHaveTextContent(ALL_STATES.guidedMiss.note!.text);
    expect(screen.getByRole('button', { name: 'Guided' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('keeps a note off a hold, which says its own instruction', () => {
    mount({ ...ALL_STATES.guidedHolding, note: { kind: 'reminder', text: ADVICE } });
    expect(strip()).toHaveTextContent(HOLD.prompt);
    expect(strip()).not.toHaveTextContent(ADVICE);
  });
  it('explains a skipped decision between holds, not on the visual settings page', () => {
    const v = ALL_STATES.guidedSkipped;
    mount(v);
    expect(strip()).toHaveTextContent(`Already done. ${v.guided!.skipped!.reason}`);
    click('Visual aids');
    expect(strip()).not.toHaveTextContent(v.guided!.skipped!.reason);
  });
  it('allows Drill once Guided finishes without ever counting Guided', () => {
    const { c } = mount(ALL_STATES.guidedDone);
    expect(strip()).toHaveTextContent('Step markers in Visual aids');
    click('Start Drill');
    expect(c.startDrill).toHaveBeenCalledOnce();
    expect(strip()).not.toHaveTextContent('clean');
  });
  it('only shows the out-of-step explanation in controls', () => {
    mount(ALL_STATES.outOfStep);
    expect(strip()).not.toHaveTextContent(OUT_OF_STEP);
    click('Visual aids');
    expect(strip()).toHaveTextContent(OUT_OF_STEP);
  });
  it('keeps gameplay presses from dismissing options; Escape still closes', () => {
    mount(ALL_STATES.tell);
    click('Visual aids');
    fireEvent.pointerDown(document.body, { button: 2 });
    fireEvent.pointerDown(document.body, { button: 0 });
    expect(screen.getByRole('dialog')).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  function run(receipts: readonly ResultReceipt[], extras: Partial<TrainingSessionView> = {}) {
    return fakeTrainingView({
      phase: 'live',
      actions: LIVE_ACTIONS,
      receipts,
      reviewableReceipt: receipts.at(-1)?.id ?? null,
      ...extras,
    });
  }
  it('reviews the displayed miss, never a different slip or an old receipt after re-arm', () => {
    const missed = {
      sectionId: 'loop',
      cycle: 2,
      tick: 8,
      name: 'hit',
      reason: REASON,
      tip: 'Four tiles away: click toward it.',
    };
    const review = { ...missed, evidence: missed.name };
    const { c, rerender } = mount(run([], { missed, review }));
    expect(strip()).toHaveTextContent(`Missed. ${REASON}`);
    click('Review miss');
    expect(c.review.mock.calls).toEqual([[]]);
    rerender(
      <TrainingStrip onLessons={vi.fn()} controls={c} view={run([], { missed: { ...missed, tick: 12 }, review })} />,
    );
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    rerender(
      <TrainingStrip onLessons={vi.fn()} controls={c} view={run([miss], { phase: 'verdict', missed, review })} />,
    );
    expect(strip()).toHaveTextContent('Repeats soon, or restart now.');
    expect(strip()).toHaveTextContent(missed.tip);
    c.canReview.mockReturnValue(true);
    click('Review miss');
    expect(c.review).toHaveBeenLastCalledWith(miss.id);
    rerender(
      <TrainingStrip
        onLessons={vi.fn()}
        controls={c}
        view={run([], { missed: { ...missed, reason: 'Too far from the marker.', tip: null } })}
      />,
    );
    expect(strip()).toHaveTextContent('Too far from the marker.');
    expect(strip()).not.toHaveTextContent(missed.tip);
    rerender(<TrainingStrip onLessons={vi.fn()} controls={c} view={run([miss])} />);
    expect(strip()).not.toHaveTextContent(REASON);
    expect(strip()).not.toHaveTextContent(missed.tip);
  });
  it('only offers Play again when the ending rests, and starts the next attempt on request', () => {
    const { c } = mount(run([], { phase: 'verdict', ending: 'The fight is over.', awaitsRestart: true }));
    expect(strip()).not.toHaveTextContent('Repeats soon');
    click('Play again');
    expect(c.restart).toHaveBeenCalledTimes(1);
  });
  it('also offers Play again under a resting Guided ending without asking for a change of mode', () => {
    const { c } = mount(
      run([], {
        mode: 'guided',
        phase: 'live',
        guided: { state: 'done', hold: null, playedThrough: true },
        ending: 'The fight is over.',
        cycle: rhythm(1, 3),
        awaitsRestart: true,
      }),
    );
    expect(strip()).toHaveTextContent('The fight is over.');
    expect(strip().querySelector('.ts-bar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start Drill' })).toBeNull();
    click('Play again');
    expect(c.restart).toHaveBeenCalledOnce();
  });
  it('keeps each tip with its own cause in Results, without repeating the deciding slip', () => {
    const slip = {
      sectionId: 'loop',
      cycle: 1,
      tick: 6,
      name: 'wave',
      reason: 'A shadow wave hit you.',
      tip: 'Four tiles away: click toward it.',
    };
    const second = {
      ...slip,
      name: 'fireball',
      reason: 'A Shadow Crash fireball landed on you.',
      tip: 'Step one tile to the side of the line of fireballs.',
    };
    mount(run([{ ...miss, reason: slip.reason, tip: slip.tip, slips: [slip, second] }]));
    click(/Results, miss/);
    expect(screen.getByText(slip.reason).nextElementSibling).toHaveTextContent(slip.tip);
    click('Details');
    expect(screen.getAllByText(slip.tip)).toHaveLength(1);
    expect(screen.getByText(second.reason).nextElementSibling).toHaveTextContent(second.tip);
  });
  it('keeps the instruction above the tip only on the Guided hold that supplies it', () => {
    const v = ALL_STATES.guidedWrong;
    const tip = 'Four tiles away: click toward it.';
    const { c, rerender } = mount({ ...v, guided: { ...v.guided!, hold: { ...v.guided!.hold!, tip } } });
    expect(screen.getByText(tip)).toBeVisible();
    rerender(<TrainingStrip onLessons={vi.fn()} controls={c} view={v} />);
    expect(screen.queryByText(tip)).toBeNull();
  });
  it('starts a separate lesson in Watch only on its named button', () => {
    const watch = vi.fn();
    const v = run([miss]);
    const offersFor = vi.fn(() => [{ techId: 'one', title: 'Dodge the fireballs', checks: ['hit'] }]);
    render(
      <TrainingStrip onLessons={vi.fn()} controls={controls()} view={v} offersFor={offersFor} onWatchLesson={watch} />,
    );
    click(/Results, miss/);
    expect(offersFor).toHaveBeenCalledWith(miss);
    expect(watch).not.toHaveBeenCalled();
    click('Watch: Dodge the fireballs');
    expect(watch.mock.calls).toEqual([['one']]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('keeps the selected receipt and scroll through re-arm, replacement and eviction, then navigates only on demand', () => {
    const first = run([miss]);
    const { c, rerender } = mount(first);
    click(/Results, miss/);
    const reader = screen.getByRole('dialog');
    const box = reader.querySelector('.ts-reader')!;
    box.scrollTop = 16;
    fireEvent.pointerDown(document.body, { button: 2 });
    const second = { ...miss, id: 2, unit: 2, reason: 'Other miss.' };
    rerender(<TrainingStrip onLessons={vi.fn()} view={run([second])} controls={c} />);
    expect(reader).toHaveTextContent(REASON);
    expect(reader).not.toHaveTextContent('Other miss.');
    expect(box.scrollTop).toBe(16);
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    click('Latest');
    expect(screen.getByRole('dialog')).toHaveTextContent('Other miss.');
    c.canReview.mockReturnValue(true);
    click('Review miss');
    expect(c.review).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('Earlier walks settled units; a stale replay is never silently played', () => {
    const second = { ...miss, id: 2, unit: 2, reason: 'later' };
    const { c } = mount(run([miss, second]));
    click(/Results, miss/);
    click('Earlier');
    expect(screen.getByRole('dialog')).toHaveTextContent('Attempt 1');
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
    click('Latest');
    c.canReview.mockReturnValue(false);
    click('Review miss');
    expect(c.review).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeVisible();
  });
  it('lists reminders under their own heading after the misses, with their count, and a clean one stays clean', () => {
    const report = (cycle: number, hazardCount: number, reminderCount: number) => ({
      sectionId: 'loop',
      cycle,
      passed: hazardCount === 0,
      complete: true,
      hazards: [{ name: 'shadow wave hit', count: hazardCount, reasons: hazardCount === 0 ? [] : [REASON] }],
      missed: [],
      reminders: [{ kind: 'hazard' as const, name: 'stopped attacking', advice: ADVICE, count: reminderCount }],
      ended: null,
      measures: [],
    });
    mount(run([{ ...miss, reports: [report(1, 1, 1), report(2, 0, 1)] }]));
    click(/Results, miss/);
    const reader = screen.getByRole('dialog');
    const heading = within(reader).getByRole('heading', { name: 'Reminders' });
    expect(within(reader).getByTestId('training-reminder')).toHaveTextContent(`${ADVICE} ×2`);
    // After every miss of the receipt.
    const slips = within(reader).getAllByText('Shadow wave hit');
    expect(slips.at(-1)!.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.closest('[data-outcome]')).toBeNull();

    // A clean attempt whose only shortfall was a reminder is clean, with the reminder said apart.
    const clean = {
      ...miss,
      id: 2,
      outcome: 'clean' as const,
      evidence: null,
      reason: null,
      reports: [report(1, 0, 3)],
    };
    cleanup();
    mount(run([clean], { reviewableReceipt: null }));
    click(/Results, clean/);
    const page = screen.getByRole('dialog');
    expect(within(page).getByText('Clean')).toHaveAttribute('data-outcome', 'clean');
    expect(within(page).getByTestId('training-reminder')).toHaveTextContent(`${ADVICE} ×3`);
    expect(screen.queryByRole('button', { name: 'Review miss' })).toBeNull();
  });
  it('retains an unread phase ending through a later judgment, and never calls it a pass', () => {
    const end = { ...miss, id: 2, unit: null, outcome: null, evidence: null, reason: null, ending: 'The fight ended.' };
    const { c, rerender } = mount(run([end]));
    rerender(<TrainingStrip onLessons={vi.fn()} view={run([{ ...miss, id: 3 }])} controls={c} />);
    click('Phase ended, open results');
    expect(screen.getByRole('dialog')).toHaveTextContent(end.ending);
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/Clean|Miss/);
    click('Close results');
    expect(screen.queryByRole('button', { name: /Phase ended/ })).toBeNull();
  });
});
