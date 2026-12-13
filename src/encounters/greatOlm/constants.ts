import type { ArenaConfig } from '../../core/arena/ArenaConfig';
import {
  OLM_CHEST_CRYSTAL_LOC_ID,
  OLM_EXIT_CRYSTAL_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_SEQS,
} from '../../npcs/olm/constants';
import type { Coordinate } from '../../types/simulation';

export const GREAT_OLM_KIND = 'great_olm';

export const OLM_CLAW_SPECIAL_EVENT = 'olm_claw_special';
/** A Crystal Burst erupting at `position` (its sound cue; the eruption has no graphic). */
export const OLM_CRYSTAL_BURST_EVENT = 'olm_crystal_burst';
export const OLM_PHASE_ANIM_EVENT = 'olm_phase_anim';
/** The Left Claw's Auto-Heal running its course (its end sound). */
export const OLM_AUTO_HEAL_END_EVENT = 'olm_auto_heal_end';
/** An Acid Spray spit leaving its pool on `position` (its splash sound). */
export const OLM_ACID_SPLASH_EVENT = 'olm_acid_splash';
/** A portal moving the player off `position` (its warp sound). */
export const OLM_PORTAL_WARP_EVENT = 'olm_portal_warp';
/** A Life Siphon hit landing on a player (its sound, from the head's NPC tile `position`). */
export const OLM_LIFE_SIPHON_HIT_EVENT = 'olm_life_siphon_hit';
/** The exit crystal shattering at the Great Olm's death (its sounds, from `position`). */
export const OLM_EXIT_CRYSTAL_EVENT = 'olm_exit_crystal';
/** A magic auto that missed, splashing on the player (its sound, from `position`, `delayCycles` late). */
export const OLM_MAGIC_SPLASH_EVENT = 'olm_magic_splash';
/** A P1/P2 transition's crystal wave launching (its sound, from `position`). */
export const OLM_TRANSITION_WAVE_EVENT = 'olm_transition_wave';
/** Where a transition wave's launch sound plays from (recordings: every one of 600). */
export const OLM_TRANSITION_WAVE_SOUND_ORIGIN: Coordinate = [33, 43];
/**
 * The exit crystal's south-west tile (2x2, rotation 0; recordings: centred on `[33, 54]`, its sounds and
 * graphic on `[32, 53]`).
 */
export const OLM_EXIT_CRYSTAL_TILE: Coordinate = [32, 53];
/**
 * The exit crystal's object is gone this many ticks after it starts to shatter, and the crystal on
 * the chest's tile becomes the chest then (recordings 22/22: `DmNE3_ZY@3536`, gone 3540).
 */
export const OLM_EXIT_CRYSTAL_SHATTER_TICKS = 4;
/** The chest's tile: LOC `30027` (Crystal) in the map, `30028` (Ancient chest) once the exit is open. */
export const OLM_CHEST_TILE: Coordinate = [33, 55];

/**
 * Where the game plays Olm's area sounds from, per wall (recordings, every `area_sound`): the Left
 * Claw's specials `1551` (East `[38, 38]` 281, West `[25, 48]` 265), its Auto-Heal cast and end, also
 * `1551` (West `[20, 48]` 55; on the East at the specials' origin), and the head's fall and rise `3405`
 * (120). Not the NPCs' tiles.
 */
export const OLM_SOUND_ORIGINS: Record<
  OlmSide,
  { readonly clawSpecial: Coordinate; readonly autoHeal: Coordinate; readonly head: Coordinate }
> = {
  east: { clawSpecial: [38, 38], autoHeal: [38, 38], head: [38, 44] },
  west: { clawSpecial: [25, 48], autoHeal: [20, 48], head: [25, 44] },
};

/** Region 12889 = map square (50, 89). */
export const OLM_MAP_X = 50;
export const OLM_MAP_Y = 89;
export const OLM_MAP_SQUARE = { x: OLM_MAP_X, y: OLM_MAP_Y } as const;

