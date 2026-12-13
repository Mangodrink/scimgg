import { highestOfUniformRolls } from './damageSpec';
import {
  type CombatFormulaStyle,
  calculateMaxHit,
  calculatePlayerNpcRollDetails,
  doubleRollHitChance,
  hitChance,
  steadyStateHitChance,
} from './formulas';
import type {
  AccuracyBranchProfile,
  AllMissOutcomeProfile,
  DamageRollProfile,
  FormulaAccuracyProfile,
  FormulaRatio,
  FractionBound,
  HitProcProfile,
  HitRollProfile,
  MaxHitProfile,
  PlayerAttackDelivery,
  PlayerAttackRequest,
  PriorDamageFollowUpProfile,
  StandardAccuracyMode,
  SupportedPlayerAttackProfile,
} from './playerAttackProfiles';
import type {
  AccuracySpec,
  BranchSelectionMode,
  BranchSelectionSpec,
  DamageSpec,
  HitGate,
  HitProcSpec,
  NonEmptyReadonlyArray,
  PlannedHit,
  PlayerAttackPlan,
} from './playerAttackTypes';

export type {
  DamageRollProfile,
  FormulaAccuracyProfile,
  FormulaRatio,
  FractionBound,
  HitRollProfile,
  MaxHitProfile,
  PlayerAttackDelivery,
  PlayerAttackProfile,
  PlayerAttackRequest,
  PriorDamageFollowUpProfile,
} from './playerAttackProfiles';

type AccuracyRolls = {
  readonly attackRoll: number;
  readonly defenceRoll: number;
};

type PlanningContext = {
  readonly formulaStyle: CombatFormulaStyle;
  readonly delivery: PlayerAttackDelivery;
  readonly maxHit: number;
  readonly accuracyRolls: AccuracyRolls;
  readonly standardAccuracyMode: StandardAccuracyMode;
  readonly elementalWeaknessPercent: number;
  /** Entry `k` is the defence roll once `k` earlier hits have drained it; see `defenceDrainBetweenHits`. */
  readonly defenceRollsAfterDrains?: NonEmptyReadonlyArray<number>;
};

export function planPlayerAttack(request: PlayerAttackRequest): PlayerAttackPlan {
  switch (request.profile.kind) {
    case 'unsupported':
      return { kind: 'unsupported', gaps: request.profile.gaps };
    case 'singleHit':
    case 'independentMultiHit':
    case 'secondHitIfFirstAccurate':
    case 'independentHits':
    case 'priorDamageHits':
    case 'accuracyBranchedSplit':
      return compileReadyPlan(request, request.profile);
    default:
      return request.profile;
  }
}

function compileReadyPlan(request: PlayerAttackRequest, profile: SupportedPlayerAttackProfile): PlayerAttackPlan {
  const accuracyRolls = calculatePlayerNpcRollDetails(
    request.attacker,
    request.target,
    request.formulaStyle,
    request.equipmentStats,
    request.prayerMultipliers,
    request.defenceStyle,
    request.rangedDefenceType,
  );
  const baseMaxHit = calculateMaxHit(
    request.attacker,
    request.formulaStyle,
    request.equipmentStats,
    request.prayerMultipliers,
  );
  // Max hit per https://oldschool.runescape.wiki/w/Maximum_magic_hit; applying it last to accuracy is unconfirmed.
  const elementalWeaknessPercent = request.elementalWeaknessPercent ?? 0;
  const elementalWeaknessDamage = Math.floor(
    (Math.floor(request.attacker.magicBaseMaxHit ?? 0) * elementalWeaknessPercent) / 100,
  );
  const context: PlanningContext = {
    formulaStyle: request.formulaStyle,
    delivery: request.delivery,
    maxHit: applyMaxHitProfile(baseMaxHit, profile.maxHit) + elementalWeaknessDamage,
    accuracyRolls,
    standardAccuracyMode: request.standardAccuracyMode ?? 'single_roll',
    elementalWeaknessPercent,
    ...(profile.kind === 'independentMultiHit' && profile.defenceDrainBetweenHits !== undefined
      ? {
          defenceRollsAfterDrains: defenceRollsAfterDrains(
            request,
            profile.maximumFractions.length,
            profile.defenceDrainBetweenHits.targetMagicLevelRatio,
          ),
        }
      : {}),
  };

  return {
    kind: 'ready',
    attackSpeedTicks: request.attackSpeedTicks,
    application: request.application,
    diagnostics: {
      baseAttackRoll: accuracyRolls.attackRoll,
      baseDefenceRoll: accuracyRolls.defenceRoll,
      baseMaxHit,
      profileMaxHit: context.maxHit,
      ...(elementalWeaknessPercent === 0 ? {} : { elementalWeaknessPercent }),
    },
    hits: compileHits(profile, context),
    ...(profile.kind === 'accuracyBranchedSplit'
      ? {
          branchSelection: compileBranchSelection(
            profile.branches,
            profile.allMiss,
            profile.accuracy,
            context,
            profile.selection,
          ),
        }
      : {}),
  };
}

