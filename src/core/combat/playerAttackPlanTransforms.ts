import { highestOfUniformRolls } from './damageSpec';
import { projectPlayerAttack } from './playerAttackProjection';
import type { DamageSpec, FloorRatio, HitProcSpec, PlannedHit, ReadyPlayerAttackPlan } from './playerAttackTypes';

export type PlayerAttackPlanTransformOptions = {
  readonly guaranteedAccuracy: boolean;
  readonly guaranteedMaximum: boolean;
  readonly minimumDamage?: (maximumRolledDamage: number) => number;
  /** A damage roll imposed on every hit, as `EncounterEngineRules.playerDamageRoll` describes. */
  readonly damageRoll?: PlayerDamageRoll;
};

/** A damage roll an encounter imposes: `rolls` rolls from `minimumPercent` of the max hit, keeping the highest. */
export type PlayerDamageRoll = { readonly minimumPercent: number; readonly rolls: number };

export function transformPlayerAttackPlan(
  plan: ReadyPlayerAttackPlan,
  options: PlayerAttackPlanTransformOptions,
): ReadyPlayerAttackPlan {
  let transformed = plan;
  if (options.guaranteedAccuracy || options.guaranteedMaximum) {
    // A `whenDamagePositive` splat has no roll of its own to guarantee; the swing's one roll is
    // the branch selection below. Dropping the ternary silently leaves that selection rolling,
    // so a void flare's guaranteed spec still misses.
    transformed = mapHits(transformed, (hit) =>
      hit.accuracy.kind === 'whenDamagePositive' ? hit : { ...hit, accuracy: { kind: 'guaranteed' } },
    );
    if (transformed.branchSelection !== undefined) {
      const [firstAttempt, ...remainingAttempts] = transformed.branchSelection.attempts;
      // Counted attempts all land: Brutal Swing on a guaranteed hit "will act as if all four rolls
      // were successful" (/w/Crimson_kisten § Special attack, rev 15396945).
      const landedAll = transformed.branchSelection.selection === 'accurateCount';
      transformed = {
        ...transformed,
        branchSelection: {
          ...transformed.branchSelection,
          attempts: [
            { ...firstAttempt, chance: 1 },
            ...(landedAll ? remainingAttempts.map((attempt) => ({ ...attempt, chance: 1 })) : remainingAttempts),
          ],
        },
      };
    }
  }
  if (options.guaranteedMaximum) {
    // A bolt effect or an accurate-hit bonus is a damage roll of its own: the hit's roll and the
    // effect's each take their own maximum, and the effect still activates as it would (Evoke's on
    // every accurate hit).
    const maxima = projectPlayerAttack(mapHits(transformed, withoutProc)).hits;
    transformed = mapHits(transformed, (hit, index) => ({
      ...hit,
      damage: { kind: 'fixed', damage: maxima[index]?.maximumRolledDamage ?? 0 },
      ...(hit.proc === undefined ? {} : { proc: maximumProc(hit.proc) }),
    }));
  }

  const minimumDamageFor = options.minimumDamage;
  if (minimumDamageFor !== undefined) {
    // Each outcome takes the minimum of its own maximum: the hit's roll its own, a bolt effect its
    // own. Taken from the maximum with the effects in, the plain roll would be lifted past its max
    // hit. A hit with an accurate-hit bonus is floored after the bonus is decided, from the
    // unfloored roll, so the bonus carries both minimums.
    const maxima = projectPlayerAttack(mapHits(transformed, withoutProc)).hits;
    transformed = mapHits(transformed, (hit, index) =>
      floorHit(hit, maxima[index]?.maximumRolledDamage ?? 0, minimumDamageFor),
    );
  }

  const damageRoll = options.damageRoll;
  if (damageRoll !== undefined) {
    const minimumFor = (maximum: number) => Math.floor((maximum * damageRoll.minimumPercent) / 100);
    const maxima = projectPlayerAttack(mapHits(transformed, withoutProc)).hits;
    transformed = mapHits(transformed, (hit, index) => {
      const maximum = maxima[index]?.maximumRolledDamage ?? 0;
      const rolled =
        hit.proc === undefined && hit.accurateHitBonus === undefined
          ? rollUniformFrom(hit.damage, minimumFor(maximum), damageRoll.rolls)
          : null;
      return rolled === null ? floorHit(hit, maximum, minimumFor) : { ...hit, damage: rolled };
    });
  }
  return transformed;
}

