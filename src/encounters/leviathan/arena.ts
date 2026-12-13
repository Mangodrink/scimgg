import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import { chebyshevDistance } from '../../core/coordinates';
import { LEVIATHAN_SIZE } from '../../npcs/leviathan/leviathan';
import { CollisionFlag } from '../../rs/collision/CollisionFlag';
import { createCollisionMap, getBoundsFromRegion } from '../../rs/collision/WalkabilityAnalyzer';
import type { Coordinate } from '../../types/simulation';
import { LEVIATHAN_WOUND_MIN_SECTIONS } from './constants';

/**
 * The platform around the pool, as rows `[y, minX, maxX]` local to 32_99: every tile under one of the
 * cache's 1×1 floor slabs (LOCs 49225–49227, model 48891, 185 units up). The cache gives those slabs
 * clip type 2, so a bake from the cache would leave only a ring of tiles at the pool's rim; this
 * authored set is Policy until a recording settles it (open question 7).
 */
const PLATFORM_ROWS: readonly (readonly [number, number, number])[] = [
  [26, 28, 32],
  [27, 25, 34],
  [27, 39, 41],
  [28, 24, 42],
  [29, 24, 42],
  [30, 24, 42],
  [31, 23, 42],
  [32, 23, 29],
  [32, 37, 42],
  [33, 23, 28],
  [33, 38, 43],
  [34, 22, 28],
  [34, 38, 44],
  [35, 22, 28],
  [35, 38, 44],
  [36, 22, 28],
  [36, 38, 44],
  [37, 23, 28],
  [37, 38, 44],
  [38, 23, 28],
  [38, 38, 43],
  [39, 23, 28],
  [39, 38, 43],
  [40, 23, 29],
  [40, 37, 43],
  [41, 23, 42],
  [42, 24, 42],
  [43, 24, 42],
  [44, 24, 42],
  [45, 24, 41],
  [46, 27, 29],
  [46, 35, 40],
  [47, 36, 38],
];

/** The pool's 7×7 gap in the slabs (x 30–36, y 33–39), the Leviathan's footprint. */
export const LEVIATHAN_TILE: Coordinate = [30, 33];
export const LEVIATHAN_CENTER: Coordinate = [
  LEVIATHAN_TILE[0] + (LEVIATHAN_SIZE - 1) / 2,
  LEVIATHAN_TILE[1] + (LEVIATHAN_SIZE - 1) / 2,
];
/**
 * Where the climb up the west handholds (LOC 47593 at (22, 32)) lands, beside the rowboat players arrive in. Recorded
 * (`LEVIATHAN_CLIMBS`): every recorded climb, leviathan-awakened-packet-data-1.txt tick 6599 and nine third-party
 * recordings (2026-11-25 to 2026-12-01), moved the player from (21, 32) to here.
 */
export const START_TILE: Coordinate = [23, 32];

/** Whether `tile` is in the pool or on its slabless rim (x 29–37, y 32–40): the footprint and the ring round it. */
export function isPoolOrRim([x, y]: Coordinate): boolean {
  const [minX, minY] = LEVIATHAN_TILE;
  return x >= minX - 1 && x <= minX + LEVIATHAN_SIZE && y >= minY - 1 && y <= minY + LEVIATHAN_SIZE;
}

/** How many rings (Chebyshev) out from its centre `tile` lies. */
export function ringFromCentre(tile: Coordinate): number {
  return chebyshevDistance(tile, LEVIATHAN_CENTER);
}

export function platformTiles(): Set<string> {
  const tiles = new Set<string>();
  for (const [y, minX, maxX] of PLATFORM_ROWS) for (let x = minX; x <= maxX; x++) tiles.add(`${x},${y}`);
  return tiles;
}

/**
 * "The tiles right next to the pool, including diagonals" (main page, Fight overview), where it can
 * bite. The pool's rim (x 29 and 37, y 32 and 40) has no slab, so these are the platform tiles within
 * two of the footprint.
 */
export function isBiteTile([x, y]: Coordinate): boolean {
  const [minX, minY] = LEVIATHAN_TILE;
  const maxX = minX + LEVIATHAN_SIZE - 1;
  const maxY = minY + LEVIATHAN_SIZE - 1;
  const dx = Math.max(minX - x, 0, x - maxX);
  const dy = Math.max(minY - y, 0, y - maxY);
  return Math.max(dx, dy) <= 2;
}

