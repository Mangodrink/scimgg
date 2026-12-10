/**
 * `?trainingPointer=<scenario>` (TrainingPointerPreview): the displayed tick each scenario holds, in
 * the preview's fake example ticks, or null for `loop`, which runs the clock over the cues. In order:
 * on the prayer tab about to click it (with the harness on another tab), on the way to the prayer,
 * its press, resting on it with its hover text (with `tab=prayer`), the tile's press, the edge
 * marker, an unplaceable target.
 */
export const TRAINING_POINTER_SCENARIOS = {
  loop: null,
  tab: 2.7,
  glide: 2.9,
  press: 3.42,
  hover: 4,
  tile: 6.45,
  edge: 9.5,
  hidden: 12.5,
} as const satisfies Record<string, number | null>;

export type TrainingPointerScenario = keyof typeof TRAINING_POINTER_SCENARIOS;

export function isTrainingPointerScenario(value: string | null): value is TrainingPointerScenario {
  return value !== null && Object.hasOwn(TRAINING_POINTER_SCENARIOS, value);
}
