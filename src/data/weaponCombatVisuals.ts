import { isAmmoCompatible } from '../core/combat/ammoCompatibility';
import type { WeaponMotion } from '../core/combat/attackTypes';
import { findWeaponCategoryKey } from '../types/attackStyles';
import { findEquipmentCatalogItem, getCanonicalEquipmentItemId } from './equipmentCatalog';
import { getEquipmentCombatBaseId } from './equipmentCombatFamilies';
import { SEEKING_ARROWS } from './seekingArrows';
import { getWeaponAnimationSetWithFallbacks } from './weaponAnimations';
import { WEAPON_COMBAT_VISUALS, type WeaponCombatVisuals } from './weaponCombatVisuals.generated';

// The geheur/weapon-animation-replacer data reports startHeight=400 for Tumeken's shadow;
// do not restore it. rsmod's handwritten server definitions (ISC, rev fa13b3f,
// `ProjAnimBuilds`) define tumekens_shadow startHeight=250,
// which places the projectile near the staff tip during the cast animation. The same
// generated data's castSpotanimHeight=92 is also contradicted: all 69 captured casts of
// tumekens_shadow_casting send no height field at all, i.e. 0.
const VISUAL_OVERRIDES: Record<number, Partial<WeaponCombatVisuals>> = {
  // 72/72 bolt launches in capture inferno-waves-69-zuk-packet-data.txt (e.g. :2984) leave at 155 and
  // land at 146; the generic bolt row's 172/144 is not observed. The Zuk capture's crossbow is the
  // rune crossbow its preset in `playerPresets.ts` opens on.
  9185: { projectileStartHeight: 155, projectileEndHeight: 146 },
  // The weapon sweep capture (tick 1018): the crossbow reload clip and the same bolt heights.
  11785: {
    attackAnimation: 7552,
    projectileStartHeight: 155,
    projectileEndHeight: 146,
    sourceName: 'Armadyl crossbow normal shot',
  },
  // Blowpipe, not hand-thrown darts: capture inferno-waves-69-zuk-packet-data.txt:18827.
  12926: { attackAnimation: 5061, projectileStartHeight: 142, projectileEndHeight: 146 },
  28688: { attackAnimation: 10656, projectileStartHeight: 142, projectileEndHeight: 146 },
  // RuneLite gameval SpotanimID.SANGUINESTI_STAFF_{CASTING,TRAVEL,IMPACT}_JUSTICIAR.
  25731: { castSpotanim: 1900, projectileId: 1899, hitSpotanim: 1901 },
  27275: { projectileStartHeight: 250, castSpotanimHeight: 0 },

  // The generated ranged rows carry placeholder 172/144 projectile heights. Captures give
  // the real muzzle and impact heights, but only where the projectile id identifies the
  // firer unambiguously. `crossbowbolt_travel` and `black_chinchompa_grenade` (see
  // `chinchompaVisuals`) qualify; dart projanims do not, because the blowpipe fires the same
  // ids as hand-thrown darts (see `zukWeaponCombatProfiles.test.ts`, which pins hand-thrown
  // darts to 163/146). Only player-fired shots (those whose `target` is an NPC) are counted.
  // Observed in game (community encounter recordings): the Zaryte crossbow's bolt leaves higher than
  // the others', at 177 (220/220 shots and 31/31 specs; its start offset is in `weaponCombatData.ts`),
  // and the Dragon hunter crossbow's at the bolt's usual 155 (80/80 shots); both land at 146.
  26374: { projectileStartHeight: 177, projectileEndHeight: 146 },
  21012: { projectileStartHeight: 155, projectileEndHeight: 146 },
  // Burning claws: the generated row carries the SPECIAL's 11140/2814 in the ordinary-attack
  // fields, so every auto was firing the spec's spotanim. Both are named `..._spec` in
  // capture burning-claws-special-attack-packet-data.txt:56-58. Observed in game, the
  // ordinary swing has no spotanim and animates 393 (slash) / 1067 (lunge) — that per-style pair
  // lives in `weaponAnimations.ts`, and 393 here is only the fallback for a kind that map misses.
  29577: { attackAnimation: 393, castSpotanim: -1, sourceName: 'Burning claws ordinary swing' },
};

