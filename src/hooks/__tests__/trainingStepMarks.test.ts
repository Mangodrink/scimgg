import { describe, expect, it } from 'vitest';
import type { StepMarkView } from '../../training/sessionView';
import { stepMarksInput } from '../trainingStepMarks';

const marks: readonly StepMarkView[] = [{ id: '1:3', tellTick: 3, readTick: 6, step: [32, 25], stood: null }];

describe("the scene's step marks from the session's", () => {
  it('passes the same marks through', () => {
    expect(stepMarksInput(marks)).toEqual({ marks });
    expect(stepMarksInput(marks)?.marks).toBe(marks);
  });

  it('draws nothing for none', () => {
    expect(stepMarksInput(null)).toBeNull();
    expect(stepMarksInput([])).toBeNull();
  });
});
