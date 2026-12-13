/**
 * General Graardor and his three sergeants: ids, published stats and attack profiles.
 *
 * Sources (docs/encounters/bandos-facts-spec.md):
 * - ids, sizes and base sequences: the cache's NPC types 2215 to 2218;
 * - `gameval` names: RuneLite `runelite-api/src/main/java/net/runelite/api/gameval/{NpcID,AnimationID,
 *   SpotanimID}.java` at `ad6f3aa791099b9bca4447bd0cf86dd1fba6ae72`;
 * - stats, attack speeds and max hits: the OSRS Wiki infoboxes for General Graardor, Sergeant
 *   Strongstack, Sergeant Steelwill and Sergeant Grimspike (retrieved 2026-12-10 and 2026-12-11);
 * - P: a private packet capture of the three sergeants being killed after a Graardor kill
 *   (81 ticks, 3729 to 3809). It has no Graardor and no altar or door click. Not committed.
 * - A-3282 and A-1461: RSProx archive captures 3282 (Grid Master, revision 234: 62 instanced entries,
 *   38 punches, 26 slams, 210 casts, 210 throws) and 1461 (normal mode, revision 224: one entry by
 *   the door, 12 ticks of combat), decoded with RSProx's transcriber at `ff7f31d`. Neither has an
 *   altar click or a ranged attack on Graardor. Not committed.
 */
import type { ProjAnimTiming } from '../../core/combat/hitDelay';

/** NpcID.GODWARS_BANDOS_AVATAR. */
export const GRAARDOR_NPC_ID = 2215;
/** NpcID.GODWARS_SERGEANT_GOBLIN1 to GOBLIN3: Strongstack, Steelwill, Grimspike. */
export const SERGEANT_NPC_IDS = { strongstack: 2216, steelwill: 2217, grimspike: 2218 } as const;

export type SergeantName = keyof typeof SERGEANT_NPC_IDS;
export const SERGEANT_NAMES = ['strongstack', 'steelwill', 'grimspike'] as const satisfies readonly SergeantName[];

/** Cache NPC type 2215: `size=4`. */
export const GRAARDOR_SIZE = 4;

export const GRAARDOR_SEQS = {
  /** AnimationID.GODWARS_BANDOS_READY and GODWARS_BANDOS_WALK: the NPC type's own idle and walk. */
  idle: 7017,
  walk: 7016,
  /** AnimationID.GODWARS_BANDOS_ATTACK: the melee punch. */
  melee: 7018,
  /** AnimationID.GODWARS_BANDOS_RANGED: the ground slam. */
  slam: 7021,
  /** AnimationID.GODWARS_BANDOS_DEATH. */
  death: 7020,
} as const;

export const SERGEANT_SEQS = {
  /** AnimationID.SLICE_SURFACE_GOBLIN_SERGENT_READY and _WALK: NPC types 2216 to 2218's idle and walk. */
  idle: 6153,
  walk: 6152,
  /** AnimationID.SLICE_SURFACE_GOBLIN_SERGENT_ATTACK: Strongstack's swing (P, 7 of 7 swings). */
  melee: 6154,
  /** AnimationID.GODWARS_SERGEANT_GOBLIN2_SONIC: Steelwill's cast (P, 12 of 12 casts). */
  magic: 7071,
  /** AnimationID.GODWARS_SERGEANT_GOBLIN3_RANGED: Grimspike's throw (P, 3 of 3 throws). */
  ranged: 7073,
  /** AnimationID.SLICE_SURFACE_GOBLIN_SERGENT_DEATH (P, all three deaths). */
  death: 6156,
} as const;

/**
 * Spot animations, by RuneLite `gameval` name. All packet-observed
 * (docs/encounters/bandos-facts-spec.md): the sergeants' in P (12 casts, 3 throws) and A-3282 (210
 * and 210), Graardor's in A-3282 (26 slams).
 */
export const BANDOS_SPOTANIMS = {
  /** SpotanimID.GODWARS_BANDOS_PROJ: the slam's projectile (A-3282, 26 of 26 slams). */
  slamProjectile: 1202,
  /**
   * SpotanimID.GODWARS_BANDOS_SPOT: on Graardor himself as he slams, at height 30 (A-3282, 26 of
   * 26). Its cache model (27616) lies 134 to 281 units in front of its anchor, the front edge of a
   * size-4 NPC.
   */
  slamSpot: 1203,
  /**
   * SpotanimID.WINDWAVE_IMPACT: on the player where a slam that hits lands, at height 124, sent on
   * the launch tick and delayed to the projectile's end (A-3282: 14 slams sent it and 10 the failed
   * graphic; on the other 2 a Steelwill cast on the same tick took the player's graphic slot).
   */
  slamImpact: 160,
  /** SpotanimID.GODWARS_GOBLIN2_SONIC_ATTK_SPOT: on Steelwill as he casts, at height 30 (P, 12 of 12 casts). */
  steelwillCast: 1216,
  /** SpotanimID.GODWARS_GOBLIN2_SONIC_ATTK_PROJ: his spell in flight (P, 12 of 12). */
  magicProjectile: 1217,
  /**
   * SpotanimID.EARTHWAVE_IMPACT: on the player where a spell that hits lands, at height 124, sent on
   * the cast tick and delayed to the projectile's end (A-3282, 80 of 80 spells that hit; A-1461, 1
   * of 1). `GODWARS_GOBLIN2_SONIC_IMPACT` (1218) appears in neither capture.
   */
  magicImpact: 166,
  /** SpotanimID.GODWARS_SERGEANT_GOBLIN3_RANGED: on Grimspike as he throws (P, 3 of 3 throws). */
  grimspikeThrow: 1219,
  /** SpotanimID.GODWARS_GOBLIN3_HANDAXE_PROJ: his axe in flight (P, 3 of 3). */
  axeProjectile: 1220,
  /**
   * SpotanimID.FAILEDSPELL_IMPACT: on the player where a failed spell lands, at height 124, with no
   * hitsplat (P, 12 of 12; A-3282, 130 of 130). A slam that fails sends it too, with a zero hitsplat
   * (A-3282, 10 of 10).
   */
  splash: 85,
} as const;

