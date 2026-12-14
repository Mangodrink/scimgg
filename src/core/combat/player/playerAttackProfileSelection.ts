import { getCanonicalEquipmentItemId } from '../../../data/equipmentCatalog';
import { getEquipmentCombatBaseId } from '../../../data/equipmentCombatFamilies';
import { getSpellCastInfo } from '../../../data/spellCatalog';
import type { CombatStyle } from '../../../types/attackStyles';
import type { ResolvedAttackResources } from '../attackResources';
import type { WeaponMotion } from '../attackTypes';
import { CALC_GAPS } from '../combatGaps';
import type { CombatFormulaStyle } from '../formulas';
import type {
  AccuracyBranchProfile,
  AllMissOutcomeProfile,
  FormulaAccuracyProfile,
  FormulaRatio,
  FractionBound,
  HitRollProfile,
  MaxHitProfile,
  PlayerAttackProfile,
} from '../playerAttackProfiles';
import type { NonEmptyReadonlyArray } from '../playerAttackTypes';
import { isAscensionCrossbows } from './ascensionCrossbows';
import { chinchompaFuseAccuracy } from './chinchompa';
import { isObligator, obligatorDamageRolls, obligatorLargeTargetBonus } from './obligator';
import { SANGUINESTI_PROC_CHANCE, SANGUINESTI_PROC_DAMAGE, SANGUINESTI_STAFF } from './onHitPassives';
import {
  CRYSTAL_ARMOUR_BOW_IDS,
  DRAGON_HUNTER_CROSSBOW_ID,
  type OrdinaryModifierInput,
  type OrdinaryModifierStages,
  ordinaryModifierStages,
} from './ordinaryAttackModifiers';
import { isolatedScytheMaximumFractions, isScythe, type ScytheMaximumFractions } from './scythe';
import { SOULREAPER_MAX_STACKS } from './soulreaper';
import { getSpecialAttackDef } from './specialAttacks/registry';
import { isTwinflameDoubleCast, isTwinflameStaff, TWINFLAME_ACCURACY, TWINFLAME_SECOND_HIT } from './twinflame';

const DUAL_MACUAHUITL_IDS: ReadonlySet<number> = new Set([28997, 29850]);
const SCORCHING_BOW_IDS: ReadonlySet<number> = new Set([29591]);
/** Unmodeled dragonbane weapons that still fail closed against dragons (Dragon hunter wand spell passive). */
const DRAGONBANE_WEAPON_IDS: ReadonlySet<number> = new Set([30070]);
const ECLIPSE_ATLATL_IDS: ReadonlySet<number> = new Set([29000, 29851]);
const RUBY_BOLT_IDS: ReadonlySet<number> = new Set([9242, 21944]);
// Diamond ascension bolts (e), 34696: "a 5% chance" (/w/Diamond_ascension_bolts_(e), rev 15417605),
// the ascension crossbows' halved chance below.
const DIAMOND_BOLT_IDS: ReadonlySet<number> = new Set([9243, 21946, 34696]);
const ZARYTE_CROSSBOW_ID = 26374;
/**
 * Armadyl Eye (/w/Armadyl_crossbow § Special attack, rev 15403140) doubles "overall accuracy" and
 * "the base chance of an enchanted bolt's special effect". Evoke (/w/Zaryte_crossbow § Special
 * attack, rev 15382611) doubles accuracy and guarantees the bolt's effect "provided that the player
 * lands a successful hit".
 */
type BoltSpecial = 'armadylEye' | 'evoke';
/**
 * Tonalztics of Ralos, charged (/w/Tonalztics_of_Ralos, rev 15368852): "it hits a target for 0-75% of
 * the player's maximum ranged hit. When charged, the weapon will hit twice, with two independent
 * damage rolls". Charges are not tracked, so it is always charged; the uncharged glaive is not offered.
 */
const TONALZTICS_ID = 28922;
const TONALZTICS_MAXIMUM: FormulaRatio = { numerator: 3, denominator: 4 };
/**
 * Dharok the Wretched's full set, undegraded (RuneLite gameval ItemID BARROWS_DHAROK_HEAD, _WEAPON,
 * _BODY, _LEGS; commit 31bc6440). Degradation is not modeled, so the numbered copies are left out.
 */
const DHAROK_HELM_ID = 4716;
const DHAROKS_GREATAXE_ID = 4718;
const DHAROK_PLATEBODY_ID = 4720;
const DHAROK_PLATELEGS_ID = 4722;
/**
 * Sulphur blades (/w/Sulphur_blades, rev 15192275; /w/Multi-hit_weapons, rev 15311031): "two
 * independently rolled hits per attack, hitting twice on the same game tick", each up to half the
 * max hit; "if the combined max hit is odd, one max hit is rounded up while the other is rounded
 * down (e.g., 45 → 22 + 23)".
 */
const SULPHUR_BLADES_ID = 29084;

const WHOLE: FormulaRatio = { numerator: 1, denominator: 1 };
const SLAYER_MELEE_BONUS: FormulaRatio = { numerator: 7, denominator: 6 };
const SLAYER_IMBUED_BONUS: FormulaRatio = { numerator: 23, denominator: 20 };
const HALF: FormulaRatio = { numerator: 1, denominator: 2 };
const QUARTER: FormulaRatio = { numerator: 1, denominator: 4 };
const NONE: FormulaRatio = { numerator: 0, denominator: 1 };
const DRAGON_DAGGER_MODIFIER: FormulaRatio = { numerator: 23, denominator: 20 };
const ABYSSAL_DAGGER_ACCURACY: FormulaRatio = { numerator: 5, denominator: 4 };
const ABYSSAL_DAGGER_MAX_HIT: FormulaRatio = { numerator: 17, denominator: 20 };
const THREE_HALVES: FormulaRatio = { numerator: 3, denominator: 2 };
const DOUBLE: FormulaRatio = { numerator: 2, denominator: 1 };
/** Each Swarm hit deals "up to 40%, rounded up, of the player's max hit" (/w/Webweaver_bow § Special attack, rev 15309891). */
const SWARM_MAXIMUM_FRACTION: FormulaRatio = { numerator: 2, denominator: 5 };
const BGS_MAX_HIT: FormulaRatio = { numerator: 121, denominator: 100 };
const AGS_MAX_HIT: FormulaRatio = { numerator: 11, denominator: 8 };
const EYE_OF_AYAK_MAX_HIT: FormulaRatio = { numerator: 13, denominator: 10 };
const SARADOMIN_GODSWORD_MAX_HIT: FormulaRatio = { numerator: 11, denominator: 10 };

const UNIMBUED_SLAYER_HELMET_IDS: ReadonlySet<number> = new Set([
  11864, 19639, 19643, 19647, 21264, 21888, 23073, 24370, 25898, 25904, 25910, 29816, 33066, 33338, 33340,
]);
const IMBUED_SLAYER_HELMET_IDS: ReadonlySet<number> = new Set([11865, 25177, 26674]);

const ORDINARY_ATTACK_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'standard' },
    damage: { kind: 'uniformToMaxHit' },
  },
};

const DUAL_MACUAHUITL_PROFILE: PlayerAttackProfile = {
  kind: 'secondHitIfFirstAccurate',
  maxHit: { kind: 'base' },
  first: {
    accuracy: { kind: 'standard' },
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'floor' },
      maximum: { ratio: HALF, rounding: 'floor' },
    },
  },
  second: {
    impactDelayOffsetTicks: 1,
    accuracy: { kind: 'standard' },
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: { numerator: 0, denominator: 1 }, rounding: 'ceiling' },
      maximum: { ratio: HALF, rounding: 'ceiling' },
    },
  },
};