/**
 * The defence roll after each number of drains, `0` to `hitCount - 1`. Every drain is the same
 * size because it reads the target's Magic level, which the drain does not lower. A target's drain
 * floor holds, as `setNpcDefenceDrain` holds it when the drain lands.
 */
function defenceRollsAfterDrains(
  request: PlayerAttackRequest,
  hitCount: number,
  targetMagicLevelRatio: FormulaRatio,
): NonEmptyReadonlyArray<number> {
  const { target } = request;
  const drain = applyRatio(target.levels.magic, targetMagicLevelRatio);
  const floor = Math.min(target.levels.defence, target.defenceDrainFloor ?? 0);
  const rollAfter = (drains: number) =>
    calculatePlayerNpcRollDetails(
      request.attacker,
      { ...target, levels: { ...target.levels, defence: Math.max(floor, target.levels.defence - drains * drain) } },
      request.formulaStyle,
      request.equipmentStats,
      request.prayerMultipliers,
      request.defenceStyle,
      request.rangedDefenceType,
    ).defenceRoll;
  return [rollAfter(0), ...Array.from({ length: hitCount - 1 }, (_, index) => rollAfter(index + 1))];
}

function compileBranchSelection(
  branches: readonly AccuracyBranchProfile[],
  allMiss: NonEmptyReadonlyArray<AllMissOutcomeProfile>,
  accuracy: FormulaAccuracyProfile,
  context: PlanningContext,
  selection: BranchSelectionMode | undefined,
): BranchSelectionSpec {
  const chance = accuracySpecChance(compileAccuracy(accuracy, context));
  const [firstBranch, ...remainingBranches] = branches;
  if (firstBranch === undefined) throw new RangeError('Expected at least one accuracy branch');
  const toAttempt = (branch: AccuracyBranchProfile) => ({
    chance,
    total: {
      minimumInclusive: roundFraction(context.maxHit, branch.totalMinimum),
      maximumInclusive: roundFraction(context.maxHit, branch.totalMaximum),
    },
  });
  const [firstMiss, ...remainingMisses] = allMiss;
  return {
    attempts: [toAttempt(firstBranch), ...remainingBranches.map(toAttempt)],
    allMissWeights: [firstMiss.weight, ...remainingMisses.map((outcome) => outcome.weight)],
    ...(selection === undefined ? {} : { selection }),
  };
}

function accuracySpecChance(spec: AccuracySpec): number {
  switch (spec.kind) {
    case 'roll':
      return spec.chance;
    case 'guaranteed':
      return 1;
    default:
      throw new TypeError(`Accuracy ${spec.kind} cannot select a damage branch`);
  }
}