/**
 * The powered Accursed sceptre's own attack, four casts in the weapon sweep capture (ticks 517-529):
 * capture weapon-attacks-sgs-elder-maul-burning-claws-tbow-emberlight-accursed-sceptre-ghrazi-rapier-dragon-claws-scythe-bowfa-whip-tentacle-dhl-zspear-hasta-dscim-ags-zgs-voidwaker-dragon-pickaxe-packet-data.txt
 * No impact graphic: every captured cast splashed, the cache names none for it, and a landed Condemn
 * (four Yama captures) shows none either.
 */
const ACCURSED_SCEPTRE_VISUALS: WeaponCombatVisuals = {
  attackAnimation: 1167,
  castSpotanim: -1,
  castSpotanimHeight: 0,
  projectileId: 2337,
  projectileStartHeight: 120,
  projectileEndHeight: 92,
  projectileSlope: 10,
  projectileStartDelay: 46,
  hitSpotanim: -1,
  hitSpotanimHeight: 0,
};

/** Condemn: the sweep capture's tick 545 and all four Yama captures (e.g. capture yama_forfeit_breath.txt:118). */
const CONDEMN_VISUALS: WeaponCombatVisuals = {
  attackAnimation: 9961,
  castSpotanim: 2338,
  castSpotanimHeight: 98,
  projectileId: 2339,
  projectileStartHeight: 180,
  projectileEndHeight: 92,
  projectileSlope: 10,
  projectileStartDelay: 50,
  hitSpotanim: -1,
  hitSpotanimHeight: 0,
};

/**
 * Hand-thrown ammo shares one launch profile. rsmod (ISC, rev fa13b3f) `ProjAnimBuilds`
 * defines `thrown` as startHeight 163 / endHeight 146, identical to its `arrow` profile;
 * 2004Scape (MIT, rev 647886c) `player_ranged.rs2` passes 40/36 in that revision's 1/32-tile
 * units, which is the same value at coarser resolution (x4 = 160/144).
 *
 * The generated rows carry geheur's 172/144 here, which our own generated data already
 * contradicts: every arrow the generator resolved emits 163/146. Bolts use the narrower
 * `bolt` profile (155/146) and the blowpipes keep their captured 142/146 muzzle, so neither
 * appears below.
 */
const THROWN_LAUNCH_PROFILE = { projectileStartHeight: 163, projectileEndHeight: 146 } as const;
const THROWN_LAUNCH_PROFILE_IDS: readonly number[] = [
  732, // Holy water
  800,
  801,
  802,
  803,
  804,
  805,
  20849, // thrownaxes
  806,
  807,
  808,
  809,
  810,
  811,
  3093,
  11230,
  25849, // darts
  825,
  826,
  827,
  828,
  829,
  830,
  19484,
  21318, // javelins
  863,
  864,
  865,
  866,
  867,
  868,
  869,
  22804,
  22808, // knives
  6522, // Toktz-xil-ul
];
for (const id of THROWN_LAUNCH_PROFILE_IDS) {
  // Any explicit entry above wins: this only supplies the launch heights.
  VISUAL_OVERRIDES[id] = { ...THROWN_LAUNCH_PROFILE, ...VISUAL_OVERRIDES[id] };
}

/**
 * The tridents, three casts each on every style in
 * capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt
 * (swamp ticks 624-632, seas 641-651): cast graphic at height 92, `projanim starttime=51, angle=16,
 * startheight=92, endheight=60`, and the impact graphic at height 92, not the generated row's 60.
 * The seas' full (11905) and partly charged (11907) ids are one item; the generated table has a row
 * for 11907 only. The (e) tridents (22288, 22292) differ only in charge capacity (user-confirmed), so
 * they share their base trident's visuals.
 */
function tridentVisuals(castSpotanim: number, projectileId: number, hitSpotanim: number): WeaponCombatVisuals {
  return {
    attackAnimation: 11430,
    castSpotanim,
    castSpotanimHeight: 92,
    projectileId,
    projectileStartHeight: 92,
    projectileEndHeight: 60,
    projectileSlope: 16,
    projectileStartDelay: 51,
    hitSpotanim,
    hitSpotanimHeight: 92,
  };
}
const TRIDENT_OF_THE_SEAS_VISUALS = tridentVisuals(1251, 1252, 1253);
const TRIDENT_OF_THE_SWAMP_VISUALS = tridentVisuals(665, 1040, 1042);