/** One sergeant projectile as the game sends it: the flight timing and how it is drawn. */
export interface SergeantProjectile {
  /** `endTime = delay + lengthAdjustment + stepMultiplier * distance`, in client cycles; `delay` is its start time. */
  readonly timing: ProjAnimTiming;
  /** The packet's `angle`. */
  readonly slope: number;
  readonly startHeight: number;
  readonly endHeight: number;
}

/**
 * Steelwill's spell. Packet-observed: start time 30, angle 16, progress 64, heights 90 to 124, and
 * end time 66 at distance 2 (P, 8 casts), 76 at 3, 86 at 4, 96 at 5 and 106 at 6 (A-3282: 6, 184,
 * 15 and 5; P: 4 at distance 4) and 146 at 10 (A-1461, 2), so 46 + 10 a tile.
 */
export const STEELWILL_SPELL_PROJECTILE: SergeantProjectile = {
  timing: { delay: 30, lengthAdjustment: 16, stepMultiplier: 10, progress: 64 },
  slope: 16,
  startHeight: 90,
  endHeight: 124,
};

/**
 * Grimspike's axe. Packet-observed: start time 30, angle 15, progress 11, heights 120 to 146, and
 * end time 56 at distance 2 (P, 3 throws), 61 at 3 (A-1461, 3), 76 at 6, 81 at 7 and 86 at 8
 * (A-3282, 6, 198 and 6), so 46 + 5 a tile.
 */
export const GRIMSPIKE_AXE_PROJECTILE: SergeantProjectile = {
  timing: { delay: 30, lengthAdjustment: 16, stepMultiplier: 5, progress: 11 },
  slope: 15,
  startHeight: 120,
  endHeight: 146,
};

/** The height Steelwill's cast graphic plays at on him (P). Grimspike's throw graphic has none. */
export const STEELWILL_CAST_GRAPHIC_HEIGHT = 30;
/**
 * The height a result graphic plays at on the player: the failed-spell graphic (P, A-3282), the
 * spell's landed-hit graphic and the slam's (A-3282). All packet-observed.
 */
export const BANDOS_IMPACT_GRAPHIC_HEIGHT = 124;

/**
 * Graardor's slam projectile as the game sends it (A-3282, 26 of 26 slams, and K12's 4 in normal
 * mode): start time 31, end time 70, progress 200, heights 0 to 0. Its source is the tile of his
 * middle four nearest the target (`graardorSlamSource`). The packet's angle differed from slam to
 * slam, 8 to 23, with the geometry unchanged; the simulator draws every slam at A-3282's median, 16.
 * An end time of 70 puts the hit two ticks after the launch, as each captured slam's hitsplat was.
 */
export const GRAARDOR_SLAM_PROJECTILE = {
  startCycles: 31,
  endCycles: 70,
  slope: 16,
  startOffset: 200,
  startHeight: 0,
  endHeight: 0,
} as const;
/** The height his own slam graphic plays at on him (A-3282, 26 of 26). */
export const GRAARDOR_SLAM_SPOT_HEIGHT = 30;

/**
 * Hitpoints, combat levels and bonuses for all four NPCs are their Wiki infobox rows in
 * `src/data/osrs/monsters.json`, read through `getMonsterFormulaStats`. The constants here are what
 * that table does not carry.
 *
 * Wiki infobox, General Graardor: attack speed 6.
 */
export const GRAARDOR_ATTACK_SPEED = 6;
/** Wiki: melee up to 60; the slam hits 15 to 35 when it lands. */
export const GRAARDOR_MELEE_MAX_HIT = 60;
export const GRAARDOR_SLAM_MIN_HIT = 15;
export const GRAARDOR_SLAM_MAX_HIT = 35;
/** Wiki (General Graardor, citing a 2016 Jagex statement): melee two attacks in three, the slam one. */
export const GRAARDOR_MELEE_WEIGHT = 2;
export const GRAARDOR_SLAM_WEIGHT = 1;
/**
 * The slam lands two ticks after its launch: packet-observed (A-3282, 22 of 22 slams with nothing
 * else landing on that tick), and what its projectile's end time of 70 cycles gives.
 */
export const GRAARDOR_SLAM_IMPACT_TICKS = 2;

export interface SergeantProfile {
  readonly npcTypeId: number;
  /** Tiles of reach the sergeant attacks from, and walks until he has. */
  readonly attackRange: number;
  /** Wiki infobox max hit. */
  readonly maxHit: number;
}

/** Wiki infoboxes: every sergeant attacks every 5 ticks. */
export const SERGEANT_ATTACK_SPEED = 5;
/** Steelwill casts and Grimspike throws from up to 10 tiles (packet: K12 has both from 10; A-1461 a cast as he steps from 11 to 10). */
export const SERGEANT_MISSILE_RANGE = 10;

export const SERGEANT_PROFILES: Readonly<Record<SergeantName, SergeantProfile>> = {
  strongstack: { npcTypeId: SERGEANT_NPC_IDS.strongstack, attackRange: 1, maxHit: 15 },
  steelwill: { npcTypeId: SERGEANT_NPC_IDS.steelwill, attackRange: SERGEANT_MISSILE_RANGE, maxHit: 15 },
  grimspike: { npcTypeId: SERGEANT_NPC_IDS.grimspike, attackRange: SERGEANT_MISSILE_RANGE, maxHit: 21 },
};