/** Static empty wall-pocket LOCs in map 50,89 replaced dynamically by OlmSceneObjectController. */
export const OLM_EXCLUDED_STATIC_LOC_IDS: ReadonlySet<number> = new Set([
  // Drawn by OlmSceneObjectController, which shatters the exit crystal and opens the chest at the
  // Great Olm's death.
  OLM_EXIT_CRYSTAL_LOC_ID,
  OLM_CHEST_CRYSTAL_LOC_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
]);

export type OlmSide = 'east' | 'west';
export type OlmSidePreference = 'east' | 'west' | 'random';
export type OlmHeadDirection = 'LEFT' | 'MIDDLE' | 'RIGHT';
/** Olm's elements, in setup and draw order (the Random draw is replayed); each later one is appended. */
export const OLM_ELEMENTS = ['acid'] as const;
export type OlmElement = (typeof OLM_ELEMENTS)[number];
export function isOlmElement(value: unknown): value is OlmElement {
  return OLM_ELEMENTS.some((element) => element === value);
}
export type OlmElementState = OlmElement | 'empowered';
/** The element's name in the rise's chat line is sent in this color (RSProx `<col=00ff00>acid</col>`). */
export const OLM_ELEMENT_CHAT_COLORS: Record<OlmElement, string> = { acid: '#00ff00' };
export type OlmPhase = 1 | 2 | 3 | 'head';
export type PrayerSphereType = 'magic' | 'range' | 'melee';

export const OLM_CYCLE_STEP = {
  AUTO_1: 0,
  NULL: 1,
  AUTO_2: 2,
  SPECIAL: 3,
} as const;
export type OlmCycleStep = (typeof OLM_CYCLE_STEP)[keyof typeof OLM_CYCLE_STEP];

export const OLM_CLAW_SPECIAL = {
  CRYSTAL_BURST: 0,
  LIGHTNING: 1,
  TELEPORT_PORTALS: 2,
  LEFT_HAND_HEAL: 3,
} as const;
export type OlmClawSpecial = (typeof OLM_CLAW_SPECIAL)[keyof typeof OLM_CLAW_SPECIAL];

/**
 * Direct OSRS Region 12889 (50, 89) coordinates (`+X` east, `+Y` north).
 * Main combat floor spans `x in [28..37]`, `y in [35..52]` (excluding blocked crystal rock `(37, 52)`),
 * plus the 4-tile Mystical Barrier entrance row at `y = 34` (`x in [31..34]`), matching all 183
 * contiguous walkable tiles in OpenRS2 cache 2772 map `50,89`. Center symmetry axis: `y = 44`.
 */
export const OLM_ARENA_RECT = {
  minX: 28,
  maxX: 37,
  minY: 35,
  maxY: 52,
  centerY: 44,
} as const;

/** Four walkable entrance tiles directly north of the Mystical Barrier (`y = 33`). */
export const OLM_ENTRANCE_Y = 34;
export const OLM_ENTRANCE_MIN_X = 31;
export const OLM_ENTRANCE_MAX_X = 34;

/** Blocked crystal-rock corner tile in map `50,89`. */
export const OLM_BLOCKED_NE_CORNER: Coordinate = [37, 52];

/** South-center entrance inside the mystical barrier. */
export const OLM_PLAYER_START: Coordinate = [32, 38];

/** Walkable 1-tile wall alcoves used in Tumeken's shadow 12:0 East and 8:1 West cycles. */
export const OLM_WEST_ALCOVE: Coordinate = [27, 40];
export const OLM_EAST_ALCOVE: Coordinate = [38, 48];

/** Returns true for the 183 contiguous walkable floor tiles of OpenRS2 cache 2772 map `50,89`. */
export function isOlmMainFloorTile(x: number, y: number): boolean {
  if (y === OLM_ENTRANCE_Y) {
    return x >= OLM_ENTRANCE_MIN_X && x <= OLM_ENTRANCE_MAX_X;
  }
  if (y < OLM_ARENA_RECT.minY || y > OLM_ARENA_RECT.maxY) return false;
  if (x < OLM_ARENA_RECT.minX || x > OLM_ARENA_RECT.maxX) return false;
  if (x === OLM_BLOCKED_NE_CORNER[0] && y === OLM_BLOCKED_NE_CORNER[1]) return false;
  return true;
}