/**
 * The Dawnbringer, by RuneLite gameval SpotanimID.DAWNBRINGER_{CASTING,PROJECTILE,IMPACT} and their
 * `_SPEC` copies for Pulsate (commit 31bc6440), observed in game (community encounter recordings):
 * the built-in cast and Pulsate share the clip, heights and flight, and the impact shows only when the
 * projectile lands. The flight is the ordinary spell's (`PROJ_ANIM_TIMINGS.magic_spell`).
 * docs/research/dawnbringer.md.
 */
function dawnbringerVisuals(castSpotanim: number, projectileId: number, hitSpotanim: number): WeaponCombatVisuals {
  return {
    attackAnimation: 1167,
    castSpotanim,
    castSpotanimHeight: 92,
    projectileId,
    projectileStartHeight: 92,
    projectileEndHeight: 60,
    projectileSlope: 16,
    projectileStartDelay: 51,
    hitSpotanim,
    hitSpotanimHeight: 60,
  };
}

/**
 * Every black chinchompa throw in capture inferno-waves-(35ish)-to-68-packet-data.txt (e.g.
 * :4665-4686) plays `human_chinchompa_attack_pvn` (7618) and fires `black_chinchompa_grenade` at
 * `starttime=21, angle=15, progress=11, startheight=163, endheight=146`; the primary target alone
 * shows `firewave_impact` (157) at `height=92`, delayed to the projectile's `endtime`.
 *
 * The grey and red throws are not captured. Their grenades are RuneLite gameval
 * `SpotanimID.CHINCHOMPA_GRENADE` (908) and `BIG_CHINCHOMPA_GRENADE` (909), the red taken to be
 * the "big" one by name alone; everything else is assumed to match the black throw.
 */
function chinchompaVisuals(projectileId: number): WeaponCombatVisuals {
  return {
    attackAnimation: 7618,
    castSpotanim: -1,
    castSpotanimHeight: 0,
    projectileId,
    projectileStartHeight: 163,
    projectileEndHeight: 146,
    projectileSlope: 15,
    projectileStartDelay: 21,
    hitSpotanim: 157,
    hitSpotanimHeight: 92,
  };
}

// 124/124 Venator shots across the three Colosseum wave captures, before and after the bow's 19 August
// 2026 update alike, play 9858 and set launch graphic 2289 on the player, then fire 2291 at starttime
// 31, angle 255, progress 11, heights 156/146 (e.g. capture colosseum-no-sol-packet-data.txt,
// tick 1461), whatever arrow is loaded.
const VENATOR_BOW_VISUALS: WeaponCombatVisuals = {
  attackAnimation: 9858,
  castSpotanim: 2289,
  castSpotanimHeight: 0,
  projectileId: 2291,
  projectileStartHeight: 156,
  projectileEndHeight: 146,
  projectileSlope: 255,
  projectileStartDelay: 31,
  hitSpotanim: -1,
  hitSpotanimHeight: 0,
  sourceName: 'Venator bow',
};

/**
 * The Webweaver bow's own arrow, which no recording shows, so assumed: RuneLite gameval (commit
 * 31bc6440) SpotanimID.WILD_CAVE_BOW_ARROW_TRAVEL02/_LAUNCH02, flown as every launched arrow here
 * (the Twisted bow's dragon arrow). Why that pair: docs/research/webweaver-bow.md#visuals-and-sounds.
 */
const WEBWEAVER_BOW_VISUALS: WeaponCombatVisuals = {
  attackAnimation: 426,
  castSpotanim: 2283,
  castSpotanimHeight: 96,
  projectileId: 2282,
  projectileStartHeight: 163,
  projectileEndHeight: 146,
  projectileSlope: 15,
  projectileStartDelay: 41,
  hitSpotanim: -1,
  hitSpotanimHeight: 0,
  sourceName: 'Webweaver bow',
};