/**
 * The lines that cut the platform into the eight sections the wound is judged by, one wedge per compass point around
 * the pool. Each entry is a tile and the edge of it the line runs along. From a community RuneLite Line Markers export
 * for the fight (shared 2026-12-08; the facts spec's Sources), moved from server coordinates by (2048, 6336).
 */
const SECTION_EDGES: readonly (readonly [number, number, 'N' | 'S' | 'E' | 'W'])[] = [
  // South-south-west, from the pool's south-west corner to the platform's south edge.
  [28, 26, 'E'],
  [28, 27, 'E'],
  [28, 28, 'E'],
  [29, 28, 'N'],
  [30, 29, 'W'],
  [30, 30, 'S'],
  [31, 30, 'W'],
  [31, 31, 'W'],
  // South-south-east.
  [38, 28, 'W'],
  [37, 29, 'S'],
  [36, 29, 'E'],
  [36, 30, 'S'],
  [35, 30, 'E'],
  [35, 31, 'E'],
  // East-south-east.
  [38, 33, 'N'],
  [39, 33, 'N'],
  [40, 33, 'W'],
  [40, 32, 'N'],
  [41, 32, 'W'],
  [41, 31, 'N'],
  [42, 31, 'N'],
  // East-north-east.
  [38, 38, 'N'],
  [39, 38, 'N'],
  [40, 39, 'W'],
  [41, 40, 'W'],
  [40, 40, 'S'],
  [41, 41, 'S'],
  [42, 40, 'N'],
  [43, 40, 'N'],
  // North-north-east.
  [36, 41, 'W'],
  [36, 42, 'W'],
  [36, 43, 'S'],
  [37, 43, 'W'],
  [37, 44, 'S'],
  [38, 44, 'W'],
  [38, 45, 'W'],
  [38, 46, 'W'],
  [38, 47, 'W'],
  // North-north-west.
  [31, 41, 'W'],
  [31, 42, 'W'],
  [30, 43, 'S'],
  [29, 43, 'E'],
  [29, 44, 'S'],
  [28, 44, 'E'],
  [29, 45, 'W'],
  [29, 46, 'W'],
  // West-north-west.
  [28, 38, 'N'],
  [27, 38, 'N'],
  [27, 39, 'W'],
  [26, 39, 'N'],
  [26, 40, 'W'],
  [25, 40, 'N'],
  [24, 40, 'N'],
  [23, 40, 'N'],
  // West-south-west.
  [28, 34, 'S'],
  [27, 34, 'S'],
  [27, 33, 'W'],
  [26, 33, 'S'],
  [26, 32, 'W'],
  [25, 32, 'S'],
  [24, 32, 'S'],
  [23, 32, 'S'],
];

const EDGE_STEPS = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] } as const;

/** Each platform tile's section, 0 for north through 7 for north-west, clockwise. */
const SECTIONS: ReadonlyMap<string, number> = (() => {
  const cut = new Set(
    SECTION_EDGES.map(([x, y, edge]) => {
      const [dx, dy] = EDGE_STEPS[edge];
      return [`${x},${y}`, `${x + dx},${y + dy}`].sort().join('|');
    }),
  );
  const platform = platformTiles();
  const sections = new Map<string, number>();
  for (const start of platform) {
    if (sections.has(start)) continue;
    const region = [start];
    const seen = new Set([start]);
    for (let i = 0; i < region.length; i++) {
      const [x, y] = region[i].split(',').map(Number);
      for (const [dx, dy] of Object.values(EDGE_STEPS)) {
        const next = `${x + dx},${y + dy}`;
        if (!platform.has(next) || seen.has(next) || cut.has([region[i], next].sort().join('|'))) continue;
        seen.add(next);
        region.push(next);
      }
    }
    const [sx, sy] = region
      .map((tile) => tile.split(',').map(Number))
      .reduce(([ax, ay], [x, y]) => [ax + x - LEVIATHAN_CENTER[0], ay + y - LEVIATHAN_CENTER[1]], [0, 0]);
    const section = compassSection(sx, sy);
    for (const tile of region) sections.set(tile, section);
  }
  return sections;
})();

