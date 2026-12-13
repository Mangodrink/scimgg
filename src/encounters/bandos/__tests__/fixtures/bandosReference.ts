/**
 * Reference facts the General Graardor tests compare the simulator against, each with its source
 * and evidence class (docs/encounters/bandos-facts-spec.md). No name, chat or raw recording is here.
 *
 * Evidence classes: `packet` is read from a packet capture (source P and the two RSProx archive
 * captures A-3282 and A-1461, all below; K12 has its own fixture); `video` is footage stepped one
 * frame per tick (LHCBA `QK9wqXsBjCY`, with the timestamp); `wiki` is the OSRS Wiki; `cache` is the
 * game cache; `derived` follows from those by a shared engine rule.
 */
import type { SergeantName } from '../../../../npcs/bandos/constants';
import type { Coordinate } from '../../../../types/simulation';

/**
 * The clean lap, relative to T0 (the tick Graardor is first visible and targetable).
 *
 * packet (K12): the seven kills that open on his spawn tile fire all 116 of their shots on these
 * ticks from these tiles, lap after lap, and he never attacks.
 * video (T0 at 11:53.0): the player is on each tile on its tick, with XP drops on T5, T13, T17 and
 * T21 and a zero hitsplat three ticks after the T1 and T9 shots.
 * wiki: the six tiles are the middle row of `Module:Tile_markers/General_Graardor_altar-door.json`.
 */
export const CLEAN_LAP_SHOTS: readonly { readonly tick: number; readonly marker: string; readonly tile: Coordinate }[] =
  [
    { tick: 1, marker: 'Shoot-Altar', tile: [54, 42] },
    { tick: 5, marker: 'A', tile: [54, 48] },
    { tick: 9, marker: 'A', tile: [54, 54] },
    { tick: 13, marker: 'Shoot-Door', tile: [54, 57] },
    { tick: 17, marker: 'D', tile: [54, 51] },
    { tick: 21, marker: 'D', tile: [54, 45] },
    { tick: 25, marker: 'Shoot-Altar', tile: [54, 42] },
  ];

/** packet (K12) and video (T2 to T6, T16 and T18): his south-west tile while the player crosses under him. */
export const BOSS_HOLDS: readonly Coordinate[] = [
  [54, 44],
  [54, 52],
];

/**
 * derived: the player's tile at the end of each tick T0 to T25, running two tiles a tick between
 * the shots above. packet (K12): the player's tile on every one of these ticks in the seven clean kills.
 */
export const CLEAN_LAP_PLAYER_TILES: readonly Coordinate[] = [
  [54, 42], // T0
  [54, 42], // T1 shot, Shoot-Altar
  [54, 44],
  [54, 46],
  [54, 48],
  [54, 48], // T5 shot, A
  [54, 50],
  [54, 52],
  [54, 54],
  [54, 54], // T9 shot, A
  [54, 56],
  [54, 57],
  [54, 57],
  [54, 57], // T13 shot, Shoot-Door
  [54, 55],
  [54, 53],
  [54, 51],
  [54, 51], // T17 shot, D
  [54, 49],
  [54, 47],
  [54, 45],
  [54, 45], // T21 shot, D
  [54, 43],
  [54, 42],
  [54, 42],
  [54, 42], // T25 shot, Shoot-Altar
];

/**
 * packet (A-3282, 62 of 62 entries; K12 for the sergeants, 11 of 11 respawns): the room-local spawns. Graardor's is world
 * (2872, 5358), the south-west tile of his 4x4.
 */
export const ROOM_SPAWNS: { readonly graardor: Coordinate } & Readonly<Record<SergeantName, Coordinate>> = {
  graardor: [56, 46],
  strongstack: [50, 46],
  steelwill: [56, 40],
  grimspike: [52, 50],
};