/** Looked up by exact id first, then by the family base, so a cosmetic variant can differ. */
const PACKET_CAPTURED_VISUALS: Record<number, WeaponCombatVisuals> = {
  11905: TRIDENT_OF_THE_SEAS_VISUALS,
  11907: TRIDENT_OF_THE_SEAS_VISUALS,
  22288: TRIDENT_OF_THE_SEAS_VISUALS,
  12899: TRIDENT_OF_THE_SWAMP_VISUALS,
  22292: TRIDENT_OF_THE_SWAMP_VISUALS,
  27665: ACCURSED_SCEPTRE_VISUALS,
  10033: chinchompaVisuals(908),
  10034: chinchompaVisuals(909),
  11959: chinchompaVisuals(1272),
  29000: {
    attackAnimation: 11057,
    castSpotanim: -1,
    castSpotanimHeight: 0,
    projectileId: 2795,
    projectileStartHeight: 163,
    projectileEndHeight: 146,
    projectileSlope: 15,
    projectileStartDelay: 41,
    hitSpotanim: -1,
    hitSpotanimHeight: 0,
    sourceName: 'Eclipse atlatl',
  },
  27610: VENATOR_BOW_VISUALS,
  // The Echo kit's own arrow: "now has a unique projectile animation" (/w/Echo_venator_bow § Changes,
  // 22 January 2025, rev 15418400), RuneLite gameval SpotanimID.LEAGUE_5_VENTATOR_PROJ = 3201 (commit
  // 31bc6440). Everything else is the plain bow's shot, which no public source distinguishes.
  30434: { ...VENATOR_BOW_VISUALS, projectileId: 3201, sourceName: 'Echo venator bow' },
  22516: dawnbringerVisuals(1543, 1544, 1545),
  27655: WEBWEAVER_BOW_VISUALS,
};

// capture blowpipe-spec-bowfa-attacks-packet-data.txt:65-75.
function bowfaVisuals(castSpotanim: number, projectileId: number): WeaponCombatVisuals {
  return {
    attackAnimation: 426,
    castSpotanim,
    castSpotanimHeight: 96,
    projectileId,
    projectileStartHeight: 163,
    projectileEndHeight: 146,
    projectileSlope: 15,
    projectileStartDelay: 41,
    hitSpotanim: -1,
    hitSpotanimHeight: 0,
  };
}

// RuneLite gameval ItemID.BOW_OF_FAERDHINEN_* and SpotanimID.SP_ATTACK_ARROW_{LAUNCH,TRAVEL}_FAERDHINEN_*.
// Match clan names, not generated sourceName or numeric offsets: the generated rows are shifted.
const BOWFA_VISUALS: Readonly<Record<number, WeaponCombatVisuals>> = {
  25865: bowfaVisuals(1888, 1887),
  25867: bowfaVisuals(1923, 1922),
  25884: bowfaVisuals(1925, 1924),
  25886: bowfaVisuals(1927, 1926),
  25888: bowfaVisuals(1929, 1928),
  25890: bowfaVisuals(1931, 1930),
  25892: bowfaVisuals(1933, 1932),
  25896: bowfaVisuals(1935, 1934),
};

// Plain: inferno-waves-69-zuk-packet-data.txt:18641; ornament: blowpipe-spec-bowfa-attacks-packet-data.txt:20-24.
function blowpipeSpecialVisuals(attackAnimation: number, projectileId: number): WeaponCombatVisuals {
  return {
    attackAnimation,
    castSpotanim: -1,
    castSpotanimHeight: 0,
    projectileId,
    projectileStartHeight: 142,
    projectileEndHeight: 146,
    projectileSlope: 15,
    projectileStartDelay: 32,
    hitSpotanim: -1,
    hitSpotanimHeight: 0,
  };
}

const BLOWPIPE_SPECIAL_VISUALS: Readonly<Record<number, WeaponCombatVisuals>> = {
  12926: blowpipeSpecialVisuals(5061, 1043),
  28688: blowpipeSpecialVisuals(10656, 2599),
};

