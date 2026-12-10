import type { GroundStepTile, StepMarksInput } from '../../render/ghost/stepMarksInput';

/** The fixture's tell: the decision's tick. */
const TELL_TICK = 10;

/**
 * `?stepMarks=<moment>` (StepMarksPreview): one decision's step marker, as the 2D view draws it, at a
 * moment of each mode: Guided's hold on the tell, Watch a tick later, Review on the read tick with
 * where the learner stood. The step tile is fixture data in the shape the session computes (the
 * example's step off a north-south line through the player's tile); the computation itself is tested
 * in `src/training/__tests__/stepMarks.test.ts`.
 */
export const STEP_MARK_MOMENTS = {
  guided: { tick: TELL_TICK, stood: false },
  watch: { tick: TELL_TICK + 1, stood: false },
  review: { tick: TELL_TICK + 3, stood: true },
} as const satisfies Record<string, { readonly tick: number; readonly stood: boolean }>;

export type StepMarkMomentName = keyof typeof STEP_MARK_MOMENTS;

export function isStepMarkMoment(value: string | null): value is StepMarkMomentName {
  return value !== null && Object.hasOwn(STEP_MARK_MOMENTS, value);
}

/**
 * `?stepMarksStep=<side>`: where the step tile is from the player, for the awkward cases. In the
 * top-down view north is up the screen, so `north` puts the arrow behind the player and `south` hangs
 * it over the player's own tile.
 */
export const STEP_MARK_SIDES = {
  east: [1, 0],
  north: [0, 1],
  south: [0, -1],
  'north-east': [1, 1],
} as const satisfies Record<string, GroundStepTile>;

export type StepMarkSide = keyof typeof STEP_MARK_SIDES;

export function isStepMarkSide(value: string | null): value is StepMarkSide {
  return value !== null && Object.hasOwn(STEP_MARK_SIDES, value);
}

/** The player's tile, in the preview's own floor (tile `[0, 0]` its south-west corner). */
export const STEP_MARK_PLAYER: GroundStepTile = [8, 6];

export function stepMarksFixture(moment: StepMarkMomentName, side: StepMarkSide = 'east'): StepMarksInput {
  const [px, py] = STEP_MARK_PLAYER;
  const [dx, dy] = STEP_MARK_SIDES[side];
  return {
    marks: [
      {
        id: 'preview',
        tellTick: TELL_TICK,
        readTick: TELL_TICK + 3,
        step: [px + dx, py + dy],
        // Review of a miss: the learner stayed on the line.
        stood: STEP_MARK_MOMENTS[moment].stood ? STEP_MARK_PLAYER : null,
      },
    ],
  };
}
