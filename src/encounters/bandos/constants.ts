/**
 * General Graardor's room: where things are and when they appear.
 *
 * Every coordinate here is a simulation tile, which is the region-local tile of map square 44_83
 * (region id 11347): world tile minus (2816, 5312). The room is on plane 2. See
 * docs/encounters/bandos-facts-spec.md (Coordinates) for the three frames side by side.
 */
import type { EncounterLocInteractionTarget } from '../../core/encounters/types';
import type { SergeantName } from '../../npcs/bandos/constants';
import type { Coordinate } from '../../types/simulation';

export { BANDOS_KIND } from '../catalog';

/** Map square 44_83, region id `(44 << 8) | 83 = 11347`: the square the Wiki's tile markers name. */
export const BANDOS_MAP_SQUARE = { x: 44, y: 83 } as const;
/** The room's plane: levels 0, 1 and 3 of the square have no walkable tile there (cache). */
export const BANDOS_MAP_LEVEL = 2;

/**
 * The room's floor, inclusive: 13 by 19 tiles, every one walkable and none with an interior
 * collision flag. Cache: the static collision bake of 44_83 on plane 2, flood-filled from (54, 46).
 */
export const BANDOS_ROOM = { minX: 48, maxX: 60, minY: 39, maxY: 57 } as const;
/** A floor tile the collision bake floods from. */
export const BANDOS_COLLISION_SEED: Coordinate = [54, 46];

/**
 * The middle row of the Wiki's altar-door tile markers
 * (`Module:Tile_markers/General_Graardor_altar-door.json`, region 11347, plane 2), south to north.
 * The role is the Wiki's instruction for the tile (General Graardor/Strategies, Altar-door). In K12
 * the click after a shot from an A or D tile is the altar, the door or the floor further along.
 */
export const BANDOS_MIDDLE_ROW = [
  { label: 'Shoot-Altar', tile: [54, 42], role: 'Shoot, then click the altar. The lap starts and ends here.' },
  { label: 'D', tile: [54, 45], role: 'Southbound: shoot, then click later along the row or on the wall.' },
  { label: 'A', tile: [54, 48], role: 'Northbound: shoot, then click later along the row or on the wall.' },
  { label: 'D', tile: [54, 51], role: 'Southbound: shoot, then click later along the row or on the wall.' },
  { label: 'A', tile: [54, 54], role: 'Northbound: shoot, then click later along the row or on the wall.' },
  { label: 'Shoot-Door', tile: [54, 57], role: 'Shoot, then click the door. The turnaround.' },
] as const satisfies readonly { label: string; tile: Coordinate; role: string }[];

/** Shoot-Altar: the southern marker of the middle row, where the respawn preset starts. */
export const BANDOS_PLAYER_START: Coordinate = [54, 42];

/**
 * Graardor's spawn: world (2872, 5358), the south-west tile of his 4x4 footprint (packet: A-3282, 62
 * of 62 entries; K12, 8 of 11 respawns). Not read from the cache, whose spawn data is unused.
 */
export const GRAARDOR_SPAWN: Coordinate = [56, 46];

/** The sergeants' spawns (packet: A-3282, 62 of 62 entries; K12, 11 of 11 respawns). */
export const SERGEANT_SPAWNS: Readonly<Record<SergeantName, Coordinate>> = {
  strongstack: [50, 46],
  steelwill: [56, 40],
  grimspike: [52, 50],
};

/**
 * Graardor's spawn tile is where he appears in 8 of 11 captured respawns (capture K12). In the other
 * three he is one tile off it on the tick he is added: south-east twice, north-west once. Why is
 * unresolved (open question 12). Practice can draw from these three tiles or pin any one of them.
 */
export const GRAARDOR_APPEARANCE_OFFSETS = {
  spawn: [0, 0],
  south_east: [1, -1],
  north_west: [-1, 1],
} as const satisfies Readonly<Record<string, Coordinate>>;
export type GraardorAppearance = keyof typeof GRAARDOR_APPEARANCE_OFFSETS;
/** The captured counts, which the Random setup choice draws from. Eleven respawns are not a rate. */
export const GRAARDOR_APPEARANCE_CAPTURED_COUNTS: Readonly<Record<GraardorAppearance, number>> = {
  spawn: 8,
  south_east: 2,
  north_west: 1,
};

/**
 * Ticks from the start of Graardor's death animation to his reappearance: he is removed 8 ticks
 * after it starts and added 149 ticks after that (capture K12, 11 of 11 respawns). The Wiki infobox
 * gives the respawn as 150 ticks.
 */
export const BANDOS_NORMAL_RESPAWN_TICKS = 157;
/**
 * Simulator policy 4: the respawn preset opens this many ticks before the boss appears, in place of
 * the full respawn timer. At least 9, so the shared flinch gate sees a fresh NPC's clock as long past.
 */
export const BANDOS_DEFAULT_LEAD_IN_TICKS = 10;
export const BANDOS_MIN_LEAD_IN_TICKS = 9;
/**
 * The sergeants appear together on a five-tick cycle: on its first tick at or after Graardor's, so
 * zero to four ticks after him. Capture K12: 4, 1, 0, 1, 3, 1, 3, 0, 3, 1, 4 over 11 respawns, every
 * one on a capture tick divisible by five. Where a respawn falls in the cycle follows from when the
 * player made the kill, so each run draws its offset from the encounter seed unless the encounter's
 * options pin one (policy 6). Grid Master's instanced room is a different schedule: five ticks every
 * time (A-3282).
 */
export const BANDOS_SERGEANT_CYCLE_TICKS = 5;
/** Ticks from the last enemy's death to the victory screen. Simulator policy, as the other bosses'. */
export const BANDOS_VICTORY_DELAY_TICKS = 4;

export const BANDOS_ALTAR_KEY = 'bandos-altar';
export const BANDOS_DOOR_KEY = 'bandos-door';

/**
 * The two objects of the altar-door method.
 *
 * - Altar: loc 26366 (`ObjectID.GODWARS_DUNGEON_BANDOS_ALTAR01`, "Bandos altar"), 3x3 at (53, 58),
 *   first option Pray. Usable from the three floor tiles directly south of it; the alcove's mouth
 *   is five tiles wide (x 52 to 56), the rest of row 57 has a north wall.
 * - Door: loc 26503 (`ObjectID.GODWARS_DUNGEON_DOOR_BANDOS`), 1x1 at (47, 42) in the west wall. It is
 *   a multiloc whose children 40419 and 40420 are both named "Big door"; 40419's first option is Open.
 *   Usable from (48, 42), the one room tile beside it.
 *
 * All from the cache (docs/encounters/bandos-facts-spec.md, Room).
 */
export const BANDOS_LOC_INTERACTIONS: readonly EncounterLocInteractionTarget[] = [
  {
    key: BANDOS_ALTAR_KEY,
    locId: 26366,
    position: [53, 58],
    sizeX: 3,
    sizeY: 3,
    name: 'Bandos altar',
    option: 'Pray',
    approachTiles: [
      [53, 57],
      [54, 57],
      [55, 57],
    ],
  },
  {
    key: BANDOS_DOOR_KEY,
    locId: 26503,
    position: [47, 42],
    sizeX: 1,
    sizeY: 1,
    name: 'Big door',
    option: 'Open',
    approachTiles: [[48, 42]],
  },
];