/**
 * Tonalztics of Ralos, charged (the uncharged glaive is not offered), by RuneLite gameval name (commit
 * 31bc6440): AnimationID HUMAN_GLAIVE_RALOS01_CHARGED_{THROW,SPECIAL}, SpotanimID
 * VFX_GLAIVE_CHARGED_{REGULAR,SPECIAL} on the player, and PROJANIM_GLAIVE_01_{REGULAR,SPECIAL} in
 * flight; the `01` glaive is the charged one by its cache models. Observed in game (community
 * encounter recordings), the throw and Division alike. Their start offsets and arrivals are in
 * `weaponCombatData.ts`. The impact graphics (VFX_GLAIVE_01_IMPACT_*) are left out for want of a
 * height. docs/research/armadyl-zaryte-crossbows-tonalztics.md.
 */
const TONALZTICS_ID = 28922;
const TONALZTICS_THROW_VISUALS: WeaponCombatVisuals = {
  attackAnimation: 10923,
  castSpotanim: 2734,
  castSpotanimHeight: 0,
  projectileId: 2729,
  projectileStartHeight: 120,
  projectileEndHeight: 124,
  projectileSlope: 255,
  projectileStartDelay: 24,
  hitSpotanim: -1,
  hitSpotanimHeight: 0,
};
const TONALZTICS_DIVISION_VISUALS: WeaponCombatVisuals = {
  attackAnimation: 10914,
  castSpotanim: 2725,
  castSpotanimHeight: 0,
  projectileId: 2727,
  projectileStartHeight: 151,
  projectileEndHeight: 124,
  projectileSlope: 255,
  projectileStartDelay: 36,
  hitSpotanim: -1,
  hitSpotanimHeight: 0,
};

/**
 * The bolt a crossbow special fires in place of the loaded one, whose shot is otherwise unchanged:
 * RuneLite gameval SpotanimID.ACB_SPECIALATTACK and ZCB_SPECIALATTACK (commit 31bc6440). Observed in
 * game (community encounter recordings) on 6/6 Armadyl Eyes and 31/31 Evokes, with the weapon's own
 * animation, heights and slope; only the flight time differs (`weaponCombatData.ts`).
 */
const SPECIAL_BOLT_PROJECTILE_IDS: Readonly<Record<number, number>> = {
  11785: 301,
  26374: 1995,
};

/** What a special attack draws in place of the weapon's ordinary shot. */
const SPECIAL_ATTACK_VISUALS: Readonly<Record<number, WeaponCombatVisuals>> = {
  ...BLOWPIPE_SPECIAL_VISUALS,
  [TONALZTICS_ID]: TONALZTICS_DIVISION_VISUALS,
  27665: CONDEMN_VISUALS,
  27679: CONDEMN_VISUALS,
  27676: CONDEMN_VISUALS,
  22516: dawnbringerVisuals(1546, 1547, 1548),
  // 10/10 specs across capture yama-contract-of-sensory-clouding-*.txt, e.g.
  // yama-contract-of-sensory-clouding-packet-data-1(incomplete).txt:17187-17194.
  29591: {
    attackAnimation: 11133,
    castSpotanim: 2806,
    castSpotanimHeight: 0,
    projectileId: 2807,
    projectileStartHeight: 160,
    projectileEndHeight: 146,
    projectileSlope: 255,
    projectileStartDelay: 46,
    hitSpotanim: 2908,
    hitSpotanimHeight: 0,
  },
  // Swarm fires no arrow and has no impact graphic, observed in game (community encounter
  // recordings): its only graphic is the player's FX_WEBWEAVER01_LAUNCH_SPOTANIM (2354), from the
  // registry. docs/research/webweaver-bow.md#visuals-and-sounds.
  27655: { ...WEBWEAVER_BOW_VISUALS, attackAnimation: 9964, castSpotanim: -1, castSpotanimHeight: 0, projectileId: -1 },
};

function meleeMotionVisuals(attackAnimation: number, castSpotanim: number): WeaponCombatVisuals {
  return {
    attackAnimation,
    castSpotanim,
    castSpotanimHeight: 0,
    projectileId: -1,
    projectileStartHeight: 0,
    projectileEndHeight: 0,
    projectileSlope: 0,
    projectileStartDelay: 0,
    hitSpotanim: -1,
    hitSpotanimHeight: 0,
  };
}

/**
 * The Obligator's swings (`WeaponMotion`), body type A's: RuneLite gameval SpotanimID
 * VFX_OBLIGATOR_CHARGED_THRUST_MALE (4423) on the player with every charged Thrust, observed in game
 * (community encounter recordings) at height 0; Smash shows none (docs/research/fractured-archive-weapons.md).
 * The _FEMALE graphics (4425, 4426) are body type B's and not drawn.
 */
