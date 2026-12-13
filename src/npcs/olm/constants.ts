/**
 * Authoritative OpenRS2 cache 2772 IDs for the Great Olm (Chambers of Xeric).
 *
 * Citations:
 * - OSRS Wiki: /w/Great_Olm, /w/Chambers_of_Xeric/Strategies#Great_Olm
 * - OpenRS2 cache 2772 (build 242): Map square 50,89 (region 12889), NPCs 7520/7553-7555,
 *   LOCs 29880-29888 and 30032-30034, Sequences 7334-7383, SpotAnims 1338-1346/1354-1359/1363/1447.
 */

export const OLM_RIGHT_CLAW_NPC_ID = 7553;
export const OLM_HEAD_NPC_ID = 7554;
export const OLM_LEFT_CLAW_NPC_ID = 7555;
/** Olmlet pet NPC (visible model 32697) used for the encounter picker portrait since 7554 is an invisible clickbox. */
export const OLMLET_NPC_ID = 7520;

/**
 * The bar over a P3 hand that is down: an NPC with no name, the claws' clickbox model and no options
 * (cache 2772), `7556` over the Mage (right) hand and `7557` over the Melee (left) hand (recordings).
 */
export const OLM_RIGHT_CLAW_REGEN_NPC_ID = 7556;
export const OLM_LEFT_CLAW_REGEN_NPC_ID = 7557;

export const OLM_HEAD_ACTOR_ID = 'olm-head';
export const OLM_LEFT_CLAW_ACTOR_ID = 'olm-left-claw';
export const OLM_RIGHT_CLAW_ACTOR_ID = 'olm-right-claw';
export const OLM_LEFT_CLAW_REGEN_ACTOR_ID = 'olm-left-claw-regen';
export const OLM_RIGHT_CLAW_REGEN_ACTOR_ID = 'olm-right-claw-regen';

export const OLM_SIZE = 5;

/** Animated wall-pocket LOCs in region 12889 (size 5x8, rotated 1 East / 3 West). */
export const OLM_HEAD_HIDDEN_LOC_ID = 29880;
export const OLM_HEAD_ACTIVE_LOC_ID = 29881;
export const OLM_HEAD_EMPTY_LOC_ID = 29882;

export const OLM_LEFT_CLAW_HIDDEN_LOC_ID = 29883;
export const OLM_LEFT_CLAW_ACTIVE_LOC_ID = 29884;
export const OLM_LEFT_CLAW_EMPTY_LOC_ID = 29885;

export const OLM_RIGHT_CLAW_HIDDEN_LOC_ID = 29886;
export const OLM_RIGHT_CLAW_ACTIVE_LOC_ID = 29887;
export const OLM_RIGHT_CLAW_EMPTY_LOC_ID = 29888;

/** Floor hazard LOCs placed dynamically during the encounter. */
export const OLM_ACID_POOL_LOC_ID = 30032;
export const OLM_SMALL_CRYSTALS_LOC_ID = 30033;
/** The crystal blocking the exit north of the room, which shatters at the Great Olm's death. */
export const OLM_EXIT_CRYSTAL_LOC_ID = 30018;
/** The crystal on the chest's tile (`OLM_CHEST_TILE`) until the exit is open. */
export const OLM_CHEST_CRYSTAL_LOC_ID = 30027;
/** The Ancient chest that takes its place (shown only: no loot). */
export const OLM_ANCIENT_CHEST_LOC_ID = 30028;
export const OLM_LARGE_CRYSTALS_LOC_ID = 30034;

/**
 * Verified OpenRS2 cache 2772 sequences for Great Olm's LOC meshes.
 *
 * Facing labels use the player-perspective / solo-guide convention:
 * - `left`  = Mage hand side (player's left / Olm's anatomical right)
 * - `right` = Melee hand side (player's right / Olm's anatomical left)
 *
 * Normal head sequences (7336..7347) order `left` before `right`, while empowered head
 * sequences (7371..7382) swap the order (`right` before `left`).
 */
export const OLM_SEQS = {
  headNormal: {
    hidden: 7334,
    rise: 7335,
    idleMiddle: 7336,
    idleLeft: 7337,
    idleRight: 7338,
    turnMiddleToLeft: 7339,
    turnLeftToMiddle: 7340,
    turnMiddleToRight: 7341,
    turnRightToMiddle: 7342,
    turnRightToLeft: 7343,
    turnLeftToRight: 7344,
    attackMiddle: 7345,
    attackLeft: 7346,
    attackRight: 7347,
    fall: 7348,
  },
  headEmpowered: {
    rise: 7383,
    idleMiddle: 7374,
    idleRight: 7375,
    idleLeft: 7376,
    turnMiddleToRight: 7377,
    turnRightToMiddle: 7378,
    turnRightToLeft: 7379,
    turnLeftToRight: 7380,
    turnMiddleToLeft: 7381,
    turnLeftToMiddle: 7382,
    attackMiddle: 7371,
    attackRight: 7372,
    attackLeft: 7373,
    fall: 7348,
  },
  leftClaw: {
    hidden: 7353,
    rise: 7354,
    idle: 7355,
    crystalBurstSpec: 7356,
    autoHealSpec: 7357,
    lightningSpec: 7358,
    portalsSpec: 7359,
    clench: 7360,
    clenchedIdle: 7361,
    unclench: 7362,
    crippleFromOpen: 7363,
    crippleFromClench: 7364,
    crippledIdle: 7365,
    crystalBurstSoloSpec: 7366,
    autoHealSoloSpec: 7367,
    lightningSoloSpec: 7368,
    portalsSoloSpec: 7369,
    fall: 7370,
  },
  rightClaw: {
    hidden: 7349,
    rise: 7350,
    idle: 7351,
    fall: 7352,
  },
  /** The exit crystal (`OLM_EXIT_CRYSTAL_LOC_ID`) shattering. */
  exitCrystal: {
    shatter: 7506,
  },
} as const;

/**
 * The player's knockback as a Crystal Burst shoves them off its tile (`agilityarena_player_spikedback`;
 * RSProx, every recorded shove). A `_SEQ` constant so `scripts/trim-cache.ts` keeps it.
 */
export const OLM_CRYSTAL_BURST_SHOVE_SEQ = 1114;

export const OLM_SPOTANIMS = {
  /**
   * `raids_olm_central_shattercrystal`: a Crystal Burst tile's shatter as its large crystal goes
   * (cache 2772: model 27229, seq 7502).
   */
  crystalBurstShatter: 1338,
  magicAuto: 1339,
  rangeAuto: 1340,
  magicSphere: 1341,
  magicSphereHit: 1342,
  rangeSphere: 1343,
  rangeSphereHit: 1344,
  meleeSphere: 1345,
  meleeSphereHit: 1346,
  acidSpit: 1354,
  healSpit: 1355,
  lightning: 1356,
  /** Projectile spotanim for ambient/transition ceiling crystals. */
  fallingCrystal: 1357,
  fallingCrystalShatter: 1358,
  portalWhite: 1359,
  lifeSiphonPool: 1363,
  crystalShadow: 1447,
  /** On a player struck by Life Siphon (recordings: height 124). */
  lifeSiphonHit: 147,
  /** A missed magic auto's splash on the player, as the auto arrives (the shared spell splash). */
  magicSplash: 85,
  /** On the exit crystal as it shatters at the Great Olm's death. */
  exitCrystalShatter: 1337,
} as const;

export const OLM_SPOT_ANIM_IDS: readonly number[] = Object.values(OLM_SPOTANIMS);