const DRAGON_DAGGER_PROFILE = independentSpecialProfile(DRAGON_DAGGER_MODIFIER, DRAGON_DAGGER_MODIFIER);
const ABYSSAL_DAGGER_PROFILE = independentSpecialProfile(ABYSSAL_DAGGER_ACCURACY, ABYSSAL_DAGGER_MAX_HIT);
// /w/Dragon_warhammer (3 Oct 2026): Smash "deals 50% more damage"; no accuracy bonus.
const DRAGON_WARHAMMER_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'staged', stages: [THREE_HALVES] },
  hit: { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
};
const BANDOS_GODSWORD_PROFILE = singleHitSpecialProfile(DOUBLE, BGS_MAX_HIT);
const ARMADYL_GODSWORD_PROFILE = singleHitSpecialProfile(ABYSSAL_DAGGER_ACCURACY, AGS_MAX_HIT);
const TOXIC_BLOWPIPE_PROFILE = singleHitSpecialProfile(DOUBLE, THREE_HALVES);
const ELDER_MAUL_PROFILE = singleHitSpecialProfile(ABYSSAL_DAGGER_ACCURACY);
const EYE_OF_AYAK_PROFILE = singleHitSpecialProfile(DOUBLE, EYE_OF_AYAK_MAX_HIT);
const SARADOMIN_GODSWORD_PROFILE = singleHitSpecialProfile(DOUBLE, SARADOMIN_GODSWORD_MAX_HIT);
/**
 * Sweep (`halberdSweep.ts`): "Damage in all cases is increased by 10% of your max hit"; the second
 * hit on a large target has "-25% accuracy" and lands with the first (/w/Special_attacks, rev 15410960;
 * observed in game, community encounter recordings: 10 of 10 pairs on the same tick).
 */
const SWEEP_MAX_HIT: FormulaRatio = { numerator: 11, denominator: 10 };
const SWEEP_SECOND_HIT_ACCURACY: FormulaRatio = { numerator: 3, denominator: 4 };
const SWEEP_SMALL_TARGET_PROFILE = singleHitSpecialProfile(WHOLE, SWEEP_MAX_HIT);
const SWEEP_LARGE_TARGET_PROFILE: PlayerAttackProfile = {
  kind: 'independentHits',
  maxHit: { kind: 'staged', stages: [SWEEP_MAX_HIT] },
  hits: [
    { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
    {
      accuracy: { kind: 'standard', attackRollStages: [SWEEP_SECOND_HIT_ACCURACY] },
      damage: { kind: 'uniformToMaxHit' },
    },
  ],
};

function sweepProfile(targetSize: number): PlayerAttackProfile {
  return targetSize > 1 ? SWEEP_LARGE_TARGET_PROFILE : SWEEP_SMALL_TARGET_PROFILE;
}
const OSMUMTENS_FANG_ID = 26219;
/**
 * The fang's 15%, floored. /w/Osmumten's_fang states no rounding for either end of its 15-85% roll.
 * The ordinary roll's top is the max hit less this same amount, not a floored 85%: Eviscerate's
 * 100% splat shows a true max of 28 while ordinary swings cap at 24
 * (capture weapon-soulreaper-fang-dragonwarhammer-zombieaxe-noxhalberd-tridentoftheswamps-tridentoftheseas-packet-data.txt,
 * ticks 497-522), and the article's "true max hit was 60, it would roll between 9 and 51" agrees.
 * /w/Maximum_melee_hit lists the fang as a x0.85 multiplier, which floors 28 to 23; the capture
 * overrides it. The floored minimum fits both cases but is otherwise unverified.
 */
const FANG_TRIM: FormulaRatio = { numerator: 15, denominator: 100 };
const FANG_MINIMUM: FractionBound = { ratio: FANG_TRIM, rounding: 'floor' };
/**
 * Eviscerate (/w/Osmumten's_fang, rev of 5 Oct 2026): +50% accuracy, and damage rolls between 15%
 * and 100% of the true max hit, the passive's 85% cap lifted. The special is a stab, so the
 * passive's double accuracy roll applies.
 */
const EVISCERATE_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'doubleRoll', attackRollStages: [THREE_HALVES] },
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: FANG_MINIMUM,
      maximum: { ratio: WHOLE, rounding: 'floor' },
    },
  },
};
// /w/Accursed_sceptre#Special_attack: +50% accuracy and max hit.
const CONDEMN_PROFILE = singleHitSpecialProfile(THREE_HALVES, THREE_HALVES);
// Flames of Ralos (/w/Arkan_blade § Special attack, rev 15255954): "1 hit with 50% increased
// accuracy and damage"; /w/Special_attacks (rev 15410960) gives +50% attack and damage roll modifiers.
const FLAMES_OF_RALOS_PROFILE = singleHitSpecialProfile(THREE_HALVES, THREE_HALVES);
/**
 * Brutal Swing (/w/Crimson_kisten § Special attack, rev 15396945; /w/Special_attacks, rev 15410960):
 * one hit that "rolls accuracy 4 times" with no accuracy modifier, against crush. If any roll lands it
 * deals 70-110% of the max hit, and each further roll that lands adds 20% to both ends: 90-130%,
 * 110-150%, 130-170%. All four missing is a miss. The wiki states no rounding; both ends floor.
 */
const BRUTAL_SWING_PROFILE: PlayerAttackProfile = {
  kind: 'accuracyBranchedSplit',
  maxHit: { kind: 'base' },
  accuracy: { kind: 'standard' },
  selection: 'accurateCount',
  branches: [brutalSwingBand(70, 110), brutalSwingBand(90, 130), brutalSwingBand(110, 150), brutalSwingBand(130, 170)],
  allMiss: [{ weight: 1, damages: [0] }],
};

function brutalSwingBand(minimumPercent: number, maximumPercent: number): AccuracyBranchProfile {
  return {
    totalMinimum: { ratio: { numerator: minimumPercent, denominator: 100 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: maximumPercent, denominator: 100 }, rounding: 'floor' },
    shares: [{ fraction: WHOLE, offset: 0 }],
  };
}
// /w/Abyssal_whip#Special_attack and /w/Dragon_scimitar#Special_attack: +25% accuracy.
const QUARTER_ACCURACY_PROFILE = singleHitSpecialProfile(ABYSSAL_DAGGER_ACCURACY);
// /w/Voidwaker#Special_attack: guaranteed magic damage from the ordinary MELEE max hit.
const VOIDWAKER_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'guaranteed' },
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: HALF, rounding: 'floor' },
      maximum: { ratio: THREE_HALVES, rounding: 'floor' },
    },
  },
};

/**
 * /w/Burning_claws § Special attack: totals and shares floor independently, while offsets
 * transfer damage between splats and must not be folded into the fractions.
 */