const OBLIGATOR_MOTION_VISUALS: Readonly<Record<number, Readonly<Partial<Record<WeaponMotion, WeaponCombatVisuals>>>>> =
  {
    34715: { thrust: meleeMotionVisuals(15123, 4423), smash: meleeMotionVisuals(15122, -1) },
  };

const ASCENSION_CROSSBOWS_ID = 34681;
/**
 * The bolt each ascension bolt flies as, by RuneLite gameval SpotanimID (commit 31bc6440):
 * ASCENSION_CROSSBOWBOLT_TRAVEL (4437), _ONYX_TRAVEL (4438) and _DIAMOND_TRAVEL (4439), each gem's
 * enchanted bolt sharing its tip's. Only diamond ascension bolts (e) are observed; the other bolts
 * are by name.
 */
const ASCENSION_BOLT_TRAVEL = 4437;
const ASCENSION_BOLT_PROJECTILES: ReadonlyMap<number, number> = new Map([
  [34684, ASCENSION_BOLT_TRAVEL],
  [34690, 4439],
  [34696, 4439],
  [34702, 4438],
  [34708, 4438],
]);

/**
 * One ascension crossbows shot: the right crossbow's TFA_HUMAN_ASCENSION_CROSSBOW_FIRE_RIGHT_PVN
 * (15116) launching at 30 or the left's _LEFT_PVN (15114) at 32, both at heights 167/146 and slope 5:
 * observed in game (community encounter recordings), no player graphic. The flights are in
 * `weaponCombatData.ts`. Any other ammunition
 * (which the crossbows cannot fire) draws the plain ascension bolt.
 */
function ascensionCrossbowVisuals(
  ammoId: number | undefined,
  weaponMotion: WeaponMotion | undefined,
): WeaponCombatVisuals {
  const left = weaponMotion === 'left';
  return {
    attackAnimation: left ? 15114 : 15116,
    castSpotanim: -1,
    castSpotanimHeight: 0,
    projectileId: (ammoId === undefined ? undefined : ASCENSION_BOLT_PROJECTILES.get(ammoId)) ?? ASCENSION_BOLT_TRAVEL,
    projectileStartHeight: 167,
    projectileEndHeight: 146,
    projectileSlope: 5,
    projectileStartDelay: left ? 32 : 30,
    hitSpotanim: -1,
    hitSpotanimHeight: 0,
  };
}

export const HANDWRITTEN_WEAPON_COMBAT_VISUALS: readonly Partial<WeaponCombatVisuals>[] = [
  ...Object.values(OBLIGATOR_MOTION_VISUALS).flatMap((byMotion) => Object.values(byMotion)),
  ...[...new Set(ASCENSION_BOLT_PROJECTILES.values())].flatMap((projectileId) => [
    { ...ascensionCrossbowVisuals(undefined, 'right'), projectileId },
    { ...ascensionCrossbowVisuals(undefined, 'left'), projectileId },
  ]),
  ...Object.values(VISUAL_OVERRIDES),
  ...Object.values(PACKET_CAPTURED_VISUALS),
  ...Object.values(BOWFA_VISUALS),
  TONALZTICS_THROW_VISUALS,
  ...Object.values(SPECIAL_ATTACK_VISUALS),
  ...Object.values(SPECIAL_BOLT_PROJECTILE_IDS).map((projectileId) => ({ projectileId })),
];

/**
 * Enchanted dragon bolts, RuneLite gameval ItemID.DRAGON_BOLTS_ENCHANTED_* (commit 31bc6440), have no
 * generated row of their own and fly as plain Dragon bolts (21905): observed in game (community
 * encounter recordings), ruby dragon bolts (e) fire `DRAGON_CROSSBOWBOLT_TRAVEL` (1468) on 117/117
 * Zaryte crossbow shots. The other gems are assumed to match.
 */
const ENCHANTED_DRAGON_BOLT_IDS: ReadonlySet<number> = new Set([
  21932, 21934, 21936, 21938, 21940, 21942, 21944, 21946, 21948, 21950,
]);
const DRAGON_BOLTS_ID = 21905;

