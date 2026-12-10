// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCoreEvent } from '../../../../core/events/types';
import { isTileInYamaMeleeRange } from '../../../../npcs/yama/yama';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { engineFor, saveArena } from '../../../__tests__/testEngine';
import type { TakeInput, Tile } from '../../../model';
import { TrainingSession } from '../../../session';
import type { NoteView, TrainingSessionView } from '../../../sessionView';
import { protect, sectionCycles, variationName, variationsOf, walkTo } from '../../../tech';
import { phase3 } from '../binding';
import stepOut, { INSIDE, OUTSIDE } from '../melee-step-out.tech';

/**
 * "Step out of the swing" in Guided, as a learner who does exactly what each hold asks and nothing
 * else. The hold's own words and its marked tile are all they go by: the step out is the marked tile,
 * the step in is a click on Yama, a prayer is the one the hold names. Following only that, they hit
 * Yama in melee in every cycle, he never swings, and nothing is said against them.
 */

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

const STEP_OUT = 'Before he swings: step out of melee range.';
const STEP_IN = 'Step in: attack Yama.';

/** What a hold's instruction asks for, read from its words and the marked tile alone. */
function asked(instruction: string, view: TrainingSessionView): TakeInput {
  if (instruction.includes('Protect from Magic')) return protect('magic');
  if (instruction.includes('Protect from Missiles')) return protect('range');
  if (instruction === STEP_IN) return phase3.attackYama;
  if (instruction === STEP_OUT) {
    const mark = view.stepMarks?.[0];
    if (mark === undefined) throw new Error(`no marked tile on the hold of tick ${view.tick}`);
    return walkTo(mark.step);
  }
  throw new Error(`a hold asked for something this learner cannot read: "${instruction}"`);
}

interface Played {
  /** Each hold's instruction, in order, with the tile the learner stood on. */
  readonly holds: {
    readonly tick: number;
    readonly instruction: string;
    readonly from: Tile;
    readonly marked: Tile | null;
  }[];
  readonly notes: NoteView[];
  readonly refusals: string[];
  /** The learner's melee attacks on Yama, by `sectionId:cycle`. */
  readonly hits: Map<string, number>;
  readonly swings: number[];
}

/**
 * Plays `index`'s world in Guided through its authored cycles. `between` may click on its own before a
 * tick (a learner wandering off the example's tiles); `answer` may replace what a hold is answered with.
 */
async function playHolds(
  index: number,
  options: {
    readonly between?: (view: TrainingSessionView) => TakeInput | null;
    readonly answer?: (instruction: string, view: TrainingSessionView, host: FakeHost) => TakeInput | null;
  } = {},
): Promise<Played> {
  const world = variationsOf(stepOut)[index];
  const host = new FakeHost(engineFor(stepOut));
  const session = new TrainingSession<FakeFrame>(stepOut, host, 'guided', { pickVariation: () => index });
  const view = () => session.getSnapshot();
  const played: Played = { holds: [], notes: [], refusals: [], hits: new Map(), swings: [] };
  session.subscribe(() => {
    const { note } = view();
    if (note !== null && played.notes.at(-1) !== note) played.notes.push(note);
  });
  host.subscribe((event) => {
    if (event.type !== 'tick') return;
    const cycle = view().cycle;
    for (const started of event.sample.events) {
      if (!isCoreEvent(started, 'attack_started')) continue;
      if (started.sourceId === 'yama' && started.attackKind.startsWith('melee')) played.swings.push(event.sample.tick);
      if (started.sourceId === 'player' && started.targetId === 'yama' && started.attackKind.startsWith('melee')) {
        const key = cycle === null ? 'none' : `${cycle.sectionId}:${cycle.number}`;
        played.hits.set(key, (played.hits.get(key) ?? 0) + 1);
      }
    }
  });
  await host.settle();
  session.start();
  const last = world.sections[world.sections.length - 1];
  const past = () => view().cycle?.sectionId === last.id && (view().cycle?.number ?? 0) > sectionCycles(last);
  for (let ticks = 0; ticks < 400 && !past(); ticks++) {
    if (view().phase === 'holding') {
      const hold = view().guided!.hold!;
      const [x, y] = host.engine.getState().playerPosition;
      for (const step of hold.steps) {
        if (view().phase !== 'holding') break;
        const marked = view().stepMarks?.[0]?.step ?? null;
        played.holds.push({ tick: hold.tick, instruction: step.text, from: [x, y], marked });
        const own = options.answer?.(step.text, view(), host) ?? null;
        if (own !== null) {
          host.learner(own);
          const wrong = view().guided?.hold?.wrong ?? null;
          if (wrong !== null) played.refusals.push(wrong);
        }
        if (
          view().phase === 'holding' &&
          view().guided?.hold?.steps.find((each) => each.text === step.text)?.done !== true
        ) {
          host.learner(asked(step.text, view()));
        }
      }
      expect(view().phase, `the hold on tick ${hold.tick} (${hold.prompt})`).not.toBe('holding');
    } else {
      const own = options.between?.(view()) ?? null;
      if (own !== null) host.learner(own);
    }
    expect(host.tick()).toBe(true);
  }
  expect(past()).toBe(true);
  session.exit();
  return played;
}