const BURNING_BARRAGE_BRANCHES: NonEmptyReadonlyArray<AccuracyBranchProfile> = [
  {
    totalMinimum: { ratio: { numerator: 3, denominator: 4 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 7, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: { numerator: 1, denominator: 4 }, offset: 0 },
      { fraction: { numerator: 1, denominator: 4 }, offset: 0 },
      { fraction: { numerator: 1, denominator: 2 }, offset: 0 },
    ],
  },
  {
    totalMinimum: { ratio: { numerator: 1, denominator: 2 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 3, denominator: 2 }, rounding: 'floor' },
    shares: [
      { fraction: { numerator: 1, denominator: 2 }, offset: -1 },
      { fraction: { numerator: 1, denominator: 2 }, offset: -1 },
      { fraction: { numerator: 0, denominator: 1 }, offset: 2 },
    ],
  },
  {
    totalMinimum: { ratio: { numerator: 1, denominator: 4 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 5, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: { numerator: 0, denominator: 1 }, offset: 1 },
      { fraction: { numerator: 0, denominator: 1 }, offset: 1 },
      { fraction: { numerator: 1, denominator: 1 }, offset: -2 },
    ],
  },
];

/**
 * The wiki gives the all-miss case as a 20/40/40 split over 0, 1 and 2 total damage but never
 * says which hitsplat carries it, so the placement on the last splat is a guess and the weights
 * are not.
 */
const BURNING_BARRAGE_ALL_MISS: NonEmptyReadonlyArray<AllMissOutcomeProfile> = [
  { weight: 20, damages: [0, 0, 0] },
  { weight: 40, damages: [0, 0, 1] },
  { weight: 40, damages: [0, 0, 2] },
];

/**
 * /w/Dragon_claws § Special attack (rev 15186802), all fractions rounded down. The first attempt
 * to land rolls X, and the splats are X, X/2, X/4, X/4+1 ("4-2-1-1"), then 0, X, X/2, X/2+1,
 * 0, 0, X, X+1 and 0, 0, 0, X. Each branch's total is X, so every later splat is a floored share
 * of it; floor(X/4) equals the wiki's "half of the second" because nested floors agree.
 *
 * The splats are in the order they land, which puts a branch's missed splats last rather than
 * first as the wiki lists them. The first two land a tick after the swing and the last two a tick
 * later ({@link SLICE_AND_DICE_IMPACT_DELAY_OFFSETS}). In the captures, a special whose first
 * attempt missed shows X and X/2 on the first tick and X/2+1 and the 0 on the second (7 of 7), and
 * the one whose first three missed shows X and a 0, then two 0s. No capture shows the third
 * branch; its order follows the same rule and is unverified. docs/research/melee-special-hit-delays.md.
 */
const SLICE_AND_DICE_BRANCHES: NonEmptyReadonlyArray<AccuracyBranchProfile> = [
  {
    // "its max hit will be 1 point less than the max hit of an ordinary attack"
    totalMinimum: { ratio: HALF, rounding: 'floor' },
    totalMaximum: { ratio: WHOLE, rounding: 'floor', offset: -1 },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: HALF, offset: 0 },
      { fraction: QUARTER, offset: 0 },
      { fraction: QUARTER, offset: 1 },
    ],
  },
  {
    totalMinimum: { ratio: { numerator: 3, denominator: 8 }, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 7, denominator: 8 }, rounding: 'floor' },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: HALF, offset: 0 },
      { fraction: HALF, offset: 1 },
      { fraction: NONE, offset: 0 },
    ],
  },
  {
    totalMinimum: { ratio: QUARTER, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 3, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: WHOLE, offset: 1 },
      { fraction: NONE, offset: 0 },
      { fraction: NONE, offset: 0 },
    ],
  },
  {
    totalMinimum: { ratio: QUARTER, rounding: 'floor' },
    totalMaximum: { ratio: { numerator: 5, denominator: 4 }, rounding: 'floor' },
    shares: [
      { fraction: WHOLE, offset: 0 },
      { fraction: NONE, offset: 0 },
      { fraction: NONE, offset: 0 },
      { fraction: NONE, offset: 0 },
    ],
  },
];

/**
 * "Most attacks deal damage exactly when the hit delay ends, with few exceptions such as the dragon
 * claws special attack" (/w/Hit_delay, oldid 15406093). In the captures the first two splats land a
 * tick after the swing and the last two a tick after that in 34 of 35 specials; the other killed
 * its target with the first two.
 */
const SLICE_AND_DICE_IMPACT_DELAY_OFFSETS: NonEmptyReadonlyArray<number> = [0, 0, 1, 1];

/**
 * "a ~2/3 chance of dealing 2 damage (1-1-0-0, 0-0-1-1, 1-0-1-0, or 0-1-0-1) and a ~1/3 chance of
 * 0-0-0-0". Kept in the wiki's order, which no capture shows as landed.
 */
const SLICE_AND_DICE_ALL_MISS: NonEmptyReadonlyArray<AllMissOutcomeProfile> = [
  { weight: 2, damages: [0, 0, 0, 0] },
  { weight: 1, damages: [1, 1, 0, 0] },
  { weight: 1, damages: [0, 0, 1, 1] },
  { weight: 1, damages: [1, 0, 1, 0] },
  { weight: 1, damages: [0, 1, 0, 1] },
];

export type PlayerAttackProfileSelectionInput = {
  readonly weaponId: number | undefined;
  readonly headId?: number | undefined;
  readonly bodyId?: number | undefined;
  readonly legsId?: number | undefined;
  readonly formulaStyle?: CombatFormulaStyle | undefined;
  readonly targetSize: number;
  readonly isSpecialAttack: boolean;
  readonly resources?: ResolvedAttackResources | undefined;
  readonly targetAttributes?: readonly string[] | undefined;
  readonly targetMagicLevel?: number | undefined;
  readonly targetMagicAttackBonus?: number | undefined;
  readonly targetCurrentHp?: number | undefined;
  readonly playerCurrentHp?: number | undefined;
  /** The player's maximum hitpoints; with `playerCurrentHp`, drives Dharok's set effect. */
  readonly playerMaxHp?: number | undefined;
  /** Prayer points below the player's Prayer level; drives the bludgeon's Penance. */
  readonly playerMissingPrayerPoints?: number | undefined;
  readonly markOfDarknessActive?: boolean | undefined;
  readonly demonbaneVulnerability?: number | undefined;
  /** Soulreaper axe soul stacks Behead would consume. */
  readonly soulreaperStacks?: number | undefined;
  /** The selected stance; a chinchompa's fuse. */
  readonly combatStyle?: CombatStyle | undefined;
  /** Chebyshev tiles to the target's nearest footprint tile; unknown leaves out distance modifiers. */
  readonly targetDistance?: number | undefined;
  /** Whether the latest hit to damage the target was this player's; drives Backstab. Unknown is false. */
  readonly targetLastDamagedByPlayer?: boolean | undefined;
  /** The target's stab, slash and crush defence bonuses; drive the charged Obligator's damage rolls. */
  readonly targetMeleeDefence?: { readonly stab: number; readonly slash: number; readonly crush: number } | undefined;
  /** Which of the weapon's swings this is (`WeaponMotion`): the Obligator's Thrust or Smash. */
  readonly weaponMotion?: WeaponMotion | undefined;
  /** The target's tiles in the Obligator Thrust's 3x1 range (`obligatorRangeTiles`); unknown is none. */
  readonly obligatorRangeTiles?: number | undefined;
  /** This target's shares of a Scythe swing after secondary targets have been selected. */
  readonly scytheMaximumFractions?: ScytheMaximumFractions | undefined;
  /**
   * Whether the encounter imposes its own damage roll on this attack (`EncounterEngineRules.playerDamageRoll`), which
   * replaces Swarm's 40% cap. Unknown is false.
   */
  readonly encounterDamageRoll?: boolean | undefined;
  /**
   * Ticks of bind left on the target as the attack launches (`remainingNpcBindingTicks`): `Infinity`
   * for an encounter's indefinite bind. Drives Break Shackles; unknown is unbound.
   */
  readonly targetBindingTicks?: number | undefined;
};

