import type { Coordinate } from '../../types/simulation';
import { LEVIATHAN_CENTER } from './arena';

/**
 * The Smoke Blast: ten spits at the player's tile, each landing 2 ticks later as rubble, then a blast that
 * rubble between it and the player blocks. See docs/encounters/leviathan-policy.md#smoke-blast.
 */

/** Recorded (`LEVIATHAN_SMOKE`): the spits launch on the 4th to the 13th tick after the wound. */
const SMOKE_FIRST_SPIT_OFFSET = 4;
const SMOKE_SPITS = 10;
/** Recorded: each spit lands 60 cycles (2 ticks) after it launches, with no start delay. */
export const SMOKE_SPIT_FLIGHT_TICKS = 2;
export const SMOKE_SPIT_FLIGHT_CYCLES = 60;
/** The spit projectile as recorded in R2: packet slope, start offset and heights. */
export const SMOKE_SPIT_PROJECTILE = { slope: 40, startOffset: 80, startHeight: 600, endHeight: 100 } as const;
/** Recorded: the blast comes with the end clip, 16 ticks after the wound. */
export const SMOKE_BLAST_OFFSET = 16;
/**
 * The blast's wave over the floor (recorded, `LEVIATHAN_SMOKE`: the same tiles and ids in all five recorded blasts): a
 * graphic on every platform and rim tile within 6 of its footprint (and the footprint's corners), each pointing out
 * from it. `SMOKE_WAVE_SECTORS` rows run north to south (y 45 to 27), columns west to east (x 24 to 42); a digit
 * picks `SMOKE_WAVE_GRAPHICS[digit - 1]` (east, then clockwise: south-east, south, ... north-east), `.` none.
 */
export const SMOKE_WAVE_GRAPHICS = [2495, 2496, 2497, 2498, 2499, 2500, 2501, 2502];
const SMOKE_WAVE_SECTORS = [
  '666667777777778888.',
  '6666677777777888888',
  '6666667777777888888',
  '6666667777778888888',
  '6666666777778888888',
  '5666666777788888811',
  '5556666.....8881111',
  '555556.......111111',
  '555555.......111111',
  '555555.......111111',
  '555555.......111111',
  '555555.......211111',
  '5555444.....2222111',
  '5544444433332222221',
  '4444444333332222222',
  '4444444333333222222',
  '4444443333333222222',
  '4444443333333322222',
  '.4444333333....222.',
];
const SMOKE_WAVE_WEST = 24;
const SMOKE_WAVE_NORTH = 45;

/**
 * The wave's graphics for a blast with `blockers` down. Recorded: each starts 3 × (|dx| + |dy|) − 6 cycles after the
 * blast, (dx, dy) from its centre (33, 36), so it rolls out in a diamond. Policy: the tiles rubble shields
 * (`blastIsBlocked`, as for the hit) get none; the recordings show a shadow behind rubble that this follows on all but
 * a few tiles beside it.
 */
export function smokeWaveGraphics(
  blockers: ReadonlySet<string>,
): { spotAnimId: number; tile: Coordinate; delayCycles: number }[] {
  const graphics: { spotAnimId: number; tile: Coordinate; delayCycles: number }[] = [];
  SMOKE_WAVE_SECTORS.forEach((row, rowIndex) => {
    for (let column = 0; column < row.length; column++) {
      const sector = Number(row[column]);
      if (!sector) continue;
      const tile: Coordinate = [SMOKE_WAVE_WEST + column, SMOKE_WAVE_NORTH - rowIndex];
      if (blastIsBlocked(tile, blockers)) continue;
      const distance = Math.abs(tile[0] - LEVIATHAN_CENTER[0]) + Math.abs(tile[1] - LEVIATHAN_CENTER[1]);
      graphics.push({ spotAnimId: SMOKE_WAVE_GRAPHICS[sector - 1], tile, delayCycles: 3 * distance - 6 });
    }
  });
  return graphics;
}

/** "75 (Smoke Blast)" in the main page infobox's `max hit2`, the Awakened column. */
export const SMOKE_BLAST_MAX_HIT = 75;

/** Whether a spit launches `tick`, for the Smoke Blast started by the wound on `woundTick`. */
export function isSpitTick(woundTick: number, tick: number): boolean {
  const index = tick - woundTick - SMOKE_FIRST_SPIT_OFFSET;
  return index >= 0 && index < SMOKE_SPITS;
}

/** Whether the blast comes on `tick`, for the Smoke Blast started by the wound on `woundTick`. */
export function isBlastTick(woundTick: number, tick: number): boolean {
  return tick === woundTick + SMOKE_BLAST_OFFSET;
}

/**
 * Every tile the straight line between two tile centres touches, in order: the supercover, which takes both
 * tiles where the line passes exactly through a corner.
 */
export function supercoverLine([x0, y0]: Coordinate, [x1, y1]: Coordinate): Coordinate[] {
  const nx = Math.abs(x1 - x0);
  const ny = Math.abs(y1 - y0);
  const sx = Math.sign(x1 - x0);
  const sy = Math.sign(y1 - y0);
  let [x, y] = [x0, y0];
  const tiles: Coordinate[] = [[x, y]];
  for (let ix = 0, iy = 0; ix < nx || iy < ny; ) {
    // Which tile edge the line crosses next: < 0 the vertical one, > 0 the horizontal one, 0 the corner.
    const decision = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
    if (decision === 0) {
      tiles.push([x + sx, y], [x, y + sy]);
      x += sx;
      y += sy;
      ix++;
      iy++;
    } else if (decision < 0) {
      x += sx;
      ix++;
    } else {
      y += sy;
      iy++;
    }
    tiles.push([x, y]);
  }
  return tiles;
}

/**
 * Policy for "standing behind the debris" (Strategies, Special attacks): a blocker on the tile line from its
 * centre to the player's tile, not counting the player's own tile, shields the player.
 */
export function blastIsBlocked(player: Coordinate, blockers: ReadonlySet<string>): boolean {
  return supercoverLine(LEVIATHAN_CENTER, player).some(
    ([x, y]) => !(x === player[0] && y === player[1]) && blockers.has(`${x},${y}`),
  );
}
