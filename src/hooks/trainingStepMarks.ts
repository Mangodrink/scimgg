import type { StepMarksInput } from '../render/ghost/stepMarksInput';
import type { StepMarkView } from '../training/sessionView';

/**
 * The scene's step markers from the session's (`TrainingSessionView.stepMarks`): the same marks,
 * passed through.
 */
export function stepMarksInput(marks: readonly StepMarkView[] | null): StepMarksInput | null {
  // No prefers-reduced-motion guard, and that is deliberate (the rest of the simulator keeps its
  // guards): the arrow's bounce is not decoration on the marker, it is what draws the eye to it.
  return marks === null || marks.length === 0 ? null : { marks };
}