export function selectPlayerAttackProfile(selection: PlayerAttackProfileSelectionInput): PlayerAttackProfile | null {
  const input = {
    ...selection,
    weaponId: selection.weaponId === undefined ? undefined : getEquipmentCombatBaseId(selection.weaponId),
  };
  const profile = selectBasePlayerAttackProfile(input);
  if (profile === null || profile.kind === 'unsupported') return profile;
  const withSlayer = withSlayerTaskBonus(profile, input);
  // First of the gear passives, as /w/Maximum_melee_hit lists them. The set fills the head, body and
  // legs, so neither a Slayer helmet nor Inquisitor's armour can join it today.
  const wretched = wretchedStrengthBonus(input);
  const withWretched = wretched === null ? withSlayer : prependMaxHitBonus(withSlayer, wretched);
  const inquisitor = inquisitorCrushBonus(input);
  return withChinchompaFuse(inquisitor === null ? withWretched : appendGearBonus(withWretched, inquisitor), input);
}

/**
 * Wretched Strength (/w/Dharok_the_Wretched's_equipment, rev 15236529): with the full set, the hit is
 * multiplied by `1 + (maxHp - hp) / 100 × maxHp / 100`; /w/Maximum_melee_hit (rev 15382973) lists the
 * same factor as a passive max-hit multiplier, floored. Max hit only: no accuracy bonus. HP above the
 * maximum counts as nothing missing, a simulator policy (docs/research/dharoks-greataxe.md).
 */
function wretchedStrengthBonus(input: PlayerAttackProfileSelectionInput): FormulaRatio | null {
  if (input.formulaStyle === undefined || !input.formulaStyle.startsWith('melee_')) return null;
  if (
    input.weaponId !== DHAROKS_GREATAXE_ID ||
    input.headId !== DHAROK_HELM_ID ||
    input.bodyId !== DHAROK_PLATEBODY_ID ||
    input.legsId !== DHAROK_PLATELEGS_ID
  ) {
    return null;
  }
  if (input.playerCurrentHp === undefined || input.playerMaxHp === undefined) return null;
  const maxHp = Math.max(1, Math.trunc(input.playerMaxHp));
  const missing = Math.min(maxHp, Math.max(0, maxHp - Math.trunc(input.playerCurrentHp)));
  return missing === 0 ? null : { numerator: 10_000 + missing * maxHp, denominator: 10_000 };
}

function prependMaxHitBonus(profile: PlayerAttackProfile, bonus: FormulaRatio): PlayerAttackProfile {
  return profile.kind === 'unsupported' ? profile : { ...profile, maxHit: prependMaxHitStage(profile.maxHit, bonus) };
}

/** A chinchompa's fuse scales only the attack roll, after every gear bonus. */
function withChinchompaFuse(
  profile: PlayerAttackProfile,
  input: PlayerAttackProfileSelectionInput,
): PlayerAttackProfile {
  if (input.formulaStyle !== 'ranged' || input.targetDistance === undefined) return profile;
  const stage = chinchompaFuseAccuracy(input.weaponId, input.combatStyle, input.targetDistance);
  if (stage === null) return profile;
  if (profile.kind !== 'singleHit') throw new TypeError(`A chinchompa throw is a single hit, not ${profile.kind}`);
  return { ...profile, hit: { ...profile.hit, accuracy: appendAccuracyStage(profile.hit.accuracy, stage) } };
}

/**
 * Inquisitor's armour on a crush attack, per piece: great helm +0.5%, hauberk +1%, plateskirt +1%
 * accuracy and damage, so +2.5% for the full set (/w/Inquisitor's_armour; /w/Maximum_melee_hit lists
 * it as a 1.025 passive after Slayer and Salve). There is no set effect and no mace-specific boost
 * any more: both were folded into the pieces' and the mace's own stats.
 */
const INQUISITOR_CRUSH_PER_MILLE: ReadonlyMap<number, number> = new Map([
  [24419, 5],
  [24420, 10],
  [24421, 10],
]);

function inquisitorCrushBonus(input: PlayerAttackProfileSelectionInput): FormulaRatio | null {
  if (input.formulaStyle !== 'melee_crush') return null;
  const perMille = [input.headId, input.bodyId, input.legsId].reduce<number>(
    (sum, id) => sum + (id === undefined ? 0 : (INQUISITOR_CRUSH_PER_MILLE.get(id) ?? 0)),
    0,
  );
  return perMille === 0 ? null : { numerator: 1000 + perMille, denominator: 1000 };
}

function withSlayerTaskBonus(
  profile: PlayerAttackProfile,
  input: PlayerAttackProfileSelectionInput,
): PlayerAttackProfile {
  const bonus = slayerTaskBonus(input.headId, input.formulaStyle, input.weaponId);
  if (bonus === null) return profile;
  if (
    input.weaponId !== undefined &&
    SCORCHING_BOW_IDS.has(input.weaponId) &&
    input.targetAttributes?.includes('demon') === true
  ) {
    return addSlayerBonusToWeaponStage(profile, bonus, { additiveAccuracy: false });
  }
  // "the DHCB looks like it's adding the percentages (e.g. 15 + 30)" (Mod Ash, 17 April 2023, cited
  // on /w/Dragon_hunter_crossbow), so with the imbued helmet it is one x1.45 accuracy and one x1.40
  // damage stage. The lance multiplies instead (/w/Dragon_hunter_lance) and is prepended below.
  if (input.weaponId === DRAGON_HUNTER_CROSSBOW_ID && input.targetAttributes?.includes('dragon') === true) {
    return addSlayerBonusToWeaponStage(profile, bonus, { additiveAccuracy: true });
  }
  // The crystal armour bonus is already in the profile, and the helmet multiplies it.
  return input.weaponId !== undefined && CRYSTAL_ARMOUR_BOW_IDS.has(getEquipmentCombatBaseId(input.weaponId))
    ? appendGearBonus(profile, bonus)
    : prependGearBonus(profile, bonus);
}

function selectBasePlayerAttackProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile | null {
  if (input.isSpecialAttack) return selectSpecialAttackProfile(input);
  if (hasUnsupportedOrdinaryModifier(input)) return null;
  if (input.resources?.kind === 'spell') {
    return isTwinflameStaff(input.weaponId)
      ? twinflameSpellProfile(input, input.resources.spellId)
      : ordinaryProfileWithModifiers(input);
  }
  if (input.weaponId === DAWNBRINGER_ID) return dawnbringerOrdinaryProfile(input);
  if (isObligator(input.weaponId) && input.weaponMotion === 'thrust' && input.formulaStyle === 'melee_crush') {
    return obligatorThrustProfile(input);
  }
  if (input.weaponId === OSMUMTENS_FANG_ID) return fangOrdinaryProfile(input);
  if (input.weaponId === undefined) return ORDINARY_ATTACK_PROFILE;
  if (input.weaponId === TONALZTICS_ID) return tonalzticsProfile(input);
  if (input.weaponId === SULPHUR_BLADES_ID) return twinWeaponProfile(input);
  if (isScythe(input.weaponId)) {
    return {
      kind: 'independentMultiHit',
      maxHit: { kind: 'base' },
      accuracy: { kind: 'standard' },
      maximumFractions: input.scytheMaximumFractions ?? isolatedScytheMaximumFractions(input.targetSize),
    };
  }
  if (DUAL_MACUAHUITL_IDS.has(input.weaponId)) return DUAL_MACUAHUITL_PROFILE;
  return ordinaryProfileWithModifiers(input);
}

