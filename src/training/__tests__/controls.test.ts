import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guidedAnswerOf } from '../controls';
import type { GroundClickAim, Guidance, TakeInput } from '../model';
import { beforeOffset, decision, protect, tech, walkTo } from '../tech';
import lineDodge from './fixtures/lobby/line-dodge.tech';
import { SPOT } from './sessionFixtures';
import { engineFor, saveArena } from './testEngine';

let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

const [x, y] = SPOT;
const [first] = lineDodge.sections;
const pray = decision('Pray.', beforeOffset(1, protect('magic')));
const step = decision('Step east off the line.', beforeOffset(2, walkTo([x + 1, y])));

/** The line dodge with a prayer before its step, under `guidance`. */
function lesson(id: string, guidance: Guidance) {
  return tech({
    ...lineDodge,
    id,
    guidance,
    sections: [{ ...first, example: [pray, step], goal: { ...first.goal, within: 6 } }],
  });
}
const answer = (world: ReturnType<typeof lesson>, offset: number, click: TakeInput) =>
  guidedAnswerOf(engineFor(world), world, { sectionId: 'first', offset, click, expect: 'accepted' });

/**
 * A control asks what Guided does with one click on one tell, and gets it from the same resolution
 * Guided installs: every way a tell holds for nothing has its reason, and a decision asked on a tell
 * the example marks nothing on is answered there.
 */
describe("a control's Guided answer, by the resolution Guided itself installs", () => {
  it('says the decision waits, where the binding puts it off, and answers it on the tell it comes due on', () => {
    const waits = lesson('pray-later', {
      applies: ({ input, sample }) => (input === pray && sample.tick < 5 ? { kind: 'later' } : undefined),
    });
    expect(answer(waits, 1, protect('magic'))).toEqual({
      kind: 'not-held',
      reason: 'the decision waits for a later tell in this fight',
    });
    // Due on the tell before offset 3 (tick 5), which the example marks nothing on.
    expect(answer(waits, 3, protect('magic'))).toEqual({ kind: 'accepted' });
    expect(answer(waits, 3, protect('range'))).toMatchObject({ kind: 'refused' });
  });

  it('says no input is needed, where making none already answers the aim', () => {
    const anywhere: GroundClickAim = { instruction: 'Anywhere.', answeredBy: () => ({ accepted: true }) };
    const clear = lesson('step-anywhere', { groundClickAim: () => anywhere });
    expect(answer(clear, 2, walkTo([x + 1, y]))).toEqual({
      kind: 'not-held',
      reason: 'making no input already answers it',
    });
  });

  it('answers a ground click the learner’s fight asks for on a tell the example marks none on', () => {
    const due: Guidance = {
      unmarkedGroundClick: ({ sample, offset }) =>
        offset !== 4
          ? undefined
          : {
              prompt: 'Step off the line.',
              aim: {
                instruction: 'Off the line.',
                readsThrough: sample.tick + 2,
                answeredBy: (move) =>
                  move.at(sample.tick + 2)[0] === x + 1
                    ? { accepted: false, reason: 'Still on it.' }
                    : { accepted: true },
              },
            },
    };
    const asked = lesson('step-again', { ...lineDodge.guidance, ...due });
    expect(answer(asked, 4, walkTo([x + 2, y]))).toEqual({ kind: 'accepted' });
    expect(answer(asked, 4, walkTo([x + 1, y + 1]))).toEqual({ kind: 'refused', explanation: 'Still on it.' });
    // A tell with neither: as before.
    expect(answer(asked, 5, walkTo([x + 2, y]))).toEqual({
      kind: 'not-held',
      reason: 'the example marks no decision on that offset',
    });
  });
});