const CYCLES = ['opening:1', 'loop:1', 'loop:2'];

describe('Step out of the swing, in Guided, following only the holds', () => {
  for (const [index, world] of variationsOf(stepOut).entries()) {
    it(`lands the melee hits and draws no swing: ${variationName(world)}`, async () => {
      const played = await playHolds(index);
      // The method was asked for in full: the step in, each step out, each step back in, each prayer.
      expect(played.holds[0]).toMatchObject({ instruction: STEP_IN, from: OUTSIDE });
      const stepsOut = played.holds.filter((hold) => hold.instruction === STEP_OUT);
      expect(stepsOut.length).toBeGreaterThan(20);
      for (const hold of stepsOut) expect(hold, `tick ${hold.tick}`).toMatchObject({ from: INSIDE, marked: OUTSIDE });
      expect(played.holds.filter((hold) => hold.instruction === STEP_IN).length).toBe(stepsOut.length + 1);
      expect(played.holds.some((hold) => hold.instruction.includes('Protect from'))).toBe(true);
      // And following it is the method: a melee hit in every cycle, no swing, nothing said against the learner.
      for (const cycle of CYCLES) expect(played.hits.get(cycle) ?? 0, cycle).toBeGreaterThan(0);
      expect(played.swings).toEqual([]);
      expect(played.notes).toEqual([]);
      expect(played.refusals).toEqual([]);
    });
  }

  it('asks for the step out from another tile beside him, marks a tile out of his reach from there, and takes it', async () => {
    // Before the first hold the learner walks round to his east side; the click on Yama then steps in there.
    const EAST: Tile = [35, 31];
    let walked = false;
    const played = await playHolds(0, {
      between: (view) => {
        if (walked || (view.tick ?? 0) > 1) return null;
        walked = true;
        return walkTo(EAST);
      },
    });
    const yama = [29, 28] as const;
    const stepsOut = played.holds.filter((hold) => hold.instruction === STEP_OUT);
    expect(stepsOut.length).toBeGreaterThan(20);
    const first = stepsOut[0];
    // Beside him, but not where the example stands; the marked tile is out of his reach, and not the example's.
    expect(first.from).not.toEqual(INSIDE);
    expect(isTileInYamaMeleeRange([first.from[0], first.from[1]], yama)).toBe(true);
    for (const hold of stepsOut) {
      expect(hold.marked, `tick ${hold.tick}`).not.toBeNull();
      expect(isTileInYamaMeleeRange([hold.marked![0], hold.marked![1]], yama), `tick ${hold.tick}`).toBe(false);
    }
    expect(first.marked).not.toEqual(OUTSIDE);
    for (const cycle of CYCLES) expect(played.hits.get(cycle) ?? 0, cycle).toBeGreaterThan(0);
    expect(played.swings).toEqual([]);
    expect(played.notes.filter((note) => note.kind !== 'reminder')).toEqual([]);
  });

  it('takes any step that leaves his reach, refuses one that does not, and says why', async () => {
    const DIAGONAL: Tile = [32, 34];
    const BESIDE: Tile = [30, 33];
    let tried = false;
    const played = await playHolds(0, {
      answer: (instruction) => {
        if (instruction !== STEP_OUT) return null;
        // Once, a step along his side first: still in his reach.
        if (!tried) {
          tried = true;
          return walkTo(BESIDE);
        }
        return walkTo(DIAGONAL);
      },
    });
    expect(played.refusals).toEqual([
      'You would still be in melee range when he picks his attack. Step at least one tile away from him.',
    ]);
    for (const cycle of CYCLES) expect(played.hits.get(cycle) ?? 0, cycle).toBeGreaterThan(0);
    expect(played.swings).toEqual([]);
    expect(played.notes).toEqual([]);
  });
});