/**
 * 5×5 NPC SW `[minX, minY]` placements against the East and West walls.
 * The Head and Right Claw (Mage Hand) sit one tile deeper than the wall pocket LOCs (`x = 39` East / `x = 22` West),
 * while the Left Claw (Melee Hand) sits flush (`x = 38` East / `x = 23` West), matching live OSRS range checks.
 * OSRS facing angles: `512` = West, `1536` = East.
 */
export const OLM_NPC_SPAWNS = {
  east: {
    facingAngle: 512,
    rightClaw: [39, 47] as Coordinate, // Mage Hand (North: y = 47..51); one tile deeper than the wall loc, as in the live game
    head: [39, 42] as Coordinate, // Head (Center: y = 42..46); one tile deeper than the wall loc
    leftClaw: [38, 37] as Coordinate, // Melee Hand (South: y = 37..41)
  },
  west: {
    facingAngle: 1536,
    leftClaw: [23, 47] as Coordinate, // Melee Hand (North: y = 47..51)
    head: [22, 42] as Coordinate, // Head (Center: y = 42..46); one tile deeper than the wall loc
    rightClaw: [22, 37] as Coordinate, // Mage Hand (South: y = 37..41); one tile deeper than the wall loc
  },
} as const;

/**
 * Exact cache `50,89` static LOC placements for the 6 wall pockets (`sizeX=5, sizeY=8`,
 * `rotation=1` on East wall, `rotation=3` on West wall).
 */
export const OLM_WALL_LOC_PLACEMENTS = {
  east: {
    rotation: 1,
    head: [38, 42] as Coordinate,
    leftClaw: [38, 37] as Coordinate,
    rightClaw: [38, 47] as Coordinate,
  },
  west: {
    rotation: 3,
    head: [20, 42] as Coordinate,
    leftClaw: [20, 47] as Coordinate,
    rightClaw: [20, 37] as Coordinate,
  },
} as const;

/**
 * Signed lateral offset `s` from Olm's center row (`y = 44`):
 * - `s < 0` => Mage side (`LEFT`)
 * - `s = 0` => Center (`MIDDLE`)
 * - `s > 0` => Melee side (`RIGHT`)
 */
export function lateralOffset(side: OlmSide, y: number): number {
  return side === 'east' ? OLM_ARENA_RECT.centerY - y : y - OLM_ARENA_RECT.centerY;
}

/**
 * Exact OSRS head LOS membership for signed lateral offset `s` (`centerY = 44`; East `s = 44 - y`,
 * West `s = y - 44`, so `s < 0` is LHS / Mage side and `s > 0` is RHS / Melee side):
 * - `LEFT`   (LHS / Mage):  `s <= 0`  (East `y >= 44`, West `y <= 44`; first tile outside is `s = +1`: East `[37, 43]`, West `[28, 45]`)
 * - `MIDDLE` (Center):      `s in [-5, +5]` (East & West `y in [39..49]`; first tiles outside are `Mage Far` `s = -6`
 *   and `Pinky` `s = +6` — standing 1 tile left of Pinky `s = +5` stays inside MIDDLE LOS)
 * - `RIGHT`  (RHS / Melee): `s >= 0`  (East `y <= 44`, West `y >= 44`; first tile outside is `s = -1`: East `[37, 45]`, West `[28, 43]`,
 *   moving onto LHS of the room out of RHS LOS for both 3:0 Mage Mid and 4:1 Melee Turn)
 */
export function isInOlmFov(direction: OlmHeadDirection, side: OlmSide, playerPos: Readonly<Coordinate>): boolean {
  const [x, y] = playerPos;
  if (x < OLM_WEST_ALCOVE[0] || x > OLM_EAST_ALCOVE[0] || y < OLM_ENTRANCE_Y || y > OLM_ARENA_RECT.maxY) {
    return false;
  }
  const s = lateralOffset(side, y);
  switch (direction) {
    case 'LEFT':
      return s <= 0;
    case 'MIDDLE':
      return s >= -5 && s <= 5;
    case 'RIGHT':
      return s >= 0;
  }
}

