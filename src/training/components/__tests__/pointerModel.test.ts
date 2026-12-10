import { describe, expect, it } from 'vitest';
import { PrayerType } from '../../../types/simulation';
import type { PointerCue, PointerPanel, PointerTarget } from '../../pointer';
import type { ExampleTrack } from '../../track';
import {
  EDGE_MARGIN,
  type PointerFrameInput,
  pointerFrameAt,
  pointerSchedule,
  type ResolvePointerTarget,
  travelTicks,
} from '../pointerModel';

const VIEWPORT = { width: 1000, height: 800 } as const;
const NEAR: PointerTarget = { kind: 'tile', tile: [1, 1] };
const TILE: PointerTarget = { kind: 'tile', tile: [2, 2] };
const FAR: PointerTarget = { kind: 'tile', tile: [9, 9] };
const LOST: PointerTarget = { kind: 'tile', tile: [8, 8] };
/** Where the pointer first rests: low in the middle of the window. */
const REST = { x: 500, y: 656 };

function cue(tick: number, target: PointerTarget, prompt: string | null = null): PointerCue {
  return { tick, tellTick: tick - 1, input: { kind: 'walk', to: [0, 0] }, target, prompt };
}

function track(cues: readonly PointerCue[], overrides: Partial<ExampleTrack> = {}): ExampleTrack {
  return {
    attempt: 1,
    frames: [],
    cues,
    alignment: { learnerTick: 0, exampleTick: 0, sectionId: null, cycle: null },
    leadTicks: 2,
    comparable: true,
    reason: null,
    ghost: false,
    pointer: true,
    ...overrides,
  };
}

/** Tiles at fixed points; tile [9, 9] off the window's right edge; [8, 8] unplaceable. */
function resolve(target: PointerTarget) {
  if (target.kind === 'inventory-slot') return { x: 600 + target.slot * 40, y: 500 };
  if (target.kind !== 'tile') return null;
  const [x] = target.tile;
  if (x === 8) return null;
  return x === 9 ? { x: 1300, y: 400 } : { x: 100 * x, y: 100 * x };
}

function frame(t: ExampleTrack | null, tickTime: number | null, extra: Partial<PointerFrameInput> = {}) {
  return pointerFrameAt({
    track: t,
    tickTime,
    schedule: pointerSchedule(t?.cues ?? []),
    resolve,
    viewport: VIEWPORT,
    ...extra,
  });
}

const at = (f: { x: number; y: number }, x: number, y: number) => {
  expect(f.x).toBeCloseTo(x);
  expect(f.y).toBeCloseTo(y);
};

describe('pointerSchedule', () => {
  it('presses partway through the tell, the inputs of one tick in order within it', () => {
    const steps = pointerSchedule([cue(10, NEAR), cue(10, TILE), cue(11, FAR)]);
    expect(steps.map((step) => step.pressAt)).toEqual([9.3, 9.55, 10.3].map((value) => expect.closeTo(value)));
    expect(steps.every((step) => step.tab === null)).toBe(true);
  });
});