function compileHits(
  profile: SupportedPlayerAttackProfile,
  context: PlanningContext,
): readonly [PlannedHit, ...PlannedHit[]] {
  switch (profile.kind) {
    case 'singleHit':
      return [compileHit(profile.hit, { kind: 'always' }, context)];
    case 'independentMultiHit': {
      const [firstFraction, ...remainingFractions] = profile.maximumFractions;
      return [
        compileIndependentHit(firstFraction, profile.accuracy, context, 0),
        ...remainingFractions.map((fraction, index) =>
          compileIndependentHit(fraction, profile.accuracy, context, index + 1),
        ),
      ];
    }
    case 'secondHitIfFirstAccurate':
      return [
        compileHit(profile.first, { kind: 'always' }, context),
        compileHit(profile.second, { kind: 'ifPriorAccurate', priorHitIndex: 0 }, context),
      ];
    case 'independentHits': {
      const [firstHit, ...remainingHits] = profile.hits;
      return [
        compileHit(firstHit, { kind: 'always' }, context),
        ...remainingHits.map((hit) => compileHit(hit, { kind: 'always' }, context)),
      ];
    }
    case 'priorDamageHits': {
      const [firstFollowUp, ...remainingFollowUps] = profile.followUps;
      return [
        compileHit(profile.first, { kind: 'always' }, context),
        compilePriorDamageHit(firstFollowUp, context),
        ...remainingFollowUps.map((followUp) => compilePriorDamageHit(followUp, context)),
      ];
    }
    case 'accuracyBranchedSplit': {
      const [firstBranch, ...remainingBranches] = profile.branches;
      const splatCount = firstBranch.shares.length;
      for (const branch of remainingBranches) {
        if (branch.shares.length !== splatCount) {
          throw new RangeError('Every accuracy branch must split the total across the same number of hitsplats');
        }
      }
      if (profile.allMiss.some((outcome) => outcome.damages.length !== splatCount)) {
        throw new RangeError('Every all-miss outcome must cover the same number of hitsplats as each accuracy branch');
      }
      if (
        profile.impactDelayOffsetTicksBySplat !== undefined &&
        profile.impactDelayOffsetTicksBySplat.length !== splatCount
      ) {
        throw new RangeError('Impact-delay offsets must cover the same number of hitsplats as each accuracy branch');
      }
      return [
        compileSplitHit(profile, 0, context),
        ...firstBranch.shares.slice(1).map((_, index) => compileSplitHit(profile, index + 1, context)),
      ];
    }
    default:
      return profile;
  }
}

function compileSplitHit(
  profile: Extract<SupportedPlayerAttackProfile, { readonly kind: 'accuracyBranchedSplit' }>,
  splatIndex: number,
  context: PlanningContext,
): PlannedHit {
  const [firstBranch, ...remainingBranches] = profile.branches;
  const shareAt = (branch: AccuracyBranchProfile) => {
    const share = branch.shares[splatIndex];
    if (share === undefined) throw new RangeError(`Missing branch share for hitsplat ${splatIndex}`);
    return { fraction: share.fraction, offset: share.offset };
  };
  const missAt = (outcome: AllMissOutcomeProfile) => {
    const damage = outcome.damages[splatIndex];
    if (damage === undefined) throw new RangeError(`Missing all-miss damage for hitsplat ${splatIndex}`);
    return damage;
  };
  const [firstMiss, ...remainingMisses] = profile.allMiss;
  return {
    ...compileDelivery(context.delivery, profile.impactDelayOffsetTicksBySplat?.[splatIndex]),
    gate: { kind: 'always' },
    accuracy: { kind: 'whenDamagePositive' },
    damage: {
      kind: 'bySelectedBranch',
      branches: [shareAt(firstBranch), ...remainingBranches.map(shareAt)],
      allMiss: [missAt(firstMiss), ...remainingMisses.map(missAt)],
    },
  };
}

function compileHit(profile: HitRollProfile, gate: HitGate, context: PlanningContext): PlannedHit {
  return {
    ...compileDelivery(context.delivery, profile.impactDelayOffsetTicks),
    gate,
    accuracy: compileAccuracy(profile.accuracy, context),
    damage: compileDamage(profile.damage, context),
    ...(profile.proc === undefined ? {} : { proc: compileProc(profile.proc, context.maxHit) }),
    ...(profile.accurateHitBonus === undefined ? {} : { accurateHitBonus: profile.accurateHitBonus }),
  };
}