/** packet (K12's first respawn) and video (three of four respawns): the sergeants appear four ticks after him. */
export const REFERENCE_SERGEANT_SPAWN_OFFSET_TICKS = 4;
/** wiki (each sergeant's infobox) and packet (K12: Grimspike, 175 of 175 gaps): five ticks between a sergeant's attacks. */
export const SERGEANT_ATTACK_INTERVAL_TICKS = 5;
/** wiki (General Graardor infobox) and packet (A-3282): six ticks between his attacks. */
export const GRAARDOR_ATTACK_INTERVAL_TICKS = 6;
/** packet (A-3282, 22 of 22 unambiguous slams): his slam lands two ticks after its launch. */
export const GRAARDOR_SLAM_IMPACT_TICKS = 2;
/** wiki: the slam hits 15 to 35 when it lands; his melee up to 60. */
export const GRAARDOR_SLAM_DAMAGE = { min: 15, max: 35 } as const;
export const GRAARDOR_MELEE_MAX = 60;
/**
 * cache (OpenRS2 2772): spot animation 1203 (`GODWARS_BANDOS_SPOT`) draws model 27616, whose
 * vertices lie 134 to 281 units in front of its anchor (models face -z). A size-4 NPC's front edge
 * is 256 units from its centre; a size-1 actor's is 64. The packets agree: it is sent on Graardor
 * (A-3282, 26 of 26 slams).
 */
export const SLAM_SPOT_MODEL = { spotAnimId: 1203, modelId: 27616, nearestZ: -134, farthestZ: -281 } as const;

/**
 * packet (A-1461): Steelwill cast from 10 tiles on the tick his step brought him from 11 to 10.
 * K12 has a cast and a throw from 10 tiles and none from further.
 */
export const SERGEANT_MISSILE_RANGE = 10;
/** derived from the captured end times (K12): ticks from launch to arrival over 1 to 10 tiles. */
export const FLIGHT_TICK_BOUNDS = { magic: { min: 1, max: 4 }, ranged: { min: 1, max: 3 } } as const;

/**
 * packet (A-1461, A-3282): launch and arrival ticks from the two public captures,
 * with the distance each was launched from. Capture 1461 is normal mode; capture 3282 is Grid Master.
 */
export const PROJECTILE_SAMPLES: readonly {
  readonly capture: number;
  readonly style: 'magic' | 'ranged';
  readonly launchTick: number;
  readonly impactTick: number;
  readonly distance: number;
  readonly outcome: string;
}[] = [
  { capture: 1461, style: 'magic', launchTick: 24, impactTick: 28, distance: 10, outcome: 'hit 7' },
  { capture: 1461, style: 'ranged', launchTick: 27, impactTick: 29, distance: 3, outcome: 'zero' },
  { capture: 3282, style: 'ranged', launchTick: 4059, impactTick: 4061, distance: 7, outcome: 'zero' },
  { capture: 3282, style: 'magic', launchTick: 4059, impactTick: 4062, distance: 5, outcome: 'hit 8' },
];

/**
 * Source A-3282: RSProx archive capture 3282 (Grid Master, revision 234, 7,591 ticks), decoded
 * 2026-12-11 with RSProx's transcriber. The player enters an instanced copy of the room by the door
 * 62 times, kills Graardor with a melee weapon under Protect from Melee, and leaves. It has no altar
 * click, no ranged attack on him and no in-room respawn, so it says nothing about the lap. Damage in
 * this mode is not comparable (slams hit for 13 to 29). Tiles are region-local.
 */
