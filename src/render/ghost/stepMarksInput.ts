/**
 * The render-owned input for step markers: at a decision where the player must step, the tile to
 * step to, marked as a tile marker with an arrow floating over it. A sibling of the ghost and
 * drawn only: it never enters simulation state, input, picking, hover, audio, the camera or a
 * recording. Produced by an app adapter (training's step markers); the scene knows nothing of where
 * the tile came from.
 */
export interface StepMarksInput {
  readonly marks: readonly GroundStepMark[];
}

export type GroundStepTile = readonly [number, number];

/** One decision's marker, in the ticks of the scene's displayed run. */
export interface GroundStepMark {
  /** Stable for the mark's life. */
  readonly id: string;
  /** The first displayed tick it shows on. */
  readonly tellTick: number;
  /** The last displayed tick it shows on. */
  readonly readTick: number;
  /** The tile to step to: marked, with the arrow over it. */
  readonly step: GroundStepTile;
  /** Where the player stood when it was read (reviewing a miss), outlined in red; null for none. */
  readonly stood: GroundStepTile | null;
}