/** The special's registry `profile`; a special without one is unsupported, and none at all is null. */
function selectSpecialAttackProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile | null {
  if (input.weaponId === undefined) return null;
  if (ECLIPSE_ATLATL_IDS.has(input.weaponId)) return { kind: 'unsupported', gaps: [CALC_GAPS.ECLIPSE_SPECIAL_FORMULA] };
  const def = getSpecialAttackDef(input.weaponId);
  if (def === undefined || def.instantEffect !== undefined) return null;
  switch (def.profile) {
    case undefined:
      return { kind: 'unsupported', gaps: [CALC_GAPS.ANIMATION_ONLY_SPECIAL] };
    case 'ordinary':
      return ORDINARY_ATTACK_PROFILE;
    case 'ordinaryWithModifiers':
      return ordinaryProfileWithModifiers(input);
    case 'condemn':
      return CONDEMN_PROFILE;
    case 'voidwaker':
      return VOIDWAKER_PROFILE;
    case 'quarterAccuracy':
      return QUARTER_ACCURACY_PROFILE;
    case 'dragonDagger':
      return DRAGON_DAGGER_PROFILE;
    case 'abyssalDagger':
      return ABYSSAL_DAGGER_PROFILE;
    case 'dragonWarhammer':
      return DRAGON_WARHAMMER_PROFILE;
    case 'bandosGodsword':
      return BANDOS_GODSWORD_PROFILE;
    case 'armadylGodsword':
      return ARMADYL_GODSWORD_PROFILE;
    case 'saradominGodsword':
    // /w/Zamorak_godsword#Special_attack: double accuracy, +10% max hit, as the Saradomin godsword's.
    case 'zamorakGodsword':
      return SARADOMIN_GODSWORD_PROFILE;
    case 'toxicBlowpipe':
      return TOXIC_BLOWPIPE_PROFILE;
    case 'elderMaul':
      return ELDER_MAUL_PROFILE;
    case 'eyeOfAyak':
      return EYE_OF_AYAK_PROFILE;
    case 'eviscerate':
      return EVISCERATE_PROFILE;
    case 'flamesOfRalos':
      return FLAMES_OF_RALOS_PROFILE;
    case 'brutalSwing':
      return BRUTAL_SWING_PROFILE;
    case 'burningBarrage':
      return clawSpecialProfile(input, BURNING_BARRAGE_BRANCHES, BURNING_BARRAGE_ALL_MISS);
    // Slice and Dice: "Each of the four attacks has the same accuracy as an ordinary attack".
    case 'sliceAndDice':
      return clawSpecialProfile(
        input,
        SLICE_AND_DICE_BRANCHES,
        SLICE_AND_DICE_ALL_MISS,
        SLICE_AND_DICE_IMPACT_DELAY_OFFSETS,
      );
    case 'penance':
      return penanceProfile(input.playerMissingPrayerPoints ?? 0);
    case 'behead':
      return beheadProfile(input.soulreaperStacks ?? 0);
    case 'armadylEye':
    case 'evoke':
      return boltSpecialProfile(input, def.profile);
    case 'division':
      return tonalzticsProfile(input);
    case 'backstab':
      return backstabProfile(input.targetLastDamagedByPlayer === true);
    case 'swarm':
      return swarmProfile(input);
    case 'sweep':
      return sweepProfile(input.targetSize);
    case 'pulsate':
      return PULSATE_PROFILE;
    case 'breakShackles':
      return breakShacklesProfile(input.targetBindingTicks ?? 0);
  }
}

function slayerTaskBonus(
  headId: number | undefined,
  formulaStyle: CombatFormulaStyle | undefined,
  weaponId: number | undefined,
): FormulaRatio | null {
  if (headId === undefined || formulaStyle === undefined) return null;
  const canonicalId = getEquipmentCombatBaseId(headId);
  if (formulaStyle.startsWith('melee_') || (weaponId !== undefined && ECLIPSE_ATLATL_IDS.has(weaponId))) {
    return UNIMBUED_SLAYER_HELMET_IDS.has(canonicalId) || IMBUED_SLAYER_HELMET_IDS.has(canonicalId)
      ? SLAYER_MELEE_BONUS
      : null;
  }
  return IMBUED_SLAYER_HELMET_IDS.has(canonicalId) ? SLAYER_IMBUED_BONUS : null;
}

function prependGearBonus(profile: PlayerAttackProfile, bonus: FormulaRatio): PlayerAttackProfile {
  switch (profile.kind) {
    case 'singleHit':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        hit: { ...profile.hit, accuracy: prependAccuracyStage(profile.hit.accuracy, bonus) },
      };
    case 'independentMultiHit':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        accuracy: prependAccuracyStage(profile.accuracy, bonus),
      };
    case 'secondHitIfFirstAccurate':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: prependAccuracyStage(profile.first.accuracy, bonus) },
        second: { ...profile.second, accuracy: prependAccuracyStage(profile.second.accuracy, bonus) },
      };
    case 'independentHits':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        hits: mapHitRolls(profile.hits, (hit) => ({ ...hit, accuracy: prependAccuracyStage(hit.accuracy, bonus) })),
      };
    case 'priorDamageHits':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: prependAccuracyStage(profile.first.accuracy, bonus) },
      };
    case 'accuracyBranchedSplit':
      return {
        ...profile,
        maxHit: prependMaxHitStage(profile.maxHit, bonus),
        accuracy: prependAccuracyStage(profile.accuracy, bonus),
      };
    case 'unsupported':
      return profile;
    default:
      return assertNever(profile);
  }
}

function appendGearBonus(profile: PlayerAttackProfile, bonus: FormulaRatio): PlayerAttackProfile {
  switch (profile.kind) {
    case 'singleHit':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        hit: { ...profile.hit, accuracy: appendAccuracyStage(profile.hit.accuracy, bonus) },
      };
    case 'independentMultiHit':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        accuracy: appendAccuracyStage(profile.accuracy, bonus),
      };
    case 'secondHitIfFirstAccurate':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: appendAccuracyStage(profile.first.accuracy, bonus) },
        second: { ...profile.second, accuracy: appendAccuracyStage(profile.second.accuracy, bonus) },
      };
    case 'independentHits':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        hits: mapHitRolls(profile.hits, (hit) => ({ ...hit, accuracy: appendAccuracyStage(hit.accuracy, bonus) })),
      };
    case 'priorDamageHits':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        first: { ...profile.first, accuracy: appendAccuracyStage(profile.first.accuracy, bonus) },
      };
    case 'accuracyBranchedSplit':
      return {
        ...profile,
        maxHit: appendMaxHitStage(profile.maxHit, bonus),
        accuracy: appendAccuracyStage(profile.accuracy, bonus),
      };
    case 'unsupported':
      return profile;
    default:
      return assertNever(profile);
  }
}

function prependMaxHitStage(profile: MaxHitProfile, bonus: FormulaRatio): MaxHitProfile {
  return profile.kind === 'base'
    ? { kind: 'staged', stages: [bonus] }
    : { kind: 'staged', stages: [bonus, ...profile.stages] };
}