export const CAPTURE_A3282 = {
  entries: 62,
  /** packet: Graardor is added on his spawn tile on the entry tick and steps on the next tick (62 of 62). */
  graardorFirstStepTicksAfterAdd: 1,
  /** packet: the sergeants are added five ticks after him, on their spawn tiles (62 of 62). Instanced entry, not a respawn. */
  sergeantsAddedTicksAfterGraardor: 5,
  /** packet: Steelwill and Grimspike attack on the tick after they are added (62 of 62 each). */
  missileFirstAttackTicksAfterAdd: 1,
  /** packet: Strongstack steps and swings on one tick, two ticks after he is added (61 of 62). */
  strongstackFirstSwingTicksAfterAdd: 2,
  /** packet: 38 punches, each with a zero hitsplat on the swing tick (Protect from Melee), and 26 slams. */
  punches: 38,
  slams: 26,
  /**
   * packet: every slam, from beside his target. Sequence 7021 and graphic 1203 at height 30 on him,
   * and the projectile, all on the launch tick. On the player, sent on the launch tick and delayed
   * to the projectile's end: 160 when it hits (14), 85 when it fails (10); a Steelwill cast on the
   * same tick took the player's graphic slot on the other two. Two ticks later: a damage hitsplat
   * when it hit, a zero hitsplat when it failed (22 of 22 slams with nothing else landing then).
   */
  slam: {
    startCycles: 31,
    endCycles: 70,
    slopeRange: { min: 9, max: 23, median: 16 },
    startOffset: 200,
    startHeight: 0,
    endHeight: 0,
    sourceTileFromSouthWest: [1, 1],
    ownGraphic: { spotAnimId: 1203, height: 30 },
    hitGraphic: { spotAnimId: 160, height: 124 },
    failedGraphic: { spotAnimId: 85, height: 124 },
    landsTicksAfterLaunch: 2,
  },
  /** packet: 210 casts. End time by distance; 130 failed (graphic 85) and 80 hit (graphic 166), both at height 124. */
  spell: {
    endCyclesByDistance: { 3: 76, 4: 86, 5: 96, 6: 106 },
    hitGraphic: { spotAnimId: 166, height: 124 },
  },
  /** packet: 210 throws. End time by distance. */
  axe: { endCyclesByDistance: { 6: 76, 7: 81, 8: 86 } },
  /**
   * packet: two ticks worth pinning. 3490: Strongstack steps, swings and the
   * zero hitsplat shows on one tick. 4059: Steelwill casts from 5 tiles and Grimspike throws from 7;
   * the axe's zero shows on 4061 and the spell's 8 on 4062.
   */
  overlap: { launchTick: 4059, spellDistance: 5, axeDistance: 7, axeLandsTick: 4061, spellLandsTick: 4062 },
  /**
   * packet: the room's NPCs share tiles. With no target, a sergeant stood inside Graardor's 4x4 on
   * 56 ticks (he stepped onto the sergeant on 25, the sergeant onto him on 18) and two sergeants
   * shared a tile on 11.
   */
  sharedTiles: { sergeantInsideGraardor: 56, sergeantSteppedIn: 18, graardorSteppedOn: 25, twoSergeantsOnOneTile: 11 },
  /** packet: Graardor is removed eight ticks after his death sequence (62 of 62). Not modelled. */
  graardorRemovedTicksAfterDeath: 8,
} as const;

/**
 * Source A-1461: RSProx archive capture 1461 (normal mode, revision 224, 239 ticks), decoded the
 * same way. The player walks in by the door on tick 21 under Protect from Melee, stands on the tile
 * inside it, and teleports out on tick 33 (the teleport starts on 30). No attack on Graardor.
 */
export const CAPTURE_A1461 = {
  playerTile: [48, 42],
  enteredTick: 21,
  /** packet: all four face the player on the tick after the entry. */
  facedPlayerTick: 22,
  /**
   * packet: Grimspike throws from 3 tiles on 22, 27 and 32 (end time 61). The second shows a zero
   * hitsplat on 29. The first shows no hitsplat on 24 or beside it: unresolved.
   */
  axe: { distance: 3, endCycles: 61, throwTicks: [22, 27, 32], secondLandsTick: 29 },
  /**
   * packet: Steelwill is 11 tiles away on tick 23, steps to 10 on tick 24 and casts on that tick
   * (end time 146, graphic 166 on the player); the hit for 7 shows on tick 28. He casts again on 29.
   */
  spell: { distance: 10, endCycles: 146, castTicks: [24, 29], firstLandsTick: 28, distanceTheTickBefore: 11 },
  /**
   * packet: Strongstack steps beside the player and swings on tick 30; Graardor steps onto
   * Strongstack's tile, beside the player, and punches on tick 32. Neither shows a hitsplat by the
   * teleport's arrival on 33: unresolved, since the teleport had started.
   */
  strongstackSwingTick: 30,
  graardorPunchTick: 32,
  graardorStepsOntoStrongstack: { tick: 32, graardorSouthWest: [48, 43], strongstack: [48, 43] },
} as const;

/**
 * packet (capture K12): from the start of Graardor's death animation to his reappearance, 8 ticks to
 * his removal and 149 more. The Wiki's infobox gives the respawn as 150 ticks.
 */
export const NORMAL_RESPAWN_TICKS = 157;

/**
 * cache (OpenRS2 2762, build 242; the pinned 2772 is asserted by `bandosArena.cache.test.ts`): the
 * room's floor on plane 2 of map square 44_83, and the two objects of the method.
 */
export const ROOM = {
  mapSquare: { x: 44, y: 83 },
  regionId: 11347,
  plane: 2,
  floor: { minX: 48, maxX: 60, minY: 39, maxY: 57 },
  walkableTiles: 247,
  altar: { locId: 26366, name: 'Bandos altar', option: 'Pray', southWest: [53, 58], sizeX: 3, sizeY: 3 },
  door: { locId: 26503, childLocId: 40419, name: 'Big door', option: 'Open', southWest: [47, 42], sizeX: 1, sizeY: 1 },
} as const;

