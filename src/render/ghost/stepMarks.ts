import type { GroundStepMark, GroundStepTile, StepMarksInput } from './stepMarksInput';

/**
 * A step marker is one tile marked as the player's own tile markers are drawn, with a gold pixel
 * arrow bouncing over it (`stepArrow.ts`). The marker's colors are its own, beside the ghost's: the
 * step tile in the arrow's gold.
 */
export const STEP_TILE_HEX = '#FFCF33';
/** The step tile's fill, in its own gold. */
export const STEP_TILE_FILL_ALPHA = 0.12;
/** Where the learner stood when a missed decision was read (Review): outlined, never filled. */
export const STOOD_TILE_HEX = '#FF0000';

/** Whether a marker shows on displayed tick `tick`: from its tell through its read tick, then gone. */
export function stepMarkShown(mark: GroundStepMark, tick: number): boolean {
  return tick >= mark.tellTick && tick <= mark.readTick;
}

/** What the displayed tick draws: tile markers in draw order, and the tiles that carry an arrow. */
export interface StepMarkDrawing {
  readonly tiles: ReadonlyArray<{ readonly tile: GroundStepTile; readonly hex: string; readonly fillAlpha: number }>;
  readonly arrows: readonly GroundStepTile[];
}

/**
 * The markers showing on displayed tick `tick` with the player's true tile `player`: each shown
 * mark's step tile (yellow, faintly filled) with an arrow over it unless the player already stands
 * there, and the tile the learner stood on when it was read (red, unfilled) unless that is the step.
 */
export function stepMarkDrawing(input: StepMarksInput, tick: number, player: GroundStepTile): StepMarkDrawing {
  const tiles: Array<StepMarkDrawing['tiles'][number]> = [];
  const arrows: GroundStepTile[] = [];
  for (const mark of input.marks) {
    if (!stepMarkShown(mark, tick)) continue;
    const { step, stood } = mark;
    if (stood !== null && !sameTile(stood, step)) tiles.push({ tile: stood, hex: STOOD_TILE_HEX, fillAlpha: 0 });
    tiles.push({ tile: step, hex: STEP_TILE_HEX, fillAlpha: STEP_TILE_FILL_ALPHA });
    // Standing on it, the job is done: the tile stays, the arrow goes.
    if (!sameTile(player, step)) arrows.push(step);
  }
  return { tiles, arrows };
}

function sameTile(a: GroundStepTile, b: GroundStepTile): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