function appendMaxHitStage(profile: MaxHitProfile, bonus: FormulaRatio): MaxHitProfile {
  return profile.kind === 'base'
    ? { kind: 'staged', stages: [bonus] }
    : { kind: 'staged', stages: [...profile.stages, bonus] };
}

function prependAccuracyStage(profile: FormulaAccuracyProfile, bonus: FormulaRatio): FormulaAccuracyProfile {
  switch (profile.kind) {
    case 'standard':
    case 'doubleRoll':
      return { ...profile, attackRollStages: [bonus, ...(profile.attackRollStages ?? [])] };
    case 'guaranteed':
      return profile;
    default:
      return assertNever(profile);
  }
}

function appendAccuracyStage(profile: FormulaAccuracyProfile, bonus: FormulaRatio): FormulaAccuracyProfile {
  switch (profile.kind) {
    case 'standard':
    case 'doubleRoll':
      return { ...profile, attackRollStages: [...(profile.attackRollStages ?? []), bonus] };
    case 'guaranteed':
      return profile;
    default:
      return assertNever(profile);
  }
}

/**
 * Adds the Slayer bonus into the weapon's single percentage stage rather than multiplying it: always
 * the max hit, and the attack roll too when `additiveAccuracy`.
 */
function addSlayerBonusToWeaponStage(
  profile: PlayerAttackProfile,
  bonus: FormulaRatio,
  { additiveAccuracy }: { readonly additiveAccuracy: boolean },
): PlayerAttackProfile {
  if (
    profile.kind !== 'singleHit' ||
    profile.maxHit.kind !== 'staged' ||
    profile.maxHit.stages.length !== 1 ||
    profile.hit.accuracy.kind !== 'standard' ||
    profile.hit.accuracy.attackRollStages?.length !== 1
  ) {
    return prependGearBonus(profile, bonus);
  }
  const accuracyStages = profile.hit.accuracy.attackRollStages;
  return {
    ...profile,
    maxHit: { kind: 'staged', stages: [addPercentageBonuses(profile.maxHit.stages[0], bonus)] },
    hit: {
      ...profile.hit,
      accuracy: additiveAccuracy
        ? { ...profile.hit.accuracy, attackRollStages: [addPercentageBonuses(accuracyStages[0], bonus)] }
        : prependAccuracyStage(profile.hit.accuracy, bonus),
    },
  };
}

function addPercentageBonuses(first: FormulaRatio, second: FormulaRatio): FormulaRatio {
  const denominator = first.denominator * second.denominator;
  const numerator = first.numerator * second.denominator + second.numerator * first.denominator - denominator;
  const divisor = greatestCommonDivisor(numerator, denominator);
  return { numerator: numerator / divisor, denominator: denominator / divisor };
}

function greatestCommonDivisor(first: number, second: number): number {
  let left = Math.abs(first);
  let right = Math.abs(second);
  while (right !== 0) {
    [left, right] = [right, left % right];
  }
  return left;
}
// No shipped encounter carries the dragon attribute, so this branch looks dead: deleting it makes
// dragonbane weapons roll a plausible-but-wrong plain hit instead of failing closed.
function hasUnsupportedOrdinaryModifier(input: PlayerAttackProfileSelectionInput): boolean {
  const attributes = input.targetAttributes ?? [];
  return input.weaponId !== undefined && attributes.includes('dragon') && DRAGONBANE_WEAPON_IDS.has(input.weaponId);
}

function toOrdinaryModifierInput(input: PlayerAttackProfileSelectionInput): OrdinaryModifierInput {
  return {
    weaponId: input.weaponId,
    headId: input.headId,
    bodyId: input.bodyId,
    legsId: input.legsId,
    resources: input.resources,
    targetAttributes: input.targetAttributes ?? [],
    targetMagicLevel: input.targetMagicLevel ?? 0,
    targetMagicAttackBonus: input.targetMagicAttackBonus ?? 0,
    markOfDarknessActive: input.markOfDarknessActive ?? false,
    demonbaneVulnerability: input.demonbaneVulnerability ?? 1,
  };
}

function ordinaryProfileWithModifiers(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));

  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hit: {
      accuracy: toAccuracyProfile(stages.attackRollStages),
      damage: { kind: 'uniformToMaxHit' },
      ...enchantedBoltProc(input),
      ...sanguinestiLeech(input),
    },
  };
}

/** The Sanguinesti staff's leech (`onHitPassives.ts`), on its built-in spell only. */
function sanguinestiLeech(input: PlayerAttackProfileSelectionInput): Pick<HitRollProfile, 'accurateHitBonus'> {
  return input.weaponId !== undefined &&
    getEquipmentCombatBaseId(input.weaponId) === SANGUINESTI_STAFF &&
    input.formulaStyle === 'magic' &&
    input.resources?.kind !== 'spell'
    ? { accurateHitBonus: { chance: SANGUINESTI_PROC_CHANCE, damage: SANGUINESTI_PROC_DAMAGE } }
    : {};
}

/**
 * Swarm: "hits an enemy four times in succession with doubled accuracy" (/w/Webweaver_bow § Special
 * attack, rev 15309891), each roll separate ("It doubles the value used for the accuracy roll on all
 * four. Yes, they're rolled separately", Mod Ash, 8 April 2023, cited there), "each dealing up to
 * 40%, rounded up, of the player's max hit" (the same page; no recorded Swarm tests it). An
 * encounter's own damage roll (`EncounterEngineRules.playerDamageRoll`) replaces that cap: each hit
 * then rolls to the ordinary max hit by the encounter's roll. Observed in game, every recorded Swarm
 * was cast inside the Awakened Leviathan's pathfinder area, whose roll it is, and 23 of their first
 * 28 hits were above the 40% (`LEVIATHAN_AREA_RANGED_HITS`). The first hit lands at the special's own
 * hit delay (`hitDelayTicks`, registry.ts) and the other three a tick later. docs/research/webweaver-bow.md.
 */
function swarmProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const hit = (impactDelayOffsetTicks: number): HitRollProfile => ({
    ...(impactDelayOffsetTicks === 0 ? {} : { impactDelayOffsetTicks }),
    accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, DOUBLE] },
    damage: input.encounterDamageRoll
      ? { kind: 'uniformToMaxHit' }
      : {
          kind: 'uniformMaxHitFractionBounds',
          minimum: { ratio: NONE, rounding: 'floor' },
          maximum: { ratio: SWARM_MAXIMUM_FRACTION, rounding: 'ceiling' },
        },
  });
  return {
    kind: 'independentHits',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hits: [hit(0), hit(1), hit(1), hit(1)],
  };
}

/**
 * A spell cast with the Twinflame staff (`twinflame.ts`): a standard spell's attack roll gets the
 * staff's 10% (its 10% damage is a magic damage bonus, `playerAttackRuntime.ts`), and a Bolt, Blast
 * or Wave adds the second spell, a tick later for 40% of the first hit's damage, floored.
 */
function twinflameSpellProfile(input: PlayerAttackProfileSelectionInput, spellId: string): PlayerAttackProfile {
  if (getSpellCastInfo(spellId)?.spellbook !== 'standard') return ordinaryProfileWithModifiers(input);
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const first: HitRollProfile = {
    accuracy: toAccuracyProfile([...stages.attackRollStages, TWINFLAME_ACCURACY]),
    damage: { kind: 'uniformToMaxHit' },
  };
  const maxHit = toMaxHitProfile(stages.maxHitStages);
  if (!isTwinflameDoubleCast(input.weaponId, spellId)) return { kind: 'singleHit', maxHit, hit: first };
  return {
    kind: 'priorDamageHits',
    maxHit,
    first,
    followUps: [
      {
        referenceHitIndex: 0,
        fraction: TWINFLAME_SECOND_HIT.fraction,
        impactDelayOffsetTicks: TWINFLAME_SECOND_HIT.impactDelayOffsetTicks,
        accuracy: 'whenDamagePositive',
        grantsExperience: false,
      },
    ],
  };
}