// Normal bolt-profile approximation for ordinary RCB/ACB/DHCB shots; the specials' bolts are above.
const GENERIC_BOLT_PROFILE_WEAPON_IDS: ReadonlySet<number> = new Set([9185, 11785, 21012]);

export function getWeaponCombatVisuals(
  weaponId: number | undefined,
  ammoId?: number,
  usingSpecialAttack = false,
  weaponMotion?: WeaponMotion,
): WeaponCombatVisuals | undefined {
  if (weaponId === undefined) return undefined;
  const combatBaseId = getEquipmentCombatBaseId(weaponId);
  const canonicalWeaponId = combatBaseId !== weaponId ? combatBaseId : getCanonicalEquipmentItemId(weaponId);
  // A swing with no motion is the weapon's usual one: the Obligator's Thrust, the right crossbow.
  const obligatorMotions = OBLIGATOR_MOTION_VISUALS[weaponId];
  if (obligatorMotions) return obligatorMotions[weaponMotion === 'smash' ? 'smash' : 'thrust'];
  if (canonicalWeaponId === ASCENSION_CROSSBOWS_ID) return ascensionCrossbowVisuals(ammoId, weaponMotion);
  if (usingSpecialAttack) {
    const special = SPECIAL_ATTACK_VISUALS[weaponId] ?? SPECIAL_ATTACK_VISUALS[canonicalWeaponId];
    if (special) return special;
    const specialBolt = SPECIAL_BOLT_PROJECTILE_IDS[canonicalWeaponId];
    if (specialBolt !== undefined) {
      const shot = getWeaponCombatVisuals(weaponId, ammoId, false);
      return shot && { ...shot, projectileId: specialBolt };
    }
  }
  if (weaponId === TONALZTICS_ID) return TONALZTICS_THROW_VISUALS;
  const isBlowpipe =
    BLOWPIPE_SPECIAL_VISUALS[weaponId] !== undefined || BLOWPIPE_SPECIAL_VISUALS[canonicalWeaponId] !== undefined;
  const bowfa = BOWFA_VISUALS[weaponId] ?? BOWFA_VISUALS[canonicalWeaponId];
  if (bowfa) return bowfa;
  const captured = PACKET_CAPTURED_VISUALS[weaponId] ?? PACKET_CAPTURED_VISUALS[canonicalWeaponId];
  if (captured) return captured;
  const base =
    (combatBaseId === weaponId ? WEAPON_COMBAT_VISUALS[weaponId] : undefined) ??
    WEAPON_COMBAT_VISUALS[canonicalWeaponId] ??
    (GENERIC_BOLT_PROFILE_WEAPON_IDS.has(canonicalWeaponId) ? WEAPON_COMBAT_VISUALS[9144] : undefined);
  const override = VISUAL_OVERRIDES[weaponId] ?? VISUAL_OVERRIDES[canonicalWeaponId];
  if (ammoId !== undefined && !(usingSpecialAttack && canonicalWeaponId === 11235)) {
    const category = findWeaponCategoryKey(weaponId);
    const ammo = findEquipmentCatalogItem(ammoId);
    const usesDart = isBlowpipe && ammo?.category === 'Thrown' && / dart(?:\(|$)/i.test(ammo.name);
    const usesExternalAmmo =
      (category === 'bow' || category === 'crossbow') && isAmmoCompatible(canonicalWeaponId, ammoId);
    if (usesDart || usesExternalAmmo) {
      const visualAmmoId =
        SEEKING_ARROWS[ammoId]?.baseArrowId ?? (ENCHANTED_DRAGON_BOLT_IDS.has(ammoId) ? DRAGON_BOLTS_ID : ammoId);
      const ammoVisuals =
        WEAPON_COMBAT_VISUALS[ammoId] ??
        WEAPON_COMBAT_VISUALS[getCanonicalEquipmentItemId(visualAmmoId)] ??
        (category === 'crossbow' ? WEAPON_COMBAT_VISUALS[9144] : undefined);
      if (!ammoVisuals) return undefined;
      const attackAnimation =
        override?.attackAnimation ??
        base?.attackAnimation ??
        getWeaponAnimationSetWithFallbacks(weaponId).find((set) => set.attack !== undefined)?.attack ??
        ammoVisuals.attackAnimation;
      return { ...ammoVisuals, ...override, attackAnimation };
    }
  }
  if (!base) return undefined;
  return override ? { ...base, ...override } : base;
}

export type CardinalDirection = 'south' | 'north' | 'east' | 'west';

// RuneLite gameval SpotanimID.DRAGON_HALBERD_SPECIAL_{SOUTH,NORTH,EAST,WEST}_<color>, in that order.
const SCYTHE_OF_VITUR_SWEEP_SPOTANIM_IDS = [478, 506, 1172, 1231] as const;
const HOLY_SCYTHE_SWEEP_SPOTANIM_IDS = [1895, 1896, 1897, 1898] as const;
const SANGUINE_SCYTHE_SWEEP_SPOTANIM_IDS = [1891, 1892, 1893, 1894] as const;
const SWEEP_DIRECTION_INDEX: Readonly<Record<CardinalDirection, 0 | 1 | 2 | 3>> = {
  south: 0,
  north: 1,
  east: 2,
  west: 3,
};

/**
 * Keyed by exact item id: the color is the variant. Every captured swing of the "Holy Scythe of
 * Vitur" (named in capture tob-hmt-5-packet-data-3.txt:48340) lays one
 * `map_anim dragon_halberd_special_<dir>_<colour>, delay=20, height=92` on the tile in front of the
 * wielder (1363/1363 swings across the colosseum, inferno, duke, vardorvis and ToB captures), always
 * blue. A red sweep appears only in the run with a "Scythe of Vitur" equipped (capture
 * tob-normal-mage-packet-data-1.txt:15392), and dark red only in the runs with a "Sanguine Scythe of
 * Vitur" (capture tob-hmt-5-packet-data-1(no-maiden).txt:43395).
 */
const MELEE_SWEEP_SPOTANIMS_BY_WEAPON: Readonly<Record<number, readonly [number, number, number, number]>> = {
  22325: SCYTHE_OF_VITUR_SWEEP_SPOTANIM_IDS,
  25736: HOLY_SCYTHE_SWEEP_SPOTANIM_IDS,
  25739: SANGUINE_SCYTHE_SWEEP_SPOTANIM_IDS,
};

const WHITE_HALBERD_SWEEP_SPOTANIM_IDS = [1232, 1233, 1234, 1235] as const;

/**
 * The halberds' Sweep lays the same kind of graphic on the tile in front of the wielder, on the
 * special only, at the swing's own cycle. Observed in game (community encounter recordings): the
 * crystal halberd's white set, at the height of a scythe's sweep (its west graphic is not seen). The
 * dragon halberd's is not observed and is assumed to be the red set its gameval names give it.
 * docs/research/weapon-wiki-gameval-evidence.md#halberds.
 */
const SPECIAL_SWEEP_SPOTANIMS_BY_WEAPON: Readonly<Record<number, readonly [number, number, number, number]>> = {
  23987: WHITE_HALBERD_SWEEP_SPOTANIM_IDS,
  24125: WHITE_HALBERD_SWEEP_SPOTANIM_IDS,
  3204: SCYTHE_OF_VITUR_SWEEP_SPOTANIM_IDS,
  28049: SCYTHE_OF_VITUR_SWEEP_SPOTANIM_IDS,
};

export function getMeleeSweep(
  weaponId: number | undefined,
  direction: CardinalDirection,
  usingSpecialAttack = false,
): { readonly spotAnimId: number; readonly delayCycles: number; readonly height: number } | undefined {
  if (weaponId === undefined) return undefined;
  const special = usingSpecialAttack ? SPECIAL_SWEEP_SPOTANIMS_BY_WEAPON[weaponId] : undefined;
  if (special) return { spotAnimId: special[SWEEP_DIRECTION_INDEX[direction]], delayCycles: 0, height: 92 };
  const spotAnims = MELEE_SWEEP_SPOTANIMS_BY_WEAPON[weaponId];
  if (!spotAnims) return undefined;
  return { spotAnimId: spotAnims[SWEEP_DIRECTION_INDEX[direction]], delayCycles: 20, height: 92 };
}