describe('the pointer’s movement', () => {
  const cues = [cue(4, NEAR, 'Switch prayer.'), cue(10, TILE)];
  // The second press is at 9.3; the hand settles 0.2 tick before it, after a travel the distance sets.
  const arrive = 9.1;
  const start = arrive - travelTicks(Math.hypot(100, 100));

  it('draws nothing without a track, with the pointer off, out of step, or before it first shows', () => {
    expect(frame(null, 3).placement).toBe('hidden');
    expect(frame(track(cues, { pointer: false }), 3.3).placement).toBe('hidden');
    expect(frame(track(cues, { comparable: false, reason: 'Different fight.' }), 3.3).placement).toBe('hidden');
    expect(frame(track(cues), 1.7).placement).toBe('hidden');
    expect(frame(track(cues), null).placement).toBe('hidden');
  });

  it('rests where it last pressed until it has to leave, rather than drifting', () => {
    for (const time of [3.6, 5, 7, start - 0.01]) {
      const resting = frame(track(cues), time);
      expect(resting.placement).toBe('on');
      at(resting, 100, 100);
    }
    // Resting still, for as long as the next travel leaves it.
    expect(frame(track(cues), 6).rest).toBeCloseTo(start - 3.1);
  });

  it('travels on a bell-shaped speed curve and settles on the target before the press lands on its tick', () => {
    // Halfway in time is halfway in space; the first tenth of the time covers under a hundredth.
    at(frame(track(cues), (start + arrive) / 2), 150, 150);
    const early = frame(track(cues), start + (arrive - start) * 0.1);
    expect(early.x - 100).toBeLessThan(1);
    expect(early.x - 100).toBeGreaterThan(0);
    // Moving: no tooltip-worthy rest.
    expect(frame(track(cues), (start + arrive) / 2).rest).toBeNull();
    const settled = frame(track(cues), arrive + 0.05);
    at(settled, 200, 200);
    expect(settled.press).toBeNull();
    const pressing = frame(track(cues), 9.3);
    at(pressing, 200, 200);
    expect(pressing.press).toBe(0);
    // The last target: it rests there for good.
    expect(frame(track(cues), 12).rest).toBe(Number.POSITIVE_INFINITY);
  });

  it('takes longer the further it goes, as a hand does, and under a second across the window', () => {
    expect(travelTicks(0) * 600).toBeCloseTo(150);
    expect(travelTicks(100)).toBeGreaterThan(travelTicks(30));
    expect(travelTicks(1000)).toBeGreaterThan(travelTicks(100));
    expect(travelTicks(1000) * 600).toBeLessThan(1000);
  });

  it('first shows resting low in the window and travels in from there', () => {
    const first = 3.1 - travelTicks(Math.hypot(REST.x - 100, REST.y - 100));
    at(frame(track(cues), 1.85), REST.x, REST.y);
    at(frame(track(cues), (first + 3.1) / 2), (REST.x + 100) / 2, (REST.y + 100) / 2);
  });

  it('is never late: in a tight gap it squeezes the settle and the travel, never the press', () => {
    const many = [
      cue(10, NEAR),
      cue(10, { kind: 'tile', tile: [7, 7] }),
      cue(10, { kind: 'inventory-slot', panel: 'inventory', slot: 3, item: null }),
      cue(11, FAR),
      cue(12, TILE),
      cue(12, NEAR),
    ];
    const schedule = pointerSchedule(many);
    for (const step of schedule.filter((planned) => planned.tab === null)) {
      const pressed = frame(track(many), step.pressAt, { clicksTab: () => false });
      const point = resolve(step.target)!;
      if (pressed.placement === 'edge') continue;
      at(pressed, point.x, point.y);
      expect(pressed.press).toBe(0);
    }
  });

  it('follows the alignment from the displayed tick to the example tick', () => {
    const aligned = track(cues, { alignment: { learnerTick: 100, exampleTick: 0, sectionId: 'a', cycle: 1 } });
    expect(frame(aligned, 103.6)).toMatchObject({ placement: 'on', x: 100, y: 100 });
  });

  it('marks a target off screen on the window edge, turned toward it', () => {
    const off = frame(track([cue(4, FAR)]), 3.5);
    expect(off).toMatchObject({ placement: 'edge', x: VIEWPORT.width - EDGE_MARGIN, y: 400, rest: null });
    expect(off.angle).toBeCloseTo(0);
  });

  it('finishes the press pulse even when it has set off for the next target', () => {
    const quick = track([cue(10, NEAR), cue(10, { kind: 'tile', tile: [7, 7] })]);
    const moving = frame(quick, 9.5);
    expect(moving.step).toBe(1);
    expect(moving.press).toBeCloseTo(0.2 / 0.6);
  });

  it('hides rather than pointing at a stale place when a target cannot be placed', () => {
    // It stays on what it pressed while it would have rested there anyway, then hides.
    expect(frame(track([cue(4, NEAR), cue(8, LOST)]), 5.7)).toMatchObject({ placement: 'on', x: 100, y: 100 });
    // One rest, however it is measured: from its arrival (3.1) until it hides.
    expect(frame(track([cue(4, NEAR), cue(8, LOST)]), 3.2).rest).toBeCloseTo(2.7);
    expect(frame(track([cue(4, NEAR), cue(8, LOST)]), 5).rest).toBeCloseTo(2.7);
    expect(frame(track([cue(4, NEAR), cue(8, LOST)]), 7.4).placement).toBe('hidden');
    expect(frame(track([cue(4, { kind: 'none', why: 'No control.' })]), 3.4).placement).toBe('hidden');
  });

  it('travels on from the last target it can still place, not from where it first rested', () => {
    const gapped = track([cue(4, NEAR), cue(6, LOST), cue(10, TILE)]);
    const from = 9.1 - travelTicks(Math.hypot(100, 100));
    at(frame(gapped, 7), 100, 100);
    at(frame(gapped, (from + 9.1) / 2), 150, 150);
  });

  it('carries a drag from one slot to the other with the press held', () => {
    const drag = track([cue(4, { kind: 'inventory-drag', panel: 'inventory', from: 0, to: 3, item: null })]);
    expect(frame(drag, 3.3, { clicksTab: () => false })).toMatchObject({ x: 600, y: 500 });
    const carried = frame(drag, 3.75, { clicksTab: () => false });
    expect(carried).toMatchObject({ x: 720, y: 500, rest: null });
    expect(carried.press).not.toBeNull();
  });
});