/**
 * The two modeled enchanted bolts, each rolling its chance "regardless of whether or not it passes an
 * accuracy roll": ruby 6% for 20% of the target's current hitpoints capped at 100, diamond 10% for up
 * to 115% of the max hit (/w/Ruby_bolts_(e), /w/Diamond_bolts_(e)). The Zaryte crossbow's passive
 * makes them 22% capped at 110, and 126% (/w/Zaryte_crossbow § Passive effect, rev 15382611).
 * Armadyl Eye doubles the chance; Evoke forces the effect on an accurate roll and leaves the
 * ordinary chance to roll first, a simulator reading of "guarantees ... provided that the player
 * lands a successful hit". Other enchanted bolts have no effect here.
 */
function enchantedBoltProc(
  input: PlayerAttackProfileSelectionInput,
  special?: BoltSpecial,
): Pick<HitRollProfile, 'proc'> {
  const ammoId = input.resources?.kind === 'ammo' ? getCanonicalEquipmentItemId(input.resources.ammoId) : undefined;
  const zarytePassive = input.weaponId === ZARYTE_CROSSBOW_ID;
  // The ascension crossbows' "chance to trigger the effects of enchanted bolts is reduced by 50%"
  // (/w/Ascension_crossbows, rev 15411492).
  const chanceMultiplier = (special === 'armadylEye' ? 2 : 1) * (isAscensionCrossbows(input.weaponId) ? 1 / 2 : 1);
  const guaranteed = special === 'evoke' ? { guaranteedOnAccurateHit: true as const } : {};
  if (
    ammoId !== undefined &&
    RUBY_BOLT_IDS.has(ammoId) &&
    input.targetCurrentHp !== undefined &&
    input.playerCurrentHp !== undefined &&
    input.playerCurrentHp >= 10
  ) {
    return {
      proc: {
        kind: 'rubyBolt',
        chancePercent: 6 * chanceMultiplier,
        targetCurrentHp: input.targetCurrentHp,
        targetHpPercent: zarytePassive ? 22 : 20,
        damageCap: zarytePassive ? 110 : 100,
        ...guaranteed,
      },
    };
  }
  if (ammoId !== undefined && DIAMOND_BOLT_IDS.has(ammoId)) {
    return {
      proc: {
        kind: 'diamondBolt',
        chancePercent: 10 * chanceMultiplier,
        maxHitPercent: zarytePassive ? 126 : 115,
        ...guaranteed,
      },
    };
  }
  return {};
}

/**
 * The charged Obligator's Thrust (`obligator.ts`): the ordinary hit, keeping the highest of its damage
 * rolls, with the large-target bonus for the target's own tiles in the 3x1 range last on the max hit.
 * Unknown defences give the two rolls every target gets.
 */
function obligatorThrustProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const bonus = obligatorLargeTargetBonus(input.obligatorRangeTiles ?? 0);
  const maxHitStages = bonus === null ? stages.maxHitStages : [...stages.maxHitStages, bonus];
  const defence = input.targetMeleeDefence;
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(maxHitStages),
    hit: {
      accuracy: toAccuracyProfile(stages.attackRollStages),
      damage: {
        kind: 'highestOfUniformToMaxHit',
        rolls: obligatorDamageRolls(defence ?? { stab: 0, slash: 0, crush: 0 }),
      },
    },
  };
}

/** Armadyl Eye or Evoke: the ordinary shot with its attack roll doubled, after every gear bonus. */
function boltSpecialProfile(input: PlayerAttackProfileSelectionInput, special: BoltSpecial): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hit: {
      accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, DOUBLE] },
      damage: { kind: 'uniformToMaxHit' },
      ...enchantedBoltProc(input, special),
    },
  };
}

/**
 * Each of the two hits rolls 0 to 75% of the max hit, floored (the wiki gives no rounding). Division (/w/Tonalztics_of_Ralos § Special attack, rev 15368852) "increases
 * accuracy by 50%", and against an NPC "the defence reduction from a successful first hit will apply
 * for the calculation of the second hit". The reduction is the registry's Division drain.
 */
function tonalzticsProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const maximumFractions: [FormulaRatio, ...FormulaRatio[]] = [TONALZTICS_MAXIMUM, TONALZTICS_MAXIMUM];
  const maxHit = toMaxHitProfile(stages.maxHitStages);
  if (!input.isSpecialAttack) {
    return {
      kind: 'independentMultiHit',
      maxHit,
      accuracy: toAccuracyProfile(stages.attackRollStages),
      maximumFractions,
    };
  }
  const drain = getSpecialAttackDef(TONALZTICS_ID)?.postHitEffects?.find(
    (effect) => effect.effect === 'drain_defence_by_magic',
  );
  return {
    kind: 'independentMultiHit',
    maxHit,
    accuracy: { kind: 'standard', attackRollStages: [...stages.attackRollStages, THREE_HALVES] },
    maximumFractions,
    ...(drain === undefined ? {} : { defenceDrainBetweenHits: { targetMagicLevelRatio: drain.targetMagicLevelRatio } }),
  };
}

function toMaxHitProfile(stages: OrdinaryModifierStages['maxHitStages']): MaxHitProfile {
  const [first, ...rest] = stages;
  return first === undefined ? { kind: 'base' } : { kind: 'staged', stages: [first, ...rest] };
}

function toAccuracyProfile(stages: OrdinaryModifierStages['attackRollStages']): FormulaAccuracyProfile {
  return stages.length === 0 ? { kind: 'standard' } : { kind: 'standard', attackRollStages: stages };
}

/** A claw special: the weapon's ordinary max hit and accuracy, split by which attempt lands first. */
function clawSpecialProfile(
  input: PlayerAttackProfileSelectionInput,
  branches: NonEmptyReadonlyArray<AccuracyBranchProfile>,
  allMiss: NonEmptyReadonlyArray<AllMissOutcomeProfile>,
  impactDelayOffsetTicksBySplat?: NonEmptyReadonlyArray<number>,
): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  return {
    kind: 'accuracyBranchedSplit',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    accuracy: toAccuracyProfile(stages.attackRollStages),
    branches,
    allMiss,
    ...(impactDelayOffsetTicksBySplat === undefined ? {} : { impactDelayOffsetTicksBySplat }),
  };
}

/**
 * The fang's passive outside the Tombs of Amascut (/w/Osmumten's_fang, rev of 19 Jun 2026): a stab
 * makes "two independent accuracy rolls ... if either is higher than the opponent's original defence
 * roll, the attack succeeds", and a hit "with any attack type" rolls 15-85% of the max hit. Slash
 * and crush styles keep the single roll. ToA's variant is not modeled.
 */
function fangOrdinaryProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const attackRollStages = stages.attackRollStages;
  return {
    kind: 'singleHit',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hit: {
      accuracy:
        input.formulaStyle === 'melee_stab'
          ? attackRollStages.length === 0
            ? { kind: 'doubleRoll' }
            : { kind: 'doubleRoll', attackRollStages }
          : toAccuracyProfile(attackRollStages),
      damage: { kind: 'uniformTrimmedMaxHit', trim: FANG_TRIM },
    },
  };
}

