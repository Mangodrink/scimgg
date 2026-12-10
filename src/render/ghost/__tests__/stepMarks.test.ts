import { describe, expect, it } from 'vitest';
import { stepMarkShown } from '../stepMarks';
import type { GroundStepMark } from '../stepMarksInput';

const mark: GroundStepMark = { id: 'a', tellTick: 20, readTick: 23, step: [11, 10], stood: null };

describe('when a step mark shows', () => {
  it('from its tell through its read tick, then never', () => {
    expect([19, 20, 21, 23, 24].map((tick) => stepMarkShown(mark, tick))).toEqual([false, true, true, true, false]);
  });
});