/** The compass section, 0 north to 7 north-west, of a direction from its centre. */
function compassSection(dx: number, dy: number): number {
  return (Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) + 8) % 8;
}

/** The section of the platform `tile` is in; off the platform, the compass section of its bearing. */
export function woundSection([x, y]: Coordinate): number {
  return SECTIONS.get(`${x},${y}`) ?? compassSection(x - LEVIATHAN_CENTER[0], y - LEVIATHAN_CENTER[1]);
}

/**
 * Whether `from` is behind it, where the wound is: in one of the three sections opposite the player's at the stun
 * (`LEVIATHAN_WOUND_MIN_SECTIONS` or more sections round). `facing` is a vector from its centre to the player's tile at
 * the stun's cast. Recorded: all 40 wound hits in seven recordings and both Awakened packet logs came from 3 or 4
 * sections round from the cast tile, none from 2; by angle at its centre they ranged from 98° to 170°, so no angle
 * cut-off fits them all.
 */
export function isBehind(facing: Coordinate, from: Coordinate): boolean {
  const castSection = woundSection([LEVIATHAN_CENTER[0] + facing[0], LEVIATHAN_CENTER[1] + facing[1]]);
  const apart = Math.abs(woundSection(from) - castSection);
  return Math.min(apart, 8 - apart) >= LEVIATHAN_WOUND_MIN_SECTIONS;
}

/**
 * The 8-way direction (each axis -1, 0 or 1) from `from` towards `to`: diagonal when the shorter axis is over half the
 * longer, straight along the longer one when under half, and on an exact half it breaks the tie one way round, diagonal
 * for a north-east or south-west target when the y axis is the longer, for a north-west or south-east one when the x
 * axis is. The tornado steps by it (`tornadoStep`) and the boss's orbs and Smoke Blast spits launch along it
 * (`launchTile`). Recorded: every tornado move (`tornadoStep`), and all 5,931 orb and spit launches in the three packet
 * logs (leviathan-awakened-packet-data-1.txt, leviathan-awakened-packet-data-(incomplete-death)-2.txt and
 * leviathan-normal-packet-data-1.txt) and the third-party recordings (2026-11-25 to 2026-12-01), the 348 on an exact
 * half included.
 */
export function directionTowards([x, y]: Coordinate, [tx, ty]: Coordinate): Coordinate {
  const dx = tx - x;
  const dy = ty - y;
  const [ax, ay] = [Math.abs(dx), Math.abs(dy)];
  const diagonal =
    ax === ay ||
    (ax > ay ? 2 * ay > ax || (2 * ay === ax && dx * dy < 0) : 2 * ax > ay || (2 * ax === ay && dx * dy > 0));
  if (diagonal) return [Math.sign(dx), Math.sign(dy)];
  return ax > ay ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
}

/** The platform with each blocked tile removed. */
export function buildArena(blocked: ReadonlySet<string> = new Set()): ArenaConfig {
  const walkableTiles = platformTiles();
  for (const key of blocked) walkableTiles.delete(key);
  // Every other tile is solid, so a diagonal step needs both tiles beside it open, as in the game: the player cannot
  // cut between rubble, or between rubble and the platform's edge.
  const collisionMap = createCollisionMap(MAP_SQUARE_TILES, MAP_SQUARE_TILES);
  for (let x = 0; x < MAP_SQUARE_TILES; x++) {
    for (let y = 0; y < MAP_SQUARE_TILES; y++) {
      if (!walkableTiles.has(`${x},${y}`)) collisionMap.flag(x, y, CollisionFlag.OBJECT);
    }
  }
  // Rubble also blocks line of sight, so an attack walks the player round it until they can see the Leviathan. The pool
  // and the lake around the platform do not.
  for (const key of blocked) {
    const [x, y] = key.split(',').map(Number);
    collisionMap.flag(x, y, CollisionFlag.OBJECT_PROJECTILE_BLOCKER);
  }
  return { bounds: getBoundsFromRegion(platformTiles()), walkableTiles, collisionMap };
}

const MAP_SQUARE_TILES = 64;