/**
 * Behead (/w/Soulreaper_axe, rev of 2 Oct 2026): per stack consumed, +12% accuracy, +6% max hit
 * and a minimum hit of 6% of that max hit. The stacks' Strength boost is spent before the max hit
 * is worked out, so the caller plans it from the un-stacked Strength level. The wiki is silent on
 * Behead at zero stacks; it is taken as an ordinary hit with no bonus. The minimum floors, which
 * the wiki does not state.
 */
function beheadProfile(soulStacks: number): PlayerAttackProfile {
  const stacks = Math.min(SOULREAPER_MAX_STACKS, Math.max(0, Math.floor(soulStacks)));
  if (stacks === 0) return ORDINARY_ATTACK_PROFILE;
  return {
    kind: 'singleHit',
    maxHit: { kind: 'staged', stages: [{ numerator: 100 + 6 * stacks, denominator: 100 }] },
    hit: {
      accuracy: { kind: 'standard', attackRollStages: [{ numerator: 100 + 12 * stacks, denominator: 100 }] },
      damage: {
        kind: 'uniformMaxHitFractionBounds',
        minimum: { ratio: { numerator: 6 * stacks, denominator: 100 }, rounding: 'floor' },
        maximum: { ratio: WHOLE, rounding: 'floor' },
      },
    },
  };
}

/**
 * Backstab (/w/Bone_dagger § Special attack, rev 15320268): it "will never miss as long as the target
 * has not been damaged previously or you weren't the last one to damage the target"; otherwise it is
 * an ordinary attack, with no damage modifier (/w/Special_attacks, rev 15410960). Its Defence drain is
 * the registry's post-hit effect.
 */
function backstabProfile(targetLastDamagedByPlayer: boolean): PlayerAttackProfile {
  if (targetLastDamagedByPlayer) return ORDINARY_ATTACK_PROFILE;
  return {
    kind: 'singleHit',
    maxHit: { kind: 'base' },
    hit: { accuracy: { kind: 'guaranteed' }, damage: { kind: 'uniformToMaxHit' } },
  };
}

/** The sulphur blades' two halves, each its own accuracy roll, with the ordinary attack's modifiers. */
function twinWeaponProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const stages = ordinaryModifierStages(toOrdinaryModifierInput(input));
  const accuracy = toAccuracyProfile(stages.attackRollStages);
  const half = (rounding: FractionBound['rounding']): HitRollProfile => ({
    accuracy,
    damage: {
      kind: 'uniformMaxHitFractionBounds',
      minimum: { ratio: NONE, rounding: 'floor' },
      maximum: { ratio: HALF, rounding },
    },
  });
  return {
    kind: 'independentHits',
    maxHit: toMaxHitProfile(stages.maxHitStages),
    hits: [half('floor'), half('ceiling')],
  };
}

function mapHitRolls(
  hits: NonEmptyReadonlyArray<HitRollProfile>,
  transform: (hit: HitRollProfile) => HitRollProfile,
): NonEmptyReadonlyArray<HitRollProfile> {
  const [first, ...rest] = hits;
  return [transform(first), ...rest.map(transform)];
}

function independentSpecialProfile(attackRollStage: FormulaRatio, maxHitStage: FormulaRatio): PlayerAttackProfile {
  return {
    kind: 'independentMultiHit',
    maxHit: { kind: 'staged', stages: [maxHitStage] },
    accuracy: { kind: 'standard', attackRollStages: [attackRollStage] },
    maximumFractions: [WHOLE, WHOLE],
  };
}

/**
 * Penance: "increases damage dealt by 0.5% for every prayer point that the wielder is missing"
 * (/w/Abyssal_bludgeon § Special attack, rev 15186994), a max-hit multiplier of
 * 1.0 + 0.005 x missing points with no accuracy change (/w/Maximum_melee_hit, rev 15292108;
 * /w/Special_attacks rev 15350782 lists no attack roll modifier).
 */
function penanceProfile(missingPrayerPoints: number): PlayerAttackProfile {
  const missing = Math.max(0, Math.floor(missingPrayerPoints));
  return {
    kind: 'singleHit',
    maxHit: { kind: 'staged', stages: [{ numerator: 200 + missing, denominator: 200 }] },
    hit: { accuracy: { kind: 'standard' }, damage: { kind: 'uniformToMaxHit' } },
  };
}

const DAWNBRINGER_ID = 22516;

/**
 * The Dawnbringer "ignores accuracy rolls, meaning the player will always deal successful hits"
 * (/w/Dawnbringer, rev 15235020). Its max hit, and the magic damage bonus on it, are the ordinary
 * powered-staff path's (`poweredStaffData.ts`).
 */
function dawnbringerOrdinaryProfile(input: PlayerAttackProfileSelectionInput): PlayerAttackProfile {
  const profile = ordinaryProfileWithModifiers(input);
  if (profile.kind !== 'singleHit') throw new TypeError(`The Dawnbringer casts a single hit, not ${profile.kind}`);
  return { ...profile, hit: { ...profile.hit, accuracy: { kind: 'guaranteed' } } };
}

/**
 * Break Shackles (/w/Blue_Moon_spear § Special attack, fetched 13 December 2026): +1.5% accuracy and
 * damage per tick of bind on the target, the damage bonus capped at +112.5% (75 ticks) and the
 * accuracy uncapped. Expressed as floored per-200 stages on the attack roll and the max hit, the
 * simulator's staged convention. An indefinitely bound target ("Yama is considered indefinitely bound
 * in his final phase, guaranteeing a hit and granting the maximum damage increase") is hit for sure
 * with the capped bonus; the damage is still rolled up to that max hit, not maxed.
 */
function breakShacklesProfile(bindingTicks: number): PlayerAttackProfile {
  const ticks = Math.max(0, bindingTicks);
  return {
    kind: 'singleHit',
    maxHit: { kind: 'staged', stages: [{ numerator: 200 + Math.min(225, 3 * ticks), denominator: 200 }] },
    hit: {
      accuracy: Number.isFinite(ticks)
        ? { kind: 'standard', attackRollStages: [{ numerator: 200 + 3 * ticks, denominator: 200 }] }
        : { kind: 'guaranteed' },
      damage: { kind: 'uniformToMaxHit' },
    },
  };
}

/** Pulsate: a guaranteed 75-150 "independent of user's stats" (/w/Special_attacks, rev 15410960). */
const PULSATE_PROFILE: PlayerAttackProfile = {
  kind: 'singleHit',
  maxHit: { kind: 'base' },
  hit: {
    accuracy: { kind: 'guaranteed' },
    damage: { kind: 'uniformFixed', minimumInclusive: 75, maximumInclusive: 150 },
  },
};

function singleHitSpecialProfile(attackRollStage: FormulaRatio, maxHitStage?: FormulaRatio): PlayerAttackProfile {
  return {
    kind: 'singleHit',
    maxHit: maxHitStage === undefined ? { kind: 'base' } : { kind: 'staged', stages: [maxHitStage] },
    hit: {
      accuracy: { kind: 'standard', attackRollStages: [attackRollStage] },
      damage: { kind: 'uniformToMaxHit' },
    },
  };
}

function assertNever(value: never): never {
  throw new TypeError(`Unhandled player attack profile: ${JSON.stringify(value)}`);
}
