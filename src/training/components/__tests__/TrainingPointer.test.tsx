// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tooltipCardScale } from '../../../components/Tooltip/tooltipTypes';
import { PrayerType } from '../../../types/simulation';
import type { PointerCue, PointerPanel, PointerTarget } from '../../pointer';
import type { ExampleTrack } from '../../track';
import { travelTicks } from '../pointerModel';
import { TrainingPointer } from '../TrainingPointer';

const CUES: readonly PointerCue[] = [
  {
    tick: 4,
    tellTick: 3,
    input: { kind: 'walk', to: [1, 1] },
    target: { kind: 'tile', tile: [1, 1] },
    prompt: 'Step to the marker.',
  },
  {
    tick: 8,
    tellTick: 7,
    input: { kind: 'walk', to: [9, 9] },
    target: { kind: 'tile', tile: [9, 9] },
    prompt: null,
  },
];

function track(overrides: Partial<ExampleTrack> = {}): ExampleTrack {
  return {
    attempt: 1,
    frames: [],
    cues: CUES,
    alignment: { learnerTick: 0, exampleTick: 0, sectionId: null, cycle: null },
    leadTicks: 2,
    comparable: true,
    reason: null,
    ghost: false,
    pointer: true,
    ...overrides,
  };
}

/** Tile [1, 1] at (200, 150); [9, 9] cannot be placed. */
const resolve = vi.fn((target: PointerTarget) =>
  target.kind === 'tile' && target.tile[0] === 1 ? { x: 200, y: 150 } : null,
);

// The pointer samples on its own animation frame: queue the callbacks and run them by hand.
let frames: FrameRequestCallback[] = [];
function flushFrames(count = 1) {
  for (let index = 0; index < count; index++) {
    const pending = frames;
    frames = [];
    act(() => {
      for (const callback of pending) callback(performance.now());
    });
  }
}

beforeEach(() => {
  frames = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
});

afterEach(() => {
  vi.restoreAllMocks();
  resolve.mockClear();
});

// The pointer draws in client space, portaled to the body.
const card = () => document.body.querySelector('.training-pointer__card');

function mount(getTrack: () => ExampleTrack | null, tick: { now: number | null }) {
  const result = render(<TrainingPointer getTrack={getTrack} getDisplayedTick={() => tick.now} resolve={resolve} />);
  const pointer = () => document.body.querySelector('.training-pointer') as HTMLElement;
  return { ...result, pointer };
}