/**
 * Source P: a private packet capture of the three sergeants being killed after a Graardor kill,
 * ticks 3729 to 3809 of one session (`general-graador-packet-data-door-altar-multiple-scrubbed.txt`;
 * not in the repository). The player stands in the room with a blowpipe and a thrall,
 * switching protection prayers. It contains no Graardor and no altar or door click, so it says
 * nothing about the lap. Tiles here are region-local: world minus (2816, 5312).
 */
export const CAPTURE_P = {
  firstTick: 3729,
  lastTick: 3809,

  /** packet: every attack sequence of each sergeant, by tick. All five ticks apart. */
  attackTicks: {
    strongstack: [3733, 3738, 3743, 3748, 3753, 3758, 3763],
    steelwill: [3730, 3735, 3740, 3745, 3750, 3755, 3760, 3765, 3770, 3775, 3780, 3785],
    grimspike: [3731, 3736, 3741],
  },

  /** packet: where everyone stood for the casts and throws below. */
  tiles: {
    grimspike: [52, 50],
    steelwill: [55, 47],
    /** For the three throws and the first four casts: 2 tiles from Grimspike, 4 from Steelwill. */
    playerFirst: [51, 48],
    /** From tick 3746: 2 tiles from Steelwill. */
    playerSecond: [53, 47],
  },

  /**
   * packet: `map_projanim` for Steelwill's spell (spot animation 1217) on all 12 casts, and the
   * graphics sent with each cast: 1216 on him at height 30, and 85 (failed spell) on the player at
   * height 124, delayed to the projectile's end time. No hitsplat followed any of the 12.
   */
  spell: {
    startCycles: 30,
    endCyclesByDistance: { 2: 66, 4: 86 },
    slope: 16,
    startOffset: 64,
    startHeight: 90,
    endHeight: 124,
    casterGraphic: { spotAnimId: 1216, height: 30 },
    failedGraphic: { spotAnimId: 85, height: 124 },
  },

  /** packet: `map_projanim` for Grimspike's axe (1220) on all 3 throws, with 1219 on him. Distance 2 only. */
  axe: {
    startCycles: 30,
    endCyclesByDistance: { 2: 56 },
    slope: 15,
    startOffset: 11,
    startHeight: 120,
    endHeight: 146,
    casterGraphic: { spotAnimId: 1219, height: 0 },
  },

  /**
   * packet: the three throws. Each lands one tick after its launch. Thrown into Protect from Melee
   * it hit 11; thrown into Protect from Missiles it showed a zero hitsplat, though the prayer had
   * been switched to Protect from Melee by the landing tick. The last was thrown on the tick
   * Grimspike's health reached zero and still landed.
   */
  throws: [
    { launchTick: 3731, landTick: 3732, prayerAtLaunch: 'melee', prayerAtLanding: 'melee', hitsplat: 11 },
    { launchTick: 3736, landTick: 3737, prayerAtLaunch: 'missiles', prayerAtLanding: 'melee', hitsplat: 0 },
    { launchTick: 3741, landTick: 3742, prayerAtLaunch: 'missiles', prayerAtLanding: 'melee', hitsplat: 0 },
  ],

  /**
   * packet: Protect from Magic was on at the end of every cast tick. Eight of the twelve spells
   * landed with Protect from Melee on instead, and still showed the failed-spell graphic and no
   * hitsplat: the result is decided on the cast tick.
   */
  castsUnderProtectFromMagic: 12,
  castsLandingAfterPrayerSwitch: 8,

  /** packet: each of Strongstack's 7 swings put a zero hitsplat on the player that same tick, under Protect from Melee. */
  swingsResolvedOnSwingTick: 7,

  /**
   * packet: the death sequence and the tick the NPC is removed, four ticks apart each time.
   * Steelwill's next cast was due on 3790; the player's hit killed him on 3790 and he did not cast.
   */
  deaths: {
    grimspike: { deathSequenceTick: 3742, removedTick: 3746 },
    strongstack: { deathSequenceTick: 3766, removedTick: 3770 },
    steelwill: { deathSequenceTick: 3790, removedTick: 3794, attackDueTick: 3790 },
  },

  /**
   * packet: the player's dart (projectile end time 32 + 5 a tile) hit a sergeant two ticks after it
   * was fired from 1 or 2 tiles, on every attack whose hit can be paired: `1 + floor(endTime / 30)`,
   * the shared rule for a player's hit onto an NPC.
   */
  playerDartHitDelayTicks: 2,
} as const;