/**
 * The tile Olm's head projectiles launch from: its mouth, on the floor-side column in front of the
 * head (`x = 38` East, `x = 27` West), at `s = 0` facing MIDDLE and two rows toward the faced side
 * otherwise (East M `[38, 44]`, R `[38, 42]`, L `[38, 46]`; West M `[27, 44]`, R `[27, 46]`,
 * L `[27, 42]`). Auto flight time is measured from this tile, not from the head NPC.
 */
export function olmMouthTile(side: OlmSide, direction: OlmHeadDirection): Coordinate {
  const s = direction === 'RIGHT' ? 2 : direction === 'LEFT' ? -2 : 0;
  // Inverse of `lateralOffset`.
  return side === 'east'
    ? [OLM_EAST_ALCOVE[0], OLM_ARENA_RECT.centerY - s]
    : [OLM_WEST_ALCOVE[0], OLM_ARENA_RECT.centerY + s];
}

export function olmHeadIdleSeq(direction: OlmHeadDirection, empowered: boolean): number {
  const set = empowered ? OLM_SEQS.headEmpowered : OLM_SEQS.headNormal;
  if (direction === 'LEFT') return set.idleLeft;
  if (direction === 'RIGHT') return set.idleRight;
  return set.idleMiddle;
}

export function olmHeadTurnSeq(from: OlmHeadDirection, to: OlmHeadDirection, empowered: boolean): number {
  const set = empowered ? OLM_SEQS.headEmpowered : OLM_SEQS.headNormal;
  if (from === 'MIDDLE' && to === 'LEFT') return set.turnMiddleToLeft;
  if (from === 'LEFT' && to === 'MIDDLE') return set.turnLeftToMiddle;
  if (from === 'MIDDLE' && to === 'RIGHT') return set.turnMiddleToRight;
  if (from === 'RIGHT' && to === 'MIDDLE') return set.turnRightToMiddle;
  if (from === 'RIGHT' && to === 'LEFT') return set.turnRightToLeft;
  if (from === 'LEFT' && to === 'RIGHT') return set.turnLeftToRight;
  return olmHeadIdleSeq(to, empowered);
}

export function olmHeadAttackSeq(direction: OlmHeadDirection, empowered: boolean): number {
  const set = empowered ? OLM_SEQS.headEmpowered : OLM_SEQS.headNormal;
  if (direction === 'LEFT') return set.attackLeft;
  if (direction === 'RIGHT') return set.attackRight;
  return set.attackMiddle;
}

/**
 * Builds Great Olm's walkable arena configuration: all 183 walkable floor tiles of map `50,89`
 * (`x in [28..37], y in [35..52]` minus `(37, 52)` rock, plus entrance `x in [31..34], y = 34`),
 * plus the active wall's opposite Shadow alcove (`[27, 40]` when Olm is East, `[38, 48]` when Olm
 * is West).
 */
export function buildOlmArenaConfig(side: OlmSide | null): ArenaConfig {
  const walkableTiles = new Set<string>();
  for (let x = OLM_ARENA_RECT.minX; x <= OLM_ARENA_RECT.maxX; x++) {
    for (let y = OLM_ENTRANCE_Y; y <= OLM_ARENA_RECT.maxY; y++) {
      if (!isOlmMainFloorTile(x, y)) continue;
      walkableTiles.add(`${x},${y}`);
    }
  }
  if (side === 'east') {
    walkableTiles.add(`${OLM_WEST_ALCOVE[0]},${OLM_WEST_ALCOVE[1]}`);
  } else if (side === 'west') {
    walkableTiles.add(`${OLM_EAST_ALCOVE[0]},${OLM_EAST_ALCOVE[1]}`);
  }
  return {
    bounds: {
      minX: OLM_WEST_ALCOVE[0],
      maxX: OLM_EAST_ALCOVE[0],
      minY: OLM_ENTRANCE_Y,
      maxY: OLM_ARENA_RECT.maxY,
      width: OLM_EAST_ALCOVE[0] - OLM_WEST_ALCOVE[0] + 1,
      height: OLM_ARENA_RECT.maxY - OLM_ENTRANCE_Y + 1,
    },
    walkableTiles,
    collisionMap: null,
  };
}