describe('side-panel tabs', () => {
  const melee: PointerTarget = { kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectMelee };
  const missiles: PointerTarget = { kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectRange };
  const slot: PointerTarget = { kind: 'inventory-slot', panel: 'inventory', slot: 2, item: 4151 };
  const TABS: Record<PointerPanel, number> = { combat: 0, inventory: 1, equipment: 2, prayer: 3, spellbook: 4 };

  /** One open panel: its controls are placed, the others' are not; every tab always is. */
  function panelResolver(open: { panel: PointerPanel | null }): ResolvePointerTarget {
    return (target) => {
      if (target.kind === 'panel-tab') return { x: 800 + TABS[target.panel] * 30, y: 450 };
      if (target.kind === 'prayer') return open.panel === 'prayer' ? { x: 820, y: 520 } : null;
      if (target.kind === 'inventory-slot') return open.panel === 'inventory' ? { x: 850, y: 560 } : null;
      return resolve(target);
    };
  }

  it('plans a tab click before a control on another tab than the cues before it, and keeps every press time', () => {
    const steps = pointerSchedule([
      cue(4, melee),
      cue(5, missiles),
      cue(8, slot),
      cue(8, melee),
      cue(10, { kind: 'panel-tab', panel: 'prayer' }),
    ]);
    expect(steps.map((step) => [step.tab, step.target.kind, step.pressAt])).toEqual([
      ['prayer', 'panel-tab', expect.closeTo(2.8)],
      [null, 'prayer', expect.closeTo(3.3)],
      [null, 'prayer', expect.closeTo(4.3)],
      ['inventory', 'panel-tab', expect.closeTo(6.8)],
      [null, 'inventory-slot', expect.closeTo(7.3)],
      // Two panels on one tick: the tab click takes half of the little room there is.
      ['prayer', 'panel-tab', expect.closeTo(7.425)],
      [null, 'prayer', expect.closeTo(7.55)],
      // A tab pressed as the input is its own click.
      [null, 'panel-tab', expect.closeTo(9.3)],
    ]);
  });

  it('clicks a closed panel’s tab, says it opens there, then goes on to the control on its tick', () => {
    const open: { panel: PointerPanel | null } = { panel: 'inventory' };
    const cues = [cue(4, melee, 'Pray melee.')];
    const going = frame(track(cues), 2.7, { resolve: panelResolver(open) });
    expect(going).toMatchObject({ step: 0, pressed: null });
    const tab = frame(track(cues), 2.85, { resolve: panelResolver(open) });
    expect(tab).toMatchObject({ step: 0, x: 890, y: 450 });
    expect(tab.pressed).toEqual({ step: 0, ago: expect.closeTo(0.05), opens: 'prayer' });
    // The caller opens the tab as that press lands; from then the prayer is on screen.
    open.panel = 'prayer';
    const decided = { clicksTab: (index: number) => index === 0 };
    const pressed = frame(track(cues), 3.3, { resolve: panelResolver(open), ...decided });
    expect(pressed).toMatchObject({ step: 1, x: 820, y: 520, press: 0 });
    expect(pressed.pressed).toEqual({ step: 1, ago: 0, opens: null });
  });

  it('goes straight to a control already on screen, making no tab click', () => {
    const open = { panel: 'prayer' as PointerPanel | null };
    const cues = [cue(4, melee)];
    for (const time of [2, 2.8, 2.9]) {
      const straight = frame(track(cues), time, { resolve: panelResolver(open) });
      expect(straight).toMatchObject({ step: 1, pressed: null });
    }
  });

  it('asks whether to click each planned tab only once the pointer would leave for it', () => {
    const asked: number[] = [];
    const cues = [cue(4, melee), cue(9, slot)];
    const clicksTab = (index: number) => {
      asked.push(index);
      return true;
    };
    frame(track(cues), 3.5, { resolve: panelResolver({ panel: 'prayer' }), clicksTab });
    expect(asked).toEqual([0]);
    asked.length = 0;
    frame(track(cues), 7, { resolve: panelResolver({ panel: 'prayer' }), clicksTab });
    expect(asked).toEqual([0, 2]);
  });
});