function compileProc(profile: HitProcProfile, maxHit: number): HitProcSpec {
  const guaranteed = profile.guaranteedOnAccurateHit === true ? { guaranteedOnAccurateHit: true as const } : {};
  switch (profile.kind) {
    case 'rubyBolt':
      return {
        kind: 'fixedDamage',
        chance: profile.chancePercent / 100,
        damage: Math.min(profile.damageCap, Math.floor((profile.targetCurrentHp * profile.targetHpPercent) / 100)),
        selfDamageRatio: { numerator: 1, denominator: 10 },
        ...guaranteed,
      };
    case 'diamondBolt':
      return {
        kind: 'uniformDamage',
        chance: profile.chancePercent / 100,
        minimumInclusive: 0,
        maximumInclusive: Math.floor((maxHit * profile.maxHitPercent) / 100),
        ...guaranteed,
      };
    default:
      return profile;
  }
}

function compileIndependentHit(
  fraction: FormulaRatio,
  accuracy: FormulaAccuracyProfile,
  context: PlanningContext,
  hitIndex: number,
): PlannedHit {
  const drained = context.defenceRollsAfterDrains;
  return {
    ...context.delivery,
    gate: { kind: 'always' },
    accuracy:
      drained === undefined || hitIndex === 0
        ? compileAccuracy(accuracy, context)
        : compileAccuracyAfterDrains(accuracy, context, drained, hitIndex),
    damage: {
      kind: 'uniform',
      minimumInclusive: 0,
      maximumInclusive: applyRatio(context.maxHit, fraction),
    },
  };
}

function compilePriorDamageHit(followUp: PriorDamageFollowUpProfile, context: PlanningContext): PlannedHit {
  return {
    ...compileDelivery(context.delivery, followUp.impactDelayOffsetTicks),
    gate: { kind: 'ifPriorAccurate', priorHitIndex: followUp.referenceHitIndex },
    accuracy: followUp.accuracy === 'whenDamagePositive' ? { kind: 'whenDamagePositive' } : { kind: 'guaranteed' },
    damage: {
      kind: 'floorFractionOfPriorHit',
      priorHitIndex: followUp.referenceHitIndex,
      numerator: followUp.fraction.numerator,
      denominator: followUp.fraction.denominator,
    },
    ...(followUp.grantsExperience === false ? { grantsExperience: false as const } : {}),
    appliedDamage: true,
  };
}

function compileDelivery(delivery: PlayerAttackDelivery, impactDelayOffsetTicks = 0): PlayerAttackDelivery {
  if (!Number.isInteger(impactDelayOffsetTicks) || impactDelayOffsetTicks < 0) {
    throw new RangeError('impactDelayOffsetTicks must be a non-negative integer');
  }
  return {
    ...delivery,
    impactDelayTicks: delivery.impactDelayTicks + impactDelayOffsetTicks,
  };
}

function compileAccuracy(profile: FormulaAccuracyProfile, context: PlanningContext): AccuracySpec {
  const { accuracyRolls: rolls, standardAccuracyMode, elementalWeaknessPercent } = context;
  const attackRoll = (stages: readonly FormulaRatio[] | undefined) =>
    applyRatio(applyStages(rolls.attackRoll, stages ?? []), {
      numerator: 100 + elementalWeaknessPercent,
      denominator: 100,
    });
  switch (profile.kind) {
    case 'standard':
      return {
        kind: 'roll',
        chance: standardAccuracyChance(attackRoll(profile.attackRollStages), rolls.defenceRoll, standardAccuracyMode),
      };
    case 'doubleRoll':
      return {
        kind: 'roll',
        chance: doubleRollHitChance(attackRoll(profile.attackRollStages), rolls.defenceRoll),
      };
    case 'guaranteed':
      return { kind: 'guaranteed' };
    default:
      return profile;
  }
}