function floorHit(
  hit: PlannedHit,
  maximum: number,
  minimumDamageFor: (maximumRolledDamage: number) => number,
): PlannedHit {
  const { proc, accurateHitBonus: bonus } = hit;
  return {
    ...hit,
    ...(proc === undefined ? {} : { proc: { ...proc, minimumDamage: minimumDamageFor(procMaximum(proc)) } }),
    ...(bonus === undefined
      ? { damage: minimumDamage(hit.damage, minimumDamageFor(maximum)) }
      : {
          accurateHitBonus: {
            ...bonus,
            minimumDamage: { plain: minimumDamageFor(maximum), boosted: minimumDamageFor(maximum + bonus.damage) },
          },
        }),
  };
}

/**
 * A plain uniform roll (or one wrapped in a fixed floor, magic's 1) started at `minimum` and rolled `rolls` times,
 * keeping the highest; null for any other roll.
 */
function rollUniformFrom(damage: DamageSpec, minimum: number, rolls: number): DamageSpec | null {
  if (damage.kind === 'uniform') {
    const minimumInclusive = Math.min(Math.max(damage.minimumInclusive, minimum), damage.maximumInclusive);
    return rolls === 1
      ? { ...damage, minimumInclusive }
      : highestOfUniformRolls(minimumInclusive, damage.maximumInclusive, rolls);
  }
  if (damage.kind === 'minimum') {
    const base = rollUniformFrom(damage.base, minimum, rolls);
    return base === null ? null : { ...damage, base };
  }
  return null;
}

/**
 * Lowers each hit's maximum to `floor(max * ratio)` and rolls uniformly up to it, as a reduced
 * max hit does: not the same as scaling a full roll, which skips values. Only plain rolls carry a
 * max hit to lower; a minimum (a seeking arrow's) is kept on the lowered roll.
 */
export function scalePlayerAttackMaximum(plan: ReadyPlayerAttackPlan, ratio: FloorRatio): ReadyPlayerAttackPlan {
  return mapHits(plan, (hit) => ({ ...hit, damage: scaleMaximum(hit.damage, ratio) }));
}

function scaleMaximum(damage: DamageSpec, ratio: FloorRatio): DamageSpec {
  switch (damage.kind) {
    case 'uniform': {
      const maximumInclusive = Math.floor((damage.maximumInclusive * ratio.numerator) / ratio.denominator);
      return { ...damage, minimumInclusive: Math.min(damage.minimumInclusive, maximumInclusive), maximumInclusive };
    }
    case 'fixed':
      return { ...damage, damage: Math.floor((damage.damage * ratio.numerator) / ratio.denominator) };
    case 'minimum':
      return { ...damage, base: scaleMaximum(damage.base, ratio) };
    default:
      throw new RangeError(`Cannot lower the maximum of a ${damage.kind} damage roll`);
  }
}

function mapHits(
  plan: ReadyPlayerAttackPlan,
  transform: (hit: PlannedHit, index: number) => PlannedHit,
): ReadyPlayerAttackPlan {
  const [firstHit, ...remainingHits] = plan.hits;
  return {
    ...plan,
    hits: [transform(firstHit, 0), ...remainingHits.map((hit, index) => transform(hit, index + 1))],
  };
}

function withoutProc(hit: PlannedHit): PlannedHit {
  const { proc: _proc, accurateHitBonus: _accurateHitBonus, ...rest } = hit;
  return rest;
}

function procMaximum(proc: HitProcSpec): number {
  return proc.kind === 'uniformDamage' ? proc.maximumInclusive : proc.damage;
}

function maximumProc(proc: HitProcSpec): HitProcSpec {
  return proc.kind === 'uniformDamage' ? { ...proc, minimumInclusive: proc.maximumInclusive } : proc;
}

function minimumDamage(base: DamageSpec, minimum: number): DamageSpec {
  return base.kind === 'bySelectedBranch'
    ? { ...base, minimumWhenSelected: minimum }
    : { kind: 'minimum', base, minimumDamage: minimum };
}
