import type { Coordinate } from '../../types/simulation';
import { OLM_ARENA_RECT } from './constants';

/**
 * The floor index the game picks Olm's attack tiles by: `i = 10 * (y - 35) + (x - 28)` over rows 35–51
 * and `[28, 52]`, so 0–170 (never the rest of row 52 or the entrance row; great-olm-facts-spec.md).
 */
export const OLM_FLOOR_INDEX_MAX = 170;

const ROW_LENGTH = OLM_ARENA_RECT.maxX - OLM_ARENA_RECT.minX + 1;

export function olmFloorIndexTile(index: number): Coordinate {
  return [OLM_ARENA_RECT.minX + (index % ROW_LENGTH), OLM_ARENA_RECT.minY + Math.floor(index / ROW_LENGTH)];
}

/**
 * The floor indices the head aims at from its mouth's row on either wall: the rows it faces plus the
 * next row's first tile, `[0, 100]` facing south (mouth row 42), `[40, 150]` facing the middle (44) and
 * `[90, 170]` facing north (46).
 */
export function olmFacedFloorIndexRange(mouth: Readonly<Coordinate>): readonly [lo: number, hi: number] {
  if (mouth[1] < OLM_ARENA_RECT.centerY) return [0, 100];
  if (mouth[1] > OLM_ARENA_RECT.centerY) return [90, OLM_FLOOR_INDEX_MAX];
  return [40, 150];
}

/**
 * `count` distinct tiles over the floor indices `[lo, hi]`, in ascending index order, one `random` draw
 * each: with stride `s = ceil((hi - lo) / count)`, pick `k` is uniform over
 * `[lo + k * s, min(lo + (k + 1) * s - 1, hi)]`. Counts up to 12 leave no stratum empty in any faced range.
 */
export function pickStratifiedFloorTiles(lo: number, hi: number, count: number, random: () => number): Coordinate[] {
  const stride = Math.ceil((hi - lo) / count);
  return Array.from({ length: count }, (_, k): Coordinate => {
    const first = lo + k * stride;
    const last = Math.min(first + stride - 1, hi);
    return olmFloorIndexTile(first + Math.floor(random() * (last - first + 1)));
  });
}