/** Hit `hitIndex` rolls against the Defence the hits before it have already drained. */
function compileAccuracyAfterDrains(
  profile: FormulaAccuracyProfile,
  context: PlanningContext,
  defenceRollsAfterDrains: NonEmptyReadonlyArray<number>,
  hitIndex: number,
): AccuracySpec {
  const chanceAfter = (drains: number): number => {
    const defenceRoll = defenceRollsAfterDrains[drains];
    if (defenceRoll === undefined) throw new RangeError(`Missing defence roll after ${drains} drains`);
    return accuracySpecChance(
      compileAccuracy(profile, { ...context, accuracyRolls: { ...context.accuracyRolls, defenceRoll } }),
    );
  };
  if (profile.kind === 'guaranteed') return { kind: 'guaranteed' };
  const priorHitIndices = Array.from({ length: hitIndex }, (_, index) => index);
  const [firstPrior, ...remainingPriors] = priorHitIndices;
  if (firstPrior === undefined) throw new RangeError('A drained roll needs an earlier hit');
  return {
    kind: 'rollByDrainingPriorCount',
    priorHitIndices: [firstPrior, ...remainingPriors],
    chances: [chanceAfter(0), ...priorHitIndices.map((index) => chanceAfter(index + 1))],
  };
}

function standardAccuracyChance(attackRoll: number, defenceRoll: number, mode: StandardAccuracyMode): number {
  const singleRoll = hitChance(attackRoll, defenceRoll);
  switch (mode) {
    case 'single_roll':
      return singleRoll;
    case 'double_roll':
      return doubleRollHitChance(attackRoll, defenceRoll);
    case 'steady_state':
      return steadyStateHitChance(singleRoll, doubleRollHitChance(attackRoll, defenceRoll));
    default:
      return mode;
  }
}

function compileDamage(profile: DamageRollProfile, context: PlanningContext): DamageSpec {
  switch (profile.kind) {
    case 'uniformToMaxHit': {
      const uniform: DamageSpec = {
        kind: 'uniform',
        minimumInclusive: 0,
        maximumInclusive: context.maxHit,
      };
      return context.formulaStyle === 'magic' ? { kind: 'minimum', base: uniform, minimumDamage: 1 } : uniform;
    }
    case 'uniformMaxHitFractionBounds':
      return {
        kind: 'uniform',
        minimumInclusive: roundFraction(context.maxHit, profile.minimum),
        maximumInclusive: roundFraction(context.maxHit, profile.maximum),
      };
    case 'uniformTrimmedMaxHit': {
      const trimmed = applyRatio(context.maxHit, profile.trim);
      return { kind: 'uniform', minimumInclusive: trimmed, maximumInclusive: context.maxHit - trimmed };
    }
    case 'uniformFixed':
      return {
        kind: 'uniform',
        minimumInclusive: profile.minimumInclusive,
        maximumInclusive: profile.maximumInclusive,
      };
    case 'highestOfUniformToMaxHit':
      return highestOfUniformRolls(0, context.maxHit, profile.rolls);
    default:
      return profile;
  }
}

function applyMaxHitProfile(baseMaxHit: number, profile: MaxHitProfile): number {
  switch (profile.kind) {
    case 'base':
      return baseMaxHit;
    case 'staged':
      return applyStages(baseMaxHit, profile.stages);
    default:
      return profile;
  }
}

function applyStages(value: number, stages: readonly FormulaRatio[]): number {
  return stages.reduce((current, stage) => applyRatio(current, stage), value);
}

function applyRatio(value: number, ratio: FormulaRatio): number {
  return Math.floor((value * ratio.numerator) / ratio.denominator);
}

function roundFraction(maxHit: number, bound: FractionBound): number {
  const value = (maxHit * bound.ratio.numerator) / bound.ratio.denominator;
  return Math.max(0, roundBound(value, bound.rounding) + (bound.offset ?? 0));
}

function roundBound(value: number, rounding: FractionBound['rounding']): number {
  switch (rounding) {
    case 'floor':
      return Math.floor(value);
    case 'ceiling':
      return Math.ceil(value);
    default:
      return rounding;
  }
}
