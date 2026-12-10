import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrayerType } from '../../types/simulation';
import type { TakeInput } from '../model';
import { type ActorFrame, PerformanceCache } from '../performance';
import { pointerCues, pointerTarget, spokenLines } from '../pointer';
import { readingTicks, spokenTicks } from '../reading';
import { decision, protect, tech, walkTo } from '../tech';
import { prayerSwitch, waveLane } from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => {
  restoreArena();
});

const performanceOf = (tech: typeof prayerSwitch) => new PerformanceCache().get(engineFor(tech), tech);

describe('pointer cues', () => {
  it("point at the prayer's icon for the prayer switch, on its tell", () => {
    expect(pointerCues(prayerSwitch, performanceOf(prayerSwitch))).toEqual([
      {
        tick: 20,
        tellTick: 19,
        input: protect('range'),
        target: { kind: 'prayer', panel: 'prayer', prayer: PrayerType.ProtectRange },
        prompt: 'Ranged tell: switch to Protect from Missiles.',
        say: 'Ranged tell: switch to Protect from Missiles.',
        inherited: false,
        spoken: { tick: 19, ticks: 3 },
      },
    ]);
  });

  /**
   * Which lines the example's figure says: only lines that can stay up long enough to read, never two
   * at once; a decision new in the lesson before one it inherits, and between equals the earlier.
   */
  describe('the lines said over the example’s figure', () => {
    const line = (tellTick: number, say: string | null, inherited = false, lands = tellTick + 1) => ({
      tellTick,
      tick: lands,
      say,
      inherited,
    });
    const SHORT = 'Step east.';
    const LONG = 'Fireballs north to south: step one tile east of the center fireball now.';

    it('keeps a line up for its words’ time, which is shorter than a rail line’s, and at least until its input lands', () => {
      // Over the figure the learner is already looking at: the words' time alone, never under two ticks.
      expect([spokenTicks(SHORT), readingTicks(SHORT)]).toEqual([2, 5]);
      expect([spokenTicks('Fireballs diagonal: step south-west.'), spokenTicks(LONG), readingTicks(LONG)]).toEqual([
        2, 4, 6,
      ]);
      expect(spokenLines([line(10, SHORT), line(20, LONG), line(30, SHORT, false, 38)])).toEqual([
        { tick: 10, ticks: 2 },
        // Past the tick its input lands (21).
        { tick: 20, ticks: 4 },
        // An input that lands late: the line stays until it has.
        { tick: 30, ticks: 9 },
      ]);
      expect(spokenLines([line(10, null)])).toEqual([null]);
    });

    it('says the earlier of two equals that would overlap, and not the other', () => {
      // One tick apart, and the first tick after the earlier line has run out.
      expect(spokenLines([line(10, SHORT), line(11, 'Step in.')])).toEqual([{ tick: 10, ticks: 2 }, null]);
      expect(spokenLines([line(10, SHORT), line(12, 'Step in.')])).toEqual([
        { tick: 10, ticks: 2 },
        { tick: 12, ticks: 2 },
      ]);
      expect(spokenLines([line(10, LONG), line(13, 'Step in.')])).toEqual([{ tick: 10, ticks: 4 }, null]);
      // Three in a row a tick apart: the first and the third.
      expect(spokenLines([line(10, 'One.'), line(11, 'Two.'), line(12, 'Three.')])).toEqual([
        { tick: 10, ticks: 2 },
        null,
        { tick: 12, ticks: 2 },
      ]);
      // On one tick, the first in authored order.
      expect(spokenLines([line(10, 'Mark.'), line(10, 'Pray.')])).toEqual([{ tick: 10, ticks: 2 }, null]);
    });

    it('says a decision new in the lesson in preference to an inherited one, earlier or later', () => {
      expect(spokenLines([line(10, 'Pray.', true), line(11, SHORT)])).toEqual([null, { tick: 11, ticks: 2 }]);
      expect(spokenLines([line(10, SHORT), line(11, 'Pray.', true)])).toEqual([{ tick: 10, ticks: 2 }, null]);
      // An inherited line is still said wherever it fits whole.
      expect(spokenLines([line(8, 'Pray.', true), line(10, SHORT), line(12, 'Pray.', true)])).toEqual([
        { tick: 8, ticks: 2 },
        { tick: 10, ticks: 2 },
        { tick: 12, ticks: 2 },
      ]);
      // It loses its place only to a line that is said, not to one that itself gave way.
      expect(spokenLines([line(10, 'One.'), line(11, 'Two.'), line(12, 'Pray.', true)])).toEqual([
        { tick: 10, ticks: 2 },
        null,
        { tick: 12, ticks: 2 },
      ]);
    });

    it('lets two decisions share one line: the same words, or a decision that says nothing of its own', () => {
      const shared = spokenLines([line(10, 'Step out, then back in.'), line(11, 'Step out, then back in.')]);
      expect(shared[0]).toEqual({ tick: 10, ticks: 3 });
      expect(shared[1]).toBe(shared[0]);
      expect(spokenLines([line(10, 'Step out, then back in.'), line(11, null)])).toEqual([
        { tick: 10, ticks: 2 },
        null,
      ]);
    });

    it('comes from the Tech: a decision’s own line or silence, and inherited when the lesson it builds on has the prompt', () => {
      const [switchPrayer] = prayerSwitch.sections[0].example;
      const withLine = (say: string | null) =>
        tech({
          ...prayerSwitch,
          sections: [{ ...prayerSwitch.sections[0], example: [decision(switchPrayer.decision!, switchPrayer, say)] }],
        });
      const quiet = withLine(null);
      expect(pointerCues(quiet, performanceOf(quiet))[0]).toMatchObject({ say: null, spoken: null });
      const own = withLine('Shadow means ranged.');
      expect(pointerCues(own, performanceOf(own))[0]).toMatchObject({
        prompt: switchPrayer.decision,
        say: 'Shadow means ranged.',
        spoken: { tick: 19, ticks: 2 },
      });
      // Built on a lesson that already has this decision: inherited. Still said: nothing new competes with it.
      expect(pointerCues(prayerSwitch, performanceOf(prayerSwitch), prayerSwitch)[0]).toMatchObject({
        inherited: true,
        spoken: { tick: 19, ticks: 3 },
      });
      // Only a decision says a line.
      expect(() =>
        tech({
          ...prayerSwitch,
          sections: [{ ...prayerSwitch.sections[0], example: [{ ...switchPrayer, decision: undefined, say: 'x' }] }],
        }),
      ).toThrow(/only a decision beat to say a line/);
    });
  });

  it("point at each walk's tile, with the beat's prompt or none for the supporting return", () => {
    const cues = pointerCues(waveLane, performanceOf(waveLane));
    expect(cues.slice(0, 4).map(({ tick, tellTick, target, prompt }) => ({ tick, tellTick, target, prompt }))).toEqual([
      {
        tick: 100,
        tellTick: 99,
        target: { kind: 'tile', tile: [30, 38] },
        prompt: 'Wave four tiles ahead: run to the first marker.',
      },
      {
        tick: 113,
        tellTick: 112,
        target: { kind: 'tile', tile: [30, 36] },
        prompt: 'Next wave: run to the second marker.',
      },
      {
        tick: 119,
        tellTick: 118,
        target: { kind: 'tile', tile: [30, 34] },
        prompt: 'Last wave: run to the third marker.',
      },
      { tick: 137, tellTick: 136, target: { kind: 'tile', tile: [30, 40] }, prompt: null },
    ]);
    // Every cycle the example played, four inputs each.
    expect(cues).toHaveLength(12);
    expect(cues[4]).toMatchObject({ tick: 170, prompt: 'Wave four tiles ahead: run to the first marker.' });
  });

  it('use one documented default where an input names no control', () => {
    const before = {
      prayers: { protection: PrayerType.ProtectMagic, boosts: [], independent: [] },
      inventory: [{ id: 385 }, null],
    } as unknown as ActorFrame;
    const action = (value: object): TakeInput => ({ kind: 'action', action: value }) as TakeInput;
    // Protection off is the icon of the protection on before it.
    expect(pointerTarget(protect(null), before)).toEqual({ kind: 'prayer', panel: 'prayer', prayer: 'ProtectMagic' });
    expect(pointerTarget(protect(null), null)).toEqual({ kind: 'panel-tab', panel: 'prayer' });
    expect(pointerTarget(action({ type: 'specialAttackToggle' }), before)).toEqual({
      kind: 'special-attack',
      control: 'orb',
    });
    expect(pointerTarget(action({ type: 'itemAction', inventoryIndex: 0 }), before)).toEqual({
      kind: 'inventory-slot',
      panel: 'inventory',
      slot: 0,
      item: 385,
    });
    expect(pointerTarget(action({ type: 'castDeathCharge' }), before)).toEqual({
      kind: 'spell',
      panel: 'spellbook',
      spell: 'Death Charge',
      on: null,
    });
    expect(pointerTarget(action({ type: 'attackTarget', targetId: null }), before)).toMatchObject({ kind: 'none' });
    expect(pointerTarget(walkTo([3, 4]), before)).toEqual({ kind: 'tile', tile: [3, 4] });
  });
});