describe('TrainingPointer', () => {
  it('draws nothing while the track is null', () => {
    const { pointer } = mount(() => null, { now: 3.5 });
    flushFrames(3);
    expect(pointer()).toHaveAttribute('data-placement', 'hidden');
    expect(card()).toBeNull();
    expect(resolve).not.toHaveBeenCalled();
  });

  it('draws nothing while its toggle is off', () => {
    const { pointer } = mount(() => track({ pointer: false }), { now: 3.5 });
    flushFrames(3);
    expect(pointer()).toHaveAttribute('data-placement', 'hidden');
    expect(card()).toBeNull();
  });

  it('points at the cue’s target and pulses for the press, never carrying the prompt', () => {
    const tick = { now: 2.5 };
    const { pointer } = mount(() => track(), tick);
    for (const now of [2.5, 3, 3.5, 4.5]) {
      tick.now = now;
      flushFrames();
      // The prompt is the demonstrator's to say, over its head: never beside the pointer.
      expect(document.body).not.toHaveTextContent('Step to the marker.');
      expect(card()).toBeNull();
    }
    tick.now = 3.5;
    flushFrames();
    expect(pointer()).toHaveAttribute('data-placement', 'on');
    expect(pointer().style.transform).toBe('translate3d(200px, 150px, 0)');
    expect(pointer()).toHaveAttribute('data-pressed', 'true');
  });

  it('follows the displayed tick on each frame, and hides when the target cannot be placed', () => {
    const tick = { now: 3.5 };
    const { pointer } = mount(() => track(), tick);
    flushFrames();
    tick.now = 7.5;
    flushFrames();
    expect(pointer()).toHaveAttribute('data-placement', 'hidden');
    expect(card()).toBeNull();
  });

  it('never dispatches an event, and is hidden from assistive tech', () => {
    const dispatch = vi.spyOn(EventTarget.prototype, 'dispatchEvent');
    const tick = { now: 2 };
    const { pointer } = mount(() => track(), tick);
    for (const now of [2, 3, 3.3, 3.4, 3.8, 5, 7.3, 7.6]) {
      tick.now = now;
      flushFrames();
    }
    expect(dispatch).not.toHaveBeenCalled();
    expect(pointer()).toHaveAttribute('aria-hidden', 'true');
  });

  it('does not render its parent again as it moves', () => {
    let renders = 0;
    const tick = { now: 2 };
    function Parent() {
      renders++;
      return <TrainingPointer getTrack={track} getDisplayedTick={() => tick.now} resolve={resolve} />;
    }
    render(<Parent />);
    for (let now = 2; now < 6; now += 0.1) {
      tick.now = now;
      flushFrames();
    }
    expect(renders).toBe(1);
  });

  it('travels and pulses the same when the system asks for reduced motion: the motion is the demonstration', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {} })),
    );
    try {
      // From where it first rests (500, 656) to the first target (200, 150), arriving 0.2 tick early.
      const start = 3.1 - travelTicks(Math.hypot(300, 506));
      const tick = { now: (start + 3.1) / 2 };
      const { pointer } = mount(() => track(), tick);
      flushFrames();
      expect(pointer().style.transform).toBe('translate3d(350px, 403px, 0)');
      tick.now = 3.6;
      flushFrames();
      const ring = pointer().querySelector('.training-pointer__ring') as HTMLElement;
      expect(Number(ring.style.opacity)).toBeCloseTo(0.9 * (1 - 0.5));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is portaled to the body, outside whatever it is mounted in', () => {
    const { pointer, container } = mount(() => track(), { now: 3.5 });
    expect(container.querySelector('.training-pointer')).toBeNull();
    expect(pointer().parentElement).toBe(document.body);
  });

  it('keeps its own fixed size around its tip, which stays on the resolved point', () => {
    const { pointer } = mount(() => track(), { now: 3.5 });
    flushFrames();
    // The root sits on the point; the pointer's own scale applies inside it, about its origin, and
    // does not follow the UI scale.
    expect(pointer().style.transform).toBe('translate3d(200px, 150px, 0)');
    expect((pointer().querySelector('.training-pointer__scale') as HTMLElement).style.zoom).toBe('1.25');
  });

  describe('side-panel tabs', () => {
    const PRAYER_CUES: readonly PointerCue[] = [
      {
        tick: 4,
        tellTick: 3,
        input: { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMelee } },
        target: { kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectMelee },
        prompt: null,
      },
    ];
    // The prayer tab's press lands at 2.8, the prayer's at 3.3.
    function mountPanels(tick: { now: number }, open: { panel: PointerPanel | null }) {
      const openPanel = vi.fn((panel: PointerPanel) => {
        open.panel = panel;
      });
      const place = (target: PointerTarget) => {
        if (target.kind === 'panel-tab') return { x: 300, y: 400 };
        if (target.kind === 'prayer') return open.panel === 'prayer' ? { x: 320, y: 450 } : null;
        return null;
      };
      render(
        <TrainingPointer
          getTrack={() => track({ cues: PRAYER_CUES })}
          getDisplayedTick={() => tick.now}
          resolve={place}
          openPanel={openPanel}
        />,
      );
      const pointer = () => document.body.querySelector('.training-pointer') as HTMLElement;
      const play = (...times: number[]) => {
        for (const now of times) {
          tick.now = now;
          flushFrames();
        }
      };
      return { openPanel, pointer, play };
    }

    it('clicks a closed panel’s tab, opens it as the press lands, then clicks the control', () => {
      const open: { panel: PointerPanel | null } = { panel: 'inventory' };
      const { openPanel, pointer, play } = mountPanels({ now: 1 }, open);
      play(1.5, 2.0, 2.5, 2.7);
      expect(openPanel).not.toHaveBeenCalled();
      expect(pointer().style.transform).toBe('translate3d(300px, 400px, 0)');
      play(2.85);
      expect(openPanel).toHaveBeenCalledExactlyOnceWith('prayer');
      // Decided once: the tab now open does not undo the click it is making.
      play(2.9);
      expect(pointer().style.transform).toBe('translate3d(300px, 400px, 0)');
      play(3.0, 3.1, 3.2, 3.3);
      expect(pointer().style.transform).toBe('translate3d(320px, 450px, 0)');
      expect(pointer()).toHaveAttribute('data-pressed', 'true');
      expect(openPanel).toHaveBeenCalledOnce();
    });

    it('goes straight to a control already on screen', () => {
      const { openPanel, pointer, play } = mountPanels({ now: 1 }, { panel: 'prayer' });
      play(2.0, 2.5, 2.85, 3.3);
      expect(openPanel).not.toHaveBeenCalled();
      expect(pointer().style.transform).toBe('translate3d(320px, 450px, 0)');
    });

    it('opens no tab when a seek jumps past its press, and opens it again when played through again', () => {
      const open: { panel: PointerPanel | null } = { panel: 'inventory' };
      const { openPanel, play } = mountPanels({ now: 0 }, open);
      play(0.5, 3.1);
      expect(openPanel).not.toHaveBeenCalled();
      // Back to the start (a replay), and played through.
      play(0.2, 1.5, 2.5, 2.9);
      expect(openPanel).toHaveBeenCalledExactlyOnceWith('prayer');
    });
  });

  describe('the card beside it', () => {
    const ATTACK = { lines: [{ spans: [{ text: 'Attack Test NPC', color: '#fff' }] }] };
    const cards = () => [...document.body.querySelectorAll('.training-pointer__card')];
    /** The card's lines' text; empty with no card. */
    const cardText = () => {
      const [shown] = cards();
      return shown === undefined
        ? []
        : [...shown.querySelectorAll(':scope > div > div')].map((line) => line.textContent);
    };
    let clock = 0;
    beforeEach(() => {
      clock = 10_000;
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
    });

    function mountHover(
      cues: readonly PointerCue[],
      tick: { now: number },
      read = vi.fn((_: { x: number; y: number }) => ATTACK as typeof ATTACK | null),
      gameTooltipShowing: () => boolean = () => false,
    ) {
      render(
        <TrainingPointer
          getTrack={() => track({ cues })}
          getDisplayedTick={() => tick.now}
          resolve={resolve}
          hoverTextAt={read}
          gameTooltipShowing={gameTooltipShowing}
        />,
      );
      return read;
    }

    it('is the game’s hover text for what it rests on, alone: never the prompt', () => {
      const read = mountHover(CUES, { now: 3.5 });
      flushFrames();
      expect(read).toHaveBeenCalledWith({ x: 200, y: 150 });
      expect(cards()).toHaveLength(1);
      expect(cardText()).toEqual(['Attack Test NPC']);
    });

    it('is drawn at the game’s tooltip scale for the UI scale, outside the pointer’s own scale', () => {
      render(
        <TrainingPointer
          getTrack={() => track({ cues: CUES })}
          getDisplayedTick={() => 3.5}
          resolve={resolve}
          hoverTextAt={() => ATTACK}
          uiScale={2}
        />,
      );
      flushFrames();
      const [shown] = cards();
      // The pointer's fixed scale does not reach the card, and the UI scale reaches only the card,
      // by the game's own tooltip rule.
      expect(shown.closest('.training-pointer__scale')).toBeNull();
      const pointerScale = document.body.querySelector('.training-pointer__scale') as HTMLElement;
      expect(pointerScale.style.zoom).toBe('1.25');
      const span = shown.querySelector('span') as HTMLElement;
      expect(span.style.fontSize).toBe(`${Math.round(18 * tooltipCardScale(2))}px`);
    });

    it('is none on its way to a target, and none where the game raises no hover text', () => {
      const tick = { now: 2.5 };
      const read = mountHover(
        CUES,
        tick,
        vi.fn(() => null),
      );
      flushFrames();
      expect(read).not.toHaveBeenCalled();
      expect(cards()).toHaveLength(0);
      tick.now = 3.5;
      flushFrames();
      expect(read).toHaveBeenCalled();
      expect(cards()).toHaveLength(0);
    });

    it('is none for a rest too short to read', () => {
      const quick: readonly PointerCue[] = [CUES[0], { ...CUES[0], prompt: null }];
      const read = mountHover(quick, { now: 3.3 });
      flushFrames();
      expect(read).not.toHaveBeenCalled();
      expect(cards()).toHaveLength(0);
    });

    it('keeps the hover text once it has come, following a press, until the pointer leaves', () => {
      const tick = { now: 3.2 };
      const read = vi.fn((_: { x: number; y: number }) => ATTACK as typeof ATTACK | null);
      mountHover(CUES, tick, read);
      flushFrames();
      expect(cardText()).toEqual(['Attack Test NPC']);
      // A later read follows what the press changed.
      read.mockReturnValue({ lines: [{ spans: [{ text: 'Deactivate', color: '#fff' }] }] });
      clock += 150;
      tick.now = 3.35;
      flushFrames();
      expect(cardText()).toEqual(['Deactivate']);
      // A read that finds nothing does not take it away: no flicker.
      read.mockReturnValue(null);
      for (const now of [3.5, 3.8, 4.4]) {
        clock += 150;
        tick.now = now;
        flushFrames();
        expect(cardText()).toEqual(['Deactivate']);
      }
      // Gone once it leaves for the next target, which cannot be placed.
      tick.now = 7.5;
      flushFrames();
      expect(cards()).toHaveLength(0);
    });

    it("shows none while the game's own tooltip is on screen, so the same words never show twice", () => {
      const tick = { now: 3.5 };
      let showing = true;
      const read = mountHover(CUES, tick, undefined, () => showing);
      flushFrames();
      expect(read).not.toHaveBeenCalled();
      expect(cards()).toHaveLength(0);
      showing = false;
      flushFrames();
      expect(cardText()).toEqual(['Attack Test NPC']);
    });
  });

  it('stops sampling once unmounted', () => {
    const { unmount } = mount(() => track(), { now: 3.5 });
    flushFrames();
    unmount();
    expect(window.cancelAnimationFrame).toHaveBeenCalled();
  });
});
