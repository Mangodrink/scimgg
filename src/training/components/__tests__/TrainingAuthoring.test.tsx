// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOBILE_UI_ATTRIBUTE } from '../../../components/ui/mobileSheet';
import { type AuthoredTake, type AuthoringView, fakeTrainingView, type TrainingSessionView } from '../../sessionView';
import { type AuthoringControls, type TrainingControls, TrainingStrip } from '../TrainingStrip';

// Generic copy only: the framework names no encounter (training/__tests__/dependencies.test.ts).
const SNIPPET = [
  "// The take recorded for some-tech. Mark each decision: decision('prompt', beforeOffset(...)).",
  "// section 'lane'",
  'example: [',
  '  beforeOffset(1, walkTo([3, 8])),',
  '],',
].join('\n');
const GOAL_REASON = 'The attack landed on the first marker.';
const NOTHING = { rejected: [], disagreements: [], firstDifference: null } as const;

const TAKES = {
  usable: {
    ...NOTHING,
    snippet: SNIPPET,
    usable: true,
    goal: { passed: true },
    report: ['Take for some-tech: usable.', 'It passes the goal.', 'Its frames match what was played.'],
  },
  goalFailed: {
    ...NOTHING,
    snippet: SNIPPET,
    usable: false,
    goal: { passed: false, tick: 233, reason: GOAL_REASON },
    firstDifference: { tick: 229, field: 'tile', take: '[3,8]', played: '[3,7]' },
    report: ['Take for some-tech: not usable.', `It fails the goal on tick 233: ${GOAL_REASON}`, 'Frames differ.'],
  },
  rejected: {
    snippet: null,
    usable: false,
    rejected: [
      { tick: 196, type: 'walk', reason: 'made while no cycle was open' },
      { tick: 241, type: 'debugTeleport', reason: "expected one of the player's own actions" },
    ],
    disagreements: [],
    goal: null,
    firstDifference: null,
    report: ['No take for some-tech: 2 recorded input(s) cannot be part of one.', 'Tick 196, walk: made while...'],
  },
  disagreements: {
    ...NOTHING,
    snippet: SNIPPET,
    usable: true,
    goal: { passed: true },
    disagreements: [
      { spanId: 'lane', cycle: 3, onlyFirst: ['beforeOffset(38, walkTo([3, 4]))'], onlyThis: [], reordered: [] },
      { spanId: 'entry', cycle: 2, onlyFirst: [], onlyThis: ['protect(null)'], reordered: [] },
    ],
    report: ['Take for some-tech: usable.', "section 'lane', cycle 3 was played differently from cycle 1."],
  },
  unperformed: {
    ...NOTHING,
    snippet: SNIPPET,
    usable: false,
    goal: null,
    report: ['Take for some-tech: not usable. It could not be performed: the engine refused it.'],
  },
} as const satisfies Record<string, AuthoredTake>;

const LIVE_ACTIONS = {
  start: false,
  restart: true,
  solo: true,
  guided: true,
  watch: true,
  review: true,
  exit: true,
} as const;

function controls(withAuthoring = true) {
  const authoring = { record: vi.fn(), stopRecording: vi.fn(), discardRecording: vi.fn() } satisfies AuthoringControls;
  const c: TrainingControls = {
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
    ...(withAuthoring ? { authoring } : {}),
  };
  return { c, authoring };
}

function view(authoring: AuthoringView | null, overrides: Partial<TrainingSessionView> = {}): TrainingSessionView {
  return fakeTrainingView({ authoring, ...overrides });
}

const done = (take: AuthoredTake | null, inputs = 12) => view({ state: 'done', inputs, take });

function mount(v: TrainingSessionView, withAuthoring = true) {
  const { c, authoring } = controls(withAuthoring);
  const result = render(<TrainingStrip onLessons={vi.fn()} authorTools view={v} controls={c} />);
  return { c, authoring, ...result };
}

const strip = () => screen.getByRole('region', { name: /^Training:/ });
const openRecorder = () => fireEvent.click(screen.getByRole('button', { name: 'Recorder' }));
/** The take panel, once the lazily loaded authoring module has rendered it. */
const panel = () => screen.findByRole('region', { name: 'Recorded take' });

afterEach(() => {
  document.documentElement.removeAttribute(MOBILE_UI_ATTRIBUTE);
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('TrainingStrip authoring (development builds)', () => {
  describe('absent', () => {
    it.each([
      ['the session cannot record', null, true],
      ['the controls cannot record', { state: 'idle', inputs: 0, take: null } as const, false],
      ['neither can', null, false],
    ])('renders nothing of it when %s', async (_, authoring, withAuthoring) => {
      mount(view(authoring), withAuthoring);
      expect(screen.queryByRole('button', { name: 'Recorder' })).toBeNull();
      // Let a lazily loaded section that should not exist have every chance to appear.
      await act(async () => {
        await import('../TrainingAuthoring');
      });
      expect(screen.queryByText('Developer')).toBeNull();
      expect(screen.queryByRole('button', { name: /recording/i })).toBeNull();
      expect(strip().querySelector('.ts-rec, .ts-take')).toBeNull();
      expect(strip()).not.toHaveAttribute('data-authoring');
    });

    it('leaves even a finished take out of the Mobile layout', async () => {
      document.documentElement.setAttribute(MOBILE_UI_ATTRIBUTE, '');
      mount(done(TAKES.usable));
      await act(async () => {
        await import('../TrainingAuthoring');
      });
      expect(strip().querySelector('.ts-rec, .ts-take')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Recorder' })).toBeNull();
      expect(screen.queryByText('Developer')).toBeNull();
    });
  });

  describe('idle', () => {
    it('never offers the recorder on the learner path even when development controls exist', () => {
      const { c } = controls(true);
      render(<TrainingStrip view={view({ state: 'idle', inputs: 0, take: null })} controls={c} onLessons={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Visual aids' }));
      expect(screen.queryByRole('button', { name: 'Recorder' })).toBeNull();
      expect(strip()).not.toHaveTextContent(/record a take|developer/i);
    });
    it('is reached from the explicit Recorder entry, separate from visual aids, and starts a recording', async () => {
      const { authoring } = mount(view({ state: 'idle', inputs: 0, take: null }));
      expect(strip().querySelector('.ts-rec')).toBeNull();
      openRecorder();
      const start = await screen.findByRole('button', { name: 'Start recording' });
      expect(screen.getByRole('dialog', { name: 'Recorder' })).toContainElement(start);
      expect(screen.queryByRole('switch')).toBeNull();
      fireEvent.click(start);
      expect(authoring.record).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog', { name: 'Recorder' })).toBeNull();
    });
  });

  describe('a Tech with several fights', () => {
    const worlds = ['Opens with shadow', 'Opens with fire'] as const;

    it('lets the author choose the fight to record, the first by default, and records that one', async () => {
      const { authoring } = mount(view({ state: 'idle', inputs: 0, take: null, variations: worlds }));
      openRecorder();
      const group = await screen.findByRole('group', { name: 'Fight to record' });
      const choices = within(group).getAllByRole('button');
      expect(choices.map((choice) => [choice.textContent, choice.getAttribute('aria-pressed')])).toEqual([
        ['Opens with shadow', 'true'],
        ['Opens with fire', 'false'],
      ]);
      fireEvent.click(choices[1]);
      expect(within(group).getByRole('button', { name: 'Opens with fire' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Start recording' }));
      expect(authoring.record).toHaveBeenCalledWith(1);
    });

    it('names the fight on the row, and records the same one again', async () => {
      const { authoring, rerender, c } = mount(view({ state: 'idle', inputs: 0, take: null, variations: worlds }));
      openRecorder();
      fireEvent.click(await screen.findByRole('button', { name: 'Opens with fire' }));
      fireEvent.click(screen.getByRole('button', { name: 'Start recording' }));
      rerender(
        <TrainingStrip
          onLessons={vi.fn()}
          authorTools
          view={view({ state: 'recording', inputs: 2, take: null, variations: worlds })}
          controls={c}
        />,
      );
      expect(await screen.findByText('Opens with fire')).toBeInTheDocument();
      rerender(
        <TrainingStrip
          onLessons={vi.fn()}
          authorTools
          view={view({ state: 'done', inputs: 9, take: TAKES.usable, variations: worlds })}
          controls={c}
        />,
      );
      fireEvent.click(within(await panel()).getByRole('button', { name: 'Record again' }));
      expect(authoring.record).toHaveBeenLastCalledWith(1);
    });

    it('offers no choice for a Tech with one fight', async () => {
      const { authoring } = mount(view({ state: 'idle', inputs: 0, take: null, variations: [] }));
      openRecorder();
      const start = await screen.findByRole('button', { name: 'Start recording' });
      expect(screen.queryByRole('group', { name: 'Fight to record' })).toBeNull();
      fireEvent.click(start);
      expect(authoring.record).toHaveBeenCalledWith(0);
    });
  });

  describe('recording', () => {
    const recording = (inputs: number) =>
      view(
        { state: 'recording', inputs, take: null },
        { phase: 'live', actions: LIVE_ACTIONS, prompt: { text: 'Step to the marker.', offset: 4, now: false } },
      );

    it('says so on the strip, counts the inputs, and leaves the drill playable above it', async () => {
      const { rerender, c } = mount(recording(1));
      const row = (await screen.findByText('Recording a take')).closest('.ts-rec') as HTMLElement;
      expect(row).toHaveAttribute('data-state', 'recording');
      expect(row).toHaveTextContent('1 input');
      expect(strip()).toHaveAttribute('data-authoring', 'recording');
      // The drill is the strip's as ever, and the row sits below it.
      expect(strip().querySelector('.ts-line')).toBeNull();
      expect(screen.getByRole('button', { name: 'Restart' })).toBeInTheDocument();
      expect(strip().querySelector('.ts-content')?.lastElementChild).toBe(row);
      expect(screen.queryByRole('region', { name: 'Recorded take' })).toBeNull();
      rerender(<TrainingStrip onLessons={vi.fn()} authorTools view={recording(7)} controls={c} />);
      expect(row).toHaveTextContent('7 inputs');
    });

    it('stops and discards through the session', async () => {
      const { authoring } = mount(recording(3));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
      expect(authoring.stopRecording).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      expect(authoring.discardRecording).toHaveBeenCalledTimes(1);
      openRecorder();
      fireEvent.click(await screen.findByRole('button', { name: 'Stop recording' }));
      expect(authoring.stopRecording).toHaveBeenCalledTimes(2);
      expect(authoring.record).not.toHaveBeenCalled();
    });
  });

  describe('done', () => {
    it('shows the take being checked, then the take, in a panel below the strip', async () => {
      const { rerender, c } = mount(done(null));
      const shown = await panel();
      expect(shown).toHaveAttribute('data-verdict', 'checking');
      expect(shown).toHaveTextContent('Checking the take.');
      expect(shown.querySelector('pre')).toBeNull();
      rerender(<TrainingStrip onLessons={vi.fn()} authorTools view={done(TAKES.usable)} controls={c} />);
      expect(shown).toHaveAttribute('data-verdict', 'usable');
    });

    it('states a usable take plainly, with the snippet, the report and a copy', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      mount(done(TAKES.usable));
      const shown = await panel();
      expect(shown).toHaveAttribute('data-verdict', 'usable');
      expect(shown.querySelector('.ts-take__headline')).toHaveTextContent(/^Usable\. It passes the goal/);
      expect(shown.querySelector('pre')?.textContent).toBe(SNIPPET);
      expect(within(shown).getByText('Its frames match what was played.')).toBeInTheDocument();
      expect(screen.getByText('Take usable')).toBeInTheDocument();

      fireEvent.click(within(shown).getByRole('button', { name: 'Copy' }));
      expect(writeText).toHaveBeenCalledWith(SNIPPET);
      expect(await within(shown).findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    });

    it('selects the snippet when the clipboard cannot be reached', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
        configurable: true,
      });
      mount(done(TAKES.usable));
      const shown = await panel();
      fireEvent.click(within(shown).getByRole('button', { name: 'Copy' }));
      expect(await within(shown).findByText(/the snippet is selected/)).toBeInTheDocument();
      expect(window.getSelection()?.toString()).toBe(SNIPPET);
    });

    it('makes a take that is not usable look it, the reason before the snippet', async () => {
      mount(done(TAKES.goalFailed));
      const shown = await panel();
      expect(shown).toHaveAttribute('data-verdict', 'not-usable');
      const headline = shown.querySelector('.ts-take__headline') as HTMLElement;
      expect(headline).toHaveTextContent(`Not usable. It fails the goal on tick 233: ${GOAL_REASON}`);
      expect(shown).toHaveTextContent('from tick 229, its tile differs');
      expect(within(shown).getByText('[3,8]')).toBeInTheDocument();
      expect(within(shown).getByText('[3,7]')).toBeInTheDocument();
      const code = shown.querySelector('pre') as HTMLElement;
      expect(code).toHaveAttribute('data-usable', 'false');
      expect(within(shown).getByText('Snippet, not ready to paste')).toBeInTheDocument();
      expect(headline.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.getByText('Take not usable')).toBeInTheDocument();
    });

    it('lists rejected inputs and the report when there is no snippet', async () => {
      mount(done(TAKES.rejected, 9));
      const shown = await panel();
      expect(shown).toHaveAttribute('data-verdict', 'no-take');
      expect(shown.querySelector('.ts-take__headline')).toHaveTextContent(
        'No take. 2 recorded inputs cannot be part of a take',
      );
      expect(shown.querySelector('pre')).toBeNull();
      const rows = [...shown.querySelectorAll('.ts-take__reject')];
      expect(rows.map((row) => row.textContent)).toEqual([
        'Tick 196walkmade while no cycle was open',
        "Tick 241debugTeleportexpected one of the player's own actions",
      ]);
      const report = within(shown).getByRole('region', { name: 'Report' });
      expect(report).toHaveTextContent('No take for some-tech');
    });

    it('lists the cycles played differently, by section and cycle', async () => {
      mount(done(TAKES.disagreements, 13));
      const shown = await panel();
      const cycles = within(shown).getByRole('region', { name: 'Cycles played differently' });
      const items = [...cycles.querySelectorAll('.ts-take__cycle')];
      expect(items.map((item) => item.querySelector('.ts-take__cycle-name')?.textContent)).toEqual([
        'Section lane, cycle 3',
        'Entry, cycle 2',
      ]);
      expect(items[0]).toHaveTextContent('Only cycle 1beforeOffset(38, walkTo([3, 4]))Only cycle 3nothing');
      expect(items[1]).toHaveTextContent('Only cycle 1nothingOnly cycle 2protect(null)');
      expect(shown).toHaveAttribute('data-verdict', 'usable');
      expect(shown.querySelector('.ts-take__headline')).toHaveTextContent('later cycles went differently');
    });

    it('shows a cycle that made the same inputs in another order, offset by offset', async () => {
      const [b, a] = ["beforeOffset(1, clickSpawned('marker', 1))", "beforeOffset(1, clickSpawned('marker', 0))"];
      mount(
        done(
          {
            ...TAKES.disagreements,
            disagreements: [
              {
                spanId: 'click',
                cycle: 2,
                onlyFirst: [],
                onlyThis: [],
                reordered: [{ offset: 1, first: [b, a], played: [a, b] }],
              },
            ],
          },
          13,
        ),
      );
      const shown = await panel();
      const item = within(shown)
        .getByRole('region', { name: 'Cycles played differently' })
        .querySelector('.ts-take__cycle');
      expect(item).toHaveTextContent(`Cycle 1, offset 1, in order${b}${a}Cycle 2, offset 1, in order${a}${b}`);
      expect(item).not.toHaveTextContent('Only cycle');
    });

    it('leads with the report when a take is not usable for a reason it alone carries', async () => {
      mount(done(TAKES.unperformed));
      const shown = await panel();
      expect(shown.querySelector('.ts-take__summary')).toHaveTextContent('It could not be performed');
      expect(within(shown).queryByRole('region', { name: 'Report' })).toBeNull();
    });

    it('records again, discards, and hides the panel from the row', async () => {
      const { authoring } = mount(done(TAKES.usable));
      const shown = await panel();
      fireEvent.click(within(shown).getByRole('button', { name: 'Record again' }));
      expect(authoring.record).toHaveBeenCalledTimes(1);
      fireEvent.click(within(shown).getByRole('button', { name: 'Discard' }));
      expect(authoring.discardRecording).toHaveBeenCalledTimes(1);

      const row = strip().querySelector('.ts-rec') as HTMLElement;
      fireEvent.click(within(row).getByRole('button', { name: 'Hide take' }));
      expect(screen.queryByRole('region', { name: 'Recorded take' })).toBeNull();
      fireEvent.click(within(row).getByRole('button', { name: 'Show take' }));
      expect(await panel()).toBeInTheDocument();
    });

    it('keeps the recorded take under the recording controls and returns to it after closing Recorder', async () => {
      mount(done(TAKES.usable));
      const shown = await panel();
      const row = strip().querySelector('.ts-rec') as HTMLElement;
      expect(shown.parentElement).toBe(strip().querySelector('.ts-content'));
      expect(row.nextElementSibling).toBe(shown);
      openRecorder();
      expect(screen.queryByRole('region', { name: 'Recorded take' })).toBeNull();
      expect(await screen.findByRole('button', { name: 'Record again' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Recorder' }));
      expect(await panel()).toBeInTheDocument();
    });
  });
});
